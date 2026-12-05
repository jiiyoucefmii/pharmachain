// Prepares + registers one sample batch via the running backend, then performs sample custody moves.
// Usage: node scripts/seed-demo-batch.js   (env: RPC_URL, BACKEND_URL)
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:8545";
const BACKEND_URL = (process.env.BACKEND_URL || "http://127.0.0.1:4000").replace(/\/$/, "");
const MNEMONIC = "test test test test test test test test test test test junk";

function wallet(i, provider) {
  return ethers.HDNodeWallet.fromPhrase(MNEMONIC, undefined, "m/44'/60'/0'/0/" + i).connect(provider);
}

async function api(method, p, body) {
  const res = await fetch(BACKEND_URL + p, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status}: ${typeof data === "string" ? data : JSON.stringify(data)}`);
  return data;
}

async function createdProposalId(contract, receipt) {
  for (const log of receipt.logs) {
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed && parsed.name === "ProposalCreated") return parsed.args.proposalId;
    } catch { /* not ours */ }
  }
  throw new Error("ProposalCreated event not found");
}

async function main() {
  const cfgPath = path.join(__dirname, "..", "backend", "config", "contract.json");
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  // cacheTimeout -1: ethers v6 otherwise caches eth_getTransactionCount for 250 ms,
  // which hands back-to-back txs from one wallet the same nonce on an automining node.
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { cacheTimeout: -1 });
  const saidal = wallet(1, provider);
  const distributor = wallet(2, provider);
  const pharmacy = wallet(3, provider);
  const registry = new ethers.Contract(cfg.address, cfg.abi, provider);

  // 1. sample CSV (30 serials -> 3 cartons of 10)
  const csv = await (await fetch(`${BACKEND_URL}/api/sample-csv?count=30&prefix=SAIDAL`)).text();

  // 2. prepare
  const now = new Date();
  const yymmdd = String(now.getFullYear()).slice(2) + String(now.getMonth() + 1).padStart(2, "0") + String(now.getDate()).padStart(2, "0");
  const batchNumber = `PCM-${yymmdd}-${Math.floor(1000 + Math.random() * 9000)}`;
  const prep = await api("POST", "/api/batches/prepare", {
    manufacturer: saidal.address,
    productId: 1,
    batchNumber,
    csv,
  });
  console.log(`Prepared batch ${batchNumber}: ${prep.cartonCodes.length} cartons, ${prep.declaredBoxCount} boxes, root ${prep.merkleRoot}`);

  // 3. register on-chain
  const nowSec = Math.floor(Date.now() / 1000);
  const mfgDate = nowSec - 30 * 24 * 3600;
  const expiryDate = nowSec + 2 * 365 * 24 * 3600;
  const tx = await registry.connect(saidal).registerBatch(
    1, batchNumber, mfgDate, expiryDate, prep.declaredBoxCount, prep.merkleRoot, prep.proofCid, prep.cartonCodes
  );
  const receipt = await tx.wait();
  console.log("registerBatch tx:", receipt.hash);

  // 4. confirm
  const conf = await api("POST", "/api/batches/confirm", { prepareId: prep.prepareId, txHash: receipt.hash });
  console.log("Confirmed, batchId =", conf.batchId);

  // 5. custody moves
  const [c1, c2] = prep.cartonIds;
  let r = await (await registry.connect(saidal).proposeTransfer(distributor.address, [c1, c2])).wait();
  // carton 001 and 002 go to the distributor in one proposal
  let pid = await createdProposalId(registry, r);
  await (await registry.connect(distributor).acceptProposal(pid)).wait();
  console.log(`Cartons 001+002: Saidal -> Grossiste Alpha (proposal ${pid})`);

  r = await (await registry.connect(distributor).proposeTransfer(pharmacy.address, [c1])).wait();
  pid = await createdProposalId(registry, r);
  await (await registry.connect(pharmacy).acceptProposal(pid)).wait();
  console.log(`Carton 001: Grossiste Alpha -> Pharmacie El-Amel (proposal ${pid})`);
  console.log("Carton 003 stays at the factory.");

  // 6. QR URLs
  let ip = "localhost";
  let port = 5173;
  try {
    const info = await api("GET", "/api/network-info");
    if (info.lanAddresses && info.lanAddresses.length) ip = info.lanAddresses[0];
    if (info.frontendPort) port = info.frontendPort;
  } catch (e) {
    console.warn("network-info unavailable, using localhost:", e.message);
  }
  let boxes = prep.previewBoxes || [];
  try {
    const all = await api("GET", `/api/batches/${prep.proofCid}/boxes`);
    boxes = all.boxes;
  } catch (e) {
    console.warn("boxes endpoint unavailable, falling back to previewBoxes:", e.message);
  }
  console.log("\n=== Ready-to-scan QR URLs ===");
  const labels = {
    0: "carton 001 (at Pharmacie El-Amel - dispensable)",
    1: "carton 002 (at Grossiste Alpha)",
    2: "carton 003 (at factory)",
  };
  prep.cartonCodes.slice(0, 3).forEach((code, i) => {
    const box = boxes.find((b) => b.cartonCode === code);
    if (!box) return console.log(`${code}: serial not found`);
    const url = `http://${ip}:${port}/verify?carton=${encodeURIComponent(code)}&serial=${encodeURIComponent(box.serial)}`;
    console.log(`${labels[i]}\n  ${url}`);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
