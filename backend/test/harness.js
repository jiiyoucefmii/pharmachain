"use strict";
// Shared helpers for the live-chain tests: spawns an isolated Hardhat node on 127.0.0.1:8546.
const { spawn, execSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ethers } = require("ethers");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const PORT = 8546;
const RPC = `http://127.0.0.1:${PORT}`;
const MNEMONIC = "test test test test test test test test test test test junk";
const Role = { Manufacturer: 1, Distributor: 2, Pharmacy: 3 };

function wallet(i, provider) {
  const w = ethers.HDNodeWallet.fromPhrase(MNEMONIC, undefined, `m/44'/60'/0'/0/${i}`).connect(provider);
  return new ethers.NonceManager(w);
}

async function rpcChainId() {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
    signal: AbortSignal.timeout(1000),
  });
  return (await res.json()).result;
}

function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === "win32") execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: "ignore" });
    else {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (_) {
        child.kill("SIGKILL");
      }
    }
  } catch (_) {
    /* already gone */
  }
}

async function startHardhat() {
  const child = spawn(`npx hardhat node --port ${PORT} --hostname 127.0.0.1`, {
    cwd: REPO_ROOT,
    shell: true,
    stdio: "ignore",
    windowsHide: true,
    detached: process.platform !== "win32",
  });
  const onExit = () => killTree(child);
  process.on("exit", onExit);
  const deadline = Date.now() + 60000;
  for (;;) {
    try {
      if ((await rpcChainId()) === "0x7a69") break;
    } catch (_) {
      /* not ready */
    }
    if (Date.now() > deadline) {
      killTree(child);
      throw new Error("hardhat node did not become ready within 60 s");
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return {
    child,
    stop() {
      process.removeListener("exit", onExit);
      killTree(child);
    },
  };
}

/** Deploys PharmaRegistry and registers the demo roles + products. Returns everything the tests need. */
async function deployDemo(tmpDir) {
  const provider = new ethers.JsonRpcProvider(RPC, 31337, { staticNetwork: ethers.Network.from(31337) });
  provider.pollingInterval = 100;
  const artifact = require(path.join(REPO_ROOT, "artifacts", "contracts", "PharmaRegistry.sol", "PharmaRegistry.json"));
  const w = Array.from({ length: 6 }, (_, i) => wallet(i, provider));
  const addr = await Promise.all(w.map((x) => x.getAddress()));
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, w[0]);
  const registry = await factory.deploy();
  await registry.waitForDeployment();
  const receipt = await registry.deploymentTransaction().wait();
  const block = await provider.getBlock(receipt.blockNumber);
  const address = await registry.getAddress();
  const admin = registry.connect(w[0]);
  const reg = async (i, role, name, size) => (await admin.registerParticipant(addr[i], role, name, size)).wait();
  await reg(1, Role.Manufacturer, "Saidal Constantine", 10);
  await reg(2, Role.Distributor, "Grossiste Alpha (Alger)", 0);
  await reg(3, Role.Pharmacy, "Pharmacie El-Amel (Alger)", 0);
  await reg(5, Role.Manufacturer, "Biopharm Algiers", 20);
  await (await registry.connect(w[1]).registerProduct("Paracetamol 500mg", "Tablet")).wait(); // product 1 (Saidal)
  await (await registry.connect(w[5]).registerProduct("Amoxicillin 1g", "Capsule")).wait(); // product 2 (Biopharm)

  const contractJson = path.join(tmpDir, "contract.json");
  fs.writeFileSync(
    contractJson,
    JSON.stringify({
      address,
      chainId: 31337,
      abi: artifact.abi,
      deployBlock: receipt.blockNumber,
      deployBlockHash: block.hash,
      deployedAt: new Date().toISOString(),
    })
  );
  return { provider, registry, address, signers: w, addr, contractJson, abi: artifact.abi };
}

function mkTmp(prefix = "pharmachain-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

module.exports = { startHardhat, deployDemo, mkTmp, RPC, REPO_ROOT, killTree };
