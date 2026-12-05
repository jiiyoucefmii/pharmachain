import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Loader2, Search } from "lucide-react";
import { Btn, Card, Field, Input, Notice, PageTitle } from "../components/ui.jsx";
import Scanner from "../components/Scanner.jsx";
import VerifyResultCard from "../components/VerifyResultCard.jsx";
import { runVerify } from "../lib/verifyApp.js";
import { canon, parseQrUrl } from "../lib/pure.js";
import { decodeError } from "../lib/chain.js";

export default function Verify() {
  const [params, setParams] = useSearchParams();
  const [carton, setCarton] = useState(params.get("carton") || "");
  const [serial, setSerial] = useState(params.get("serial") || "");
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const seq = useRef(0);

  const check = useCallback(async (c, s) => {
    const cc = canon(c); const ss = canon(s);
    if (!cc || !ss) { setError("Enter both a carton code and a serial number."); return; }
    setError(""); setBusy(true); setResult(null);
    const mine = ++seq.current;
    try {
      const r = await runVerify(cc, ss);
      if (mine === seq.current) setResult(r);
    } catch (e) {
      if (mine === seq.current) setError(`Could not read the blockchain: ${decodeError(e)}`);
    } finally {
      if (mine === seq.current) setBusy(false);
    }
  }, []);

  // Auto-verify when the page is opened from a QR link.
  useEffect(() => {
    const c = params.get("carton"); const s = params.get("serial");
    if (c && s) { setCarton(canon(c)); setSerial(canon(s)); check(c, s); }
  }, [params, check]);

  const go = (c, s) => {
    if (params.get("carton") === c && params.get("serial") === s) check(c, s);
    else setParams({ carton: c, serial: s });
  };
  const submit = (e) => {
    e.preventDefault();
    go(canon(carton), canon(serial));
  };
  const fromText = (text) => {
    const p = parseQrUrl(text);
    if (!p) { setError("That text is not a PharmaChain QR link (missing carton or serial)."); return; }
    go(p.carton, p.serial);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle title="Verify a medicine box" subtitle="Scan the QR code on the box or enter its codes. No wallet needed." />
      <Card className="mb-5">
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Carton code"><Input value={carton} onChange={(e) => setCarton(e.target.value)} placeholder="CTN-B2026-001-001" autoCapitalize="characters" /></Field>
            <Field label="Serial number"><Input value={serial} onChange={(e) => setSerial(e.target.value)} placeholder="SAIDAL-260101-AB12CD-0001" autoCapitalize="characters" /></Field>
          </div>
          <Btn type="submit" className="w-full sm:w-auto" disabled={busy}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} Verify
          </Btn>
        </form>
        <div className="mt-5 border-t border-slate-100 pt-4">
          <Scanner onText={fromText} />
          <div className="mt-4 flex gap-2">
            <Input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Or paste a QR link" />
            <Btn variant="secondary" onClick={() => paste.trim() && fromText(paste)}>Use</Btn>
          </div>
        </div>
      </Card>
      {error && <Notice tone="danger" className="mb-5">{error}</Notice>}
      {busy && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Checking registry and proof replicas...</p>}
      <VerifyResultCard result={result} />
    </div>
  );
}
