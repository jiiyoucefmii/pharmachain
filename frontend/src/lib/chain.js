import { BrowserProvider, Contract, JsonRpcProvider, Network } from "ethers";
import contractJson from "../config/contract.json";
import { RPC_URL, CHAIN_ID } from "../config/network.js";
import { ZERO } from "./format.js";

export const CONTRACT_ADDRESS = contractJson.address;
export const ABI = contractJson.abi;
export const DEPLOY_BLOCK = contractJson.deployBlock ?? 0;

export const readProvider = new JsonRpcProvider(RPC_URL, Network.from(CHAIN_ID), { staticNetwork: Network.from(CHAIN_ID) });
export const readContract = new Contract(CONTRACT_ADDRESS, ABI, readProvider);

export const hasWallet = () => typeof window !== "undefined" && !!window.ethereum;

/** Switch MetaMask to the local chain, adding it when unknown. */
export async function ensureChain() {
  const hex = "0x" + CHAIN_ID.toString(16);
  const cur = await window.ethereum.request({ method: "eth_chainId" });
  if (String(cur).toLowerCase() === hex) return;
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    if (e && (e.code === 4902 || e.code === -32603 || /Unrecognized chain|not been added/i.test(e.message || ""))) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: hex,
          chainName: "PharmaChain Local (Hardhat)",
          nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
          rpcUrls: [RPC_URL, "http://127.0.0.1:8545"],
        }],
      });
    } else {
      throw e;
    }
  }
}

export async function getWriteContract() {
  if (!hasWallet()) throw new Error("No wallet detected. Install MetaMask to send transactions.");
  await ensureChain();
  const signer = await new BrowserProvider(window.ethereum).getSigner();
  return new Contract(CONTRACT_ADDRESS, ABI, signer);
}

/** Decode a revert / wallet error to a short human string, preferring the "PR: ..." reason. */
export function decodeError(err, iface = readContract.interface) {
  if (!err) return "Unknown error";
  if (err.code === "ACTION_REJECTED" || err.code === 4001 || /user rejected|User denied/i.test(err.message || "")) {
    return "Request rejected in the wallet.";
  }
  const candidates = [
    err.reason, err.shortMessage, err.revert && err.revert.args && err.revert.args[0],
    err.info && err.info.error && err.info.error.message, err.error && err.error.message,
    err.data && err.data.message, err.message,
  ].filter((x) => typeof x === "string");
  for (const c of candidates) {
    const m = c.match(/PR: [^"'\n\\]*/);
    if (m) return m[0].trim();
  }
  const data = err.data && typeof err.data === "string" ? err.data
    : err.info && err.info.error && err.info.error.data && (err.info.error.data.data || err.info.error.data);
  if (typeof data === "string" && data.startsWith("0x")) {
    try {
      const parsed = iface.parseError(data);
      if (parsed) return `${parsed.name}(${parsed.args.map(String).join(", ")})`;
    } catch { /* ignore */ }
  }
  return (candidates[0] || "Transaction failed").slice(0, 300);
}

const txHashCache = new Map();
export async function getBatchTxHash(batchId) {
  if (txHashCache.has(batchId)) return txHashCache.get(batchId);
  const ev = await readContract.queryFilter(readContract.filters.BatchRegistered(batchId), DEPLOY_BLOCK ?? 0);
  const h = ev.length ? ev[0].transactionHash : null;
  if (h) txHashCache.set(batchId, h);
  return h;
}

const plain = (v) => {
  if (typeof v === "bigint") return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString();
  if (Array.isArray(v) || (v && typeof v === "object" && typeof v.length === "number" && typeof v !== "string")) return Array.from(v).map(plain);
  return v;
};

export function parseLog(log, iface = readContract.interface) {
  try {
    const p = iface.parseLog({ topics: log.topics, data: log.data });
    if (!p) return null;
    const args = {};
    p.fragment.inputs.forEach((inp, i) => { args[inp.name] = plain(p.args[i]); });
    return { name: p.name, args, blockNumber: log.blockNumber, logIndex: log.index ?? log.logIndex, txHash: log.transactionHash };
  } catch {
    return null;
  }
}

export const parseReceipt = (receipt) => receipt.logs.map((l) => parseLog(l)).filter(Boolean);

export const isZero = (a) => !a || a === ZERO;
