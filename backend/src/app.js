"use strict";
const os = require("os");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const { ethers } = require("ethers");

const { loadConfig } = require("./config");
const { ApiError } = require("./errors");
const { openStore } = require("./db");
const { parseSerialCsv } = require("./csv");
const { buildBatch, batchPrefix, cartonCodeFor, canon } = require("./merkle");
const { createReplicas } = require("./replicas");
const { pinToIpfs } = require("./ipfs");
const { createChain } = require("./chain");

const ROLE_MANUFACTURER = 1;
const STATUS_ACTIVE = 1;
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function rowToApi(r, ttl) {
  return {
    ...r,
    prepareId: r.prepare_id,
    productId: r.product_id,
    batchNumber: r.batch_number,
    merkleRoot: r.merkle_root,
    proofCid: r.proof_cid,
    ipfsCid: r.ipfs_cid,
    cartonSize: r.carton_size,
    boxCount: r.box_count,
    cartonCount: r.carton_count,
    firstCartonId: r.first_carton_id,
    createdAt: r.created_at,
    confirmedAt: r.confirmed_at,
    txHash: r.tx_hash,
    batchId: r.batch_id,
    expiresAt: r.status === "pending" ? r.created_at + ttl : null,
  };
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      const fam = typeof ni.family === "string" ? ni.family : ni.family === 4 ? "IPv4" : "IPv6";
      if (fam !== "IPv4" || ni.internal) continue;
      if (ni.address.startsWith("169.254.")) continue; // link-local: useless to a phone
      out.push(ni.address);
    }
  }
  const rank = (ip) => {
    if (ip.startsWith("192.168.")) return 0;
    if (ip.startsWith("10.")) return 1;
    const m = /^172\.(\d+)\./.exec(ip);
    if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return 2;
    return 3;
  };
  return [...new Set(out)].sort((a, b) => rank(a) - rank(b));
}

