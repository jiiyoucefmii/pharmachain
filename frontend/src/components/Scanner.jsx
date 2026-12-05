import { useEffect, useRef, useState } from "react";
import { Camera, ImageUp, Square } from "lucide-react";
import { Html5Qrcode } from "html5-qrcode";
import { Btn, Notice } from "./ui.jsx";

/** Camera + image-file QR scanner. onText(decodedText) is called with raw QR text. */
export default function Scanner({ onText }) {
  const [active, setActive] = useState(false);
  const [err, setErr] = useState("");
  const scanner = useRef(null);
  const fileInput = useRef(null);
  const secure = typeof window !== "undefined" && window.isSecureContext;

  const stop = async () => {
    const s = scanner.current;
    scanner.current = null;
    if (s) { try { await s.stop(); } catch { /* not running */ } try { s.clear(); } catch { /* ignore */ } }
    setActive(false);
  };
  useEffect(() => () => { stop(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setErr("");
    setActive(true);
    await new Promise((r) => setTimeout(r, 50));
    try {
      const s = new Html5Qrcode("qr-camera");
      scanner.current = s;
      await s.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 220, height: 220 } }, (text) => { stop(); onText(text); }, () => {});
    } catch (e) {
      setErr(`Camera unavailable: ${e && e.message ? e.message : e}`);
      await stop();
    }
  };

  const onFile = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    setErr("");
    try {
      const s = new Html5Qrcode("qr-file-reader");
      const text = await s.scanFile(f, false);
      try { s.clear(); } catch { /* ignore */ }
      onText(text);
    } catch {
      setErr("No QR code could be read from that image.");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {!active ? (
          <Btn variant="secondary" onClick={start}><Camera size={15} /> Scan with camera</Btn>
        ) : (
          <Btn variant="secondary" onClick={stop}><Square size={15} /> Stop camera</Btn>
        )}
        <Btn variant="secondary" onClick={() => fileInput.current && fileInput.current.click()}><ImageUp size={15} /> Scan QR image</Btn>
        <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={onFile} />
      </div>
      {!secure && (
        <p className="text-xs text-slate-500">
          In-page camera scanning needs a secure origin (HTTPS or this device's own loopback address). On a phone over plain HTTP, use the phone's native camera app on the QR code instead, or upload a QR image / type the codes.
        </p>
      )}
      {err && <Notice tone="warn">{err}</Notice>}
      <div id="qr-camera" className={active ? "mx-auto max-w-xs overflow-hidden rounded-lg" : "hidden"} />
      <div id="qr-file-reader" className="hidden" />
    </div>
  );
}
