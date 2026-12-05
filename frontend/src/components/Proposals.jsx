import { Check, X } from "lucide-react";
import { useApp, useProposals } from "../lib/AppContext.jsx";
import { Btn, Card, Empty, Pill, Table, Td, Th } from "./ui.jsx";
import { ProposalPill } from "./pills.jsx";
import ProvenanceInspector from "./ProvenanceInspector.jsx";
import { fmtDateTime, same } from "../lib/format.js";

export function IncomingProposals({ account }) {
  const { send, nameOf } = useApp();
  const all = useProposals(account);
  const incoming = all.filter((p) => same(p.recipient, account) && p.status === 0);
  return (
    <Card title="Incoming proposals" subtitle="Inspect provenance before accepting. Acceptance is all-or-nothing.">
      {incoming.length === 0 ? <Empty>No pending proposals.</Empty> : (
        <div className="space-y-5">
          {incoming.map((p) => (
            <div key={p.proposalId} className="rounded-xl border border-slate-200 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold">Proposal #{p.proposalId} from {nameOf(p.sender)}</div>
                  <div className="text-xs text-slate-500">{fmtDateTime(p.createdAt)}</div>
                </div>
                <div className="flex gap-2">
                  <Btn onClick={() => send(`Accept proposal #${p.proposalId}`, (c) => c.acceptProposal(p.proposalId))}><Check size={15} /> Accept</Btn>
                  <Btn variant="secondary" onClick={() => send(`Reject proposal #${p.proposalId}`, (c) => c.rejectProposal(p.proposalId))}><X size={15} /> Reject</Btn>
                </div>
              </div>
              <ProvenanceInspector proposal={p} />
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function OutgoingProposals({ account }) {
  const { send, nameOf, cartonById } = useApp();
  const all = useProposals(account);
  const out = all.filter((p) => same(p.sender, account));
  return (
    <Card title="Outgoing proposals" pad={false}>
      {out.length === 0 ? <Empty>No outgoing proposals.</Empty> : (
        <Table>
          <thead><tr><Th>#</Th><Th>To</Th><Th>Cartons</Th><Th>Boxes</Th><Th>Created</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>
            {[...out].reverse().map((p) => (
              <tr key={p.proposalId}>
                <Td className="tnum">{p.proposalId}</Td>
                <Td>{nameOf(p.recipient)}</Td>
                <Td className="tnum">{p.cartonIds.length}</Td>
                <Td className="tnum">{p.cartonIds.reduce((a, id) => a + ((cartonById.get(id.toLowerCase()) || {}).cartonSize || 0), 0)}</Td>
                <Td className="whitespace-nowrap">{fmtDateTime(p.createdAt)}</Td>
                <Td><ProposalPill status={p.status} /></Td>
                <Td>{p.status === 0 && <Btn size="sm" variant="secondary" onClick={() => send(`Cancel proposal #${p.proposalId}`, (c) => c.cancelProposal(p.proposalId))}>Cancel</Btn>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

export function ProposalHistory({ account }) {
  const { nameOf } = useApp();
  const all = useProposals(account).filter((p) => same(p.recipient, account) && p.status !== 0);
  if (!all.length) return null;
  return (
    <Card title="Resolved incoming proposals" pad={false}>
      <Table>
        <thead><tr><Th>#</Th><Th>From</Th><Th>Cartons</Th><Th>Resolved</Th><Th>Status</Th></tr></thead>
        <tbody>
          {[...all].reverse().map((p) => (
            <tr key={p.proposalId}>
              <Td className="tnum">{p.proposalId}</Td><Td>{nameOf(p.sender)}</Td><Td className="tnum">{p.cartonIds.length}</Td>
              <Td className="whitespace-nowrap">{fmtDateTime(p.resolvedAt)}</Td><Td><ProposalPill status={p.status} /></Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

export { Pill };
