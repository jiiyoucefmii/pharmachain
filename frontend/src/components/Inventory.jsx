import { useMemo, useState } from "react";
import { Send } from "lucide-react";
import { useApp } from "../lib/AppContext.jsx";
import { Btn, Card, Empty, Field, Hash, Input, Notice, Pill, Select, Table, Td, Th } from "./ui.jsx";
import { CartonPills } from "./pills.jsx";
import { cartonBadges, fmtDate, ROLE_NAMES, same } from "../lib/format.js";
import { isAddress } from "ethers";

const STATUS_FILTERS = ["All", "OK", "Pending", "Quarantined", "Recalled", "Invalid", "Expired", "Fully dispensed"];

/** Own-carton inventory with filters; optional multi-select + transfer panel. */
export default function Inventory({ account, allowTransfer, showRemaining, title = "Inventory" }) {
  const reg = useApp();
  const { registry, batchById, productById, participant, nameOf, send } = reg;
  const [fProduct, setFProduct] = useState("");
  const [fBatch, setFBatch] = useState("");
  const [fStatus, setFStatus] = useState("All");
  const [sel, setSel] = useState([]);
  const [recipient, setRecipient] = useState("");
  const [manual, setManual] = useState("");

  const mine = useMemo(() => registry.cartons.filter((c) => same(c.currentHolder, account)), [registry.cartons, account]);
  const rows = useMemo(() => mine.map((c) => {
    const b = batchById.get(c.batchId);
    const p = b && productById.get(b.productId);
    const m = b && participant(b.manufacturer);
    return { c, b, p, m, badges: cartonBadges(c, b, m) };
  }), [mine, batchById, productById, participant]);

  const products = [...new Map(rows.filter((r) => r.p).map((r) => [r.p.productId, r.p])).values()];
  const batches = [...new Map(rows.filter((r) => r.b && (!fProduct || r.b.productId === Number(fProduct))).map((r) => [r.b.batchId, r.b])).values()];
  const shown = rows.filter((r) =>
    (!fProduct || (r.p && r.p.productId === Number(fProduct))) &&
    (!fBatch || (r.b && r.b.batchId === Number(fBatch))) &&
    (fStatus === "All" || r.badges.some((x) => x.label.startsWith(fStatus))));

  const selRows = rows.filter((r) => sel.includes(r.c.cartonId));
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const selectable = (r) => !r.c.pendingProposalId;
  const allShownSelected = shown.filter(selectable).length > 0 && shown.filter(selectable).every((r) => sel.includes(r.c.cartonId));

  const recipients = registry.participants.filter((p) => p.status === 1 && (p.role === 2 || p.role === 3) && !same(p.account, account));
  const target = manual.trim() || recipient;
  const totalBoxes = selRows.reduce((a, r) => a + r.c.cartonSize, 0);
  const sizes = [...new Set(selRows.map((r) => r.c.cartonSize))];
  const prodNames = [...new Set(selRows.map((r) => (r.p ? r.p.medicineName : "?")))];
  const batchNames = [...new Set(selRows.map((r) => (r.b ? r.b.batchNumber : "?")))];

  const propose = async () => {
    const r = await send(`Propose transfer to ${nameOf(target)}`, (c) => c.proposeTransfer(target, selRows.map((x) => x.c.cartonId)));
    if (r) { setSel([]); setManual(""); }
  };

  return (
    <div className="space-y-5">
      <Card
        title={title} subtitle={`${mine.length} carton(s) held`}
        actions={(
          <>
            <Select className="!w-auto" value={fProduct} onChange={(e) => { setFProduct(e.target.value); setFBatch(""); }}>
              <option value="">All products</option>
              {products.map((p) => <option key={p.productId} value={p.productId}>{p.medicineName}</option>)}
            </Select>
            <Select className="!w-auto" value={fBatch} onChange={(e) => setFBatch(e.target.value)}>
              <option value="">All batches</option>
              {batches.map((b) => <option key={b.batchId} value={b.batchId}>{b.batchNumber}</option>)}
            </Select>
            <Select className="!w-auto" value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
              {STATUS_FILTERS.map((s) => <option key={s}>{s}</option>)}
            </Select>
          </>
        )}
        pad={false}
      >
        {shown.length === 0 ? <Empty>No cartons match.</Empty> : (
          <Table>
            <thead>
              <tr>
                {allowTransfer && (
                  <Th>
                    <input type="checkbox" checked={allShownSelected} aria-label="Select all"
                      onChange={() => setSel(allShownSelected ? [] : shown.filter(selectable).map((r) => r.c.cartonId))} />
                  </Th>
                )}
                <Th>Carton</Th><Th>Product</Th><Th>Batch</Th><Th>Boxes</Th>{showRemaining && <Th>Remaining</Th>}<Th>Expiry</Th><Th>Manufacturer</Th><Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ c, b, p, m }) => (
                <tr key={c.cartonId} className="hover:bg-slate-50">
                  {allowTransfer && (
                    <Td><input type="checkbox" disabled={!selectable({ c })} checked={sel.includes(c.cartonId)} onChange={() => toggle(c.cartonId)} /></Td>
                  )}
                  <Td><div className="mono text-xs font-medium">{c.cartonCode}</div><Hash value={c.cartonId} n={4} /></Td>
                  <Td>{p ? `${p.medicineName} (${p.dosageForm})` : "-"}</Td>
                  <Td className="mono text-xs">{b ? b.batchNumber : "-"}</Td>
                  <Td className="tnum">{c.cartonSize}</Td>
                  {showRemaining && <Td className="tnum font-medium">{c.cartonSize - c.dispensedCount}</Td>}
                  <Td className="whitespace-nowrap">{b ? fmtDate(b.expiryDate) : "-"}</Td>
                  <Td>{m ? m.displayName : "-"}</Td>
                  <Td><CartonPills carton={c} batch={b} mfr={m} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {allowTransfer && (
        <Card title="Propose transfer" subtitle="Reserves the selected cartons until the recipient accepts, rejects, or you cancel.">
          {selRows.length === 0 ? <Empty>Select cartons above (up to 25).</Empty> : (
            <div className="space-y-4">
              <div className="grid gap-3 text-sm sm:grid-cols-4">
                <Stat k="Cartons" v={selRows.length} />
                <Stat k="Boxes per carton" v={sizes.join(" / ")} />
                <Stat k="Total boxes" v={totalBoxes} />
                <Stat k="Products / batches" v={`${prodNames.join(", ")} / ${batchNames.join(", ")}`} small />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selRows.map((r) => <Pill key={r.c.cartonId} tone="teal" className="mono">{r.c.cartonCode} ({r.c.cartonSize})</Pill>)}
              </div>
              {selRows.length > 25 && <Notice tone="warn">A proposal can hold at most 25 cartons.</Notice>}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Recipient (Active distributors / pharmacies)">
                  <Select value={recipient} onChange={(e) => setRecipient(e.target.value)}>
                    <option value="">Choose recipient</option>
                    {recipients.map((p) => <option key={p.account} value={p.account}>{p.displayName} - {ROLE_NAMES[p.role]}</option>)}
                  </Select>
                </Field>
                <Field label="...or paste an address" hint="Overrides the dropdown when filled in">
                  <Input className="mono" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="0x..." />
                </Field>
              </div>
              <Btn disabled={!isAddress(target || "") || selRows.length > 25} onClick={propose}><Send size={15} /> Propose transfer</Btn>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function Stat({ k, v, small }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2">
      <div className="text-xs text-slate-500">{k}</div>
      <div className={`${small ? "text-xs" : "text-lg"} font-semibold tnum break-words`}>{v}</div>
    </div>
  );
}
