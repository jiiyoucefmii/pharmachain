export const ZERO = "0x0000000000000000000000000000000000000000";
export const ROLE_NAMES = ["None", "Manufacturer", "Distributor", "Pharmacy"];
export const STATUS_NAMES = ["Unregistered", "Active", "Suspended", "Revoked"];
export const BATCH_STATUS_NAMES = ["Active", "Recalled", "Invalid"];
export const PROPOSAL_STATUS_NAMES = ["Proposed", "Accepted", "Rejected", "Cancelled"];
export const ROLE = { None: 0, Manufacturer: 1, Distributor: 2, Pharmacy: 3 };

export const short = (a, n = 6) => (a ? `${a.slice(0, n + 2)}...${a.slice(-4)}` : "");
export const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const fmtDate = (s) =>
  s ? new Date(s * 1000).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : "-";
export const fmtDateTime = (s) => (s ? new Date(s * 1000).toLocaleString() : "-");
export const dateInputToSeconds = (v) => Math.floor(Date.parse(`${v}T00:00:00Z`) / 1000);
export const nowSec = () => Math.floor(Date.now() / 1000);

/** Derived badges for a carton (list of {label, tone}). */
export function cartonBadges(carton, batch, mfr, now = nowSec()) {
  const out = [];
  if (carton.quarantined) out.push({ label: "Quarantined", tone: "purple" });
  if (batch) {
    if (batch.status === 1) out.push({ label: "Recalled", tone: "red" });
    if (batch.status === 2) out.push({ label: "Invalid", tone: "red" });
    if (now > batch.expiryDate) out.push({ label: "Expired", tone: "orange" });
  }
  if (mfr && mfr.status === 3) out.push({ label: "Mfr revoked", tone: "red" });
  else if (mfr && mfr.status === 2) out.push({ label: "Mfr suspended", tone: "amber" });
  if (carton.pendingProposalId) out.push({ label: `Pending #${carton.pendingProposalId}`, tone: "blue" });
  if (carton.dispensedCount >= carton.cartonSize) out.push({ label: "Fully dispensed", tone: "slate" });
  if (!out.length) out.push({ label: "OK", tone: "green" });
  return out;
}

export const statusTone = (s) => ["slate", "green", "amber", "red"][s] || "slate";
export const batchTone = (s) => ["green", "red", "red"][s] || "slate";
