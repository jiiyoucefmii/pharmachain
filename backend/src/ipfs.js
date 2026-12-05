"use strict";

/** Optional pin to a local IPFS daemon. Never throws; returns the IPFS CID string or null. */
async function pinToIpfs(apiUrl, json, timeoutMs = 1500) {
  if (!apiUrl) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const form = new FormData();
    form.append("file", new Blob([json], { type: "application/json" }), "proof.json");
    const res = await fetch(`${String(apiUrl).replace(/\/$/, "")}/api/v0/add?pin=true`, {
      method: "POST",
      body: form,
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    const last = text.trim().split(/\r?\n/).pop();
    const parsed = JSON.parse(last);
    return parsed && typeof parsed.Hash === "string" ? parsed.Hash : null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { pinToIpfs };
