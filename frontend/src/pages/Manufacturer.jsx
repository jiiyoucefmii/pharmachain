import { useEffect, useState } from "react";
import { QrCode, Upload, Wand2 } from "lucide-react";
import { useApp } from "../lib/AppContext.jsx";
import { getBatchTxHash } from "../lib/chain.js";
import { ApiError, abortBatch, confirmBatch, describeApiError, getSampleCsv, prepareBatch } from "../lib/api.js";
import { canon } from "../lib/pure.js";
import { dateInputToSeconds, fmtDate, same } from "../lib/format.js";
import { Btn, Card, Empty, Field, Hash, Input, Notice, PageTitle, ReasonModal, RoleNotice, Select, Table, Td, Th } from "../components/ui.jsx";
import { BatchPill } from "../components/pills.jsx";
import Inventory from "../components/Inventory.jsx";
import QrModal from "../components/QrModal.jsx";
import { OutgoingProposals } from "../components/Proposals.jsx";

function BatchTx({ batchId }) {
  const [h, setH] = useState(null);
  useEffect(() => { getBatchTxHash(batchId).then(setH).catch(() => {}); }, [batchId]);
  return <Hash value={h} n={5} />;
}

export default function Manufacturer() {
  const { account, me, hasWallet, registry, send, reportError, addToast, productById } = useApp();
  const mineProducts = registry.products.filter((p) => same(p.manufacturer, account));
  const mineBatches = registry.batches.filter((b) => same(b.manufacturer, account));
  const cartonSize = me && me.role === 1 ? me.cartonSize : 0;

  const [pName, setPName] = useState(""); const [pForm, setPForm] = useState("");
  const [productId, setProductId] = useState(""); const [batchNumber, setBatchNumber] = useState("");
  const [mfg, setMfg] = useState(""); const [exp, setExp] = useState("");
  const [csv, setCsv] = useState(""); const [count, setCount] = useState(""); const [prefix, setPrefix] = useState("SAIDAL");
  const [prep, setPrep] = useState(null); const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(null); const [reasonFor, setReasonFor] = useState(null);

  useEffect(() => { if (cartonSize && !count) setCount(String(cartonSize * 2)); }, [cartonSize]); // eslint-disable-line react-hooks/exhaustive-deps

  const regProduct = async () => {
    const r = await send("Register product", (c) => c.registerProduct(pName.trim(), pForm.trim()));
    if (r) { setPName(""); setPForm(""); }
  };
  const sample = async () => {
    try { setCsv(await getSampleCsv(Number(count), prefix.trim())); setPrep(null); } catch (e) { reportError(describeApiError(e), "Sample CSV"); }
  };
  const onFile = (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = "";
    if (f) f.text().then((t) => { setCsv(t); setPrep(null); });
  };
  const bn = canon(batchNumber);
  const formOk = productId && bn && mfg && exp && csv.trim() && dateInputToSeconds(exp) > dateInputToSeconds(mfg);

  const doPrepare = async () => {
    setBusy(true); setPrep(null);
    try {
      setPrep(await prepareBatch({ manufacturer: account, productId: Number(productId), batchNumber: bn, csv }));
    } catch (e) { reportError(describeApiError(e), "Prepare batch"); } finally { setBusy(false); }
  };
  const doRegister = async () => {
    const p = prep; setBusy(true);
    const receipt = await send("Register batch", (c) =>
      c.registerBatch(Number(productId), bn, dateInputToSeconds(mfg), dateInputToSeconds(exp), p.declaredBoxCount, p.merkleRoot, p.proofCid, p.cartonCodes));
    if (!receipt) {
      try { await abortBatch({ prepareId: p.prepareId }); addToast({ kind: "success", text: "Serial reservation released." }); } catch (e) { reportError(describeApiError(e), "Abort"); }
    } else {
      try {
        await confirmBatch({ prepareId: p.prepareId, txHash: receipt.hash });
        addToast({ kind: "success", text: "Batch confirmed with the backend." });
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && (e.body.error === "ALREADY_FINAL" || e.body.code === "ALREADY_FINAL")) {
          addToast({ kind: "success", text: "Batch already committed by the backend." });
        } else reportError(describeApiError(e), "Confirm batch");
      }
      setPrep(null); setCsv(""); setBatchNumber("");
    }
    setBusy(false);
  };

  const doReason = async (reason) => {
    const { type, b } = reasonFor; setReasonFor(null);
    await send(`${type === "recall" ? "Recall" : "Invalidate"} batch ${b.batchNumber}`, (c) => (type === "recall" ? c.recallBatch(b.batchId, reason) : c.invalidateBatch(b.batchId, reason)));
  };

  return (
    <div className="space-y-6">
      <PageTitle title="Manufacturer dashboard" subtitle="Products, batch registration, inventory and custody transfers." />
      <RoleNotice role={1} me={me} wallet={hasWallet && !!account} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Register product">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Medicine name"><Input value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Paracetamol 500mg" /></Field>
            <Field label="Dosage form"><Input value={pForm} onChange={(e) => setPForm(e.target.value)} placeholder="Tablet" /></Field>
          </div>
          <Btn className="mt-4" disabled={!pName.trim() || !pForm.trim()} onClick={regProduct}>Register product</Btn>
        </Card>
        <Card title="My products" pad={false}>
          {mineProducts.length === 0 ? <Empty>No products yet.</Empty> : (
            <Table><thead><tr><Th>ID</Th><Th>Medicine</Th><Th>Form</Th></tr></thead>
              <tbody>{mineProducts.map((p) => <tr key={p.productId}><Td className="tnum">{p.productId}</Td><Td>{p.medicineName}</Td><Td>{p.dosageForm}</Td></tr>)}</tbody></Table>
          )}
        </Card>
      </div>

      <Card title="Register batch" subtitle={cartonSize ? `Your fixed carton size is ${cartonSize} boxes. Serial count must be a multiple of it (max 50 cartons).` : "Connect a registered manufacturer wallet."}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Product">
            <Select value={productId} onChange={(e) => setProductId(e.target.value)}>
              <option value="">Choose product</option>
              {mineProducts.map((p) => <option key={p.productId} value={p.productId}>{p.medicineName} ({p.dosageForm})</option>)}
            </Select>
          </Field>
          <Field label="Batch number"><Input value={batchNumber} onChange={(e) => { setBatchNumber(e.target.value); setPrep(null); }} placeholder="B2026-001" /></Field>
          <Field label="Manufacture date"><Input type="date" value={mfg} onChange={(e) => setMfg(e.target.value)} /></Field>
          <Field label="Expiry date"><Input type="date" value={exp} onChange={(e) => setExp(e.target.value)} /></Field>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-600">Serial CSV</div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
              <Upload size={15} /> Upload CSV <input type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={onFile} />
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Count"><Input className="!w-24" type="number" min="1" value={count} onChange={(e) => setCount(e.target.value)} /></Field>
            <Field label="Prefix"><Input className="!w-28" value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} /></Field>
            <Btn variant="secondary" onClick={sample}><Wand2 size={15} /> Generate sample CSV</Btn>
          </div>
        </div>
        <textarea
          value={csv} onChange={(e) => { setCsv(e.target.value); setPrep(null); }} rows={5} placeholder="serial&#10;SAIDAL-260101-AB12CD-0001"
          className="mono mt-3 block w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
        />
        <div className="mt-1 text-xs text-slate-400">{csv.split(/\r?\n/).filter((l) => l.trim()).length} non-empty line(s)</div>
        <Btn className="mt-4" disabled={!formOk || busy || !account} onClick={doPrepare}>Prepare Merkle tree</Btn>

        {prep && (
          <div className="mt-5 space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-4">
            <div className="text-sm font-semibold">Preview</div>
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <div>Merkle root <Hash value={prep.merkleRoot} n={10} /></div>
              <div>Proof CID <Hash value={prep.proofCid} n={14} /></div>
              <div>Boxes per carton: <b className="tnum">{prep.cartonSize}</b></div>
              <div>Cartons: <b className="tnum">{prep.cartonCount}</b> - total boxes <b className="tnum">{prep.declaredBoxCount}</b></div>
              <div className="sm:col-span-2 text-xs text-slate-500">Reservation expires {new Date(prep.expiresAt).toLocaleTimeString()}</div>
            </div>
            <div className="max-h-28 overflow-y-auto rounded-lg bg-white p-2 text-xs">
              <span className="font-medium text-slate-500">Carton codes: </span><span className="mono">{prep.cartonCodes.join(", ")}</span>
            </div>
            {prep.previewBoxes && prep.previewBoxes.length > 0 && (
              <div className="rounded-lg bg-white p-2 text-xs"><span className="font-medium text-slate-500">First boxes: </span>
                {prep.previewBoxes.map((b) => <div key={b.serial} className="mono">{b.cartonCode} / {b.serial}</div>)}
              </div>
            )}
            <div className="flex gap-2">
              <Btn disabled={busy} onClick={doRegister}>Register on-chain (MetaMask)</Btn>
              <Btn variant="secondary" disabled={busy} onClick={async () => { try { await abortBatch({ prepareId: prep.prepareId }); } catch (e) { reportError(describeApiError(e), "Abort"); } setPrep(null); }}>Discard</Btn>
            </div>
          </div>
        )}
      </Card>

      {account && <Inventory account={account} allowTransfer title="Inventory (all my cartons)" />}
      {account && <OutgoingProposals account={account} />}

      <Card title="My batches" pad={false}>
        {mineBatches.length === 0 ? <Empty>No batches registered.</Empty> : (
          <Table>
            <thead><tr><Th>#</Th><Th>Batch</Th><Th>Product</Th><Th>Boxes</Th><Th>Expiry</Th><Th>Status</Th><Th>Reg. tx</Th><Th /></tr></thead>
            <tbody>
              {mineBatches.map((b) => (
                <tr key={b.batchId}>
                  <Td className="tnum">{b.batchId}</Td><Td className="mono text-xs">{b.batchNumber}</Td>
                  <Td>{(productById.get(b.productId) || {}).medicineName}</Td><Td className="tnum">{b.declaredBoxCount}</Td>
                  <Td className="whitespace-nowrap">{fmtDate(b.expiryDate)}</Td>
                  <Td><BatchPill status={b.status} />{b.statusReason && <div className="text-xs text-slate-500">{b.statusReason}</div>}</Td>
                  <Td><BatchTx batchId={b.batchId} /></Td>
                  <Td>
                    <div className="flex gap-1.5">
                      <Btn size="sm" variant="secondary" onClick={() => setQr(b)}><QrCode size={13} /> Box QR</Btn>
                      {b.status === 0 && <Btn size="sm" variant="secondary" onClick={() => setReasonFor({ type: "recall", b })}>Recall</Btn>}
                      {b.status === 0 && <Btn size="sm" variant="danger" onClick={() => setReasonFor({ type: "invalidate", b })}>Invalidate</Btn>}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <QrModal batch={qr} onClose={() => setQr(null)} />
      <ReasonModal
        open={!!reasonFor} onClose={() => setReasonFor(null)} onConfirm={doReason} danger
        title={reasonFor ? `${reasonFor.type === "recall" ? "Recall" : "Invalidate"} batch ${reasonFor.b.batchNumber}` : ""}
        confirmLabel={reasonFor && reasonFor.type === "recall" ? "Recall" : "Invalidate"}
        description="Both outcomes are permanent for this batch."
      />
    </div>
  );
}
