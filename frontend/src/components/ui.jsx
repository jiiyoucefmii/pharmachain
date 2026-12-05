import { useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { short } from "../lib/format.js";

export const cx = (...a) => a.filter(Boolean).join(" ");

const PILL = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  amber: "bg-amber-50 text-amber-700 ring-amber-600/20",
  red: "bg-red-50 text-red-700 ring-red-600/20",
  purple: "bg-purple-50 text-purple-700 ring-purple-600/20",
  orange: "bg-orange-50 text-orange-700 ring-orange-600/20",
  slate: "bg-slate-100 text-slate-600 ring-slate-500/20",
  blue: "bg-blue-50 text-blue-700 ring-blue-600/20",
  teal: "bg-teal-50 text-teal-700 ring-teal-600/20",
};
export function Pill({ tone = "slate", children, className }) {
  return (
    <span className={cx("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", PILL[tone], className)}>
      {children}
    </span>
  );
}

export function Card({ title, subtitle, actions, children, className, pad = true }) {
  return (
    <section className={cx("rounded-xl border border-slate-200 bg-white", className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={pad ? "p-4 sm:p-5" : ""}>{children}</div>
    </section>
  );
}

export function PageTitle({ title, subtitle }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
    </div>
  );
}

const BTN = {
  primary: "bg-teal-600 text-white hover:bg-teal-700 disabled:bg-slate-300",
  secondary: "bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:text-slate-400",
  danger: "bg-red-600 text-white hover:bg-red-700 disabled:bg-slate-300",
  ghost: "text-slate-600 hover:bg-slate-100 disabled:text-slate-300",
};
export function Btn({ variant = "primary", size = "md", className, ...p }) {
  return (
    <button
      type="button"
      {...p}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed",
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-2 text-sm", BTN[variant], className,
      )}
    />
  );
}

export const inputCls =
  "block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 disabled:bg-slate-50";
export const Input = (p) => <input {...p} className={cx(inputCls, p.className)} />;
export const Select = (p) => <select {...p} className={cx(inputCls, p.className)} />;
export function Field({ label, hint, children, className }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

export function CopyBtn({ value }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button" title="Copy"
      onClick={() => { navigator.clipboard && navigator.clipboard.writeText(value); setOk(true); setTimeout(() => setOk(false), 1200); }}
      className="rounded p-0.5 text-slate-400 hover:text-slate-700"
    >
      {ok ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}
export function Hash({ value, n = 6, className }) {
  if (!value) return <span className="text-slate-400">-</span>;
  return (
    <span className={cx("mono inline-flex items-center gap-1 text-xs text-slate-600", className)} title={value}>
      {short(value, n)}
      <CopyBtn value={value} />
    </span>
  );
}

const NOTICE = {
  info: "border-blue-200 bg-blue-50 text-blue-800",
  warn: "border-amber-200 bg-amber-50 text-amber-800",
  danger: "border-red-200 bg-red-50 text-red-800",
  ok: "border-emerald-200 bg-emerald-50 text-emerald-800",
};
export function Notice({ tone = "info", children, className }) {
  return <div className={cx("rounded-lg border px-3 py-2 text-sm", NOTICE[tone], className)}>{children}</div>;
}

export function Empty({ children }) {
  return <p className="py-6 text-center text-sm text-slate-400">{children}</p>;
}

export function Modal({ open, onClose, title, children, wide }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-3 sm:p-8">
      <div className={cx("w-full rounded-xl bg-white shadow-xl", wide ? "max-w-5xl" : "max-w-md")}>
        <div className="no-print flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h3 className="text-sm font-semibold">{title}</h3>
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

/** Reason prompt modal used for suspend / revoke / recall / invalidate. */
export function ReasonModal({ open, title, confirmLabel = "Confirm", danger, onClose, onConfirm, description }) {
  const [reason, setReason] = useState("");
  return (
    <Modal open={open} onClose={onClose} title={title}>
      {description && <p className="mb-3 text-sm text-slate-600">{description}</p>}
      <Field label="Reason (recorded on-chain)">
        <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. quality defect" />
      </Field>
      <div className="mt-4 flex justify-end gap-2">
        <Btn variant="secondary" onClick={onClose}>Cancel</Btn>
        <Btn variant={danger ? "danger" : "primary"} disabled={!reason.trim()} onClick={() => { const r = reason.trim(); setReason(""); onConfirm(r); }}>
          {confirmLabel}
        </Btn>
      </div>
    </Modal>
  );
}

export const Table = ({ children, className }) => (
  <div className={cx("overflow-x-auto", className)}>
    <table className="w-full min-w-max text-left text-sm">{children}</table>
  </div>
);
export const Th = ({ children, className }) => (
  <th className={cx("whitespace-nowrap border-b border-slate-100 px-3 py-2 text-xs font-medium uppercase tracking-wide text-slate-500", className)}>{children}</th>
);
export const Td = ({ children, className }) => <td className={cx("border-b border-slate-50 px-3 py-2.5 align-middle", className)}>{children}</td>;

export function RoleNotice({ role, me, wallet }) {
  const names = ["", "Manufacturer", "Distributor", "Pharmacy"];
  if (!wallet) return <Notice tone="info" className="mb-5">Connect a wallet to act as a {names[role]}. You can still browse this dashboard.</Notice>;
  if (!me || me.role !== role) {
    return (
      <Notice tone="warn" className="mb-5">
        The connected account is {me ? `registered as ${names[me.role]}` : "not a registered participant"}, not a {names[role]}. Read-only views work, but on-chain actions will be rejected by the contract.
      </Notice>
    );
  }
  if (me.status !== 1) return <Notice tone="warn" className="mb-5">Your account is {["", "", "suspended", "revoked"][me.status]}; write actions will be rejected.</Notice>;
  return null;
}
