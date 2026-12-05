import { useState } from "react";
import { Contract, id as keccakId } from "ethers";
import { ShieldX } from "lucide-react";
import { useApp } from "../lib/AppContext.jsx";
import { ABI, CONTRACT_ADDRESS, decodeError, getWriteContract, readProvider } from "../lib/chain.js";
import { Btn, Card, Field, Input, Notice, PageTitle, Pill, Select } from "../components/ui.jsx";
import { StatusPill } from "../components/pills.jsx";
import { ROLE_NAMES } from "../lib/format.js";

const ATTACKER = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65"; // public Hardhat test account #4

export default function SecurityTest() {
  const { account, me, registry } = useApp();
  const [mode, setMode] = useState("simulate");
  const [from, setFrom] = useState(ATTACKER);
  const [log, setLog] = useState([]);
  const sender = mode === "simulate" ? from : account;
  const firstCarton = registry.cartons[0] ? registry.cartons[0].cartonId : keccakId("CTN-FAKE-001");

  const actions = [
    { fn: "registerProduct", label: "registerProduct", args: () => ["Fake Drug", "Tablet"] },
    { fn: "recallBatch", label: 'recallBatch(1, "attack")', args: () => [1, "attack"] },
    { fn: "acceptProposal", label: "acceptProposal(1)", args: () => [1] },
    { fn: "dispenseBox", label: 'dispenseBox(first carton, "FAKE-SERIAL", [])', args: () => [firstCarton, "FAKE-SERIAL", []] },
    { fn: "registerParticipant", label: 'registerParticipant(self, Manufacturer, "Evil", 10)', args: () => [sender || ATTACKER, 1, "Evil", 10] },
    { fn: "quarantineCartons", label: "quarantineCartons([first carton])", args: () => [[firstCarton], "attack"] },
  ];

  const run = async (a) => {
    const args = a.args();
    const entry = { id: Date.now() + Math.random(), label: a.label, mode, from: sender };
    try {
      if (mode === "simulate") {
        const c = new Contract(CONTRACT_ADDRESS, ABI, readProvider);
        await c[a.fn].staticCall(...args, { from });
        entry.ok = true; entry.text = "Simulation SUCCEEDED: this address would be allowed to do this.";
      } else {
        const c = await getWriteContract();
        const tx = await c[a.fn](...args);
        entry.ok = true; entry.text = `Transaction SENT (${tx.hash}): the contract allowed it.`;
        await tx.wait();
      }
    } catch (e) {
      entry.ok = false; entry.text = decodeError(e); entry.raw = e && (e.shortMessage || e.message);
    }
    setLog((l) => [entry, ...l]);
  };

  return (
    <div className="space-y-6">
      <PageTitle title="Security test console" subtitle="Fire protected contract calls from an unauthorised account and watch the contract itself refuse them." />
      <Card title="Acting account">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="mono break-all">{account || "No wallet connected"}</span>
          {account && (me ? <><Pill tone="teal">{ROLE_NAMES[me.role]}</Pill><StatusPill status={me.status} /><span className="font-medium">{me.displayName}</span></> : <Pill tone="red">Unregistered (no role)</Pill>)}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Mode">
            <Select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="simulate">Simulate (eth_call with a from address, no wallet needed)</option>
              <option value="wallet">Send through the connected wallet</option>
            </Select>
          </Field>
          {mode === "simulate" && (
            <Field label="Simulate as address">
              <Input className="mono" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
          )}
        </div>
        {mode === "simulate" && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Btn size="sm" variant="secondary" onClick={() => setFrom(ATTACKER)}>Attacker (#4)</Btn>
            {registry.participants.map((p) => <Btn key={p.account} size="sm" variant="secondary" onClick={() => setFrom(p.account)}>{p.displayName}</Btn>)}
          </div>
        )}
        {mode === "wallet" && <Notice tone="warn" className="mt-3">Wallet mode sends a real transaction if the contract permits it. The revert is caught during gas estimation and shown verbatim.</Notice>}
      </Card>

      <Card title="Protected actions">
        <div className="grid gap-2 sm:grid-cols-2">
          {actions.map((a) => (
            <Btn key={a.fn} variant="secondary" className="!justify-start text-left" onClick={() => run(a)}><ShieldX size={15} className="shrink-0 text-red-500" /> <span className="mono text-xs">{a.label}</span></Btn>
          ))}
        </div>
      </Card>

      <Card title="Results">
        {log.length === 0 ? <p className="text-sm text-slate-400">Nothing fired yet.</p> : (
          <ul className="space-y-2">
            {log.map((l) => (
              <li key={l.id} className={`rounded-lg border px-3 py-2 text-sm ${l.ok ? "border-amber-200 bg-amber-50 text-amber-900" : "border-red-200 bg-red-50 text-red-900"}`}>
                <div className="flex flex-wrap items-center gap-2"><span className="mono text-xs font-medium">{l.label}</span><Pill tone="slate">{l.mode}</Pill><span className="mono text-xs opacity-60">{l.from}</span></div>
                <div className="mt-1 font-medium">{l.ok ? l.text : `REVERTED: ${l.text}`}</div>
                {l.raw && l.raw !== l.text && <div className="mono mt-1 break-all text-xs opacity-60">{l.raw}</div>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
