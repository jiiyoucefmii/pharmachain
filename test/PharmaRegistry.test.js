const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");
const { StandardMerkleTree } = require("@openzeppelin/merkle-tree");
const { buildMerkle, buildMerkleFromEntries } = require("./helpers/merkle");

const Role = { None: 0, Manufacturer: 1, Distributor: 2, Pharmacy: 3 };
const Status = { Unregistered: 0, Active: 1, Suspended: 2, Revoked: 3 };
const BStatus = { Active: 0, Recalled: 1, Invalid: 2 };
const PStatus = { Proposed: 0, Accepted: 1, Rejected: 2, Cancelled: 3 };
const YEAR = 365 * 24 * 3600;

async function deployFixture() {
  const [admin, mfg1, dist1, pharm1, attacker, mfg2, dist2, pharm2, stranger] = await ethers.getSigners();
  const registry = await (await ethers.getContractFactory("PharmaRegistry")).deploy();
  await registry.waitForDeployment();
  await registry.registerParticipant(mfg1.address, Role.Manufacturer, "Saidal Constantine", 10);
  await registry.registerParticipant(dist1.address, Role.Distributor, "Grossiste Alpha", 0);
  await registry.registerParticipant(pharm1.address, Role.Pharmacy, "Pharmacie El-Amel", 0);
  await registry.registerParticipant(mfg2.address, Role.Manufacturer, "Biopharm Algiers", 20);
  await registry.registerParticipant(dist2.address, Role.Distributor, "Grossiste Beta", 0);
  await registry.registerParticipant(pharm2.address, Role.Pharmacy, "Pharmacie Beta", 0);
  await registry.connect(mfg1).registerProduct("Paracetamol 500mg", "Tablet"); // product 1
  await registry.connect(mfg2).registerProduct("Amoxicillin 1g", "Capsule"); // product 2
  return { registry, admin, mfg1, dist1, pharm1, attacker, mfg2, dist2, pharm2, stranger };
}

/** Registers a batch with sequentially chunked serials; returns handy accessors. */
async function makeBatch(registry, signer, o) {
  const { productId, size, tag, nCartons = 2 } = o;
  const codes = Array.from({ length: nCartons }, (_, i) => `CTN-${tag}-${String(i + 1).padStart(3, "0")}`);
  const serials = Array.from({ length: nCartons * size }, (_, i) => `${tag}-SN${String(i + 1).padStart(4, "0")}`);
  const m = buildMerkle(codes, serials, size);
  const now = await time.latest();
  const expiry = o.expiry ?? now + YEAR;
  await registry.connect(signer).registerBatch(productId, tag, now - 100, expiry, serials.length, m.root, "sha256-" + tag, codes);
  const batchId = await registry.batchCount();
  return {
    batchId, codes, ids: codes.map((c) => ethers.id(c)), serials, m, expiry, size,
    box(ci, j) {
      const serial = serials[ci * size + j];
      return { id: ethers.id(codes[ci]), code: codes[ci], serial, proof: m.proofFor(codes[ci], serial) };
    },
  };
}

async function propose(registry, from, to, ids) {
  await registry.connect(from).proposeTransfer(to.address, ids);
  return registry.proposalCount();
}

async function moveTo(registry, from, to, ids) {
  const pid = await propose(registry, from, to, ids);
  await registry.connect(to).acceptProposal(pid);
  return pid;
}

/** Fixture with a 2-carton mfg1 batch (size 10). */
async function batchFixture() {
  const f = await deployFixture();
  const b1 = await makeBatch(f.registry, f.mfg1, { productId: 1, size: 10, tag: "B1", nCartons: 2 });
  return { ...f, b1 };
}

