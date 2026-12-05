"use strict";
const path = require("path");

const BACKEND_DIR = path.resolve(__dirname, "..");

function resolveFromBackend(p, fallback) {
  const v = p && String(p).length ? String(p) : fallback;
  return path.isAbsolute(v) ? v : path.resolve(BACKEND_DIR, v);
}

function intOr(v, d) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : d;
}

/** Builds the effective config: explicit overrides > environment > defaults. Paths resolve against backend/, not cwd. */
function loadConfig(overrides = {}) {
  const env = process.env;
  const pick = (key, def) => (overrides[key] !== undefined ? overrides[key] : env[key] !== undefined ? env[key] : def);
  return {
    BACKEND_DIR,
    PORT: Number(pick("PORT", 4000)),
    HOST: String(pick("HOST", "0.0.0.0")),
    RPC_URL: String(pick("RPC_URL", "http://127.0.0.1:8545")),
    DATA_DIR: resolveFromBackend(pick("DATA_DIR"), "data"),
    STORAGE_DIR: resolveFromBackend(pick("STORAGE_DIR"), "storage"),
    CONTRACT_JSON: resolveFromBackend(pick("CONTRACT_JSON"), path.join("config", "contract.json")),
    IPFS_API: String(pick("IPFS_API", "http://127.0.0.1:5001")),
    PENDING_TTL_MS: intOr(pick("PENDING_TTL_MS", 900000), 900000),
    FRONTEND_PORT: intOr(pick("FRONTEND_PORT", 5173), 5173),
    RECONCILE_INTERVAL_MS: intOr(pick("RECONCILE_INTERVAL_MS", 60000), 60000),
  };
}

module.exports = { loadConfig, BACKEND_DIR };
