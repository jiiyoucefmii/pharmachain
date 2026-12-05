"use strict";
const fs = require("fs");
const path = require("path");
const initSqlJs = require("sql.js");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS prepares (
  prepare_id TEXT PRIMARY KEY, manufacturer TEXT NOT NULL, product_id INTEGER NOT NULL,
  batch_number TEXT NOT NULL, merkle_root TEXT NOT NULL, proof_cid TEXT NOT NULL, ipfs_cid TEXT,
  carton_size INTEGER NOT NULL, box_count INTEGER NOT NULL, carton_count INTEGER NOT NULL,
  first_carton_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','committed','aborted','expired')),
  created_at INTEGER NOT NULL, confirmed_at INTEGER, tx_hash TEXT, batch_id INTEGER);
CREATE TABLE IF NOT EXISTS registered_serials (
  serial TEXT PRIMARY KEY, prepare_id TEXT NOT NULL, carton_code TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','committed')), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS carton_codes (
  carton_code TEXT PRIMARY KEY, carton_id TEXT NOT NULL UNIQUE, prepare_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','committed')));
`;

let sqlPromise = null;
function getSql() {
  if (!sqlPromise) sqlPromise = initSqlJs();
  return sqlPromise;
}

class Store {
  constructor(SQL, dataDir) {
    this.SQL = SQL;
    this.dataDir = dataDir;
    this.file = path.join(dataDir, "importer.sqlite");
    fs.mkdirSync(dataDir, { recursive: true });
    this.db = this._load();
  }

  _load() {
    let db;
    if (fs.existsSync(this.file)) {
      db = new this.SQL.Database(fs.readFileSync(this.file));
    } else {
      db = new this.SQL.Database();
    }
    db.run(SCHEMA);
    return db;
  }

  /** Atomic persistence: write importer.sqlite.tmp then rename over the real file. */
  persist() {
    const data = Buffer.from(this.db.export());
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, this.file);
  }

  run(sql, params = []) {
    this.db.run(sql, params);
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }

  get(sql, params = []) {
    return this.all(sql, params)[0] || null;
  }

  /** Synchronous BEGIN..COMMIT; rolls back and rethrows on error. */
  transaction(fn) {
    this.db.run("BEGIN");
    try {
      const out = fn();
      this.db.run("COMMIT");
      return out;
    } catch (e) {
      try {
        this.db.run("ROLLBACK");
      } catch (_) {
        /* ignore */
      }
      throw e;
    }
  }

  getMeta(key) {
    const r = this.get("SELECT value FROM meta WHERE key = ?", [key]);
    return r ? r.value : null;
  }

  setMeta(key, value) {
    this.run("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [key, value]);
  }

  /**
   * A3: compare stored contractAddress + deployBlockHash with the current contract.json.
   * On difference the old DB file is renamed to importer.<timestamp>.bak.sqlite and a fresh DB is created.
   * @returns {boolean} true when the DB was archived
   */
  checkContract(info) {
    if (!info || !info.address) return false;
    const addr = String(info.address).toLowerCase();
    const hash = String(info.deployBlockHash || "").toLowerCase();
    const storedAddr = this.getMeta("contractAddress");
    const storedHash = this.getMeta("deployBlockHash");
    if (storedAddr === null && storedHash === null) {
      this.setMeta("contractAddress", addr);
      this.setMeta("deployBlockHash", hash);
      this.persist();
      return false;
    }
    if (storedAddr === addr && storedHash === hash) return false;
    // contract changed (chain reset / redeploy): archive and start fresh
    this.persist();
    let bak = path.join(this.dataDir, `importer.${Date.now()}.bak.sqlite`);
    let n = 0;
    while (fs.existsSync(bak)) bak = path.join(this.dataDir, `importer.${Date.now()}-${++n}.bak.sqlite`);
    fs.renameSync(this.file, bak);
    this.db.close();
    this.db = this._load();
    this.setMeta("contractAddress", addr);
    this.setMeta("deployBlockHash", hash);
    this.persist();
    return true;
  }

  close() {
    try {
      this.db.close();
    } catch (_) {
      /* ignore */
    }
  }
}

async function openStore(dataDir) {
  const SQL = await getSql();
  return new Store(SQL, dataDir);
}

module.exports = { openStore, Store, SCHEMA };
