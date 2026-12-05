"use strict";
// API + live-chain interop tests (spec 3.6 cases 1-10 plus A3/A4 extras).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ethers } = require("ethers");
const { createApp } = require("../src/app");
const { openStore } = require("../src/db");
const { startHardhat, deployDemo, mkTmp, RPC } = require("./harness");
const { buildMerkle } = require("../../test/helpers/merkle");

const sha = (buf) => "sha256-" + crypto.createHash("sha256").update(buf).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const csvOf = (serials) => "serial\n" + serials.join("\n") + "\n";
let counter = 0;
const serialsFor = (tag, n) => Array.from({ length: n }, (_, i) => `${tag}-${String(++counter).padStart(5, "0")}-${i}`);

const env = {};

async function startServer(overrides = {}) {
  const dataDir = overrides.DATA_DIR || path.join(env.tmp, "data-" + crypto.randomUUID());
  const storageDir = overrides.STORAGE_DIR || path.join(env.tmp, "storage-" + crypto.randomUUID());
  const { app, ctx } = createApp({
    RPC_URL: RPC,
    DATA_DIR: dataDir,
    STORAGE_DIR: storageDir,
    CONTRACT_JSON: env.chain.contractJson,
    IPFS_API: "http://127.0.0.1:1",
    ...overrides,
  });
  await ctx.ready;
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body, raw) => {
    const res = await fetch(base + p, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? (raw ? body : JSON.stringify(body)) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch (_) {
      /* not json */
    }
    return { status: res.status, json, text, headers: res.headers };
  };
  return {
    app,
    ctx,
    server,
    base,
    dataDir,
    storageDir,
    get: (p) => call("GET", p),
    post: (p, b) => call("POST", p, b),
    postRaw: (p, b) => call("POST", p, b, true),
    async close() {
      await new Promise((r) => server.close(r));
      ctx.close();
    },
  };
}

test.before(async () => {
  env.tmp = mkTmp();
  env.hh = await startHardhat();
  env.chain = await deployDemo(env.tmp);
  env.s = await startServer();
  env.saidal = env.chain.addr[1];
  env.biopharm = env.chain.addr[5];
});

test.after(async () => {
  if (env.s) await env.s.close();
  if (env.s2) await env.s2.close();
  if (env.chain) env.chain.provider.destroy();
  if (env.hh) env.hh.stop();
});

async function registerOnChain(prep, batchNumber, { productId = 1, signerIdx = 1 } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const tx = await env.chain.registry
    .connect(env.chain.signers[signerIdx])
    .registerBatch(productId, batchNumber, now - 1000, now + 365 * 24 * 3600, prep.declaredBoxCount, prep.merkleRoot, prep.proofCid, prep.cartonCodes);
  return tx.wait();
}

const state = {}; // shared between ordered tests

