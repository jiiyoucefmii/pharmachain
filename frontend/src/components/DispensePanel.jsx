import { useEffect, useMemo, useState } from "react";
import { Loader2, PackageCheck } from "lucide-react";
import { useApp } from "../lib/AppContext.jsx";
import { readContract } from "../lib/chain.js";
import { listBatchBoxes, describeApiError } from "../lib/api.js";
import { canon, computeBoxKey, parseQrUrl } from "../lib/pure.js";
import { runVerify } from "../lib/verifyApp.js";
import { Btn, Card, Field, Input, Notice, Select } from "./ui.jsx";
import Scanner from "./Scanner.jsx";
import VerifyResultCard from "./VerifyResultCard.jsx";
import { same } from "../lib/format.js";

export default function DispensePanel({ account }) {
  const { registry, batchById, send, reportError } = useApp();
  const mine = useMemo(
    () => registry.cartons.filter((c) => same(c.currentHolder, account) && c.dispensedCount < c.cartonSize),
    [registry.cartons, account],
  );
  const [cartonId, setCartonId] = useState("");
  const [serials, setSerials] = useState([]);
  const [loading, setLoading] = useState(false);
  const [serial, setSerial] = useState("");
  const [paste, setPaste] = useState("");
  const [cartonCode, setCartonCode] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const carton = mine.find((c) => c.cartonId === cartonId);

  useEffect(() => {
    setSerials([]); setSerial("");
    if (!carton) return;
    const b = batchById.get(carton.batchId);
    if (!b) return;
    setCartonCode(carton.cartonCode);
    let stop = false;
    setLoading(true);
    listBatchBoxes(b.proofCid).then(async (r) => {
      const boxes = (r.boxes || []).filter((x) => x.cartonCode === carton.cartonCode);
      const recs = await Promise.all(boxes.map((x) => readContract.getDispenseRecord(computeBoxKey(carton.cartonId, x.serial))));
      if (!stop) setSerials(boxes.filter((_, i) => !recs[i].isDispensed).map((x) => x.serial));
    }).catch((e) => reportError(describeApiError(e), "Box list"))
      .finally(() => !stop && setLoading(false));
    return () => { stop = true; };
  }, [cartonId, carton && carton.dispensedCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const verify = async (c, s) => {
    setBusy(true); setResult(null);
    try { setResult(await runVerify(c, s)); } catch (e) { reportError(e, "Verify"); } finally { setBusy(false); }
  };
  const fromText = (text) => {
    const p = parseQrUrl(text);
    if (!p) { reportError("Not a PharmaChain QR link.", "Scan"); return; }
    setCartonCode(p.carton); setSerial(p.serial);
    const m = mine.find((c) => c.cartonCode === p.carton);
    if (m) setCartonId(m.cartonId);
    verify(p.carton, p.serial);
  };

  const canDispense = result && result.outcome === "ok" && !result.view.isDispensed;
  const dispense = async () => {
    const r = await send(`Dispense ${result.serial}`, (c) => c.dispenseBox(result.cartonId, result.serial, result.proof));
    if (r) verify(result.cartonCode, result.serial);
  };

  return (
    <Card title="Dispense a box" subtitle="Pick a box or scan its QR. The proof is fetched from Replica 1, failing over to Replica 2, and checked on-chain.">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Carton">
          <Select value={cartonId} onChange={(e) => { setCartonId(e.target.value); setResult(null); }}>
            <option value="">Choose a carton you hold</option>
            {mine.map((c) => <option key={c.cartonId} value={c.cartonId}>{c.cartonCode} ({c.cartonSize - c.dispensedCount} left)</option>)}
          </Select>
        </Field>
        <Field label="Serial (undispensed)">
          <Select value={serial} onChange={(e) => { setSerial(e.target.value); setResult(null); }} disabled={!carton || loading}>
            <option value="">{loading ? "Loading..." : "Choose a serial"}</option>
            {serials.map((s) => <option key={s}>{s}</option>)}
          </Select>
        </Field>
      </div>
      <Btn className="mt-3" variant="secondary" disabled={!cartonCode || !serial || busy} onClick={() => verify(cartonCode, serial)}>
        {busy ? <Loader2 size={15} className="animate-spin" /> : null} Verify selected box
      </Btn>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <Scanner onText={fromText} />
        <div className="mt-3 flex gap-2">
          <Input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Or paste a QR link" />
          <Btn variant="secondary" onClick={() => paste.trim() && fromText(paste)}>Use</Btn>
        </div>
      </div>

      {result && (
        <div className="mt-5 space-y-4">
          <VerifyResultCard result={result} />
          {result.outcome === "ok" && result.view.carton.currentHolder && !same(result.view.carton.currentHolder, account) && (
            <Notice tone="warn">This carton is held by {result.view.currentHolderInfo.displayName}, not by you: the contract will reject the dispense.</Notice>
          )}
          {result.banners.some((b) => b.key === "PAST_HOLDER_FLAGGED") && canDispense && (
            <Notice tone="danger">A past holder is flagged (see the red banner). Dispensing is still permitted by the contract; proceed only if you accept this risk.</Notice>
          )}
          <Btn disabled={!canDispense} onClick={dispense}><PackageCheck size={15} /> Dispense this box</Btn>
        </div>
      )}
    </Card>
  );
}
export { canon };
