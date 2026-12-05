import assert from "node:assert/strict";
import { id } from "ethers";
import { canon, buildQrUrl, resolveOrigin, parseQrUrl, cartonIdOf } from "../src/lib/pure.js";
import { deriveStatus, computeFlagged, verifyCarton } from "../src/lib/verify.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };
const base = { outcome: "ok", isDispensed: false, batchStatus: 0, batchExpired: false, mfrStatus: 1, holderStatus: 1, quarantined: false, flagged: [] };

t("canonicalisation", () => { assert.equal(canon("  ctn-b1-001 \n"), "CTN-B1-001"); assert.equal(cartonIdOf(" ctn-1 "), id("CTN-1")); });
t("QR url exact payload", () => {
  assert.equal(buildQrUrl("http://192.168.1.20:5173", "CTN-B1-001", "A B&1"), "http://192.168.1.20:5173/verify?carton=CTN-B1-001&serial=A%20B%261");
});
t("origin LAN substitution (A2)", () => {
  assert.equal(resolveOrigin({ hostname: "localhost", origin: "http://localhost:5173" }, ["192.168.1.20", "10.0.0.2"], null, 5173), "http://192.168.1.20:5173");
  assert.equal(resolveOrigin({ hostname: "localhost", origin: "x" }, ["a", "10.0.0.2"], "10.0.0.2", 5173), "http://10.0.0.2:5173");
  assert.equal(resolveOrigin({ hostname: "192.168.1.9", origin: "http://192.168.1.9:5173" }, ["1.2.3.4"]), "http://192.168.1.9:5173");
});
t("QR parse round trip", () => {
  const u = buildQrUrl("http://h:5173", "CTN-X-001", "s-1");
  assert.deepEqual(parseQrUrl(u), { carton: "CTN-X-001", serial: "S-1" });
  assert.equal(parseQrUrl("hello"), null);
});
t("valid state + honest notice", () => {
  const d = deriveStatus(base);
  assert.equal(d.state, "VALID"); assert.match(d.notice, /not the physical contents/);
});
t("dispensed + recalled keeps recall banner on top", () => {
  const d = deriveStatus({ ...base, isDispensed: true, batchStatus: 1, batchStatusReason: "bad" });
  assert.equal(d.state, "DISPENSED"); assert.equal(d.banners[0].key, "RECALLED");
});
t("priority RECALLED > INVALID > REVOKED > SUSPENDED > EXPIRED > QUARANTINED > RESTRICTED", () => {
  const all = { ...base, batchStatus: 1, mfrStatus: 3, batchExpired: true, quarantined: true, holderStatus: 2 };
  assert.deepEqual(deriveStatus(all).banners.map((b) => b.key), ["RECALLED", "MANUFACTURER_REVOKED", "EXPIRED", "QUARANTINED", "RESTRICTED"]);
  assert.equal(deriveStatus(all).state, "RECALLED");
  assert.equal(deriveStatus({ ...base, mfrStatus: 2, batchExpired: true }).state, "MANUFACTURER_SUSPENDED");
  assert.equal(deriveStatus({ ...base, batchExpired: true, quarantined: true }).state, "EXPIRED");
  assert.equal(deriveStatus({ ...base, quarantined: true, holderStatus: 3 }).state, "QUARANTINED");
  assert.equal(deriveStatus({ ...base, batchStatus: 2, mfrStatus: 3 }).state, "INVALID");
});
t("RESTRICTED hidden when dispensed; flagged non-blocking", () => {
  assert.equal(deriveStatus({ ...base, isDispensed: true, holderStatus: 2 }).banners.length, 0);
  const d = deriveStatus({ ...base, flagged: [{ address: "0xabc", name: "Dist", status: 2 }] });
  assert.equal(d.state, "VALID"); assert.equal(d.banners[0].key, "PAST_HOLDER_FLAGGED"); assert.match(d.banners[0].detail, /Dist/);
});
t("unavailable / not verified", () => {
  assert.equal(deriveStatus({ outcome: "unavailable", batchStatus: 1 }).label, "VERIFICATION UNAVAILABLE");
  assert.equal(deriveStatus({ outcome: "unavailable", batchStatus: 1 }).banners[0].key, "RECALLED");
  assert.equal(deriveStatus({ outcome: "notverified" }).label, "IDENTIFIER NOT VERIFIED");
});
t("R7 flagged holders", () => {
  const st = { "0xm": 1, "0xd1": 2, "0xd2": 1, "0xp": 1 };
  assert.deepEqual(computeFlagged(["0xM", "0xD1", "0xD1", "0xD2", "0xP"], (a) => st[a.toLowerCase()], "0xP"), ["0xD1"]);
});