test("1. prepare returns root/cid/codes; both replica files exist and hash to the CID", async () => {
  const serials = serialsFor("T1", 20);
  state.serials = serials;
  const r = await env.s.post("/api/batches/prepare", { manufacturer: env.saidal, productId: 1, batchNumber: "T-001", csv: csvOf(serials) });
  assert.equal(r.status, 200, r.text);
  const p = r.json;
  state.prep1 = p;
  assert.match(p.prepareId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(p.cartonCodes, ["CTN-T-001-001", "CTN-T-001-002"]);
  assert.deepEqual(p.cartonIds, p.cartonCodes.map((c) => ethers.id(c)));
  assert.equal(p.cartonSize, 10);
  assert.equal(p.cartonCount, 2);
  assert.equal(p.declaredBoxCount, 20);
  assert.equal(p.ipfsCid, null);
  assert.equal(p.previewBoxes.length, 10);
  assert.ok(p.expiresAt > Date.now());
  assert.match(p.proofCid, /^sha256-[0-9a-f]{64}$/);
  // independent root computation with the contract-test helper
  const m = buildMerkle(p.cartonCodes, serials, 10);
  assert.equal(p.merkleRoot, m.root);
  for (const rep of ["replica1", "replica2"]) {
    const f = path.join(env.s.storageDir, rep, p.proofCid + ".json");
    assert.ok(fs.existsSync(f), rep);
    assert.equal(sha(fs.readFileSync(f)), p.proofCid, rep);
  }
  const doc = JSON.parse(fs.readFileSync(path.join(env.s.storageDir, "replica1", p.proofCid + ".json"), "utf8"));
  assert.equal(doc.format, "pharmachain-proof-v1");
  assert.equal(doc.merkleRoot, p.merkleRoot);
  assert.equal(doc.entries.length, 20);
  assert.deepEqual(doc.leafEncoding, ["bytes32", "string"]);
  assert.ok(doc.tree && doc.tree.tree);
});

test("2. global duplicate serials and carton-code collisions -> 409 (pending state)", async () => {
  const dup = await env.s.post("/api/batches/prepare", {
    manufacturer: env.saidal,
    productId: 1,
    batchNumber: "T-002",
    csv: csvOf([state.serials[3].toLowerCase(), ...serialsFor("T2", 9)]), // lowercase -> canonicalised -> still a duplicate
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error, "DUPLICATE_SERIALS");
  assert.deepEqual(dup.json.duplicates, [state.serials[3]]);

  const coll = await env.s.post("/api/batches/prepare", { manufacturer: env.saidal, productId: 1, batchNumber: "t-001", csv: csvOf(serialsFor("T2B", 10)) });
  assert.equal(coll.status, 409);
  assert.equal(coll.json.error, "CARTON_CODE_COLLISION");
  assert.deepEqual(coll.json.collisions, ["CTN-T-001-001"]);
});

test("3. abort releases serials; confirm before the tx -> 409 NOT_ON_CHAIN", async () => {
  const early = await env.s.post("/api/batches/confirm", { prepareId: state.prep1.prepareId, txHash: "0x" + "00".repeat(32) });
  assert.equal(early.status, 409);
  assert.equal(early.json.error, "NOT_ON_CHAIN");

  const unknown = await env.s.post("/api/batches/confirm", { prepareId: "nope", txHash: "0x1" });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.error, "UNKNOWN_PREPARE");

  const ab = await env.s.post("/api/batches/abort", { prepareId: state.prep1.prepareId });
  assert.deepEqual(ab.json, { ok: true });
  const again = await env.s.post("/api/batches/prepare", { manufacturer: env.saidal, productId: 1, batchNumber: "T-001", csv: csvOf(state.serials) });
  assert.equal(again.status, 200, again.text);
  assert.notEqual(again.json.prepareId, state.prep1.prepareId);
  assert.equal(again.json.merkleRoot, state.prep1.merkleRoot);
  state.prep = again.json;
  const gone = await env.s.post("/api/batches/confirm", { prepareId: state.prep1.prepareId, txHash: "0x1" });
  assert.equal(gone.status, 409);
  assert.equal(gone.json.error, "ALREADY_FINAL");
});

test("4. register on-chain with the returned values -> confirm 200; committed serials still block duplicates", async () => {
  const receipt = await registerOnChain(state.prep, "T-001");
  const c = await env.s.post("/api/batches/confirm", { prepareId: state.prep.prepareId, txHash: receipt.hash });
  assert.equal(c.status, 200, c.text);
  assert.equal(c.json.ok, true);
  assert.equal(c.json.batchId, 1);
  state.batchId = c.json.batchId;

  const again = await env.s.post("/api/batches/confirm", { prepareId: state.prep.prepareId, txHash: receipt.hash });
  assert.equal(again.status, 409);
  assert.equal(again.json.error, "ALREADY_FINAL");
  const ab = await env.s.post("/api/batches/abort", { prepareId: state.prep.prepareId });
  assert.equal(ab.status, 409);

  const dup = await env.s.post("/api/batches/prepare", {
    manufacturer: env.saidal,
    productId: 1,
    batchNumber: "T-003",
    csv: csvOf([state.serials[0], ...serialsFor("T3", 9)]),
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error, "DUPLICATE_SERIALS");

  const list = await env.s.get("/api/batches");
  const row = list.json.batches.find((b) => b.prepare_id === state.prep.prepareId);
  assert.equal(row.status, "committed");
  assert.equal(row.tx_hash, receipt.hash);
  assert.equal(row.batch_id, 1);
  assert.equal(list.json.batches.find((b) => b.prepare_id === state.prep1.prepareId).status, "aborted");
});

test("5. INTEROP: replica proof passes verifyBox + dispenseBox on the live node; second dispense reverts", async () => {
  const { registry, signers, addr } = env.chain;
  const prep = state.prep;
  const boxesRes = await env.s.get(`/api/batches/${prep.proofCid}/boxes`);
  assert.equal(boxesRes.status, 200);
  assert.equal(boxesRes.json.boxes.length, 20);
  assert.equal(boxesRes.json.merkleRoot, prep.merkleRoot);

  // every box: proof from replica1 verifies against the on-chain root
  for (const box of boxesRes.json.boxes) {
    const pr = await env.s.get(`/api/replica1/proofs/${prep.proofCid}?cartonId=${box.cartonId}&serial=${encodeURIComponent(box.serial)}`);
    assert.equal(pr.json.found, true);
    const v = await registry.verifyBox(box.cartonId, box.serial, pr.json.proof);
    assert.equal(v.cartonExists, true);
    assert.equal(v.proofValid, true, `${box.cartonCode}/${box.serial}`);
  }

  // custody: Saidal -> Distributor -> Pharmacy for carton 001
  const carton1 = prep.cartonIds[0];
  const move = async (from, to, ids) => {
    const rc = await (await registry.connect(signers[from]).proposeTransfer(addr[to], ids)).wait();
    const ev = rc.logs
      .map((l) => {
        try {
          return registry.interface.parseLog(l);
        } catch (_) {
          return null;
        }
      })
      .find((e) => e && e.name === "ProposalCreated");
    await (await registry.connect(signers[to]).acceptProposal(ev.args.proposalId)).wait();
  };
  await move(1, 2, [carton1]);
  await move(2, 3, [carton1]);

  const box = boxesRes.json.boxes.find((b) => b.cartonId === carton1);
  const pr = await env.s.get(
    `/api/replica1/proofs/${prep.proofCid}?cartonId=${carton1.toUpperCase().replace("0X", "0x")}&serial=${encodeURIComponent(box.serial.toLowerCase())}`
  );
  assert.equal(pr.json.found, true); // cartonId case-insensitive, serial canonicalised
  assert.equal(pr.json.merkleRoot, prep.merkleRoot);
  const v = await registry.verifyBox(carton1, box.serial, pr.json.proof);
  assert.equal(v.proofValid, true);
  assert.equal(v.isDispensed, false);

  await (await registry.connect(signers[3]).dispenseBox(carton1, box.serial, pr.json.proof)).wait();
  const after = await registry.verifyBox(carton1, box.serial, pr.json.proof);
  assert.equal(after.isDispensed, true);
  assert.equal(after.proofValid, true);

  await assert.rejects(
    () => registry.connect(signers[3]).dispenseBox(carton1, box.serial, pr.json.proof),
    (e) => /PR: box already dispensed/.test([e.reason, e.shortMessage, e.message].join(" "))
  );

  // forged serial -> not in replica doc
  const forged = await env.s.get(`/api/replica1/proofs/${prep.proofCid}?cartonId=${carton1}&serial=FORGED-123`);
  assert.deepEqual(forged.json, { cid: prep.proofCid, replica: "replica1", found: false });
  // the full document is served byte-identically (hashes to the CID)
  const full = await env.s.get(`/api/replica2/proofs/${prep.proofCid}`);
  assert.equal(sha(Buffer.from(full.text, "utf8")), prep.proofCid);
  assert.equal(full.json.merkleRoot, prep.merkleRoot);
});

test("6. failover: replica1 offline -> 503, replica2 serves the same proof; both offline -> both 503", async () => {
  const prep = state.prep;
  const q = `?cartonId=${prep.cartonIds[1]}&serial=${encodeURIComponent(state.serials[10])}`;
  const base = await env.s.get(`/api/replica1/proofs/${prep.proofCid}${q}`);
  assert.equal(base.json.found, true);

  const off1 = await env.s.post("/api/demo/replicas", { replica1Online: false });
  assert.deepEqual(off1.json, { replica1Online: false, replica2Online: true });
  assert.deepEqual((await env.s.get("/api/demo/replicas")).json, { replica1Online: false, replica2Online: true });
  const r1 = await env.s.get(`/api/replica1/proofs/${prep.proofCid}${q}`);
  assert.equal(r1.status, 503);
  assert.equal(r1.json.error, "REPLICA_OFFLINE");
  const r2 = await env.s.get(`/api/replica2/proofs/${prep.proofCid}${q}`);
  assert.equal(r2.status, 200);
  assert.deepEqual(r2.json.proof, base.json.proof);
  assert.equal((await env.s.get(`/api/batches/${prep.proofCid}/boxes`)).status, 200); // served from replica2
  assert.equal((await env.s.get("/api/health")).json.replicas.replica1Online, false);

  await env.s.post("/api/demo/replicas", { replica2Online: false });
  assert.equal((await env.s.get(`/api/replica1/proofs/${prep.proofCid}${q}`)).status, 503);
  assert.equal((await env.s.get(`/api/replica2/proofs/${prep.proofCid}${q}`)).status, 503);
  assert.equal((await env.s.get(`/api/batches/${prep.proofCid}/boxes`)).status, 503);

  const bad = await env.s.post("/api/demo/replicas", { replica1Online: "yes" });
  assert.equal(bad.status, 400);
  await env.s.post("/api/demo/replicas", { replica1Online: true, replica2Online: true });
  assert.deepEqual((await env.s.get("/api/demo/replicas")).json, { replica1Online: true, replica2Online: true });
});

test("7. tampered replica1 file -> 502 INTEGRITY_MISMATCH (replica2 still intact); unknown cid -> 404", async () => {
  const prep = state.prep;
  const f = path.join(env.s.storageDir, "replica1", prep.proofCid + ".json");
  const original = fs.readFileSync(f);
  fs.writeFileSync(f, original.toString("utf8").replace(prep.merkleRoot, "0x" + "ab".repeat(32)));
  const q = `?cartonId=${prep.cartonIds[0]}&serial=${encodeURIComponent(state.serials[0])}`;
  const t = await env.s.get(`/api/replica1/proofs/${prep.proofCid}${q}`);
  assert.equal(t.status, 502);
  assert.equal(t.json.error, "INTEGRITY_MISMATCH");
  assert.equal((await env.s.get(`/api/replica1/proofs/${prep.proofCid}`)).status, 502);
  assert.equal((await env.s.get(`/api/replica2/proofs/${prep.proofCid}${q}`)).status, 200);
  assert.equal((await env.s.get(`/api/batches/${prep.proofCid}/boxes`)).status, 200); // falls through to replica2
  fs.writeFileSync(f, original);
  assert.equal((await env.s.get(`/api/replica1/proofs/${prep.proofCid}${q}`)).status, 200);

  const missing = await env.s.get("/api/replica1/proofs/sha256-" + "0".repeat(64));
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error, "NOT_FOUND");
  assert.equal((await env.s.get("/api/replica1/proofs/..%2F..%2Fpackage")).status, 404);
});

test("8. sample CSV: unique, importable serials; sanitised prefix; bounds", async () => {
  const r = await env.s.get("/api/sample-csv?count=50&prefix=SAIDAL");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/csv/);
  const lines = r.text.trim().split("\n");
  assert.equal(lines[0], "serial");
  const rows = lines.slice(1);
  assert.equal(rows.length, 50);
  assert.equal(new Set(rows).size, 50);
  for (const [i, s] of rows.entries()) assert.match(s, new RegExp(`^SAIDAL-\\d{6}-[0-9A-F]{6}-${String(i + 1).padStart(4, "0")}$`));
  // importable: 50 = 5 cartons of 10
  const p = await env.s.post("/api/batches/prepare", { manufacturer: env.saidal, productId: 1, batchNumber: "SAMPLE-1", csv: r.text });
  assert.equal(p.status, 200, p.text);
  assert.equal(p.json.cartonCount, 5);
  assert.equal((await env.s.post("/api/batches/abort", { prepareId: p.json.prepareId })).status, 200);

  const d = await env.s.get("/api/sample-csv");
  assert.equal(d.text.trim().split("\n").length, 21);
  assert.match(d.text.split("\n")[1], /^DEMO-/);
  const sanitised = await env.s.get("/api/sample-csv?count=1&prefix=" + encodeURIComponent("sa-id al!_longprefix12345"));
  assert.match(sanitised.text.split("\n")[1], /^SAIDALLONGPR-[0-9]{6}-/);
  for (const bad of ["count=0", "count=5001", "count=abc", "count=1.5"]) {
    const b = await env.s.get("/api/sample-csv?" + bad);
    assert.equal(b.status, 400, bad);
    assert.equal(b.json.error, "BAD_REQUEST");
  }
  assert.equal((await env.s.get("/api/sample-csv?count=5000")).text.trim().split("\n").length, 5001);
});

