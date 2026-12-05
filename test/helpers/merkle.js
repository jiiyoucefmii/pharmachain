const { StandardMerkleTree } = require("@openzeppelin/merkle-tree");
const { ethers } = require("ethers");

/**
 * Builds a Merkle tree exactly like the backend: leaves are [ethers.id(cartonCode), serial] with
 * types ["bytes32","string"].  entries: array of [cartonCode, serial].
 */
function buildMerkleFromEntries(entries) {
  const values = entries.map(([code, serial]) => [ethers.id(code), serial]);
  const tree = StandardMerkleTree.of(values, ["bytes32", "string"]);
  return {
    tree,
    root: tree.root,
    proofFor(cartonCode, serial) {
      return tree.getProof([ethers.id(cartonCode), serial]);
    },
  };
}

/**
 * Chunks serials sequentially into cartons (serials[0..size-1] -> cartonCodes[0], ...).
 * Returns { tree, root, proofFor(cartonCode, serial), entries }.
 */
function buildMerkle(cartonCodes, serials, cartonSize) {
  if (serials.length !== cartonCodes.length * cartonSize) {
    throw new Error("serials.length must equal cartonCodes.length * cartonSize");
  }
  const entries = [];
  cartonCodes.forEach((code, ci) => {
    for (let j = 0; j < cartonSize; j++) entries.push([code, serials[ci * cartonSize + j]]);
  });
  return { ...buildMerkleFromEntries(entries), entries };
}

module.exports = { buildMerkle, buildMerkleFromEntries };
