"use strict";
const fs = require("fs");
const path = require("path");
const { ApiError } = require("./errors");
const { sha256Hex } = require("./merkle");

const CID_RE = /^sha256-[0-9a-f]{64}$/;

function createReplicas(storageDir) {
  const names = ["replica1", "replica2"];
  const online = { replica1: true, replica2: true };
  for (const n of names) fs.mkdirSync(path.join(storageDir, n), { recursive: true });

  const fileOf = (name, cid) => path.join(storageDir, name, cid + ".json");

  function write(cid, json) {
    if (!CID_RE.test(cid)) throw new Error("bad cid");
    for (const n of names) {
      const f = fileOf(n, cid);
      const tmp = f + ".tmp";
      fs.writeFileSync(tmp, json, "utf8");
      fs.renameSync(tmp, f);
    }
  }

  function removeFiles(cid) {
    for (const n of names) fs.rmSync(fileOf(n, cid), { force: true });
  }

  /** Reads + integrity-checks a replica file. Returns { raw, doc }. Throws ApiError 404/502/503. */
  function read(name, cid) {
    if (!names.includes(name)) throw new ApiError(404, "NOT_FOUND", "Unknown replica");
    if (!online[name]) throw new ApiError(503, "REPLICA_OFFLINE", `${name} is offline (simulated)`, { replica: name });
    if (!CID_RE.test(cid)) throw new ApiError(404, "NOT_FOUND", "Proof not found", { cid, replica: name });
    const f = fileOf(name, cid);
    let buf;
    try {
      buf = fs.readFileSync(f);
    } catch (e) {
      throw new ApiError(404, "NOT_FOUND", "Proof not found", { cid, replica: name });
    }
    if ("sha256-" + sha256Hex(buf) !== cid) {
      throw new ApiError(502, "INTEGRITY_MISMATCH", `${name} file does not hash to its CID`, { cid, replica: name });
    }
    let doc;
    try {
      doc = JSON.parse(buf.toString("utf8"));
    } catch (e) {
      throw new ApiError(502, "INTEGRITY_MISMATCH", `${name} file is not valid JSON`, { cid, replica: name });
    }
    return { raw: buf, doc };
  }

  return {
    names,
    write,
    read,
    removeFiles,
    fileOf,
    state: () => ({ replica1Online: online.replica1, replica2Online: online.replica2 }),
    isOnline: (n) => !!online[n],
    setOnline(n, v) {
      online[n] = !!v;
    },
  };
}

module.exports = { createReplicas, CID_RE };