test("9. authority checks: non-owner product / non-manufacturer / bad input", async () => {
  const csv = csvOf(serialsFor("T9", 10));
  const owner = await env.s.post("/api/batches/prepare", { manufacturer: env.saidal, productId: 2, batchNumber: "T-009", csv });
  assert.equal(owner.status, 403);
  assert.equal(owner.json.error, "NOT_PRODUCT_OWNER");
  assert.equal((await env.s.post("/api/batches/prepare", { manufacturer: env.saidal, productId: 99, batchNumber: "T-009", csv })).json.error, "NOT_PRODUCT_OWNER");
  for (const i of [2, 3, 4]) {
    // distributor, pharmacy, unregistered attacker
    const r = await env.s.post("/api/batches/prepare", { manufacturer: env.chain.addr[i], productId: 1, batchNumber: "T-009", csv });
    assert.equal(r.status, 403, `acct ${i}`);
    assert.equal(r.json.error, "NOT_ACTIVE_MANUFACTURER");
  }
  // CSV rules use the ON-CHAIN carton size: Biopharm = 20
  const notDiv = await env.s.post("/api/batches/prepare", { manufacturer: env.biopharm, productId: 2, batchNumber: "BIO-1", csv: csvOf(serialsFor("B1", 30)) });
  assert.equal(notDiv.status, 400);
  assert.equal(notDiv.json.error, "CSV_INVALID");
  assert.ok(notDiv.json.details.some((e) => e.code === "NOT_DIVISIBLE"));
  const okBio = await env.s.post("/api/batches/prepare", { manufacturer: env.biopharm, productId: 2, batchNumber: "BIO-1", csv: csvOf(serialsFor("B1", 40)) });
  assert.equal(okBio.status, 200, okBio.text);
  assert.equal(okBio.json.cartonSize, 20);
  assert.equal(okBio.json.cartonCount, 2);
  await env.s.post("/api/batches/abort", { prepareId: okBio.json.prepareId });

  const badBodies = [
    {},
    { manufacturer: "0x123", productId: 1, batchNumber: "X", csv: "a" },
    { manufacturer: env.saidal, productId: "x", batchNumber: "X", csv: "a" },
    { manufacturer: env.saidal, productId: 1, batchNumber: "  ", csv: "a" },
    { manufacturer: env.saidal, productId: 1, batchNumber: "X", csv: 5 },
  ];
  for (const body of badBodies) {
    const r = await env.s.post("/api/batches/prepare", body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.json.error, "BAD_REQUEST");
  }
  const dupCsv = await env.s.post("/api/batches/prepare", {
    manufacturer: env.saidal,
    productId: 1,
    batchNumber: "T-009",
    csv: csvOf(["A1", "A1", ...serialsFor("T9D", 8)]),
  });
  assert.equal(dupCsv.status, 400);
  assert.ok(dupCsv.json.details.some((e) => e.code === "DUPLICATE_IN_CSV"));
});

