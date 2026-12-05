import { useMemo, useState } from "react";
import { Bell } from "lucide-react";
import { useApp } from "../lib/AppContext.jsx";
import { same } from "../lib/format.js";

export default function NotificationBell() {
  const { notifs, readSeq, markRead, account, nameOf, cartonById, batchById } = useApp();
  const [open, setOpen] = useState(false);

  const relevant = useMemo(() => notifs.filter((n) => {
    const a = n.args;
    switch (n.name) {
      case "ProposalCreated": case "ProposalAccepted": case "ProposalRejected": case "ProposalCancelled":
        return account && (same(a.sender, account) || same(a.recipient, account));
      case "BoxDispensed": {
        if (!account) return false;
        if (same(a.pharmacy, account)) return true;
        const c = cartonById.get(String(a.cartonId).toLowerCase());
        const b = c && batchById.get(c.batchId);
        return !!b && same(b.manufacturer, account);
      }
      default: return true; // recalls / status changes are shown to everyone
    }
  }), [notifs, account, cartonById, batchById]);

  const text = (n) => {
    const a = n.args;
    const st = ["Active", "Recalled", "Invalid"];
    const ps = ["", "Active", "Suspended", "Revoked"];
    switch (n.name) {
      case "ProposalCreated": return `Proposal #${a.proposalId}: ${nameOf(a.sender)} proposes ${a.cartonIds.length} carton(s) to ${nameOf(a.recipient)}`;
      case "ProposalAccepted": return `Proposal #${a.proposalId} accepted by ${nameOf(a.recipient)}`;
      case "ProposalRejected": return `Proposal #${a.proposalId} rejected by ${nameOf(a.recipient)}`;
      case "ProposalCancelled": return `Proposal #${a.proposalId} cancelled (${a.reason})`;
      case "BatchStatusChanged": return `Batch #${a.batchId} ${st[a.oldStatus]} to ${st[a.newStatus]}: ${a.reason}`;
      case "BoxDispensed": return `Box ${a.serialNumber} dispensed by ${nameOf(a.pharmacy)}`;
      case "ParticipantStatusChanged": return `${nameOf(a.account)}: ${ps[a.oldStatus]} to ${ps[a.newStatus]} (${a.reason})`;
      default: return n.name;
    }
  };
  const unread = relevant.filter((n) => n.seq > readSeq).length;
  const urgent = (n) => (n.name === "BatchStatusChanged" && n.args.newStatus !== 0) || n.name === "ParticipantStatusChanged";

  return (
    <div className="relative">
      <button
        onClick={() => { setOpen((o) => !o); if (!open) markRead(); }}
        className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label="Notifications"
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">{unread}</span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-1.5rem))] rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-100 px-4 py-2.5 text-sm font-semibold">Notifications</div>
          <ul className="max-h-80 divide-y divide-slate-50 overflow-y-auto">
            {relevant.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-400">Nothing yet</li>}
            {[...relevant].reverse().map((n) => (
              <li key={n.seq} className="px-4 py-2.5 text-sm">
                <div className={urgent(n) ? "font-medium text-red-700" : "text-slate-800"}>{text(n)}</div>
                <div className="mt-0.5 text-xs text-slate-400">{n.name} - block {n.blockNumber}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
