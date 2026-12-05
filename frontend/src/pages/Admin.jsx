import { useCallback, useEffect, useMemo, useState } from "react";
import { id as keccakId, isAddress } from "ethers";
import { useApp } from "../lib/AppContext.jsx";
import { readContract } from "../lib/chain.js";
import { getReplicas, setReplicas, describeApiError } from "../lib/api.js";
import { Btn, Card, Empty, Field, Hash, Input, Notice, PageTitle, Pill, ReasonModal, Select, Table, Td, Th } from "../components/ui.jsx";
import { BatchPill, StatusPill } from "../components/pills.jsx";
import { ROLE_NAMES, same } from "../lib/format.js";

export default function Admin() {
  const app = useApp();
  const { account, registry, send, nameOf, parseReceipt, hasWallet, batchById, productById, reportError } = app;
  const [isAdmin, setIsAdmin] = useState(null);
  useEffect(() => {
    if (!account) { setIsAdmin(null); return; }
    readContract.hasRole(keccakId("ADMIN_ROLE"), account).then(setIsAdmin).catch(() => setIsAdmin(null));
  }, [account]);

  // register form
  const [addr, setAddr] = useState(""); const [role, setRole] = useState("1"); const [name, setName] = useState(""); const [size, setSize] = useState("10");
  const register = async () => {
    const r = await send("Register participant", (c) => c.registerParticipant(addr.trim(), Number(role), name.trim(), role === "1" ? BigInt(size || 0) : 0n));
    if (r) { setAddr(""); setName(""); }
  };

  // status actions
  const [act, setAct] = useState(null); // {type,p}
  const [cancelled, setCancelled] = useState(null);
  const doStatus = async (reason) => {
    const { type, p } = act; setAct(null);
    const fn = type === "suspend" ? "suspendParticipant" : "revokeParticipant";
    const r = await send(`${type === "suspend" ? "Suspend" : "Revoke"} ${p.displayName}`, (c) => c[fn](p.account, reason));
    if (r) {
      const ids = parseReceipt(r).filter((e) => e.name === "ProposalCancelled").map((e) => e.args.proposalId);
      setCancelled({ who: p.displayName, ids });
    }
  };
  const reinstate = async (p) => {
    const r = await send(`Reinstate ${p.displayName}`, (c) => c.reinstateParticipant(p.account));
    if (r) setCancelled(null);
  };

  // recall
  const activeBatches = registry.batches.filter((b) => b.status === 0);
  const [recallId, setRecallId] = useState(""); const [recallReason, setRecallReason] = useState("");
  const recall = async () => {
    const r = await send(`Emergency recall of batch #${recallId}`, (c) => c.recallBatch(Number(recallId), recallReason.trim()));
    if (r) { setRecallId(""); setRecallReason(""); }
  };

  // quarantine
  const [qSel, setQSel] = useState([]); const [qReason, setQReason] = useState(""); const [qFilter, setQFilter] = useState("");
  const [uSel, setUSel] = useState([]);
  const cartonRows = useMemo(() => registry.cartons.filter((c) => !qFilter || c.cartonCode.toLowerCase().includes(qFilter.toLowerCase())), [registry.cartons, qFilter]);
  const quarantined = registry.cartons.filter((c) => c.quarantined);
  const tog = (set) => (id) => set((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  // replicas
  const [rep, setRep] = useState(null); const [repErr, setRepErr] = useState("");
  const loadRep = useCallback(() => getReplicas().then((r) => { setRep(r); setRepErr(""); }).catch((e) => setRepErr(describeApiError(e))), []);
  useEffect(() => { loadRep(); }, [loadRep]);
  const toggleRep = async (k) => {
    try { setRep(await setReplicas({ [k]: !rep[k] })); } catch (e) { reportError(describeApiError(e), "Replica toggle"); }
  };

  return (
    <div className="space-y-6">
      <PageTitle title="Regulator dashboard" subtitle="Participants, emergency recall, carton quarantine and replica outage simulation." />
      {!hasWallet || !account ? <Notice tone="info">Connect the regulator wallet (Hardhat account #0) to act. Tables below are read-only without it.</Notice>
        : isAdmin === false && <Notice tone="warn">The connected account does not hold the admin role; admin actions will be rejected by the contract.</Notice>}

      <Card title="Register participant" subtitle="Roles are permanent. Carton size is fixed per manufacturer.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Account address" className="lg:col-span-2"><Input className="mono" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="0x..." /></Field>
          <Field label="Role">
            <Select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="1">Manufacturer</option><option value="2">Distributor</option><option value="3">Pharmacy</option>
            </Select>
          </Field>
          <Field label="Display name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Saidal Constantine" /></Field>
          {role === "1" && <Field label="Boxes per carton"><Input type="number" min="1" value={size} onChange={(e) => setSize(e.target.value)} /></Field>}
        </div>
        <Btn className="mt-4" disabled={!isAddress(addr.trim()) || !name.trim() || (role === "1" && !(Number(size) > 0))} onClick={register}>Register</Btn>
      </Card>

      {cancelled && (
        <Notice tone={cancelled.ids.length ? "warn" : "info"}>
          {cancelled.who}: {cancelled.ids.length ? `auto-cancelled proposal(s) ${cancelled.ids.map((i) => `#${i}`).join(", ")}; their cartons were unlocked.` : "no open proposals had to be cancelled."}
        </Notice>
      )}

      <Card title="Participants" pad={false}>
        {registry.participants.length === 0 ? <Empty>No participants registered.</Empty> : (
          <Table>
            <thead><tr><Th>Name</Th><Th>Role</Th><Th>Status</Th><Th>Carton size</Th><Th>Address</Th><Th /></tr></thead>
            <tbody>
              {registry.participants.map((p) => (
                <tr key={p.account}>
                  <Td className="font-medium">{p.displayName}</Td>
                  <Td>{ROLE_NAMES[p.role]}</Td>
                  <Td><StatusPill status={p.status} /></Td>
                  <Td className="tnum">{p.cartonSize || "-"}</Td>
                  <Td><Hash value={p.account} n={6} /></Td>
                  <Td>
                    <div className="flex gap-1.5">
                      {p.status === 1 && <Btn size="sm" variant="secondary" onClick={() => setAct({ type: "suspend", p })}>Suspend</Btn>}
                      {p.status === 2 && <Btn size="sm" variant="secondary" onClick={() => reinstate(p)}>Reinstate</Btn>}
                      {(p.status === 1 || p.status === 2) && <Btn size="sm" variant="danger" onClick={() => setAct({ type: "revoke", p })}>Revoke</Btn>}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card title="Emergency batch recall" subtitle="Regulator authority: works on any Active batch.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Batch">
            <Select value={recallId} onChange={(e) => setRecallId(e.target.value)}>
              <option value="">Choose an Active batch</option>
              {activeBatches.map((b) => <option key={b.batchId} value={b.batchId}>#{b.batchId} {b.batchNumber} - {(productById.get(b.productId) || {}).medicineName} ({nameOf(b.manufacturer)})</option>)}
            </Select>
          </Field>
          <Field label="Reason" className="sm:col-span-2"><Input value={recallReason} onChange={(e) => setRecallReason(e.target.value)} placeholder="Contamination reported" /></Field>
        </div>
        <Btn variant="danger" className="mt-4" disabled={!recallId || !recallReason.trim()} onClick={recall}>Recall batch</Btn>
        {registry.batches.some((b) => b.status !== 0) && (
          <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-500">
            {registry.batches.filter((b) => b.status !== 0).map((b) => <span key={b.batchId} className="flex items-center gap-1">#{b.batchId} {b.batchNumber} <BatchPill status={b.status} /></span>)}
          </div>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Quarantine cartons" subtitle="Hard-blocks transfers and dispensing (max 50).">
          <Input placeholder="Filter by carton code" value={qFilter} onChange={(e) => setQFilter(e.target.value)} className="mb-3" />
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-100 p-2">
            {cartonRows.length === 0 && <Empty>No cartons.</Empty>}
            {cartonRows.map((c) => (
              <label key={c.cartonId} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-slate-50">
                <input type="checkbox" checked={qSel.includes(c.cartonId)} onChange={() => tog(setQSel)(c.cartonId)} />
                <span className="mono text-xs">{c.cartonCode}</span>
                <span className="text-xs text-slate-400">{nameOf(c.currentHolder)}</span>
                {c.quarantined && <Pill tone="purple">Quarantined</Pill>}
              </label>
            ))}
          </div>
          <Input className="mt-3" placeholder="Reason" value={qReason} onChange={(e) => setQReason(e.target.value)} />
          <Btn className="mt-3" disabled={!qSel.length || qSel.length > 50 || !qReason.trim()} onClick={async () => {
            const r = await send(`Quarantine ${qSel.length} carton(s)`, (c) => c.quarantineCartons(qSel, qReason.trim())); if (r) { setQSel([]); setQReason(""); }
          }}>Quarantine {qSel.length || ""}</Btn>
        </Card>
        <Card title="Lift quarantine" subtitle={`${quarantined.length} quarantined carton(s)`}>
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-100 p-2">
            {quarantined.length === 0 && <Empty>Nothing is quarantined.</Empty>}
            {quarantined.map((c) => (
              <label key={c.cartonId} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-slate-50">
                <input type="checkbox" checked={uSel.includes(c.cartonId)} onChange={() => tog(setUSel)(c.cartonId)} />
                <span className="mono text-xs">{c.cartonCode}</span>
                <span className="text-xs text-slate-500">{c.quarantineReason}</span>
              </label>
            ))}
          </div>
          <Btn className="mt-3" variant="secondary" disabled={!uSel.length || uSel.length > 50} onClick={async () => {
            const r = await send(`Unquarantine ${uSel.length} carton(s)`, (c) => c.unquarantineCartons(uSel)); if (r) setUSel([]);
          }}>Unquarantine {uSel.length || ""}</Btn>
        </Card>
      </div>

      <Card title="Replica outage simulator" subtitle="Take a proof replica offline to demonstrate failover or honest 'verification unavailable'.">
        {repErr && <Notice tone="warn">{repErr}</Notice>}
        {rep && (
          <div className="grid gap-3 sm:grid-cols-2">
            {[["replica1Online", "Replica 1"], ["replica2Online", "Replica 2"]].map(([k, label]) => (
              <div key={k} className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
                <div>
                  <div className="text-sm font-medium">{label}</div>
                  <Pill tone={rep[k] ? "green" : "red"}>{rep[k] ? "Online" : "Offline (simulated)"}</Pill>
                </div>
                <Btn size="sm" variant={rep[k] ? "danger" : "primary"} onClick={() => toggleRep(k)}>{rep[k] ? "Take offline" : "Bring online"}</Btn>
              </div>
            ))}
          </div>
        )}
      </Card>

      <ReasonModal
        open={!!act} onClose={() => setAct(null)} onConfirm={doStatus} danger={act && act.type === "revoke"}
        title={act ? `${act.type === "suspend" ? "Suspend" : "Revoke"} ${act.p.displayName}` : ""}
        confirmLabel={act && act.type === "suspend" ? "Suspend" : "Revoke permanently"}
        description={act && "All of this participant's open proposals will be auto-cancelled and their cartons unlocked."}
      />
    </div>
  );
}
