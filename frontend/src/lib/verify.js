// Shared verification logic (spec 4.3 steps 1-9). Network access is injected so the
// derivation functions stay pure and testable.
import { id as keccakId } from "ethers";
import { canon } from "./pure.js";

export const STATE = {
  UNAVAILABLE: "VERIFICATION UNAVAILABLE",
  NOT_VERIFIED: "IDENTIFIER NOT VERIFIED",
  DISPENSED: "ALREADY DISPENSED",
  VALID: "REGISTERED IDENTIFIER (VALID)",
  RECALLED: "RECALLED",
  INVALID: "INVALID",
  MANUFACTURER_REVOKED: "MANUFACTURER REVOKED",
  MANUFACTURER_SUSPENDED: "MANUFACTURER SUSPENDED",
  EXPIRED: "EXPIRED",
  QUARANTINED: "QUARANTINED",
  RESTRICTED: "RESTRICTED",
};

export const VALID_NOTICE = "This verifies a registered identifier, not the physical contents of the box.";
export const NOT_VERIFIED_NOTICE =
  "No matching registered identifier could be confirmed. This does not prove the box is counterfeit, and it does not prove it is genuine: do not rely on it and contact your pharmacist or the regulator.";
export const UNAVAILABLE_NOTICE =
  "Both proof replicas are unreachable, so this identifier could not be checked right now. This is not a verdict on the box: try again later.";

const STATUS = { Unregistered: 0, Active: 1, Suspended: 2, Revoked: 3 };
const BATCH = { Active: 0, Recalled: 1, Invalid: 2 };

/** Rule R7 replicated client-side (used when verifyBox is not available). */
export function computeFlagged(history, statusOf, currentHolder) {
  const out = [];
  const seen = new Set();
  history.forEach((addr, i) => {
    if (i === 0) return;
    const a = addr.toLowerCase();
    if (currentHolder && a === currentHolder.toLowerCase()) return;
    const s = statusOf(addr);
    if (s !== STATUS.Suspended && s !== STATUS.Revoked) return;
    if (seen.has(a)) return;
    seen.add(a);
    out.push(addr);
  });
  return out;
}

/**
 * Pure derivation of safety banners + primary state.
 * input: {
 *   outcome: "ok" | "unavailable" | "notverified",
 *   isDispensed, dispensedBy:{name,address}, dispensedAt,
 *   batchStatus, batchStatusReason, recalledByName, batchExpired, expiryDate,
 *   mfrStatus, mfrName, quarantined, quarantineReason,
 *   holderStatus, holderName, flagged:[{address,name,status}]
 * }
 */
export function deriveStatus(input) {
  const i = input || {};
  if (i.outcome === "unavailable" || i.outcome === "notverified") {
    const banners = i.outcome === "unavailable" ? safetyBanners(i, { includeCartonLevel: true }) : [];
    return {
      state: i.outcome === "unavailable" ? "UNAVAILABLE" : "NOT_VERIFIED",
      label: i.outcome === "unavailable" ? STATE.UNAVAILABLE : STATE.NOT_VERIFIED,
      tone: i.outcome === "unavailable" ? "amber" : "red",
      banners,
      notice: i.outcome === "unavailable" ? UNAVAILABLE_NOTICE : NOT_VERIFIED_NOTICE,
    };
  }
  const banners = safetyBanners(i, {});
  if (i.isDispensed) {
    return { state: "DISPENSED", label: STATE.DISPENSED, tone: "slate", banners, notice: null };
  }
  const blocking = banners.find((b) => b.blocking);
  if (blocking) {
    return { state: blocking.key, label: STATE[blocking.key], tone: "red", banners, notice: null };
  }
  return { state: "VALID", label: STATE.VALID, tone: "green", banners, notice: VALID_NOTICE };
}