// failover flow with mocks
const zero = "0x0000000000000000000000000000000000000000";
const P = (name, role, status, a) => ({ account: a || zero, role, status, displayName: name, cartonSize: 0n, registeredAt: 0n, updatedAt: 0n });
const mockContract = (valid) => ({
  getCarton: async () => ({ cartonId: id("C"), cartonCode: "C", batchId: 1n, cartonSize: 10n, dispensedCount: 0n, currentHolder: "0xM", pendingProposalId: 0n, quarantined: false, quarantineReason: "", holderHistory: ["0xM"] }),
  getBatch: async () => ({ batchId: 1n, productId: 1n, batchNumber: "B", mfgDate: 1n, expiryDate: 9999999999n, declaredBoxCount: 10n, cartonSize: 10n, merkleRoot: id("r"), proofCid: "cid", manufacturer: "0xM", status: 0n, statusReason: "", recalledBy: zero, registeredAt: 1n, statusUpdatedAt: 1n }),
  getProduct: async () => ({ productId: 1n, medicineName: "X", dosageForm: "Y", manufacturer: "0xM" }),
  getParticipant: async (a) => P("Mfr", 1n, 1n, a),
  isBatchExpired: async () => false,
  verifyBox: async (_c, _s, proof) => {
    const ok = valid(proof);
    const carton = await mockContract(valid).getCarton();
    const batch = await mockContract(valid).getBatch();
    return { cartonExists: true, proofValid: ok, isDispensed: false, batchExpired: false, dispenseRecord: { isDispensed: false, pharmacy: zero, dispensedAt: 0n }, carton, batch,
      product: await mockContract(valid).getProduct(), currentHolderInfo: P("Mfr", 1n, 1n, "0xM"), manufacturerInfo: P("Mfr", 1n, 1n, "0xM"), dispensingPharmacyInfo: P("", 0n, 0n),
      holderHistoryInfo: [P("Mfr", 1n, 1n, "0xM")], flaggedPastHolders: [] };
  },
});
const run = async (fetchProof, valid = () => true) => verifyCarton({ contract: mockContract(valid), fetchProof, getTxHash: async () => "0xtx" }, " c ", " s ");
await (async () => {
  let r = await run(async (rep) => (rep === 1 ? { kind: "found", proof: ["0x1"] } : { kind: "found", proof: ["0x2"] }));
  assert.equal(r.replicaUsed, 1); assert.equal(r.state, "VALID"); n++; console.log("ok - replica1 serves");
  r = await run(async (rep) => (rep === 1 ? { kind: "unavailable" } : { kind: "found", proof: ["0x2"] }));
  assert.equal(r.replicaUsed, 2); n++; console.log("ok - failover to replica2");
  r = await run(async (rep) => (rep === 1 ? { kind: "notfound" } : { kind: "found", proof: ["0x2"] }));
  assert.equal(r.replicaUsed, 2); n++; console.log("ok - retry on found:false");
  r = await run(async (rep) => ({ kind: "found", proof: [rep === 1 ? "bad" : "good"] }), (p) => p[0] === "good");
  assert.equal(r.replicaUsed, 2); n++; console.log("ok - retry on proofValid=false");
  r = await run(async () => ({ kind: "unavailable" }));
  assert.equal(r.label, "VERIFICATION UNAVAILABLE"); n++; console.log("ok - both offline => unavailable");
  r = await run(async () => ({ kind: "notfound" }));
  assert.equal(r.label, "IDENTIFIER NOT VERIFIED"); n++; console.log("ok - not found everywhere => not verified");
  r = await run(async () => ({ kind: "found", proof: ["x"] }), () => false);
  assert.equal(r.label, "IDENTIFIER NOT VERIFIED"); n++; console.log("ok - invalid on both => not verified");
})();
console.log(`\n${n} checks passed`);
