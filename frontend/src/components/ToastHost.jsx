import { CheckCircle2, Loader2, X, XCircle } from "lucide-react";
import { useApp } from "../lib/AppContext.jsx";
import { Hash } from "./ui.jsx";

export default function ToastHost() {
  const { toasts, dismissToast } = useApp();
  if (!toasts.length) return null;
  const tone = {
    error: "border-red-200 bg-red-50 text-red-800",
    success: "border-emerald-200 bg-emerald-50 text-emerald-800",
    pending: "border-blue-200 bg-blue-50 text-blue-800",
  };
  return (
    <div className="no-print fixed inset-x-2 top-16 z-[60] mx-auto flex max-w-xl flex-col gap-2 sm:inset-x-auto sm:right-4 sm:mx-0">
      {toasts.map((t) => (
        <div key={t.id} role="alert" className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm shadow-sm ${tone[t.kind]}`}>
          {t.kind === "error" && <XCircle size={16} className="mt-0.5 shrink-0" />}
          {t.kind === "success" && <CheckCircle2 size={16} className="mt-0.5 shrink-0" />}
          {t.kind === "pending" && <Loader2 size={16} className="mt-0.5 shrink-0 animate-spin" />}
          <div className="min-w-0 flex-1 break-words">
            <div>{t.text}</div>
            {t.hash && <div className="mt-0.5 flex items-center gap-1 text-xs opacity-80">tx <Hash value={t.hash} n={8} /></div>}
          </div>
          <button onClick={() => dismissToast(t.id)} className="shrink-0 opacity-60 hover:opacity-100" aria-label="Dismiss"><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}