/** Banners in priority order. All always rendered (even when dispensed); RESTRICTED only if undispensed. */
export function safetyBanners(i, { includeCartonLevel = false } = {}) {
  const out = [];
  const suffix = includeCartonLevel ? " (carton-level, on-chain)" : "";
  if (i.batchStatus === BATCH.Recalled) {
    out.push({
      key: "RECALLED", tone: "red", blocking: true, title: "BATCH RECALLED" + suffix,
      detail: `Reason: ${i.batchStatusReason || "not stated"}${i.recalledByName ? ` - recalled by ${i.recalledByName}` : ""}`,
    });
  }
  if (i.batchStatus === BATCH.Invalid) {
    out.push({
      key: "INVALID", tone: "red", blocking: true, title: "BATCH INVALID" + suffix,
      detail: `Reason: ${i.batchStatusReason || "not stated"}`,
    });
  }
  if (i.mfrStatus === STATUS.Revoked) {
    out.push({
      key: "MANUFACTURER_REVOKED", tone: "red", blocking: true, title: "MANUFACTURER REVOKED" + suffix,
      detail: `${i.mfrName || "The manufacturer"} has been permanently revoked by the regulator.`,
    });
  } else if (i.mfrStatus === STATUS.Suspended) {
    out.push({
      key: "MANUFACTURER_SUSPENDED", tone: "amber", blocking: true, title: "MANUFACTURER SUSPENDED" + suffix,
      detail: `${i.mfrName || "The manufacturer"} is temporarily suspended by the regulator.`,
    });
  }
  if (i.batchExpired) {
    out.push({
      key: "EXPIRED", tone: "orange", blocking: true, title: "BATCH EXPIRED" + suffix,
      detail: i.expiryDate ? `Expired on ${new Date(i.expiryDate * 1000).toISOString().slice(0, 10)}.` : "This batch is past its expiry date.",
    });
  }
  if (i.quarantined) {
    out.push({
      key: "QUARANTINED", tone: "purple", blocking: true, title: "CARTON QUARANTINED" + suffix,
      detail: `Reason: ${i.quarantineReason || "not stated"}`,
    });
  }
  if (!i.isDispensed && (i.holderStatus === STATUS.Suspended || i.holderStatus === STATUS.Revoked)) {
    out.push({
      key: "RESTRICTED", tone: "amber", blocking: true, title: "RESTRICTED" + suffix,
      detail: `Current holder ${i.holderName || ""} is ${i.holderStatus === STATUS.Revoked ? "revoked" : "suspended"}; transfers and dispensing are blocked.`,
    });
  }
  if (i.flagged && i.flagged.length) {
    out.push({
      key: "PAST_HOLDER_FLAGGED", tone: "red", blocking: false, title: "PAST HOLDER FLAGGED" + suffix,
      detail: "This carton passed through: " + i.flagged.map((f) => `${f.name || "Unknown"} (${f.address}) - ${f.status === STATUS.Revoked ? "revoked" : "suspended"}`).join("; "),
      flagged: i.flagged,
    });
  }
  return out;
}