describe("PharmaRegistry", function () {
  it("1. deployer has ADMIN_ROLE + DEFAULT_ADMIN_ROLE and constants are exposed", async () => {
    const { registry, admin, attacker } = await loadFixture(deployFixture);
    const ADMIN = await registry.ADMIN_ROLE();
    expect(ADMIN).to.equal(ethers.id("ADMIN_ROLE"));
    expect(await registry.hasRole(ADMIN, admin.address)).to.equal(true);
    expect(await registry.hasRole(await registry.DEFAULT_ADMIN_ROLE(), admin.address)).to.equal(true);
    expect(await registry.hasRole(ADMIN, attacker.address)).to.equal(false);
    expect(await registry.MAX_CARTONS_PER_BATCH()).to.equal(50);
    expect(await registry.MAX_CARTONS_PER_PROPOSAL()).to.equal(25);
    expect(await registry.MAX_BOXES_PER_CSV()).to.equal(5000);
    expect(await registry.MAX_OPEN_PROPOSALS_PER_PARTICIPANT()).to.equal(20);
    expect(await registry.MAX_CARTONS_PER_QUARANTINE()).to.equal(50);
  });

  it("2. admin registers Manufacturer/Distributor/Pharmacy with events; getAllParticipants lists them", async () => {
    const [admin, m, d, p] = await ethers.getSigners();
    const registry = await (await ethers.getContractFactory("PharmaRegistry")).deploy();
    await expect(registry.registerParticipant(m.address, Role.Manufacturer, "Saidal", 10))
      .to.emit(registry, "ParticipantRegistered").withArgs(m.address, Role.Manufacturer, "Saidal", 10);
    await expect(registry.registerParticipant(d.address, Role.Distributor, "Dist", 0))
      .to.emit(registry, "ParticipantRegistered").withArgs(d.address, Role.Distributor, "Dist", 0);
    await expect(registry.registerParticipant(p.address, Role.Pharmacy, "Pharm", 0))
      .to.emit(registry, "ParticipantRegistered").withArgs(p.address, Role.Pharmacy, "Pharm", 0);
    const all = await registry.getAllParticipants();
    expect(all.length).to.equal(3);
    expect(all[0].account).to.equal(m.address);
    expect(all[0].status).to.equal(Status.Active);
    expect(all[0].cartonSize).to.equal(10);
    expect((await registry.getParticipant(p.address)).role).to.equal(Role.Pharmacy);
    expect(await registry.participantAddresses(1)).to.equal(d.address);
  });

  it("3. registration edge cases revert", async () => {
    const { registry, attacker, mfg1, stranger } = await loadFixture(deployFixture);
    await expect(registry.connect(attacker).registerParticipant(stranger.address, Role.Pharmacy, "X", 0))
      .to.be.revertedWith("PR: caller is not admin");
    await expect(registry.registerParticipant(ethers.ZeroAddress, Role.Pharmacy, "X", 0)).to.be.revertedWith("PR: zero address");
    await expect(registry.registerParticipant(stranger.address, Role.None, "X", 0)).to.be.revertedWith("PR: invalid role");
    await expect(registry.registerParticipant(mfg1.address, Role.Manufacturer, "Again", 10)).to.be.revertedWith("PR: already registered");
    await expect(registry.registerParticipant(stranger.address, Role.Manufacturer, "M", 0)).to.be.revertedWith("PR: manufacturer needs carton size");
    await expect(registry.registerParticipant(stranger.address, Role.Distributor, "D", 5)).to.be.revertedWith("PR: carton size only for manufacturer");
    await expect(registry.registerParticipant(stranger.address, Role.Pharmacy, "", 0)).to.be.revertedWith("PR: empty display name");
  });

  it("4. unregistered account reverts on every protected function", async () => {
    const { registry, attacker, b1 } = await (async () => {
      const f = await loadFixture(batchFixture);
      return { ...f, b1: f.b1 };
    })();
    const a = registry.connect(attacker);
    const box = b1.box(0, 0);
    await expect(a.registerProduct("Fake", "Tablet")).to.be.revertedWith("PR: caller is not active manufacturer");
    await expect(a.registerBatch(1, "X", 1, 2, 10, ethers.id("r"), "cid", ["C-1"])).to.be.revertedWith("PR: caller is not active manufacturer");
    await expect(a.proposeTransfer(attacker.address, [box.id])).to.be.revertedWith("PR: caller cannot send cartons");
    await expect(a.dispenseBox(box.id, box.serial, box.proof)).to.be.revertedWith("PR: caller is not active pharmacy");
    await expect(a.recallBatch(b1.batchId, "bad")).to.be.revertedWith("PR: not authorized to recall");
    await expect(a.invalidateBatch(b1.batchId, "bad")).to.be.revertedWith("PR: not batch manufacturer");
    await expect(a.suspendParticipant(attacker.address, "x")).to.be.revertedWith("PR: caller is not admin");
    await expect(a.revokeParticipant(attacker.address, "x")).to.be.revertedWith("PR: caller is not admin");
    await expect(a.reinstateParticipant(attacker.address)).to.be.revertedWith("PR: caller is not admin");
    await expect(a.quarantineCartons([box.id], "x")).to.be.revertedWith("PR: caller is not admin");
    await expect(a.unquarantineCartons([box.id])).to.be.revertedWith("PR: caller is not admin");
    await expect(a.acceptProposal(1)).to.be.revertedWith("PR: proposal does not exist");
  });

  it("5. product ownership isolation: manufacturer 2 cannot register a batch for manufacturer 1's product", async () => {
    const { registry, mfg2 } = await loadFixture(deployFixture);
    const codes = Array.from({ length: 1 }, () => "CTN-X-001");
    const serials = Array.from({ length: 20 }, (_, i) => `X-${i}`);
    const m = buildMerkle(codes, serials, 20);
    const now = await time.latest();
    await expect(registry.connect(mfg2).registerBatch(1, "X", now - 10, now + YEAR, 20, m.root, "cid", codes))
      .to.be.revertedWith("PR: not product owner");
    await expect(registry.connect(mfg2).registerBatch(99, "X", now - 10, now + YEAR, 20, m.root, "cid", codes))
      .to.be.revertedWith("PR: product does not exist");
  });

  it("6. fixed per-manufacturer carton sizes (10 vs 20) are stored; wrong declaredBoxCount reverts", async () => {
    const { registry, mfg1, mfg2 } = await loadFixture(deployFixture);
    const b1 = await makeBatch(registry, mfg1, { productId: 1, size: 10, tag: "S10", nCartons: 2 });
    const b2 = await makeBatch(registry, mfg2, { productId: 2, size: 20, tag: "S20", nCartons: 2 });
    expect((await registry.getBatch(b1.batchId)).cartonSize).to.equal(10);
    expect((await registry.getBatch(b1.batchId)).declaredBoxCount).to.equal(20);
    expect((await registry.getBatch(b2.batchId)).cartonSize).to.equal(20);
    expect((await registry.getBatch(b2.batchId)).declaredBoxCount).to.equal(40);
    expect((await registry.getCarton(b1.ids[0])).cartonSize).to.equal(10);
    expect((await registry.getCarton(b2.ids[1])).cartonSize).to.equal(20);
    const now = await time.latest();
    const root = ethers.id("root");
    await expect(registry.connect(mfg1).registerBatch(1, "W", now - 10, now + YEAR, 25, root, "cid", ["W-1", "W-2"]))
      .to.be.revertedWith("PR: box count mismatch");
    await expect(registry.connect(mfg2).registerBatch(2, "W", now - 10, now + YEAR, 20, root, "cid", ["W-3", "W-4"]))
      .to.be.revertedWith("PR: box count mismatch");
  });

  it("7. batch validation: dates, zero root, empty codes, > 50 cartons, > 5000 boxes", async () => {
    const { registry, mfg1, stranger } = await loadFixture(deployFixture);
    const now = await time.latest();
    const root = ethers.id("root");
    const reg = (...a) => registry.connect(mfg1).registerBatch(...a);
    await expect(reg(1, "V", now + 100, now + 100, 10, root, "cid", ["V-1"])).to.be.revertedWith("PR: expiry before manufacture");
    await expect(reg(1, "V", now + 100, now + 50, 10, root, "cid", ["V-1"])).to.be.revertedWith("PR: expiry before manufacture");
    await expect(reg(1, "V", now - 5000, now - 1000, 10, root, "cid", ["V-1"])).to.be.revertedWith("PR: batch already expired");
    await expect(reg(1, "V", now - 10, now + YEAR, 10, ethers.ZeroHash, "cid", ["V-1"])).to.be.revertedWith("PR: zero merkle root");
    await expect(reg(1, "V", now - 10, now + YEAR, 0, root, "cid", [])).to.be.revertedWith("PR: no cartons");
    await expect(reg(1, "", now - 10, now + YEAR, 10, root, "cid", ["V-1"])).to.be.revertedWith("PR: empty batch number");
    await expect(reg(1, "V", now - 10, now + YEAR, 10, root, "", ["V-1"])).to.be.revertedWith("PR: empty proof cid");
    await expect(reg(1, "V", now - 10, now + YEAR, 10, root, "cid", [""])).to.be.revertedWith("PR: empty carton code");
    const tooMany = Array.from({ length: 51 }, (_, i) => `V-${i}`);
    await expect(reg(1, "V", now - 10, now + YEAR, 510, root, "cid", tooMany)).to.be.revertedWith("PR: too many cartons");
    // > 5000 boxes: manufacturer with carton size 200 and 50 cartons = 10000 boxes
    await registry.registerParticipant(stranger.address, Role.Manufacturer, "Big Pharma", 200);
    await registry.connect(stranger).registerProduct("Big", "Tablet");
    const fifty = Array.from({ length: 50 }, (_, i) => `BIG-${i}`);
    await expect(registry.connect(stranger).registerBatch(3, "BIG", now - 10, now + YEAR, 10000, root, "cid", fifty))
      .to.be.revertedWith("PR: too many boxes");
  });

  it("8. duplicate carton codes across batches and within one batch revert", async () => {
    const { registry, mfg1, mfg2 } = await loadFixture(deployFixture);
    const b1 = await makeBatch(registry, mfg1, { productId: 1, size: 10, tag: "D1", nCartons: 1 });
    const now = await time.latest();
    const root = ethers.id("root");
    await expect(registry.connect(mfg1).registerBatch(1, "D2", now - 10, now + YEAR, 10, root, "cid", [b1.codes[0]]))
      .to.be.revertedWith("PR: carton already registered");
    await expect(registry.connect(mfg2).registerBatch(2, "D3", now - 10, now + YEAR, 20, root, "cid", [b1.codes[0]]))
      .to.be.revertedWith("PR: carton already registered");
    await expect(registry.connect(mfg1).registerBatch(1, "D4", now - 10, now + YEAR, 20, root, "cid", ["DUP-1", "DUP-1"]))
      .to.be.revertedWith("PR: carton already registered");
    expect(await registry.getCartonCount()).to.equal(1);
  });

  it("9. verifyBox: every backend-style leaf is valid; forged serial / wrong carton / tampered proof invalid; unknown carton", async () => {
    const { registry, b1 } = await loadFixture(batchFixture);
    for (let ci = 0; ci < 2; ci++) {
      for (let j = 0; j < 10; j++) {
        const bx = b1.box(ci, j);
        const r = await registry.verifyBox(bx.id, bx.serial, bx.proof);
        expect(r.cartonExists).to.equal(true);
        expect(r.proofValid, `${bx.code}/${bx.serial}`).to.equal(true);
        expect(r.isDispensed).to.equal(false);
        expect(r.batchExpired).to.equal(false);
        expect(r.carton.cartonCode).to.equal(bx.code);
        expect(r.batch.batchNumber).to.equal("B1");
        expect(r.product.medicineName).to.equal("Paracetamol 500mg");
        expect(r.holderHistoryInfo.length).to.equal(1);
      }
    }
    const bx = b1.box(0, 0);
    // forged serial
    expect((await registry.verifyBox(bx.id, "FORGED-0001", bx.proof)).proofValid).to.equal(false);
    // serial belongs to carton 2 but claimed for carton 1
    const other = b1.box(1, 0);
    expect((await registry.verifyBox(bx.id, other.serial, other.proof)).proofValid).to.equal(false);
    expect((await registry.verifyBox(bx.id, other.serial, bx.proof)).proofValid).to.equal(false);
    // tampered proof
    const bad = [...bx.proof];
    bad[0] = ethers.id("tampered");
    expect((await registry.verifyBox(bx.id, bx.serial, bad)).proofValid).to.equal(false);
    // unknown carton never reverts
    const u = await registry.verifyBox(ethers.id("CTN-UNKNOWN-001"), "S", []);
    expect(u.cartonExists).to.equal(false);
    expect(u.proofValid).to.equal(false);
    expect(u.isDispensed).to.equal(false);
    expect(u.holderHistoryInfo.length).to.equal(0);
    expect(u.flaggedPastHolders.length).to.equal(0);
  });

  it("10. happy path Manufacturer -> Distributor -> Pharmacy with holderHistory and CartonTransferred events", async () => {
    const { registry, mfg1, dist1, pharm1, b1 } = await loadFixture(batchFixture);
    const [c1, c2] = b1.ids;
    await expect(registry.connect(mfg1).proposeTransfer(dist1.address, [c1, c2]))
      .to.emit(registry, "ProposalCreated").withArgs(1, mfg1.address, dist1.address, [c1, c2]);
    expect((await registry.getCarton(c1)).pendingProposalId).to.equal(1);
    await expect(registry.connect(dist1).acceptProposal(1))
      .to.emit(registry, "CartonTransferred").withArgs(c1, mfg1.address, dist1.address, 1)
      .and.to.emit(registry, "CartonTransferred").withArgs(c2, mfg1.address, dist1.address, 1)
      .and.to.emit(registry, "ProposalAccepted").withArgs(1, mfg1.address, dist1.address);
    await registry.connect(dist1).proposeTransfer(pharm1.address, [c1]);
    await expect(registry.connect(pharm1).acceptProposal(2))
      .to.emit(registry, "CartonTransferred").withArgs(c1, dist1.address, pharm1.address, 2);
    const car1 = await registry.getCarton(c1);
    expect(car1.currentHolder).to.equal(pharm1.address);
    expect(Array.from(car1.holderHistory)).to.deep.equal([mfg1.address, dist1.address, pharm1.address]);
    expect(car1.pendingProposalId).to.equal(0);
    expect(Array.from((await registry.getCarton(c2)).holderHistory)).to.deep.equal([mfg1.address, dist1.address]);
    expect((await registry.getProposal(1)).status).to.equal(PStatus.Accepted);
    expect(await registry.getCartonsByHolder(pharm1.address)).to.have.length(1);
    expect(await registry.getOpenProposalIds(dist1.address)).to.have.length(0);
    expect(await registry.getProposalsByParticipant(dist1.address)).to.have.length(2);
  });

  it("11. route rules: no self-transfer, no transfer to manufacturer, pharmacy cannot propose, unregistered recipient, non-holder", async () => {
    const { registry, mfg1, mfg2, dist1, dist2, pharm1, attacker, b1 } = await loadFixture(batchFixture);
    const [c1] = b1.ids;
    await moveTo(registry, mfg1, dist1, [c1]);
    await expect(registry.connect(dist1).proposeTransfer(dist1.address, [c1])).to.be.revertedWith("PR: self transfer");
    await expect(registry.connect(dist1).proposeTransfer(mfg2.address, [c1])).to.be.revertedWith("PR: invalid recipient");
    await expect(registry.connect(dist1).proposeTransfer(attacker.address, [c1])).to.be.revertedWith("PR: invalid recipient");
    await expect(registry.connect(dist1).proposeTransfer(ethers.ZeroAddress, [c1])).to.be.revertedWith("PR: invalid recipient");
    await expect(registry.connect(pharm1).proposeTransfer(dist1.address, [c1])).to.be.revertedWith("PR: caller cannot send cartons");
    await expect(registry.connect(dist2).proposeTransfer(dist1.address, [c1])).to.be.revertedWith("PR: not carton holder");
    await expect(registry.connect(mfg1).proposeTransfer(dist2.address, [c1])).to.be.revertedWith("PR: not carton holder");
    await expect(registry.connect(mfg1).proposeTransfer(mfg1.address, [b1.ids[1]])).to.be.revertedWith("PR: invalid recipient");
    await expect(registry.connect(mfg1).proposeTransfer(dist2.address, [ethers.id("nope")])).to.be.revertedWith("PR: carton does not exist");
    await expect(registry.connect(mfg1).proposeTransfer(dist2.address, [])).to.be.revertedWith("PR: bad carton count");
  });

  it("12. pending carton cannot be re-proposed; duplicate id in one proposal reverts; > 25 cartons reverts", async () => {
    const { registry, mfg1, dist1, dist2, b1 } = await loadFixture(batchFixture);
    const [c1, c2] = b1.ids;
    await registry.connect(mfg1).proposeTransfer(dist1.address, [c1]);
    await expect(registry.connect(mfg1).proposeTransfer(dist2.address, [c1])).to.be.revertedWith("PR: carton in pending proposal");
    await expect(registry.connect(mfg1).proposeTransfer(dist2.address, [c2, c2])).to.be.revertedWith("PR: carton in pending proposal");
    // failed proposal left no residue
    expect((await registry.getCarton(c2)).pendingProposalId).to.equal(0);
    const fake = Array.from({ length: 26 }, (_, i) => ethers.id("fake" + i));
    await expect(registry.connect(mfg1).proposeTransfer(dist2.address, fake)).to.be.revertedWith("PR: bad carton count");
  });

  it("13. only the named recipient accepts/rejects, only the sender cancels, double-resolve reverts", async () => {
    const { registry, mfg1, dist1, dist2, stranger, b1 } = await loadFixture(batchFixture);
    const [c1, c2] = b1.ids;
    await registry.connect(mfg1).proposeTransfer(dist1.address, [c1]); // 1
    await registry.connect(mfg1).proposeTransfer(dist1.address, [c2]); // 2
    await expect(registry.connect(dist2).acceptProposal(1)).to.be.revertedWith("PR: caller is not proposal recipient");
    await expect(registry.connect(mfg1).acceptProposal(1)).to.be.revertedWith("PR: caller is not proposal recipient");
    await expect(registry.connect(dist2).rejectProposal(1)).to.be.revertedWith("PR: caller is not proposal recipient");
    await expect(registry.connect(dist1).cancelProposal(1)).to.be.revertedWith("PR: caller is not proposal sender");
    await expect(registry.connect(stranger).cancelProposal(1)).to.be.revertedWith("PR: caller is not proposal sender");
    await expect(registry.connect(dist1).rejectProposal(1)).to.emit(registry, "ProposalRejected").withArgs(1, mfg1.address, dist1.address);
    expect((await registry.getCarton(c1)).pendingProposalId).to.equal(0);
    await expect(registry.connect(dist1).acceptProposal(1)).to.be.revertedWith("PR: proposal not open");
    await expect(registry.connect(dist1).rejectProposal(1)).to.be.revertedWith("PR: proposal not open");
    await expect(registry.connect(mfg1).cancelProposal(1)).to.be.revertedWith("PR: proposal not open");
    await expect(registry.connect(mfg1).cancelProposal(2))
      .to.emit(registry, "ProposalCancelled").withArgs(2, mfg1.address, dist1.address, mfg1.address, "Cancelled by sender");
    await expect(registry.connect(dist1).acceptProposal(2)).to.be.revertedWith("PR: proposal not open");
    await expect(registry.connect(dist1).acceptProposal(99)).to.be.revertedWith("PR: proposal does not exist");
    expect((await registry.getProposal(2)).status).to.equal(PStatus.Cancelled);
  });

  it("14. mid-transfer dispense blocked: pending recipient pharmacy cannot dispense until it accepts", async () => {
    const { registry, mfg1, dist1, pharm1, b1 } = await loadFixture(batchFixture);
    const [c1] = b1.ids;
    const bx = b1.box(0, 0);
    await moveTo(registry, mfg1, dist1, [c1]);
    const pid = await propose(registry, dist1, pharm1, [c1]);
    // Pharmacy is not yet the holder -> blocked. (Guard 2, pendingProposalId == 0, is defence-in-depth:
    // pharmacies cannot be senders, so a pharmacy-held carton can never carry a pending proposal.)
    await expect(registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof)).to.be.revertedWith("PR: caller is not carton holder");
    await registry.connect(pharm1).acceptProposal(pid);
    await expect(registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof)).to.emit(registry, "BoxDispensed");
  });

  it("15. dispense happy path: event, verifyBox.isDispensed, dispensedCount increments", async () => {
    const { registry, mfg1, dist1, pharm1, b1 } = await loadFixture(batchFixture);
    const [c1] = b1.ids;
    await moveTo(registry, mfg1, dist1, [c1]);
    await moveTo(registry, dist1, pharm1, [c1]);
    const bx = b1.box(0, 3);
    const boxKey = await registry.computeBoxKey(c1, bx.serial);
    await expect(registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof))
      .to.emit(registry, "BoxDispensed").withArgs(boxKey, c1, pharm1.address, bx.serial, anyValue);
    expect((await registry.getCarton(c1)).dispensedCount).to.equal(1);
    const r = await registry.verifyBox(c1, bx.serial, bx.proof);
    expect(r.isDispensed).to.equal(true);
    expect(r.proofValid).to.equal(true);
    expect(r.dispenseRecord.pharmacy).to.equal(pharm1.address);
    expect(r.dispensingPharmacyInfo.displayName).to.equal("Pharmacie El-Amel");
    expect((await registry.getDispenseRecord(boxKey)).isDispensed).to.equal(true);
    // a different box of the same carton is still undispensed
    const bx2 = b1.box(0, 4);
    expect((await registry.verifyBox(c1, bx2.serial, bx2.proof)).isDispensed).to.equal(false);
    await registry.connect(pharm1).dispenseBox(c1, bx2.serial, bx2.proof);
    expect((await registry.getCarton(c1)).dispensedCount).to.equal(2);
  });

  it("16. double dispense of the same (carton, serial) reverts (anti-cloning)", async () => {
    const { registry, mfg1, dist1, pharm1, b1 } = await loadFixture(batchFixture);
    const [c1] = b1.ids;
    await moveTo(registry, mfg1, dist1, [c1]);
    await moveTo(registry, dist1, pharm1, [c1]);
    const bx = b1.box(0, 0);
    await registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof);
    await expect(registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof)).to.be.revertedWith("PR: box already dispensed");
    expect((await registry.getCarton(c1)).dispensedCount).to.equal(1);
  });

  it("17. forged proof / serial from another carton reverts on dispense", async () => {
    const { registry, mfg1, dist1, pharm1, b1 } = await loadFixture(batchFixture);
    const [c1] = b1.ids;
    await moveTo(registry, mfg1, dist1, [c1]);
    await moveTo(registry, dist1, pharm1, [c1]);
    const bx = b1.box(0, 0);
    const foreign = b1.box(1, 0); // valid leaf, but for carton 2
    await expect(registry.connect(pharm1).dispenseBox(c1, "FORGED-0001", bx.proof)).to.be.revertedWith("PR: invalid merkle proof");
    await expect(registry.connect(pharm1).dispenseBox(c1, foreign.serial, foreign.proof)).to.be.revertedWith("PR: invalid merkle proof");
    await expect(registry.connect(pharm1).dispenseBox(c1, bx.serial, [])).to.be.revertedWith("PR: invalid merkle proof");
    await expect(registry.connect(pharm1).dispenseBox(ethers.id("nope"), bx.serial, bx.proof)).to.be.revertedWith("PR: carton does not exist");
  });

  it("18. carton capacity: malicious tree with extra leaves cannot dispense beyond cartonSize", async () => {
    const { registry, mfg1, dist1, pharm1 } = await loadFixture(deployFixture);
    const code = "CTN-EVIL-001";
    const serials = Array.from({ length: 12 }, (_, i) => `EVIL-${String(i).padStart(3, "0")}`);
    const m = buildMerkleFromEntries(serials.map((s) => [code, s])); // 12 leaves for a carton of size 10
    const now = await time.latest();
    await registry.connect(mfg1).registerBatch(1, "EVIL", now - 10, now + YEAR, 10, m.root, "cid", [code]);
    const id = ethers.id(code);
    await moveTo(registry, mfg1, dist1, [id]);
    await moveTo(registry, dist1, pharm1, [id]);
    for (let i = 0; i < 10; i++) {
      await registry.connect(pharm1).dispenseBox(id, serials[i], m.proofFor(code, serials[i]));
    }
    expect((await registry.getCarton(id)).dispensedCount).to.equal(10);
    await expect(registry.connect(pharm1).dispenseBox(id, serials[10], m.proofFor(code, serials[10])))
      .to.be.revertedWith("PR: carton fully dispensed");
  });

  it("19. dual-authority recall: manufacturer, admin, other manufacturer denied, suspended ok, revoked denied", async () => {
    const { registry, admin, mfg1, mfg2 } = await loadFixture(deployFixture);
    const mk = (tag) => makeBatch(registry, mfg1, { productId: 1, size: 10, tag, nCartons: 1 });
    const a = await mk("R1");
    const b = await mk("R2");
    const c = await mk("R3");
    const d = await mk("R4");
    // manufacturer recalls own batch
    await expect(registry.connect(mfg1).recallBatch(a.batchId, "contamination"))
      .to.emit(registry, "BatchStatusChanged").withArgs(a.batchId, BStatus.Active, BStatus.Recalled, "contamination", mfg1.address);
    let batch = await registry.getBatch(a.batchId);
    expect(batch.status).to.equal(BStatus.Recalled);
    expect(batch.recalledBy).to.equal(mfg1.address);
    expect(batch.statusReason).to.equal("contamination");
    // admin recall
    await registry.connect(admin).recallBatch(b.batchId, "regulator emergency");
    batch = await registry.getBatch(b.batchId);
    expect(batch.recalledBy).to.equal(admin.address);
    // other manufacturer denied
    await expect(registry.connect(mfg2).recallBatch(c.batchId, "sabotage")).to.be.revertedWith("PR: not authorized to recall");
    // empty reason and already recalled
    await expect(registry.connect(mfg1).recallBatch(c.batchId, "")).to.be.revertedWith("PR: empty reason");
    await expect(registry.connect(mfg1).recallBatch(a.batchId, "again")).to.be.revertedWith("PR: batch not active");
    await expect(registry.connect(mfg1).recallBatch(999, "x")).to.be.revertedWith("PR: batch does not exist");
    // suspended manufacturer can still recall
    await registry.suspendParticipant(mfg1.address, "audit");
    await registry.connect(mfg1).recallBatch(c.batchId, "safety");
    expect((await registry.getBatch(c.batchId)).status).to.equal(BStatus.Recalled);
    // revoked manufacturer cannot recall, admin still can
    await registry.revokeParticipant(mfg1.address, "fraud");
    await expect(registry.connect(mfg1).recallBatch(d.batchId, "late")).to.be.revertedWith("PR: manufacturer revoked");
    await registry.connect(admin).recallBatch(d.batchId, "regulator after revocation");
    expect((await registry.getBatch(d.batchId)).status).to.equal(BStatus.Recalled);
  });

  it("20. invalidate: manufacturer-only, admin cannot, not twice, recalled batch cannot be invalidated", async () => {
    const { registry, admin, mfg1, mfg2 } = await loadFixture(deployFixture);
    const a = await makeBatch(registry, mfg1, { productId: 1, size: 10, tag: "I1", nCartons: 1 });
    const b = await makeBatch(registry, mfg1, { productId: 1, size: 10, tag: "I2", nCartons: 1 });
    await expect(registry.connect(admin).invalidateBatch(a.batchId, "x")).to.be.revertedWith("PR: not batch manufacturer");
    await expect(registry.connect(mfg2).invalidateBatch(a.batchId, "x")).to.be.revertedWith("PR: not batch manufacturer");
    await expect(registry.connect(mfg1).invalidateBatch(a.batchId, "")).to.be.revertedWith("PR: empty reason");
    await expect(registry.connect(mfg1).invalidateBatch(a.batchId, "printing error"))
      .to.emit(registry, "BatchStatusChanged").withArgs(a.batchId, BStatus.Active, BStatus.Invalid, "printing error", mfg1.address);
    expect((await registry.getBatch(a.batchId)).status).to.equal(BStatus.Invalid);
    await expect(registry.connect(mfg1).invalidateBatch(a.batchId, "twice")).to.be.revertedWith("PR: batch not active");
    await registry.connect(mfg1).recallBatch(b.batchId, "recall first");
    await expect(registry.connect(mfg1).invalidateBatch(b.batchId, "too late")).to.be.revertedWith("PR: batch not active");
    await expect(registry.connect(mfg1).invalidateBatch(404, "x")).to.be.revertedWith("PR: batch does not exist");
  });

  for (const mode of ["recalled", "invalid"]) {
    it(`21${mode === "recalled" ? "a" : "b"}. ${mode} batch: propose, accept and dispense all revert`, async () => {
      const { registry, admin, mfg1, dist1, pharm1 } = await loadFixture(deployFixture);
      const b = await makeBatch(registry, mfg1, { productId: 1, size: 10, tag: "RB", nCartons: 3 });
      const [c1, c2, c3] = b.ids;
      await moveTo(registry, mfg1, dist1, [c1]);
      await moveTo(registry, dist1, pharm1, [c1]);
      const pending = await propose(registry, mfg1, dist1, [c2]);
      if (mode === "recalled") await registry.connect(admin).recallBatch(b.batchId, "recall");
      else await registry.connect(mfg1).invalidateBatch(b.batchId, "invalid");
      const bx = b.box(0, 0);
      await expect(registry.connect(mfg1).proposeTransfer(dist1.address, [c3])).to.be.revertedWith("PR: batch not active");
      await expect(registry.connect(dist1).acceptProposal(pending)).to.be.revertedWith("PR: batch not active");
      await expect(registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof)).to.be.revertedWith("PR: batch not active");
      const r = await registry.verifyBox(c1, bx.serial, bx.proof);
      expect(r.batch.status).to.equal(mode === "recalled" ? BStatus.Recalled : BStatus.Invalid);
    });
  }

  it("22. expiry: propose, accept and dispense revert after expiry; isBatchExpired and verifyBox.batchExpired are true", async () => {
    const { registry, mfg1, dist1, pharm1 } = await loadFixture(deployFixture);
    const now = await time.latest();
    const b = await makeBatch(registry, mfg1, { productId: 1, size: 10, tag: "EXP", nCartons: 3, expiry: now + 5000 });
    const [c1, c2, c3] = b.ids;
    await moveTo(registry, mfg1, dist1, [c1]);
    await moveTo(registry, dist1, pharm1, [c1]);
    const pending = await propose(registry, mfg1, dist1, [c2]);
    expect(await registry.isBatchExpired(b.batchId)).to.equal(false);
    await time.increaseTo(b.expiry + 1);
    const bx = b.box(0, 0);
    expect(await registry.isBatchExpired(b.batchId)).to.equal(true);
    await expect(registry.connect(mfg1).proposeTransfer(dist1.address, [c3])).to.be.revertedWith("PR: batch expired");
    await expect(registry.connect(dist1).acceptProposal(pending)).to.be.revertedWith("PR: batch expired");
    await expect(registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof)).to.be.revertedWith("PR: batch expired");
    const r = await registry.verifyBox(c1, bx.serial, bx.proof);
    expect(r.batchExpired).to.equal(true);
    expect(r.proofValid).to.equal(true);
  });

  it("23. manufacturer suspended -> O(1) block of propose/accept/dispense; reinstate restores; revoked is permanent", async () => {
    const { registry, mfg1, dist1, pharm1, pharm2 } = await loadFixture(deployFixture);
    const b = await makeBatch(registry, mfg1, { productId: 1, size: 10, tag: "MS", nCartons: 4 });
    const [c1, c2, c3, c4] = b.ids;
    await moveTo(registry, mfg1, dist1, [c1, c2, c3, c4]);
    await moveTo(registry, dist1, pharm1, [c1]);
    const pending = await propose(registry, dist1, pharm2, [c2]); // sender is the distributor: survives mfg suspension
    const bx = b.box(0, 0);

    await registry.suspendParticipant(mfg1.address, "audit");
    await expect(registry.connect(dist1).proposeTransfer(pharm1.address, [c3])).to.be.revertedWith("PR: manufacturer not active");
    await expect(registry.connect(pharm2).acceptProposal(pending)).to.be.revertedWith("PR: manufacturer not active");
    await expect(registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof)).to.be.revertedWith("PR: manufacturer not active");

    await registry.reinstateParticipant(mfg1.address);
    await registry.connect(pharm2).acceptProposal(pending);
    await registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof);
    await registry.connect(dist1).proposeTransfer(pharm1.address, [c3]);
    expect((await registry.getCarton(c2)).currentHolder).to.equal(pharm2.address);

    await registry.revokeParticipant(mfg1.address, "fraud");
    const bx2 = b.box(0, 1);
    await expect(registry.connect(pharm1).dispenseBox(c1, bx2.serial, bx2.proof)).to.be.revertedWith("PR: manufacturer not active");
    await expect(registry.connect(dist1).proposeTransfer(pharm1.address, [c4])).to.be.revertedWith("PR: manufacturer not active");
    await expect(registry.reinstateParticipant(mfg1.address)).to.be.revertedWith("PR: participant not suspended");
  });

  it("24. reject and cancel still work after batch recalled / carton quarantined / batch expired (no wedging)", async () => {
    const { registry, admin, mfg1, dist1, dist2 } = await loadFixture(deployFixture);
    const now = await time.latest();
    const b = await makeBatch(registry, mfg1, { productId: 1, size: 10, tag: "WG", nCartons: 3 });
    const short = await makeBatch(registry, mfg1, { productId: 1, size: 10, tag: "WS", nCartons: 1, expiry: now + 5000 });
    const p1 = await propose(registry, mfg1, dist1, [b.ids[0]]);
    const p2 = await propose(registry, mfg1, dist2, [b.ids[1]]);
    const p3 = await propose(registry, mfg1, dist1, [short.ids[0]]);
    const p4 = await propose(registry, mfg1, dist2, [b.ids[2]]);

    // quarantined -> accept blocked, reject works
    await registry.quarantineCartons([b.ids[0]], "suspect");
    await expect(registry.connect(dist1).acceptProposal(p1)).to.be.revertedWith("PR: carton quarantined");
    await registry.connect(dist1).rejectProposal(p1);
    expect((await registry.getCarton(b.ids[0])).pendingProposalId).to.equal(0);

    // recalled -> accept blocked, reject/cancel work
    await registry.connect(admin).recallBatch(b.batchId, "recall");
    await expect(registry.connect(dist2).acceptProposal(p2)).to.be.revertedWith("PR: batch not active");
    await registry.connect(dist2).rejectProposal(p2);
    await registry.connect(mfg1).cancelProposal(p4);

    // expired -> accept blocked, cancel works
    await time.increaseTo(short.expiry + 1);
    await expect(registry.connect(dist1).acceptProposal(p3)).to.be.revertedWith("PR: batch expired");
    await registry.connect(mfg1).cancelProposal(p3);
    for (const id of [b.ids[0], b.ids[1], b.ids[2], short.ids[0]]) {
      expect((await registry.getCarton(id)).pendingProposalId).to.equal(0);
    }
    expect(await registry.getOpenProposalIds(mfg1.address)).to.have.length(0);
  });

  it("25. suspension auto-cancels open proposals (as sender and as recipient), unlocks cartons, emits events", async () => {
    const { registry, mfg1, mfg2, dist1, pharm1, pharm2 } = await loadFixture(deployFixture);
    const b = await makeBatch(registry, mfg1, { productId: 1, size: 10, tag: "AC", nCartons: 4 });
    const b2 = await makeBatch(registry, mfg2, { productId: 2, size: 20, tag: "AD", nCartons: 1 });
    const [c1, c2, c3, c4] = b.ids;
    // dist1 holds c1, c2 (accepted); c3 incoming (recipient), c4 to dist1 too
    await moveTo(registry, mfg1, dist1, [c1, c2]);
    const inbound = await propose(registry, mfg1, dist1, [c3]);   // dist1 is recipient
    const inbound2 = await propose(registry, mfg2, dist1, [b2.ids[0]]); // dist1 is recipient (other mfg)
    const out1 = await propose(registry, dist1, pharm1, [c1]);    // dist1 is sender
    const out2 = await propose(registry, dist1, pharm2, [c2]);    // dist1 is sender
    expect(await registry.getOpenProposalIds(dist1.address)).to.have.length(4);
    expect(await registry.getOpenProposalIds(mfg1.address)).to.have.length(1);

    const tx = registry.suspendParticipant(dist1.address, "audit");
    await expect(tx).to.emit(registry, "ParticipantStatusChanged").withArgs(dist1.address, Status.Active, Status.Suspended, "audit", (await ethers.getSigners())[0].address);
    for (const [pid, s, r] of [[inbound, mfg1, dist1], [inbound2, mfg2, dist1], [out1, dist1, pharm1], [out2, dist1, pharm2]]) {
      await expect(tx).to.emit(registry, "ProposalCancelled").withArgs(pid, s.address, r.address, anyValue, "Participant suspended");
      expect((await registry.getProposal(pid)).status).to.equal(PStatus.Cancelled);
    }
    for (const id of [c1, c2, c3, b2.ids[0]]) expect((await registry.getCarton(id)).pendingProposalId).to.equal(0);
    expect(await registry.getOpenProposalIds(dist1.address)).to.have.length(0);
    expect(await registry.getOpenProposalIds(mfg1.address)).to.have.length(0);
    expect(await registry.getOpenProposalIds(mfg2.address)).to.have.length(0);
    expect(await registry.getOpenProposalIds(pharm1.address)).to.have.length(0);
    expect(await registry.getOpenProposalIds(pharm2.address)).to.have.length(0);
    // history keeps everything
    expect(await registry.getProposalsByParticipant(dist1.address)).to.have.length(5);
    // cartons are freely re-proposable by their holders after unlock
    await registry.connect(mfg1).proposeTransfer((await ethers.getSigners())[6].address, [c3]);
  });

  it("26. revocation auto-cancels too; reinstate on Revoked or Active reverts", async () => {
    const { registry, mfg1, dist1, pharm1 } = await loadFixture(batchFixture);
    const { b1 } = await loadFixture(batchFixture);
    const [c1, c2] = b1.ids;
    const p1 = await propose(registry, mfg1, dist1, [c1]);
    await moveTo(registry, mfg1, dist1, [c2]);
    const p3 = await propose(registry, dist1, pharm1, [c2]);
    await expect(registry.revokeParticipant(dist1.address, "license revoked"))
      .to.emit(registry, "ProposalCancelled").withArgs(p1, mfg1.address, dist1.address, anyValue, "Participant revoked")
      .and.to.emit(registry, "ProposalCancelled").withArgs(p3, dist1.address, pharm1.address, anyValue, "Participant revoked");
    expect((await registry.getParticipant(dist1.address)).status).to.equal(Status.Revoked);
    expect(await registry.getOpenProposalIds(dist1.address)).to.have.length(0);
    expect((await registry.getCarton(c1)).pendingProposalId).to.equal(0);
    expect((await registry.getCarton(c2)).pendingProposalId).to.equal(0);
    await expect(registry.reinstateParticipant(dist1.address)).to.be.revertedWith("PR: participant not suspended");
    await expect(registry.reinstateParticipant(mfg1.address)).to.be.revertedWith("PR: participant not suspended");
    await expect(registry.suspendParticipant(dist1.address, "x")).to.be.revertedWith("PR: participant not active");
    await expect(registry.revokeParticipant(dist1.address, "x")).to.be.revertedWith("PR: cannot revoke");
    await expect(registry.suspendParticipant(ethers.Wallet.createRandom().address, "x")).to.be.revertedWith("PR: participant not active");
  });

  it("27. past-suspended distributor: dispense still allowed, verifyBox.flaggedPastHolders == [D1]", async () => {
    const { registry, mfg1, dist1, dist2, pharm1, b1 } = await loadFixture(batchFixture);
    const [c1] = b1.ids;
    await moveTo(registry, mfg1, dist1, [c1]);
    await moveTo(registry, dist1, dist2, [c1]);
    await moveTo(registry, dist2, pharm1, [c1]);
    const bx = b1.box(0, 0);
    let r = await registry.verifyBox(c1, bx.serial, bx.proof);
    expect(r.flaggedPastHolders.length).to.equal(0);
    await registry.suspendParticipant(dist1.address, "suspicious activity");
    r = await registry.verifyBox(c1, bx.serial, bx.proof);
    expect(Array.from(r.flaggedPastHolders)).to.deep.equal([dist1.address]);
    expect(r.holderHistoryInfo.length).to.equal(4);
    expect(r.holderHistoryInfo[1].status).to.equal(Status.Suspended);
    await expect(registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof)).to.emit(registry, "BoxDispensed");
    // revoked past holders are flagged too; manufacturer (index 0) is never flagged here
    await registry.revokeParticipant(dist2.address, "fraud");
    const bx2 = b1.box(0, 1);
    r = await registry.verifyBox(c1, bx2.serial, bx2.proof);
    expect(Array.from(r.flaggedPastHolders)).to.have.members([dist1.address, dist2.address]);
    expect(r.flaggedPastHolders.length).to.equal(2);
  });

  it("28. admin quarantine overrides: dispense & propose revert; unquarantine restores; non-admin denied", async () => {
    const { registry, mfg1, dist1, pharm1, attacker, b1 } = await loadFixture(batchFixture);
    const [c1, c2] = b1.ids;
    await moveTo(registry, mfg1, dist1, [c1]);
    await moveTo(registry, dist1, pharm1, [c1]);
    const bx = b1.box(0, 0);
    await expect(registry.connect(attacker).quarantineCartons([c1], "x")).to.be.revertedWith("PR: caller is not admin");
    await expect(registry.connect(mfg1).quarantineCartons([c1], "x")).to.be.revertedWith("PR: caller is not admin");
    await expect(registry.quarantineCartons([c1, c2], "tampering confirmed"))
      .to.emit(registry, "CartonsQuarantined").withArgs([c1, c2], "tampering confirmed", anyValue);
    const car = await registry.getCarton(c1);
    expect(car.quarantined).to.equal(true);
    expect(car.quarantineReason).to.equal("tampering confirmed");
    await expect(registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof)).to.be.revertedWith("PR: carton quarantined");
    await expect(registry.connect(mfg1).proposeTransfer(dist1.address, [c2])).to.be.revertedWith("PR: carton quarantined");
    await expect(registry.quarantineCartons([], "x")).to.be.revertedWith("PR: bad carton count");
    await expect(registry.quarantineCartons([ethers.id("nope")], "x")).to.be.revertedWith("PR: carton does not exist");
    await expect(registry.unquarantineCartons([c1, c2])).to.emit(registry, "CartonsUnquarantined").withArgs([c1, c2], anyValue);
    expect((await registry.getCarton(c1)).quarantineReason).to.equal("");
    await registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof);
    await registry.connect(mfg1).proposeTransfer(dist1.address, [c2]);
  });

  it("29. RESTRICTED: suspended distributor cannot propose/accept; suspended pharmacy cannot dispense", async () => {
    const { registry, mfg1, dist1, pharm1, b1 } = await loadFixture(batchFixture);
    const [c1, c2] = b1.ids;
    await moveTo(registry, mfg1, dist1, [c1]);
    await moveTo(registry, dist1, pharm1, [c1]);
    await moveTo(registry, mfg1, dist1, [c2]);
    await registry.suspendParticipant(dist1.address, "audit");
    await expect(registry.connect(dist1).proposeTransfer(pharm1.address, [c2])).to.be.revertedWith("PR: caller cannot send cartons");
    await expect(registry.connect(mfg1).proposeTransfer(dist1.address, [ethers.id("x")])).to.be.revertedWith("PR: invalid recipient");
    await registry.suspendParticipant(pharm1.address, "audit");
    const bx = b1.box(0, 0);
    await expect(registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof)).to.be.revertedWith("PR: caller is not active pharmacy");
    expect((await registry.verifyBox(c1, bx.serial, bx.proof)).currentHolderInfo.status).to.equal(Status.Suspended);
    await registry.reinstateParticipant(pharm1.address);
    await registry.connect(pharm1).dispenseBox(c1, bx.serial, bx.proof);
  });

  it("30. open-proposal cap (MAX_OPEN_PROPOSALS_PER_PARTICIPANT) is enforced for sender and recipient", async () => {
    const { registry, mfg1, mfg2, dist1 } = await loadFixture(deployFixture);
    const big = await makeBatch(registry, mfg1, { productId: 1, size: 10, tag: "CAP", nCartons: 21 });
    const other = await makeBatch(registry, mfg2, { productId: 2, size: 20, tag: "CAQ", nCartons: 1 });
    // sender cap: mfg1 -> 20 distinct recipients is impractical, so use one recipient with 20 proposals
    for (let i = 0; i < 20; i++) await registry.connect(mfg1).proposeTransfer(dist1.address, [big.ids[i]]);
    expect(await registry.getOpenProposalIds(mfg1.address)).to.have.length(20);
    await expect(registry.connect(mfg1).proposeTransfer(dist1.address, [big.ids[20]])).to.be.revertedWith("PR: sender open proposal cap");
    // recipient cap: dist1 already has 20 incoming, another sender is refused
    await expect(registry.connect(mfg2).proposeTransfer(dist1.address, [other.ids[0]])).to.be.revertedWith("PR: recipient open proposal cap");
    // closing one frees a slot (swap-and-pop keeps the list consistent)
    await registry.connect(dist1).rejectProposal(3);
    expect(await registry.getOpenProposalIds(dist1.address)).to.have.length(19);
    await registry.connect(mfg2).proposeTransfer(dist1.address, [other.ids[0]]);
    expect(await registry.getOpenProposalIds(dist1.address)).to.have.length(20);
    // list integrity: every remaining id is an open proposal
    for (const id of await registry.getOpenProposalIds(dist1.address)) {
      expect((await registry.getProposal(id)).status).to.equal(PStatus.Proposed);
    }
  });

  it("31. computeLeaf / computeBoxKey / cartonIdOf match ethers and StandardMerkleTree.leafHash", async () => {
    const { registry, b1 } = await loadFixture(batchFixture);
    const code = b1.codes[1];
    const serial = b1.serials[13];
    const id = ethers.id(code);
    expect(await registry.cartonIdOf(code)).to.equal(id);
    const boxKey = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["bytes32", "string"], [id, serial]));
    expect(await registry.computeBoxKey(id, serial)).to.equal(boxKey);
    const leaf = StandardMerkleTree.of([[id, serial]], ["bytes32", "string"]).leafHash([id, serial]);
    expect(await registry.computeLeaf(id, serial)).to.equal(leaf);
    expect(leaf).to.equal(ethers.keccak256(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["bytes32", "string"], [id, serial]))));
    expect(b1.m.tree.leafHash([id, serial])).to.equal(leaf);
    // contract-side cartonId equals the stored one
    expect((await registry.getCarton(id)).cartonId).to.equal(id);
    expect(await registry.getBatchCartonIds(b1.batchId)).to.deep.equal(b1.ids);
    expect(await registry.getAllCartonIds()).to.deep.equal(b1.ids);
  });
});