function createApp(userConfig = {}) {
  const config = loadConfig(userConfig);
  const chain = createChain(config);
  const replicas = createReplicas(config.STORAGE_DIR);
  const ctx = { config, chain, replicas, store: null };

  // ---- sql.js loads asynchronously; every request waits on ctx.ready
  ctx.ready = openStore(config.DATA_DIR).then((store) => {
    ctx.store = store;
    chain.refresh();
    store.checkContract(chain.info());
    return ctx;
  });

  // ---- on-chain helpers --------------------------------------------------
  async function onChainStatus(row) {
    const carton = await chain.getCarton(row.first_carton_id);
    if (!carton.batchId) return { ok: false };
    const batch = await chain.getBatch(carton.batchId);
    const ok = String(batch.merkleRoot).toLowerCase() === String(row.merkle_root).toLowerCase();
    return { ok, batchId: carton.batchId };
  }

  function commitPrepare(prepareId, batchId, txHash) {
    const { store } = ctx;
    store.transaction(() => {
      store.run("UPDATE prepares SET status='committed', confirmed_at=?, tx_hash=COALESCE(?, tx_hash), batch_id=? WHERE prepare_id=?", [
        Date.now(),
        txHash || null,
        batchId,
        prepareId,
      ]);
      store.run("UPDATE registered_serials SET status='committed' WHERE prepare_id=?", [prepareId]);
      store.run("UPDATE carton_codes SET status='committed' WHERE prepare_id=?", [prepareId]);
    });
    store.persist();
  }

  function releasePending(prepareId, finalStatus) {
    const { store } = ctx;
    store.transaction(() => {
      store.run("DELETE FROM registered_serials WHERE prepare_id=? AND status='pending'", [prepareId]);
      store.run("DELETE FROM carton_codes WHERE prepare_id=? AND status='pending'", [prepareId]);
      store.run("UPDATE prepares SET status=? WHERE prepare_id=?", [finalStatus, prepareId]);
    });
    store.persist();
  }

  // ---- A4: lazy on-chain reconcile of expired pending prepares --------------
  let reconciling = null;
  function reconcile() {
    if (reconciling) return reconciling;
    reconciling = (async () => {
      await ctx.ready;
      const result = { promoted: 0, expired: 0, skipped: 0 };
      const cutoff = Date.now() - config.PENDING_TTL_MS;
      const rows = ctx.store.all("SELECT * FROM prepares WHERE status='pending' AND created_at < ?", [cutoff]);
      for (const row of rows) {
        let st;
        try {
          st = await onChainStatus(row);
        } catch (e) {
          result.skipped++; // chain unreachable: never purge what might still land
          continue;
        }
        const cur = ctx.store.get("SELECT status FROM prepares WHERE prepare_id=?", [row.prepare_id]);
        if (!cur || cur.status !== "pending") continue;
        if (st.ok) {
          commitPrepare(row.prepare_id, st.batchId, null);
          result.promoted++;
        } else {
          releasePending(row.prepare_id, "expired");
          result.expired++;
        }
      }
      return result;
    })().finally(() => {
      reconciling = null;
    });
    return reconciling;
  }
  ctx.reconcile = reconcile;

  ctx.close = () => {
    chain.destroy();
    if (ctx.store) ctx.store.close();
  };

  // ---- app --------------------------------------------------------------
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: "*" }));
  app.use(express.json({ limit: "5mb" }));

  app.use(
    "/api",
    wrap(async (req, res, next) => {
      await ctx.ready;
      if (chain.refresh()) ctx.store.checkContract(chain.info()); // A3 on contract.json mtime change
      next();
    })
  );

  app.get(
    "/api/health",
    wrap(async (req, res) => {
      const chainReachable = await chain.ping();
      res.json({
        ok: true,
        chainId: chain.chainId(),
        contractAddress: chain.contractAddress(),
        rpcUrl: config.RPC_URL,
        replicas: replicas.state(),
        chainReachable,
      });
    })
  );

  app.get("/api/network-info", (req, res) => {
    res.json({ lanAddresses: lanAddresses(), frontendPort: config.FRONTEND_PORT });
  });

  app.get("/api/sample-csv", (req, res) => {
    let count = 20;
    if (req.query.count !== undefined) {
      const c = Number(req.query.count);
      if (!/^\d+$/.test(String(req.query.count)) || c < 1 || c > 5000) {
        throw new ApiError(400, "BAD_REQUEST", "count must be an integer between 1 and 5000");
      }
      count = c;
    }
    let prefix = String(req.query.prefix === undefined ? "" : req.query.prefix).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
    if (!prefix) prefix = "DEMO";
    const d = new Date();
    const yymmdd = String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
    const used = new Set();
    const rows = [];
    for (let i = 1; i <= count; i++) {
      const nnnn = String(i).padStart(4, "0");
      let serial;
      do {
        serial = `${prefix}-${yymmdd}-${crypto.randomBytes(3).toString("hex").toUpperCase()}-${nnnn}`;
      } while (used.has(serial) || ctx.store.get("SELECT 1 AS x FROM registered_serials WHERE serial=?", [serial]));
      used.add(serial);
      rows.push(serial);
    }
    res.type("text/csv; charset=utf-8").send("serial\n" + rows.join("\n") + "\n");
  });

  // ---- prepare ---------------------------------------------------------
  app.post(
    "/api/batches/prepare",
    wrap(async (req, res) => {
      const b = req.body && typeof req.body === "object" ? req.body : {};
      if (typeof b.manufacturer !== "string" || !ethers.isAddress(b.manufacturer)) {
        throw new ApiError(400, "BAD_REQUEST", "manufacturer must be an address");
      }
      const productId = Number(b.productId);
      if (!Number.isInteger(productId) || productId <= 0) throw new ApiError(400, "BAD_REQUEST", "productId must be a positive integer");
      if (typeof b.batchNumber !== "string" || !b.batchNumber.trim() || b.batchNumber.trim().length > 64) {
        throw new ApiError(400, "BAD_REQUEST", "batchNumber must be a non-empty string (max 64 chars)");
      }
      if (typeof b.csv !== "string") throw new ApiError(400, "BAD_REQUEST", "csv must be a string");
      const manufacturer = ethers.getAddress(b.manufacturer.toLowerCase());
      const batchNumber = b.batchNumber.trim();

      // 1. on-chain authority checks
      const participant = await chain.getParticipant(manufacturer);
      if (participant.role !== ROLE_MANUFACTURER || participant.status !== STATUS_ACTIVE) {
        throw new ApiError(403, "NOT_ACTIVE_MANUFACTURER", "Account is not an Active Manufacturer on-chain");
      }
      const product = await chain.getProduct(productId);
      if (!product.productId || product.manufacturer.toLowerCase() !== manufacturer.toLowerCase()) {
        throw new ApiError(403, "NOT_PRODUCT_OWNER", "Product does not exist or is not owned by this manufacturer");
      }

      // 2. A4 reconcile of expired pending prepares
      await reconcile();

      // 3. CSV with on-chain cartonSize
      const { serials, errors } = parseSerialCsv(b.csv, participant.cartonSize);
      if (errors.length) {
        throw new ApiError(400, "CSV_INVALID", `CSV is invalid (${errors.length} problem(s))`, {
          details: errors.slice(0, 100),
          errorCount: errors.length,
        });
      }

      // ---- everything below is synchronous: no interleaving between checks and inserts ----
      const { store } = ctx;
      const dupRows = [];
      for (let i = 0; i < serials.length; i += 500) {
        const chunk = serials.slice(i, i + 500);
        dupRows.push(
          ...store.all(
            `SELECT serial, status, carton_code FROM registered_serials WHERE serial IN (${chunk.map(() => "?").join(",")})`,
            chunk
          )
        );
      }
      if (dupRows.length) {
        throw new ApiError(409, "DUPLICATE_SERIALS", `${dupRows.length} serial(s) are already registered or reserved`, {
          duplicates: dupRows.slice(0, 100).map((r) => r.serial),
          duplicateDetails: dupRows.slice(0, 100).map((r) => ({ serial: r.serial, status: r.status, cartonCode: r.carton_code })),
          duplicateCount: dupRows.length,
        });
      }

      const prefix = batchPrefix(batchNumber);
      const count = serials.length / participant.cartonSize;
      const codes = Array.from({ length: count }, (_, i) => cartonCodeFor(prefix, i + 1));
      const ids = codes.map((c) => ethers.id(c));
      const collisions = store.all(
        `SELECT carton_code FROM carton_codes WHERE carton_code IN (${codes.map(() => "?").join(",")}) OR carton_id IN (${ids.map(() => "?").join(",")})`,
        [...codes, ...ids]
      );
      if (collisions.length) {
        throw new ApiError(409, "CARTON_CODE_COLLISION", "Carton codes derived from this batch number are already in use", {
          collisions: collisions.map((r) => r.carton_code),
        });
      }

      const built = buildBatch({ manufacturer, productId, batchNumber, cartonSize: participant.cartonSize, serials });
      const prepareId = crypto.randomUUID();
      const createdAt = Date.now();
      try {
        store.transaction(() => {
          store.run(
            `INSERT INTO prepares (prepare_id, manufacturer, product_id, batch_number, merkle_root, proof_cid, ipfs_cid,
              carton_size, box_count, carton_count, first_carton_id, status, created_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending',?)`,
            [prepareId, manufacturer, productId, batchNumber, built.merkleRoot, built.proofCid, null, participant.cartonSize, serials.length, built.cartonCount, built.cartonIds[0], createdAt]
          );
          for (const e of built.entries) {
            store.run("INSERT INTO registered_serials (serial, prepare_id, carton_code, status, created_at) VALUES (?,?,?,'pending',?)", [
              e.serial,
              prepareId,
              e.cartonCode,
              createdAt,
            ]);
          }
          for (const c of built.cartons) {
            store.run("INSERT INTO carton_codes (carton_code, carton_id, prepare_id, status) VALUES (?,?,?,'pending')", [c.cartonCode, c.cartonId, prepareId]);
          }
          replicas.write(built.proofCid, built.proofJson);
        });
      } catch (e) {
        replicas.removeFiles(built.proofCid);
        throw e;
      }
      store.persist();

      // 4. optional IPFS pin (never fails the request)
      const ipfsCid = await pinToIpfs(config.IPFS_API, built.proofJson, 1500);
      if (ipfsCid && ctx.store === store) {
        store.run("UPDATE prepares SET ipfs_cid=? WHERE prepare_id=?", [ipfsCid, prepareId]);
        store.persist();
      }

      res.json({
        prepareId,
        merkleRoot: built.merkleRoot,
        proofCid: built.proofCid,
        ipfsCid: ipfsCid || null,
        cartonCodes: built.cartonCodes,
        cartonIds: built.cartonIds,
        cartonSize: participant.cartonSize,
        cartonCount: built.cartonCount,
        declaredBoxCount: built.declaredBoxCount,
        previewBoxes: built.entries.slice(0, 10).map((e) => ({ cartonCode: e.cartonCode, cartonId: e.cartonId, serial: e.serial })),
        expiresAt: createdAt + config.PENDING_TTL_MS,
      });
    })
  );

  // ---- confirm / abort -------------------------------------------------------
  app.post(
    "/api/batches/confirm",
    wrap(async (req, res) => {
      const b = req.body && typeof req.body === "object" ? req.body : {};
      if (typeof b.prepareId !== "string" || !b.prepareId) throw new ApiError(400, "BAD_REQUEST", "prepareId required");
      const txHash = typeof b.txHash === "string" && b.txHash ? b.txHash : null;
      const row = ctx.store.get("SELECT * FROM prepares WHERE prepare_id=?", [b.prepareId]);
      if (!row) throw new ApiError(404, "UNKNOWN_PREPARE", "Unknown prepareId");
      if (row.status !== "pending") {
        throw new ApiError(409, "ALREADY_FINAL", `Prepare is already ${row.status}`, { status: row.status, batchId: row.batch_id });
      }
      const st = await onChainStatus(row);
      if (!st.ok) {
        throw new ApiError(409, "NOT_ON_CHAIN", "The batch is not registered on-chain with the prepared Merkle root");
      }
      const cur = ctx.store.get("SELECT status, batch_id FROM prepares WHERE prepare_id=?", [row.prepare_id]);
      if (!cur || cur.status !== "pending") {
        throw new ApiError(409, "ALREADY_FINAL", `Prepare is already ${cur ? cur.status : "gone"}`, { status: cur && cur.status, batchId: cur && cur.batch_id });
      }
      commitPrepare(row.prepare_id, st.batchId, txHash);
      res.json({ ok: true, batchId: st.batchId });
    })
  );

  app.post(
    "/api/batches/abort",
    wrap(async (req, res) => {
      const b = req.body && typeof req.body === "object" ? req.body : {};
      if (typeof b.prepareId !== "string" || !b.prepareId) throw new ApiError(400, "BAD_REQUEST", "prepareId required");
      const row = ctx.store.get("SELECT * FROM prepares WHERE prepare_id=?", [b.prepareId]);
      if (!row) throw new ApiError(404, "UNKNOWN_PREPARE", "Unknown prepareId");
      if (row.status === "committed") throw new ApiError(409, "ALREADY_FINAL", "Prepare is already committed", { status: "committed", batchId: row.batch_id });
      if (row.status === "pending") releasePending(row.prepare_id, "aborted");
      res.json({ ok: true });
    })
  );

  app.get("/api/batches", (req, res) => {
    const rows = ctx.store.all("SELECT * FROM prepares ORDER BY created_at DESC");
    res.json({ batches: rows.map((r) => rowToApi(r, config.PENDING_TTL_MS)) });
  });

  // ---- proof store -------------------------------------------------------------
  app.get("/api/batches/:cid/boxes", (req, res) => {
    const cid = req.params.cid;
    let notFound = false;
    let mismatch = false;
    let anyOnline = false;
    for (const name of replicas.names) {
      if (!replicas.isOnline(name)) continue;
      anyOnline = true;
      try {
        const { doc } = replicas.read(name, cid);
        return res.json({
          cid,
          merkleRoot: doc.merkleRoot,
          batchNumber: doc.batchNumber,
          boxes: doc.entries.map((e) => ({ cartonCode: e.cartonCode, cartonId: e.cartonId, serial: e.serial })),
        });
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        if (e.status === 404) notFound = true;
        else if (e.status === 502) mismatch = true;
      }
    }
    if (!anyOnline) throw new ApiError(503, "REPLICA_OFFLINE", "Both replicas are offline");
    if (mismatch && !notFound) throw new ApiError(502, "INTEGRITY_MISMATCH", "No online replica holds an intact copy", { cid });
    throw new ApiError(404, "NOT_FOUND", "Proof not found", { cid });
  });

  app.get("/api/:replica(replica1|replica2)/proofs/:cid", (req, res) => {
    const name = req.params.replica;
    const cid = req.params.cid;
    const hasId = req.query.cartonId !== undefined;
    const hasSerial = req.query.serial !== undefined;
    if (hasId !== hasSerial) throw new ApiError(400, "BAD_REQUEST", "cartonId and serial must be given together");
    const { raw, doc } = replicas.read(name, cid);
    if (!hasId) return res.type("application/json").send(raw);
    const cartonId = String(req.query.cartonId).trim().toLowerCase();
    const serial = canon(req.query.serial);
    const entry = Array.isArray(doc.entries) ? doc.entries.find((e) => String(e.cartonId).toLowerCase() === cartonId && e.serial === serial) : null;
    if (!entry) return res.json({ cid, replica: name, found: false });
    res.json({
      cid,
      replica: name,
      found: true,
      cartonCode: entry.cartonCode,
      cartonId: entry.cartonId,
      serial: entry.serial,
      proof: entry.proof,
      merkleRoot: doc.merkleRoot,
    });
  });

  // ---- demo replica toggles ----------------------------------------------------
  app.get("/api/demo/replicas", (req, res) => res.json(replicas.state()));
  app.post("/api/demo/replicas", (req, res) => {
    const b = req.body;
    if (!b || typeof b !== "object" || Array.isArray(b)) throw new ApiError(400, "BAD_REQUEST", "JSON object body required");
    for (const k of ["replica1Online", "replica2Online"]) {
      if (b[k] !== undefined && typeof b[k] !== "boolean") throw new ApiError(400, "BAD_REQUEST", `${k} must be a boolean`);
    }
    if (b.replica1Online !== undefined) replicas.setOnline("replica1", b.replica1Online);
    if (b.replica2Online !== undefined) replicas.setOnline("replica2", b.replica2Online);
    res.json(replicas.state());
  });

  app.use((req, res, next) => next(new ApiError(404, "NOT_FOUND", `No route ${req.method} ${req.path}`)));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ApiError) {
      return res.status(err.status).json({ error: err.code, message: err.message, ...err.details });
    }
    if (err && err.type === "entity.parse.failed") return res.status(400).json({ error: "BAD_REQUEST", message: "Malformed JSON body" });
    if (err && err.type === "entity.too.large") return res.status(413).json({ error: "PAYLOAD_TOO_LARGE", message: "Request body too large" });
    console.error("[backend] unhandled error:", err);
    res.status(500).json({ error: "INTERNAL_ERROR", message: err && err.message ? err.message : "Internal error" });
  });

  return { app, ctx };
}

module.exports = { createApp, lanAddresses };