// ------------------------------------------------------------------ mappers (ethers Result -> plain)
const n = (x) => Number(x);
export const mapParticipant = (p) => ({
  account: p.account, role: n(p.role), status: n(p.status), displayName: p.displayName,
  cartonSize: n(p.cartonSize), registeredAt: n(p.registeredAt), updatedAt: n(p.updatedAt),
});
export const mapProduct = (p) => ({ productId: n(p.productId), medicineName: p.medicineName, dosageForm: p.dosageForm, manufacturer: p.manufacturer });
export const mapBatch = (b) => ({
  batchId: n(b.batchId), productId: n(b.productId), batchNumber: b.batchNumber, mfgDate: n(b.mfgDate), expiryDate: n(b.expiryDate),
  declaredBoxCount: n(b.declaredBoxCount), cartonSize: n(b.cartonSize), merkleRoot: b.merkleRoot, proofCid: b.proofCid,
  manufacturer: b.manufacturer, status: n(b.status), statusReason: b.statusReason, recalledBy: b.recalledBy,
  registeredAt: n(b.registeredAt), statusUpdatedAt: n(b.statusUpdatedAt),
});
export const mapCarton = (c) => ({
  cartonId: c.cartonId, cartonCode: c.cartonCode, batchId: n(c.batchId), cartonSize: n(c.cartonSize),
  dispensedCount: n(c.dispensedCount), currentHolder: c.currentHolder, pendingProposalId: n(c.pendingProposalId),
  quarantined: c.quarantined, quarantineReason: c.quarantineReason, holderHistory: Array.from(c.holderHistory),
});
export const mapProposal = (p) => ({
  proposalId: n(p.proposalId), sender: p.sender, recipient: p.recipient, cartonIds: Array.from(p.cartonIds),
  status: n(p.status), createdAt: n(p.createdAt), resolvedAt: n(p.resolvedAt),
});
export const mapDispense = (d) => ({ isDispensed: d.isDispensed, pharmacy: d.pharmacy, dispensedAt: n(d.dispensedAt) });
export const mapVerify = (r) => ({
  cartonExists: r.cartonExists, proofValid: r.proofValid, isDispensed: r.isDispensed, batchExpired: r.batchExpired,
  dispenseRecord: mapDispense(r.dispenseRecord), carton: mapCarton(r.carton), batch: mapBatch(r.batch), product: mapProduct(r.product),
  currentHolderInfo: mapParticipant(r.currentHolderInfo), manufacturerInfo: mapParticipant(r.manufacturerInfo),
  dispensingPharmacyInfo: mapParticipant(r.dispensingPharmacyInfo),
  holderHistoryInfo: Array.from(r.holderHistoryInfo).map(mapParticipant),
  flaggedPastHolders: Array.from(r.flaggedPastHolders),
});

const dispName = (p, addr) => (p && p.displayName ? p.displayName : addr ? `${addr.slice(0, 8)}...` : "Unknown");

/** Turn an on-chain view (verifyBox-shaped) into deriveStatus input. */
export function viewToInput(view, outcome, extra = {}) {
  const flagged = (view.flaggedPastHolders || []).map((a) => {
    const info = (view.holderHistoryInfo || []).find((h) => h.account && h.account.toLowerCase() === a.toLowerCase());
    return { address: a, name: dispName(info, a), status: info ? info.status : 0 };
  });
  return {
    outcome,
    isDispensed: !!view.isDispensed,
    dispensedBy: view.isDispensed ? { name: dispName(view.dispensingPharmacyInfo, view.dispenseRecord.pharmacy), address: view.dispenseRecord.pharmacy } : null,
    dispensedAt: view.dispenseRecord ? view.dispenseRecord.dispensedAt : 0,
    batchStatus: view.batch.status, batchStatusReason: view.batch.statusReason,
    recalledByName: view.batch.recalledBy && view.batch.recalledBy !== "0x0000000000000000000000000000000000000000" ? extra.recalledByName || view.batch.recalledBy : "",
    batchExpired: view.batchExpired, expiryDate: view.batch.expiryDate,
    mfrStatus: view.manufacturerInfo.status, mfrName: dispName(view.manufacturerInfo, view.batch.manufacturer),
    quarantined: view.carton.quarantined, quarantineReason: view.carton.quarantineReason,
    holderStatus: view.currentHolderInfo.status, holderName: dispName(view.currentHolderInfo, view.carton.currentHolder),
    flagged,
  };
}

/**
 * Full verification (spec 4.3). deps = { contract, fetchProof(replica, cid, cartonId, serial), getTxHash(batchId), now? }
 * fetchProof resolves { kind: "found", proof } | { kind: "notfound" } | { kind: "unavailable" }.
 */
