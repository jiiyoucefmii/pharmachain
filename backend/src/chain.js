"use strict";
const fs = require("fs");
const { ethers } = require("ethers");
const { ApiError } = require("./errors");

/** Chain access. contract.json is re-read whenever its mtime changes. */
function createChain(config) {
  let mtime = -2;
  let info = null; // parsed contract.json
  let provider = null;
  let providerKey = null;
  let contract = null;

  function load() {
    let st;
    try {
      st = fs.statSync(config.CONTRACT_JSON);
    } catch (e) {
      const had = info !== null;
      mtime = -1;
      info = null;
      contract = null;
      return had;
    }
    if (st.mtimeMs === mtime) return false;
    mtime = st.mtimeMs;
    try {
      const parsed = JSON.parse(fs.readFileSync(config.CONTRACT_JSON, "utf8"));
      if (!parsed || !parsed.address || !Array.isArray(parsed.abi)) throw new Error("incomplete contract.json");
      info = parsed;
    } catch (e) {
      // partially written file: keep previous info, retry on next mtime change
      mtime = -2;
      return false;
    }
    contract = null;
    return true;
  }

  function getProvider() {
    const chainId = (info && info.chainId) || 31337;
    const key = `${config.RPC_URL}|${chainId}`;
    if (!provider || providerKey !== key) {
      if (provider) provider.destroy();
      const req = new ethers.FetchRequest(config.RPC_URL);
      req.timeout = 5000;
      const network = ethers.Network.from(chainId);
      provider = new ethers.JsonRpcProvider(req, network, { staticNetwork: network, batchMaxCount: 1 });
      providerKey = key;
      contract = null;
    }
    return provider;
  }

  function getContract() {
    load();
    if (!info) throw new ApiError(503, "CHAIN_UNREACHABLE", "Contract is not deployed (backend/config/contract.json missing)");
    const p = getProvider();
    if (!contract) contract = new ethers.Contract(info.address, info.abi, p);
    return contract;
  }

  async function call(fn) {
    const c = getContract();
    try {
      return await fn(c);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(503, "CHAIN_UNREACHABLE", `Cannot reach the chain at ${config.RPC_URL}: ${e.shortMessage || e.message}`);
    }
  }

  const plainParticipant = (p) => ({
    account: p.account,
    role: Number(p.role),
    status: Number(p.status),
    displayName: p.displayName,
    cartonSize: Number(p.cartonSize),
  });

  return {
    /** Returns true when contract.json changed since last call. */
    refresh: load,
    info: () => info,
    chainId: () => (info && info.chainId) || null,
    contractAddress: () => (info ? info.address : null),
    async ping() {
      try {
        load();
        const p = getProvider();
        await Promise.race([
          p.getBlockNumber(),
          new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 1500)),
        ]);
        return true;
      } catch (e) {
        return false;
      }
    },
    getParticipant: (a) => call(async (c) => plainParticipant(await c.getParticipant(a))),
    getProduct: (id) =>
      call(async (c) => {
        const p = await c.getProduct(id);
        return { productId: Number(p.productId), medicineName: p.medicineName, dosageForm: p.dosageForm, manufacturer: p.manufacturer };
      }),
    getCarton: (id) =>
      call(async (c) => {
        const x = await c.getCarton(id);
        return { cartonId: x.cartonId, cartonCode: x.cartonCode, batchId: Number(x.batchId), cartonSize: Number(x.cartonSize) };
      }),
    getBatch: (id) =>
      call(async (c) => {
        const b = await c.getBatch(id);
        return { batchId: Number(b.batchId), merkleRoot: b.merkleRoot, proofCid: b.proofCid, manufacturer: b.manufacturer, batchNumber: b.batchNumber };
      }),
    destroy() {
      if (provider) provider.destroy();
      provider = null;
    },
  };
}

module.exports = { createChain };
