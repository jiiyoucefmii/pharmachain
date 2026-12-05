import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getAddress } from "ethers";
import {
  CONTRACT_ADDRESS, DEPLOY_BLOCK, decodeError, ensureChain, getWriteContract, hasWallet, parseLog, parseReceipt, readContract, readProvider,
} from "./chain.js";
import { mapBatch, mapCarton, mapParticipant, mapProduct } from "./verify.js";
import { same, short } from "./format.js";
import { CHAIN_ID } from "../config/network.js";

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

const NOTIFY_EVENTS = new Set([
  "ProposalCreated", "ProposalAccepted", "ProposalRejected", "ProposalCancelled", "BatchStatusChanged", "BoxDispensed", "ParticipantStatusChanged",
]);
let toastSeq = 1;

export function AppProvider({ children }) {
  const [account, setAccount] = useState(null);
  const [walletChain, setWalletChain] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [block, setBlock] = useState(0);
  const [chainOk, setChainOk] = useState(true);
  const [tick, setTick] = useState(0);
  const [registry, setRegistry] = useState({ participants: [], products: [], batches: [], cartons: [], loaded: false });
  const [notifs, setNotifs] = useState([]);
  const [readSeq, setReadSeq] = useState(0);

  // ---------------------------------------------------------------- toasts
  const addToast = useCallback((t) => {
    const id = t.id || toastSeq++;
    setToasts((l) => [...l.filter((x) => x.id !== id), { ...t, id }]);
    if (t.kind === "success") setTimeout(() => setToasts((l) => l.filter((x) => x.id !== id)), 9000);
    return id;
  }, []);
  const dismissToast = useCallback((id) => setToasts((l) => l.filter((x) => x.id !== id)), []);
  const reportError = useCallback((e, label) => {
    const text = typeof e === "string" ? e : decodeError(e);
    addToast({ kind: "error", text: label ? `${label}: ${text}` : text });
  }, [addToast]);

  // ---------------------------------------------------------------- wallet
  useEffect(() => {
    if (!hasWallet()) return undefined;
    const eth = window.ethereum;
    const setAcc = (a) => setAccount(a && a[0] ? getAddress(a[0]) : null);
    eth.request({ method: "eth_accounts" }).then(setAcc).catch(() => {});
    eth.request({ method: "eth_chainId" }).then((c) => setWalletChain(parseInt(c, 16))).catch(() => {});
    const onChain = (c) => setWalletChain(parseInt(c, 16));
    eth.on && eth.on("accountsChanged", setAcc);
    eth.on && eth.on("chainChanged", onChain);
    return () => {
      eth.removeListener && eth.removeListener("accountsChanged", setAcc);
      eth.removeListener && eth.removeListener("chainChanged", onChain);
    };
  }, []);

  const connect = useCallback(async () => {
    try {
      if (!hasWallet()) throw new Error("No wallet detected. Install MetaMask to connect.");
      const a = await window.ethereum.request({ method: "eth_requestAccounts" });
      setAccount(a[0] ? getAddress(a[0]) : null);
      await ensureChain();
      const c = await window.ethereum.request({ method: "eth_chainId" });
      setWalletChain(parseInt(c, 16));
    } catch (e) {
      reportError(e, "Wallet");
    }
  }, [reportError]);

  // ---------------------------------------------------------------- block polling
  useEffect(() => {
    let stop = false;
    const poll = async () => {
      try {
        const b = await readProvider.getBlockNumber();
        if (!stop) { setBlock((x) => (x === b ? x : b)); setChainOk(true); }
      } catch {
        if (!stop) setChainOk(false);
      }
    };
    poll();
    const t = setInterval(poll, 3000);
    return () => { stop = true; clearInterval(t); };
  }, []);

  // ---------------------------------------------------------------- registry
  const loadingRef = useRef(false);
  const dirtyRef = useRef(false);
  useEffect(() => {
    if (loadingRef.current) { dirtyRef.current = true; return; }
    loadingRef.current = true;
    (async () => {
      try {
        const [ps, prods, bs, ids] = await Promise.all([
          readContract.getAllParticipants(), readContract.getAllProducts(), readContract.getAllBatches(), readContract.getAllCartonIds(),
        ]);
        const cs = await Promise.all(Array.from(ids).map((id) => readContract.getCarton(id)));
        setRegistry({
          participants: Array.from(ps).map(mapParticipant), products: Array.from(prods).map(mapProduct),
          batches: Array.from(bs).map(mapBatch), cartons: cs.map(mapCarton), loaded: true,
        });
      } catch { /* chain down: keep previous */ }
      loadingRef.current = false;
      if (dirtyRef.current) { dirtyRef.current = false; setTick((t) => t + 1); }
    })();
  }, [block, tick]);

  const maps = useMemo(() => {
    const byAddr = new Map(registry.participants.map((p) => [p.account.toLowerCase(), p]));
    return {
      byAddr,
      participant: (a) => (a ? byAddr.get(a.toLowerCase()) : undefined),
      nameOf: (a) => (a ? (byAddr.get(a.toLowerCase()) || {}).displayName || short(a) : "-"),
      batchById: new Map(registry.batches.map((b) => [b.batchId, b])),
      productById: new Map(registry.products.map((p) => [p.productId, p])),
      cartonById: new Map(registry.cartons.map((c) => [c.cartonId.toLowerCase(), c])),
    };
  }, [registry]);

  const me = account ? maps.participant(account) || null : null;

  // ---------------------------------------------------------------- notifications (event polling)
  const lastScanned = useRef(null);
  const seqRef = useRef(0);
  useEffect(() => {
    if (!block) return;
    (async () => {
      try {
        const first = lastScanned.current === null;
        const from = first ? Math.max(DEPLOY_BLOCK, block - 300) : lastScanned.current + 1;
        if (from > block) return;
        const logs = await readProvider.getLogs({ address: CONTRACT_ADDRESS, fromBlock: from, toBlock: block });
        lastScanned.current = block;
        const items = logs.map((l) => parseLog(l, readContract.interface)).filter((p) => p && NOTIFY_EVENTS.has(p.name))
          .map((p) => ({ ...p, seq: ++seqRef.current }));
        if (first) setReadSeq(seqRef.current);
        if (items.length) setNotifs((l) => [...l, ...items].slice(-200));
      } catch { /* ignore */ }
    })();
  }, [block]);

  // ---------------------------------------------------------------- tx runner
  const send = useCallback(async (label, fn) => {
    const id = toastSeq++;
    try {
      const c = await getWriteContract();
      const tx = await fn(c);
      addToast({ id, kind: "pending", text: `${label}: pending...`, hash: tx.hash });
      const receipt = await tx.wait();
      if (receipt.status === 0) throw new Error("Transaction reverted");
      addToast({ id, kind: "success", text: `${label}: mined in block ${receipt.blockNumber}`, hash: tx.hash });
      setTick((t) => t + 1);
      return receipt;
    } catch (e) {
      addToast({ id, kind: "error", text: `${label}: ${decodeError(e)}` });
      return null;
    }
  }, [addToast]);

  const value = {
    account, walletChain, wrongChain: walletChain !== null && walletChain !== CHAIN_ID, connect, hasWallet: hasWallet(),
    block, chainOk, registry, ...maps, me, refresh: () => setTick((t) => t + 1), send, parseReceipt,
    toasts, addToast, dismissToast, reportError,
    notifs, readSeq, markRead: () => setReadSeq(seqRef.current),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Proposals of one account (all statuses), refreshed on every new block. */
export function useProposals(account) {
  const { block } = useApp();
  const [list, setList] = useState([]);
  useEffect(() => {
    let stop = false;
    if (!account) { setList([]); return undefined; }
    readContract.getProposalsByParticipant(account).then((r) => {
      if (stop) return;
      setList(Array.from(r).map((p) => ({
        proposalId: Number(p.proposalId), sender: p.sender, recipient: p.recipient, cartonIds: Array.from(p.cartonIds),
        status: Number(p.status), createdAt: Number(p.createdAt), resolvedAt: Number(p.resolvedAt),
      })));
    }).catch(() => {});
    return () => { stop = true; };
  }, [account, block]);
  return list;
}

export { same };