export async function verifyCarton(deps, cartonCodeRaw, serialRaw) {
  const { contract, fetchProof, getTxHash } = deps;
  // 1. canonicalise
  const cartonCode = canon(cartonCodeRaw);
  const serial = canon(serialRaw);
  const cartonId = keccakId(cartonCode);
  const base = { cartonCode, serial, cartonId, attempts: [], replicaUsed: null, view: null, proof: null, txHash: null, pendingProposal: null };

  // 2. carton lookup
  const carton = mapCarton(await contract.getCarton(cartonId));
  if (carton.batchId === 0) {
    return { ...base, ...deriveStatus({ outcome: "notverified" }), outcome: "notverified", reason: "unknown carton" };
  }
  // 3. batch + proof discovery
  const batch = mapBatch(await contract.getBatch(carton.batchId));
  let good = null;
  let reachable = 0;
  for (const replica of [1, 2]) {
    let r;
    try {
      r = await fetchProof(replica, batch.proofCid, cartonId, serial);
    } catch {
      r = { kind: "unavailable" };
    }
    const attempt = { replica, outcome: r.kind };
    base.attempts.push(attempt);
    if (r.kind === "unavailable") continue;
    reachable++;
    if (r.kind === "notfound") continue;
    // 6. on-chain check; if invalid fall through to the other replica
    const view = mapVerify(await contract.verifyBox(cartonId, serial, r.proof));
    if (view.proofValid) {
      good = { view, replica, proof: r.proof };
      break;
    }
    attempt.outcome = "invalid-proof";
  }

  const fill = async (view) => {
    try { base.txHash = await getTxHash(view.batch.batchId); } catch { base.txHash = null; }
    if (view.carton.pendingProposalId) {
      try { base.pendingProposal = mapProposal(await contract.getProposal(view.carton.pendingProposalId)); } catch { /* ignore */ }
    }
  };

  if (good) {
    // 7-9
    const view = good.view;
    let recalledByName = "";
    if (view.batch.status === BATCH.Recalled && view.batch.recalledBy) {
      try { recalledByName = (await contract.getParticipant(view.batch.recalledBy)).displayName || ""; } catch { /* ignore */ }
      // The regulator is an ADMIN_ROLE holder, not a registered participant, so it has no display name.
      if (!recalledByName) {
        try {
          const isAdmin = await contract.hasRole(await contract.ADMIN_ROLE(), view.batch.recalledBy);
          if (isAdmin) recalledByName = `Regulator (${view.batch.recalledBy.slice(0, 6)}…${view.batch.recalledBy.slice(-4)})`;
        } catch { /* ignore */ }
      }
    }
    await fill(view);
    const derived = deriveStatus(viewToInput(view, "ok", { recalledByName }));
    return { ...base, ...derived, outcome: "ok", view, replicaUsed: good.replica, proof: good.proof };
  }

  if (reachable === 0) {
    // 4. both unreachable: carton-level on-chain data only
    const view = await cartonLevelView(contract, carton, batch);
    await fill(view);
    const derived = deriveStatus(viewToInput(view, "unavailable"));
    return { ...base, ...derived, outcome: "unavailable", view };
  }
  // 5. reachable but not found / invalid
  return { ...base, ...deriveStatus({ outcome: "notverified" }), outcome: "notverified", reason: "no valid proof" };
}

async function cartonLevelView(contract, carton, batch) {
  const [product, mfr, holder, ...hist] = await Promise.all([
    contract.getProduct(batch.productId),
    contract.getParticipant(batch.manufacturer),
    contract.getParticipant(carton.currentHolder),
    ...carton.holderHistory.map((a) => contract.getParticipant(a)),
  ]);
  const holderHistoryInfo = hist.map(mapParticipant);
  const statusOf = (a) => (holderHistoryInfo.find((h) => h.account.toLowerCase() === a.toLowerCase()) || {}).status;
  const expired = await contract.isBatchExpired(batch.batchId);
  const zero = { account: "0x0000000000000000000000000000000000000000", role: 0, status: 0, displayName: "", cartonSize: 0, registeredAt: 0, updatedAt: 0 };
  return {
    cartonExists: true, proofValid: null, isDispensed: false, batchExpired: expired,
    dispenseRecord: { isDispensed: false, pharmacy: zero.account, dispensedAt: 0 },
    carton, batch, product: mapProduct(product),
    currentHolderInfo: mapParticipant(holder), manufacturerInfo: mapParticipant(mfr), dispensingPharmacyInfo: zero,
    holderHistoryInfo,
    flaggedPastHolders: computeFlagged(carton.holderHistory, statusOf, carton.currentHolder),
  };
}
