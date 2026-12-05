import { BACKEND_URL } from "../config/network.js";

export class ApiError extends Error {
  constructor(status, body) {
    super((body && (body.message || body.error)) || `HTTP ${status}`);
    this.status = status;
    this.body = body || {};
  }
}

async function call(path, opts = {}) {
  let res;
  try {
    res = await fetch(`${BACKEND_URL}${path}`, opts);
  } catch {
    throw new ApiError(0, { code: "BACKEND_UNREACHABLE", message: "Backend is unreachable." });
  }
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = { raw: text }; }
  if (!res.ok) throw new ApiError(res.status, body);
  return opts.raw ? text : body;
}

const post = (path, data) =>
  call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

export const getHealth = () => call("/api/health");
export const getNetworkInfo = () => call("/api/network-info");
export const getSampleCsv = (count, prefix) =>
  call(`/api/sample-csv?count=${encodeURIComponent(count)}&prefix=${encodeURIComponent(prefix)}`, { raw: true });
export const prepareBatch = (data) => post("/api/batches/prepare", data);
export const confirmBatch = (data) => post("/api/batches/confirm", data);
export const abortBatch = (data) => post("/api/batches/abort", data);
export const listBatchBoxes = (cid) => call(`/api/batches/${encodeURIComponent(cid)}/boxes`);
export const getReplicas = () => call("/api/demo/replicas");
export const setReplicas = (state) => post("/api/demo/replicas", state);

/** Replica proof lookup: found / notfound / unavailable (offline, 404, 502, network). */
export async function fetchProof(replica, cid, cartonId, serial) {
  try {
    const res = await fetch(
      `${BACKEND_URL}/api/replica${replica}/proofs/${encodeURIComponent(cid)}?cartonId=${encodeURIComponent(cartonId)}&serial=${encodeURIComponent(serial)}`,
    );
    if (!res.ok) return { kind: "unavailable", status: res.status };
    const body = await res.json();
    if (body.found === false) return { kind: "notfound" };
    if (body.found === true && Array.isArray(body.proof)) return { kind: "found", proof: body.proof };
    return { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

/** Human readable backend error (lists duplicates / CSV problems). */
export function describeApiError(e) {
  if (!(e instanceof ApiError)) return String(e && e.message ? e.message : e);
  const b = e.body || {};
  const code = b.code || b.error || `HTTP ${e.status}`;
  let msg = `${code}${b.message && b.message !== code ? `: ${b.message}` : ""}`;
  const dup = b.duplicates || (b.details && b.details.duplicates);
  if (Array.isArray(dup) && dup.length) {
    msg += ` - duplicate serials: ${dup.slice(0, 10).map((d) => (typeof d === "string" ? d : d.serial || JSON.stringify(d))).join(", ")}${dup.length > 10 ? ` (+${dup.length - 10} more)` : ""}`;
  }
  if (Array.isArray(b.details) && b.details.length) {
    msg += " - " + b.details.slice(0, 8).map((d) => (typeof d === "string" ? d : `${d.code}${d.line ? ` (line ${d.line})` : ""}${d.serial ? ` ${d.serial}` : ""}${d.message ? `: ${d.message}` : ""}`)).join("; ");
    if (b.details.length > 8) msg += ` (+${b.details.length - 8} more)`;
  }
  return msg;
}
