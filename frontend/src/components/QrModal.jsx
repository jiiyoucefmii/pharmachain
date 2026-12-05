import { useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ExternalLink, Link2, Printer } from "lucide-react";
import { Btn, Modal, Notice, Select } from "./ui.jsx";
import { getNetworkInfo, listBatchBoxes, describeApiError } from "../lib/api.js";
import { buildQrUrl, isLoopbackHost, resolveOrigin } from "../lib/pure.js";

const PAGE = 60;

export default function QrModal({ batch, onClose }) {
  const [boxes, setBoxes] = useState(null);
  const [err, setErr] = useState("");
  const [lan, setLan] = useState({ ips: [], port: 5173 });
  const [ip, setIp] = useState("");
  const [carton, setCarton] = useState("");
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    if (!batch) return;
    setBoxes(null); setErr(""); setCarton(""); setLimit(PAGE);
    listBatchBoxes(batch.proofCid).then((r) => setBoxes(r.boxes || [])).catch((e) => setErr(describeApiError(e)));
    getNetworkInfo().then((n) => { setLan({ ips: n.lanAddresses || [], port: n.frontendPort || 5173 }); setIp((n.lanAddresses || [])[0] || ""); }).catch(() => {});
  }, [batch]);

  const loopback = isLoopbackHost(window.location.hostname);
  const origin = resolveOrigin({ hostname: window.location.hostname, origin: window.location.origin }, lan.ips, ip, lan.port);
  const cartons = useMemo(() => [...new Set((boxes || []).map((b) => b.cartonCode))], [boxes]);
  const shown = (boxes || []).filter((b) => !carton || b.cartonCode === carton);

  return (
    <Modal open={!!batch} onClose={onClose} wide title={batch ? `Box QR codes - batch ${batch.batchNumber}` : ""}>
      {err && <Notice tone="danger">{err}</Notice>}
      {!boxes && !err && <p className="text-sm text-slate-500">Loading boxes from the replica...</p>}
      {boxes && (
        <>
          <div className="no-print mb-4 flex flex-wrap items-end gap-3">
            <label className="text-xs font-medium text-slate-600">Carton
              <Select className="mt-1 !w-auto" value={carton} onChange={(e) => { setCarton(e.target.value); setLimit(PAGE); }}>
                <option value="">All cartons ({boxes.length} boxes)</option>
                {cartons.map((c) => <option key={c}>{c}</option>)}
              </Select>
            </label>
            {loopback && lan.ips.length > 0 && (
              <label className="text-xs font-medium text-slate-600">LAN address for phones
                <Select className="mt-1 !w-auto" value={ip} onChange={(e) => setIp(e.target.value)}>
                  {lan.ips.map((x) => <option key={x}>{x}</option>)}
                </Select>
              </label>
            )}
            <Btn variant="secondary" onClick={() => window.print()}><Printer size={15} /> Print</Btn>
          </div>
          {loopback && lan.ips.length === 0 && <Notice tone="warn" className="no-print mb-3">No LAN address found: QR links will point at this machine only.</Notice>}
          <p className="no-print mb-3 text-xs text-slate-500">QR links open <span className="mono">{origin}/verify</span></p>
          <div className="print-area">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {shown.slice(0, limit).map((b) => {
                const url = buildQrUrl(origin, b.cartonCode, b.serial);
                return (
                  <div key={b.cartonCode + b.serial} className="qr-card rounded-lg border border-slate-200 p-3 text-center">
                    <QRCodeSVG value={url} size={112} className="mx-auto" />
                    <div className="mono mt-2 break-all text-[10px] font-medium">{b.cartonCode}</div>
                    <div className="mono break-all text-[10px] text-slate-500">{b.serial}</div>
                    <div className="no-print mt-1.5 flex justify-center gap-2 text-slate-500">
                      <button title="Copy link" onClick={() => navigator.clipboard && navigator.clipboard.writeText(url)} className="hover:text-slate-900"><Link2 size={14} /></button>
                      <a title="Open" href={url} target="_blank" rel="noreferrer" className="hover:text-slate-900"><ExternalLink size={14} /></a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          {shown.length > limit && (
            <div className="no-print mt-4 text-center">
              <Btn variant="secondary" onClick={() => setLimit((l) => l + PAGE)}>Show more ({shown.length - limit} left)</Btn>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
