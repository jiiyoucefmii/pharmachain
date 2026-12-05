"use strict";
const crypto = require("crypto");
const { ethers } = require("ethers");
const { StandardMerkleTree } = require("@openzeppelin/merkle-tree");

/** Canonical form (A6): trim + ASCII uppercase. */
function canon(s) {
  return String(s).trim().toUpperCase();
}

/** PREFIX = canonical batch number with every char outside [A-Z0-9] replaced by '-'. */
function batchPrefix(batchNumber) {
  return canon(batchNumber).replace(/[^A-Z0-9]/g, "-");
}

function cartonCodeFor(prefix, index1) {
  return `CTN-${prefix}-${String(index1).padStart(3, "0")}`;
}

function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

/**
 * Builds the Merkle tree + proof document (spec 3.4).
 * serials are chunked sequentially into cartons of `cartonSize`.
 */
function buildBatch({ manufacturer, productId, batchNumber, cartonSize, serials }) {
  if (serials.length === 0 || serials.length % cartonSize !== 0) throw new Error("serial count must be a positive multiple of cartonSize");
  const prefix = batchPrefix(batchNumber);
  const cartonCount = serials.length / cartonSize;
  const cartons = [];
  const entriesRaw = [];
  for (let c = 0; c < cartonCount; c++) {
    const cartonCode = cartonCodeFor(prefix, c + 1);
    const cartonId = ethers.id(cartonCode);
    const cs = serials.slice(c * cartonSize, (c + 1) * cartonSize);
    cartons.push({ cartonCode, cartonId, serials: cs });
    for (const serial of cs) entriesRaw.push({ cartonCode, cartonId, serial });
  }
  const values = entriesRaw.map((e) => [e.cartonId, e.serial]);
  const tree = StandardMerkleTree.of(values, ["bytes32", "string"]);
  const entries = entriesRaw.map((e, i) => ({ ...e, proof: tree.getProof(i) }));
  const doc = {
    version: 1,
    format: "pharmachain-proof-v1",
    leafEncoding: ["bytes32", "string"],
    merkleRoot: tree.root,
    manufacturer,
    productId,
    batchNumber,
    cartonSize,
    declaredBoxCount: serials.length,
    createdAt: new Date().toISOString(),
    cartons,
    entries,
    tree: tree.dump(),
  };
  const proofJson = JSON.stringify(doc); // serialised exactly once; these bytes are stored and hashed
  const proofCid = "sha256-" + sha256Hex(Buffer.from(proofJson, "utf8"));
  return {
    prefix,
    cartonCodes: cartons.map((c) => c.cartonCode),
    cartonIds: cartons.map((c) => c.cartonId),
    cartons,
    entries,
    merkleRoot: tree.root,
    proofJson,
    proofCid,
    cartonCount,
    declaredBoxCount: serials.length,
  };
}

module.exports = { buildBatch, batchPrefix, cartonCodeFor, canon, sha256Hex };
