import { AlertTriangle, CheckCircle2, CircleSlash, HelpCircle, ServerOff, ShieldAlert } from "lucide-react";
import { Hash, Pill, cx } from "./ui.jsx";
import { StatusPill } from "./pills.jsx";
import { PROPOSAL_STATUS_NAMES, ROLE_NAMES, fmtDate, fmtDateTime } from "../lib/format.js";

const BANNER = {
  red: "border-red-300 bg-red-50 text-red-900",
  amber: "border-amber-300 bg-amber-50 text-amber-900",
  orange: "border-orange-300 bg-orange-50 text-orange-900",
  purple: "border-purple-300 bg-purple-50 text-purple-900",
};
const HEADER = {
  green: ["border-emerald-300 bg-emerald-50 text-emerald-900", CheckCircle2],
  red: ["border-red-300 bg-red-50 text-red-900", ShieldAlert],
  amber: ["border-amber-300 bg-amber-50 text-amber-900", ServerOff],
  slate: ["border-slate-300 bg-slate-100 text-slate-800", CircleSlash],
};

export function SafetyBanners({ banners }) {
  if (!banners || !banners.length) return null;
  return (
    <div className="space-y-2">
      {banners.map((b) => (
        <div key={b.key} role="alert" className={cx("flex items-start gap-3 rounded-xl border-2 px-4 py-3", BANNER[b.tone])}>
          <AlertTriangle size={20} className="mt-0.5 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-wide">{b.title}</div>
            <div className="mt-0.5 break-words text-sm">{b.detail}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Row({ k, children }) {
  return (
    <div className="flex flex-col gap-0.5 py-1.5 sm:flex-row sm:gap-4">
      <dt className="w-36 shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500">{k}</dt>
      <dd className="min-w-0 break-words text-sm text-slate-800">{children}</dd>
    </div>
  );
}

function Timeline({ view }) {
  const steps = view.holderHistoryInfo.map((p, i) => {
    const addr = view.carton.holderHistory[i];
    const label = i === 0 ? "Factory" : ROLE_NAMES[p.role] || "Holder";
    return { label, name: p.displayName || addr, addr, status: p.status, done: true };
  });
  if (!steps.some((s) => s.label === "Pharmacy")) steps.push({ label: "Pharmacy", name: "Not yet at a pharmacy", pending: true });
  const disp = view.isDispensed;
  steps.push({
    label: "Dispensed", pending: !disp, done: disp, name: disp ? view.dispensingPharmacyInfo.displayName || view.dispenseRecord.pharmacy : "Not dispensed",
    addr: disp ? view.dispenseRecord.pharmacy : null, extra: disp ? fmtDateTime(view.dispenseRecord.dispensedAt) : null,
  });
  return (
    <ol className="relative ml-2 space-y-4 border-l-2 border-slate-200 pl-5">
      {steps.map((s, i) => {
        const bad = s.status === 2 || s.status === 3;
        return (
          <li key={i} className="relative">
            <span className={cx("absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ring-white", s.pending ? "bg-slate-300" : bad ? "bg-red-500" : s.label === "Dispensed" ? "bg-slate-700" : "bg-teal-500")} />
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{s.label}</div>
            <div className={cx("text-sm", s.pending ? "text-slate-400" : "font-medium text-slate-900")}>
              {s.name} {s.status !== undefined && s.status !== 1 && !s.pending && <StatusPill status={s.status} />}
            </div>
            {s.addr && <Hash value={s.addr} n={6} />}
            {s.extra && <div className="text-xs text-slate-500">{s.extra}</div>}
          </li>
        );
      })}
    </ol>
  );
}

export default function VerifyResultCard({ result }) {
  if (!result) return null;
  const [cls, Icon] = HEADER[result.tone] || HEADER.slate;
  const v = result.view;
  const pending = result.pendingProposal;
  return (
    <div className="space-y-4">
      <SafetyBanners banners={result.banners} />

      <div className={cx("rounded-xl border-2 px-5 py-5", cls)}>
        <div className="flex items-center gap-3">
          {result.outcome === "notverified" ? <HelpCircle size={30} /> : <Icon size={30} />}
          <div>
            <div className="text-xl font-bold tracking-tight sm:text-2xl">{result.label}</div>
            <div className="mono mt-0.5 break-all text-xs opacity-75">{result.cartonCode} / {result.serial}</div>
          </div>
        </div>
        {result.state === "DISPENSED" && v && (
          <p className="mt-3 text-sm">
            Dispensed by <b>{v.dispensingPharmacyInfo.displayName || "Unknown pharmacy"}</b> ({v.dispenseRecord.pharmacy}) on {fmtDateTime(v.dispenseRecord.dispensedAt)}.
          </p>
        )}
        {result.notice && <p className="mt-3 text-sm">{result.notice}</p>}
        {result.outcome === "ok" && result.replicaUsed && (
          <div className="mt-3">
            <Pill tone={result.replicaUsed === 1 ? "teal" : "amber"}>
              Proof served by Replica {result.replicaUsed}{result.replicaUsed === 2 ? " (failover)" : ""}
            </Pill>
          </div>
        )}
      </div>

      {result.outcome === "notverified" && (
        <p className="text-xs text-slate-500">
          Replica responses: {result.attempts.length ? result.attempts.map((a) => `Replica ${a.replica}: ${a.outcome}`).join(", ") : "none (carton not registered on-chain)"}.
        </p>
      )}
      {result.outcome === "unavailable" && (
        <p className="text-xs text-slate-500">
          Replica responses: {result.attempts.map((a) => `Replica ${a.replica}: ${a.outcome}`).join(", ")}. The banners above are carton-level on-chain facts; the box serial was not checked.
        </p>
      )}

      {v && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <h3 className="mb-2 text-sm font-semibold">Product</h3>
              <dl>
                <Row k="Medicine">{v.product.medicineName}</Row>
                <Row k="Dosage form">{v.product.dosageForm}</Row>
                <Row k="Manufacturer">{v.manufacturerInfo.displayName} <StatusPill status={v.manufacturerInfo.status} /></Row>
              </dl>
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <h3 className="mb-2 text-sm font-semibold">Batch</h3>
              <dl>
                <Row k="Batch number">{v.batch.batchNumber}</Row>
                <Row k="Manufactured">{fmtDate(v.batch.mfgDate)}</Row>
                <Row k="Expires">{fmtDate(v.batch.expiryDate)}</Row>
                <Row k="Registration tx">{result.txHash ? <Hash value={result.txHash} n={8} /> : <span className="text-slate-400">not found</span>}</Row>
                <Row k="Merkle root"><Hash value={v.batch.merkleRoot} n={8} /></Row>
              </dl>
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <h3 className="mb-2 text-sm font-semibold">Carton</h3>
              <dl>
                <Row k="Carton code"><span className="mono">{v.carton.cartonCode}</span></Row>
                <Row k="Boxes in carton"><span className="tnum">{v.carton.cartonSize}</span> ({v.carton.dispensedCount} dispensed)</Row>
                <Row k="Current holder">{v.currentHolderInfo.displayName || v.carton.currentHolder} <StatusPill status={v.currentHolderInfo.status} /></Row>
                <Row k="Pending transfer">
                  {pending ? <span>Proposal #{pending.proposalId} ({PROPOSAL_STATUS_NAMES[pending.status]}) to {pending.recipient}</span> : <span className="text-slate-400">none</span>}
                </Row>
              </dl>
            </section>
          </div>
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <h3 className="mb-4 text-sm font-semibold">Custody timeline</h3>
            <Timeline view={v} />
          </section>
        </div>
      )}

      <p className="rounded-lg bg-slate-100 px-4 py-3 text-xs leading-relaxed text-slate-600">
        This check confirms that the identifier is registered on the blockchain and shows its recorded custody. It cannot see inside the box:
        it does not verify the physical contents, packaging or storage conditions. If anything looks wrong, do not use the medicine and contact your pharmacist or the regulator.
      </p>
    </div>
  );
}
