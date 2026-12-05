import { useState } from "react";
import { NavLink } from "react-router-dom";
import { Menu, ShieldCheck, Wallet, X } from "lucide-react";
import { useApp } from "../lib/AppContext.jsx";
import { ROLE_NAMES, short } from "../lib/format.js";
import { Pill } from "./ui.jsx";
import { StatusPill } from "./pills.jsx";
import NotificationBell from "./NotificationBell.jsx";

const LINKS = [
  ["/verify", "Verify"], ["/admin", "Admin"], ["/manufacturer", "Manufacturer"],
  ["/distributor", "Distributor"], ["/pharmacy", "Pharmacy"], ["/security-test", "Security test"],
];

export default function Header() {
  const { account, me, connect, hasWallet, wrongChain, chainOk } = useApp();
  const [open, setOpen] = useState(false);
  const link = ({ isActive }) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium ${isActive ? "bg-teal-50 text-teal-700" : "text-slate-600 hover:bg-slate-100"}`;
  return (
    <header className="no-print sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-3 py-2.5 sm:px-6">
        <NavLink to="/verify" className="flex items-center gap-2 font-semibold text-slate-900">
          <ShieldCheck size={20} className="text-teal-600" /> PharmaChain
        </NavLink>
        <nav className="ml-4 hidden items-center gap-1 lg:flex">
          {LINKS.map(([to, label]) => <NavLink key={to} to={to} className={link}>{label}</NavLink>)}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {!chainOk && <Pill tone="red">Chain offline</Pill>}
          {wrongChain && <Pill tone="amber">Wrong network</Pill>}
          {account ? (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1 text-xs">
              <span className="mono">{short(account, 4)}</span>
              <span className="hidden font-medium text-slate-800 sm:inline">{me ? me.displayName : "Unregistered"}</span>
              {me ? <><Pill tone="teal" className="hidden sm:inline-flex">{ROLE_NAMES[me.role]}</Pill><StatusPill status={me.status} /></> : <Pill>No role</Pill>}
            </div>
          ) : (
            <button
              onClick={connect}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-700"
              title={hasWallet ? "Connect MetaMask" : "No wallet detected"}
            >
              <Wallet size={15} /> <span className="hidden sm:inline">Connect wallet</span><span className="sm:hidden">Connect</span>
            </button>
          )}
          <NotificationBell />
          <button className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen((o) => !o)} aria-label="Menu">
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>
      {open && (
        <nav className="flex flex-col gap-1 border-t border-slate-100 px-3 py-2 lg:hidden">
          {LINKS.map(([to, label]) => <NavLink key={to} to={to} className={link} onClick={() => setOpen(false)}>{label}</NavLink>)}
        </nav>
      )}
    </header>
  );
}
