// Pure helpers (no window / no network) so they can be unit-tested with plain node.
import { AbiCoder, id as keccakId, keccak256 } from "ethers";

/** Canonical form for carton codes and serials: trim + ASCII uppercase (spec A6). */
export function canon(s) {
  return String(s ?? "").trim().toUpperCase();
}

export const cartonIdOf = (cartonCode) => keccakId(canon(cartonCode));

export function computeBoxKey(cartonId, serial) {
  return keccak256(AbiCoder.defaultAbiCoder().encode(["bytes32", "string"], [cartonId, canon(serial)]));
}

/** A2: loopback hostnames are useless on a phone, so the LAN IP is substituted. */
export function isLoopbackHost(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

/**
 * Origin used inside QR codes.
 * loc = { hostname, origin }, lanIps = string[], selectedIp = optional string, frontendPort = number.
 */
export function resolveOrigin(loc, lanIps = [], selectedIp = null, frontendPort = 5173) {
  if (isLoopbackHost(loc.hostname)) {
    const ip = selectedIp || (lanIps && lanIps[0]);
    if (ip) return `http://${ip}:${frontendPort}`;
  }
  return loc.origin;
}

/** QR payload: exactly origin/verify?carton=..&serial=.. and nothing else (spec 4.2). */
export function buildQrUrl(origin, cartonCode, serial) {
  return `${origin}/verify?carton=${encodeURIComponent(cartonCode)}&serial=${encodeURIComponent(serial)}`;
}

/** Parse a scanned / pasted QR text. Returns { carton, serial } (canonical) or null. */
export function parseQrUrl(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  let params = null;
  try {
    params = new URL(raw).searchParams;
  } catch {
    const q = raw.includes("?") ? raw.slice(raw.indexOf("?") + 1) : raw;
    try {
      params = new URLSearchParams(q);
    } catch {
      params = null;
    }
  }
  if (!params) return null;
  const carton = params.get("carton");
  const serial = params.get("serial");
  if (!carton || !serial) return null;
  return { carton: canon(carton), serial: canon(serial) };
}