test("9b. robustness: malformed JSON, unknown route, health and network-info shapes", async () => {
  const bad = await env.s.postRaw("/api/batches/prepare", "{not json");
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, "BAD_REQUEST");
  const nf = await env.s.get("/api/nope");
  assert.equal(nf.status, 404);
  assert.equal(nf.json.error, "NOT_FOUND");
  const h = (await env.s.get("/api/health")).json;
  assert.equal(h.ok, true);
  assert.equal(h.chainId, 31337);
  assert.equal(h.contractAddress, env.chain.address);
  assert.equal(h.chainReachable, true);
  assert.equal(h.rpcUrl, RPC);
  const n = (await env.s.get("/api/network-info")).json;
  assert.ok(Array.isArray(n.lanAddresses));
  assert.equal(n.frontendPort, 5173);
  for (const ip of n.lanAddresses) assert.match(ip, /^\d+\.\d+\.\d+\.\d+$/);
});

test("10. DB is persisted to disk and reloaded by a fresh createApp (duplicates still detected)", async () => {
  assert.ok(fs.existsSync(path.join(env.s.dataDir, "importer.sqlite")));
  assert.ok(!fs.existsSync(path.join(env.s.dataDir, "importer.sqlite.tmp")));
  env.s2 = await startServer({ DATA_DIR: env.s.dataDir, STORAGE_DIR: env.s.storageDir });
  const list = await env.s2.get("/api/batches");
  assert.ok(list.json.batches.some((b) => b.prepare_id === state.prep.prepareId && b.status === "committed"));
  const dup = await env.s2.post("/api/batches/prepare", {
    manufacturer: env.saidal,
    productId: 1,
    batchNumber: "T-010",
    csv: csvOf([state.serials[7], ...serialsFor("T10", 9)]),
  });
  assert.equal(dup.status, 409);
  assert.deepEqual(dup.json.duplicates, [state.serials[7]]);
  const coll = await env.s2.post("/api/batches/prepare", { manufacturer: env.saidal, productId: 1, batchNumber: "T-001", csv: csvOf(serialsFor("T10B", 10)) });
  assert.equal(coll.json.error, "CARTON_CODE_COLLISION");
  // replicas on disk are served by the new instance
  assert.equal((await env.s2.get(`/api/replica2/proofs/${state.prep.proofCid}`)).status, 200);
  await env.s2.close();
  env.s2 = null;
});

