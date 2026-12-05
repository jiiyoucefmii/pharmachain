import { AlertTriangle, ArrowRight } from "lucide-react";
import { useApp } from "../lib/AppContext.jsx";
import { Pill } from "./ui.jsx";
import { StatusPill } from "./pills.jsx";
import { fmtDate, nowSec, same, ROLE_NAMES } from "../lib/format.js";
import { computeFlagged } from "../lib/verify.js";

/** Pre-acceptance provenance inspector for one proposal. */
export default function ProvenanceInspector({ proposal }) {
  const { cartonById, batchById, productById, participant, nameOf } = useApp();
  const sender = participant(proposal.sender);
  const rows = proposal.cartonIds.map((id) => {
    const c = cartonById.get(id.toLowerCase());
    const b = c && batchById.get(c.batchId);
    const p = b && productById.get(b.productId);
    const m = b && participant(b.manufacturer);
    const statusOf = (a) => (participant(a) || {}).status;
    const flagged = c ? computeFlagged(c.holderHistory, statusOf, proposal.sender) : [];
    const problems = [];
    if (c && b) {
      if (!same(c.currentHolder, proposal.sender)) problems.push("sender is no longer the holder");
      if (c.quarantined) problems.push(`carton quarantined${c.quarantineReason ? ` (${c.quarantineReason})` : ""}`);
      if (b.status === 1) problems.push(`batch recalled${b.statusReason ? ` (${b.statusReason})` : ""}`);
      if (b.status === 2) problems.push(`batch invalid${b.statusReason ? ` (${b.statusReason})` : ""}`);
      if (nowSec() > b.expiryDate) problems.push("batch expired");
      if (m && m.status === 2) problems.push("manufacturer suspended");
      if (m && m.status === 3) problems.push("manufacturer revoked");
    }
    return { id, c, b, p, m, flagged, problems };
  });
  const mfrs = new Set(rows.filter((r) => r.b).map((r) => r.b.manufacturer.toLowerCase()));
  const totalBoxes = rows.reduce((a, r) => a + (r.c ? r.c.cartonSize : 0), 0);
  const sizes = [...new Set(rows.filter((r) => r.c).map((r) => r.c.cartonSize))];
  const senderBad = sender && sender.status !== 1;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Pill tone={mfrs.size > 1 ? "orange" : "teal"}>{mfrs.size > 1 ? `Mixed manufacturers (${mfrs.size})` : "Single manufacturer"}</Pill>
        <span className="tnum text-slate-600">{rows.length} carton(s)</span>
        <span className="tnum text-slate-600">{sizes.join(" / ")} boxes per carton</span>
        <span className="tnum font-semibold">{totalBoxes} boxes total</span>
      </div>
      {senderBad && (
        <div className="flex gap-2 rounded-lg border-2 border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" /> Sender {nameOf(proposal.sender)} is {sender.status === 2 ? "suspended" : "revoked"}: accepting would revert.
        </div>
      )}
      {rows.map(({ id, c, b, p, m, flagged, problems }) => (
        <div key={id} className="rounded-lg border border-slate-200 p-3">
          {!c ? <div className="text-sm text-slate-500">Unknown carton {id}</div> : (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="mono text-sm font-semibold">{c.cartonCode}</span>
                <span className="text-xs text-slate-500 tnum">{c.cartonSize} boxes</span>
              </div>
              <div className="mt-1 grid gap-x-6 gap-y-0.5 text-sm text-slate-700 sm:grid-cols-2">
                <div>Product: <b>{p ? `${p.medicineName} (${p.dosageForm})` : "?"}</b></div>
                <div>Batch: <span className="mono">{b ? b.batchNumber : "?"}</span></div>
                <div>Expiry: {b ? fmtDate(b.expiryDate) : "?"}</div>
                <div>Manufacturer: {m ? <>{m.displayName} <StatusPill status={m.status} /></> : "?"}</div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1 text-xs text-slate-600">
                <span className="mr-1 font-medium text-slate-500">Custody:</span>
                {c.holderHistory.map((a, i) => {
                  const part = participant(a);
                  return (
                    <span key={i} className="inline-flex items-center gap-1">
                      {i > 0 && <ArrowRight size={12} className="text-slate-300" />}
                      <span className={part && (part.status === 2 || part.status === 3) && i > 0 ? "font-semibold text-red-700" : ""}>
                        {nameOf(a)} <span className="text-slate-400">({i === 0 ? "Factory" : ROLE_NAMES[part ? part.role : 0]})</span>
                      </span>
                      {part && part.status !== 1 && <StatusPill status={part.status} />}
                    </span>
                  );
                })}
              </div>
              {flagged.length > 0 && (
                <div className="mt-2 flex gap-2 rounded-lg border-2 border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <span>Past holder flagged: {flagged.map((a) => `${nameOf(a)} (${a}) is ${participant(a).status === 3 ? "revoked" : "suspended"}`).join("; ")}.</span>
                </div>
              )}
              {problems.length > 0 && (
                <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  Accepting would revert: {problems.join("; ")}. You can still reject.
                </div>
              )}
            </>
          )}
        </div>
      ))}
    </div>
  );
}