test("11. A4: expired pending prepares are purged if not on-chain, promoted to committed if on-chain", async () => {
  const s = await startServer({ PENDING_TTL_MS: 50 });
  try {
    // (a) never registered -> expired, serials released
    const sa = serialsFor("R1", 10);
    const a = await s.post("/api/batches/prepare", { manufacturer: env.saidal, productId: 1, batchNumber: "R-001", csv: csvOf(sa) });
    assert.equal(a.status, 200, a.text);
    await sleep(120);
    const res = await s.ctx.reconcile();
    assert.deepEqual(res, { promoted: 0, expired: 1, skipped: 0 });
    assert.equal((await s.get("/api/batches")).json.batches.find((b) => b.prepare_id === a.json.prepareId).status, "expired");
    const again = await s.post("/api/batches/prepare", { manufacturer: env.saidal, productId: 1, batchNumber: "R-001", csv: csvOf(sa) });
    assert.equal(again.status, 200, "serials and carton codes must be free again");

    // (b) tx lands after the TTL -> promoted instead of purged
    await registerOnChain(again.json, "R-001");
    await sleep(120);
    const res2 = await s.ctx.reconcile();
    assert.deepEqual(res2, { promoted: 1, expired: 0, skipped: 0 });
    const row = (await s.get("/api/batches")).json.batches.find((b) => b.prepare_id === again.json.prepareId);
    assert.equal(row.status, "committed");
    assert.ok(row.batch_id > 0);
    const dup = await s.post("/api/batches/prepare", {
      manufacturer: env.saidal,
      productId: 1,
      batchNumber: "R-002",
      csv: csvOf([sa[0], ...serialsFor("R2", 9)]),
    });
    assert.equal(dup.status, 409);
    // confirm after auto-promotion reports ALREADY_FINAL (client treats as success)
    const c = await s.post("/api/batches/confirm", { prepareId: again.json.prepareId, txHash: "0x1" });
    assert.equal(c.status, 409);
    assert.equal(c.json.error, "ALREADY_FINAL");
    assert.equal(c.json.batchId, row.batch_id);
  } finally {
    await s.close();
  }
});

test("12. A3: contract.json change archives the DB to importer.<ts>.bak.sqlite and starts fresh", async () => {
  const tmp = mkTmp("pharmachain-a3-");
  const cj = path.join(tmp, "contract.json");
  let n = 1;
  const write = (address, hash) => {
    fs.writeFileSync(cj, JSON.stringify({ address, chainId: 31337, abi: [], deployBlockHash: hash }));
    const t = new Date(Date.now() + n++ * 5000);
    fs.utimesSync(cj, t, t);
  };
  write("0x" + "11".repeat(20), "0x" + "aa".repeat(32));
  const s = await startServer({ DATA_DIR: path.join(tmp, "data"), STORAGE_DIR: path.join(tmp, "storage"), CONTRACT_JSON: cj });
  try {
    s.ctx.store.run("INSERT INTO registered_serials (serial, prepare_id, carton_code, status, created_at) VALUES ('X1','p','c','committed',1)");
    s.ctx.store.persist();
    assert.equal(s.ctx.store.getMeta("contractAddress"), "0x" + "11".repeat(20));
    await s.get("/api/demo/replicas"); // unchanged contract -> no archive
    assert.equal(fs.readdirSync(s.dataDir).filter((f) => f.includes(".bak.")).length, 0);

    write("0x" + "11".repeat(20), "0x" + "bb".repeat(32)); // same address, new chain (different deploy block hash)
    await s.get("/api/demo/replicas");
    const baks = fs.readdirSync(s.dataDir).filter((f) => /^importer\.\d+(-\d+)?\.bak\.sqlite$/.test(f));
    assert.equal(baks.length, 1);
    assert.equal(s.ctx.store.get("SELECT COUNT(*) AS n FROM registered_serials").n, 0);
    assert.equal(s.ctx.store.getMeta("deployBlockHash"), "0x" + "bb".repeat(32));
    // the archive still contains the old row
    fs.mkdirSync(path.join(tmp, "arch"));
    fs.copyFileSync(path.join(s.dataDir, baks[0]), path.join(tmp, "arch", "importer.sqlite"));
    const old = await openStore(path.join(tmp, "arch"));
    assert.equal(old.get("SELECT COUNT(*) AS n FROM registered_serials").n, 1);
    old.close();

    write("0x" + "22".repeat(20), "0x" + "bb".repeat(32)); // new address
    await s.get("/api/demo/replicas");
    assert.equal(fs.readdirSync(s.dataDir).filter((f) => f.includes(".bak.")).length, 2);
  } finally {
    await s.close();
  }
});
