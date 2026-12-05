# PharmaChain — Architecture & Implementation Plan

**Course:** Introduction to Blockchain Lab (2026/2027), ENSIA — Dr. Noureddine Lasla & Dr. Karim Lounis
**Proposal #2:** Pharmaceutical Anti-Counterfeit Verification
**Team:** BAATCHIA Abderrahmane, GARAMIDA Adel Abderraouf, BOUZOUL Mehdi — Group 10, Section 2

This document is the single source of truth for every implementation agent. Where it conflicts with
`Pharmaceutical_Anti_Counterfeit_Design_Decisions.pdf`, this document wins (the master prompt's locked
decisions supersede the design record's open items).

---

## 0. Phase-0 audit: gaps found and how they are resolved

| # | Gap / risk found | Resolution (locked) |
|---|---|---|
| A1 | Design record leaves **proof discovery** open: QR carries only `(cartonCode, serial)`, so how does a verifier find the proof file? | The batch stores `proofCid` **on-chain**. Verifier: `cartonId = id(cartonCode)` → `getCarton(cartonId).batchId` → `getBatch(batchId).proofCid` → `GET /api/replica1/proofs/<cid>?cartonId=&serial=` → on failure Replica 2. The chain is the manifest. |
| A2 | Manufacturer usually opens the app at `localhost:5173`; a QR encoding `http://localhost:5173/...` is useless to a phone. | Backend exposes `GET /api/network-info` (LAN IPv4 list). QR generator uses `window.location.host` unless the hostname is `localhost`/`127.0.0.1`, in which case it substitutes the first LAN IP (selectable dropdown when several). |
| A3 | Restarting Hardhat wipes the chain but `sql.js` still holds serials → every re-import shows false duplicates. | Backend stores `contractAddress` + `deployBlockHash` in a `meta` table. On startup (and on contract.json mtime change), if they differ from `config/contract.json`, the old DB is renamed to `data/importer.<timestamp>.bak.sqlite` and a fresh DB is created. Also a root `npm run reset:data`. RUNBOOK documents MetaMask "Clear activity tab data". |
| A4 | Pending reservations auto-expire after 15 min, but the MetaMask tx may still land later → serials could be reserved twice. | **Lazy on-chain reconcile:** before purging an expired `pending` prepare, the backend reads `getCarton(firstCartonId)`; if registered with the same `merkleRoot`, it is auto-promoted to `committed` instead of purged. `confirm` likewise verifies on-chain before committing. |
| A5 | A replica could be corrupted or lie. | (a) Replica read path re-hashes the file and compares to the CID (mismatch → 502, failover). (b) Frontend tries the other replica on `found:false` or on `proofValid=false`. (c) Final authority is always `MerkleProof.verify` against the on-chain root. |
| A6 | Case/whitespace ambiguity changes `keccak256`. | Canonical form everywhere: `trim()` + ASCII uppercase for **both** `cartonCode` and `serial`. Frontend canonicalises manual input and URL params before hashing. |
| A7 | Solidity auto-getters for structs omit dynamic arrays (`holderHistory`, `cartonIds`). | Explicit `getX()` view functions returning full `memory` structs. |
| A8 | Large `verifyBox` return struct → "stack too deep" / 24 KB size limit. | `viaIR: true`, optimizer `runs: 200`. Result returned as one `VerifyResult` struct. If bytecode still > 24 KB, set `allowUnlimitedContractSize: true` on the `hardhat` network and document it (local demo chain only). |
| A9 | `BatchStatus.Active == 0` and `ProposalStatus.Proposed == 0` are the default values of non-existent records. | Existence is always checked by id: `batches[id].batchId != 0`, `proposals[id].proposalId != 0`, `cartons[id].batchId != 0`, `products[id].productId != 0`. IDs start at 1. |
| A10 | Duplicate cartonIds in one proposal / one batch. | Proposal: second occurrence fails the `pendingProposalId == 0` check (explicit test). Batch: contract writes each carton immediately, so the second duplicate fails `batchId == 0`. |
| A11 | "Bounded" auto-cancel needs an actual bound. | `MAX_OPEN_PROPOSALS_PER_PARTICIPANT = 20` (enforced for sender and recipient at propose time). Worst case suspend = 20 × 25 = 500 carton unlocks, well under the 30 M block gas limit. |
| A12 | Registering an already-expired batch. | `registerBatch` requires `expiryDate > block.timestamp` and `expiryDate > mfgDate`. |
| A13 | Open item: may a revoked manufacturer still recall? | No (locked): recall allowed for registering manufacturer while `Active` or `Suspended`; `Revoked` manufacturer cannot recall — the Regulator (`ADMIN_ROLE`) can. |
| A14 | Open item: carton-size wording. | Carton size is fixed **per manufacturer** at registration (`Participant.cartonSize`), copied into each batch and carton. `boxCount % cartonSize == 0`. |
| A15 | Carton codes of two batches could collide (`CTN-B1-001`). | `cartonCode = CTN-<PREFIX>-<NNN>` where `PREFIX` = canonical batch number. Backend rejects collisions (409 `CARTON_CODE_COLLISION`) using its `carton_codes` table; contract independently reverts on any reused `cartonId`. |
| A16 | UI must show readable revert reasons. | All custom checks use `require(cond, "PR: <reason>")` string reverts (including a custom `onlyAdmin` modifier instead of OZ `onlyRole`, which uses custom errors). Frontend decodes `reason`/`shortMessage`, plus `interface.parseError` as fallback. |
| A17 | Participant-registration edge cases. | Revert on zero address, role `None`, already-registered account (status != `Unregistered`), Manufacturer with `cartonSize == 0`, non-Manufacturer with `cartonSize != 0`, empty display name. Roles are immutable; `Revoked` is permanent. |
| A18 | Reentrancy / value transfer. | Contract has no external calls, is non-payable, has no `receive`/`fallback`. No currency, no tokens. |
| A19 | Phones block camera on plain-HTTP LAN origins. | QR encodes a plain URL; the phone's native camera opens `/verify?carton=&serial=` which auto-verifies. In-page `html5-qrcode` camera works on `localhost`; image-upload scan and manual entry work everywhere. |
| A20 | Interop test needs a chain. | Backend test suite spawns its own `hardhat node` on `127.0.0.1:8546`, deploys from the compiled artifact, and runs Express in-process — fully self-contained, independent from the demo chain on 8545. |

---

## 1. Repository layout

```
baatchia/
├─ package.json                 # root: Hardhat project + orchestration scripts
├─ hardhat.config.js
├─ contracts/PharmaRegistry.sol
├─ scripts/
│  ├─ deploy.js                 # exports deployAndExport(); CLI: deploy + export ABI/address
│  ├─ seed.js                   # deploy + 5 roles + 2 products, prints keys
│  ├─ seed-demo-batch.js        # optional: batch via running backend + sample custody moves
│  └─ reset-data.js             # wipes backend/data + backend/storage (demo reset)
├─ test/PharmaRegistry.test.js  # ≥ 25 Mocha/Chai tests
├─ backend/
│  ├─ package.json
│  ├─ src/{index.js,app.js,config.js,db.js,csv.js,merkle.js,replicas.js,chain.js,ipfs.js}
│  ├─ config/contract.json      # written by deploy
│  ├─ data/importer.sqlite      # sql.js persisted DB (gitignored)
│  ├─ storage/replica1/<cid>.json , storage/replica2/<cid>.json
│  └─ test/{csv.test.js,api.test.js,interop.test.js}
├─ frontend/
│  ├─ package.json, vite.config.js, index.html
│  └─ src/{main.jsx,App.jsx,config/{contract.json,network.js},lib/*,components/*,pages/*}
├─ docs/Report_PharmaChain_Group10_S2.pdf, docs/Presentation_PharmaChain_Group10_S2.pdf
├─ ARCHITECTURE_AND_PLAN.md, README.md, DEMO_RUNBOOK.md
```

### 1.1 Pinned stack
- Root: `hardhat@^2.22.0`, `@nomicfoundation/hardhat-toolbox@^5.0.0`, `@openzeppelin/contracts@^5.0.0`, `@openzeppelin/merkle-tree@^1.0.0` (tests), CommonJS.
- Solidity `0.8.24` compiler (pragma `^0.8.20`), optimizer on, `runs: 200`, `viaIR: true`.
- Backend: `express`, `cors`, `sql.js`, `@openzeppelin/merkle-tree`, `ethers@^6`. CommonJS. Tests with built-in `node --test`. **No `better-sqlite3`, no native addons.**
- Frontend: React + Vite + Tailwind CSS (v4 via `@tailwindcss/vite`) + `ethers@^6` + `lucide-react` + `qrcode.react` + `html5-qrcode` + `react-router-dom`.

### 1.2 Root `package.json` scripts (cross-platform, no `&&`-dependent shell tricks beyond npm)
```
"install:all":   "npm install && npm --prefix backend install && npm --prefix frontend install",
"compile":       "hardhat compile",
"test:contracts":"hardhat test",
"test:backend":  "npm --prefix backend test",
"test:all":      "npm run test:contracts && npm run test:backend",
"start:chain":   "hardhat node --hostname 0.0.0.0",
"deploy:seed":   "hardhat run scripts/seed.js --network localhost",
"seed:demo":     "node scripts/seed-demo-batch.js",
"start:backend": "npm --prefix backend start",
"start:frontend":"npm --prefix frontend run dev",
"build:frontend":"npm --prefix frontend run build",
"reset:data":    "node scripts/reset-data.js"
```

---

## 2. Smart contract — `contracts/PharmaRegistry.sol` (exact interface)

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

contract PharmaRegistry is AccessControl {
  bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");
  uint256 public constant MAX_CARTONS_PER_BATCH = 50;
  uint256 public constant MAX_CARTONS_PER_PROPOSAL = 25;
  uint256 public constant MAX_BOXES_PER_CSV = 5000;
  uint256 public constant MAX_OPEN_PROPOSALS_PER_PARTICIPANT = 20;
  uint256 public constant MAX_CARTONS_PER_QUARANTINE = 50;

  enum Role { None, Manufacturer, Distributor, Pharmacy }
  enum AccountStatus { Unregistered, Active, Suspended, Revoked }
  enum BatchStatus { Active, Recalled, Invalid }
  enum ProposalStatus { Proposed, Accepted, Rejected, Cancelled }

  struct Participant { address account; Role role; AccountStatus status; string displayName;
                       uint256 cartonSize; uint64 registeredAt; uint64 updatedAt; }
  struct Product { uint256 productId; string medicineName; string dosageForm; address manufacturer; }
  struct Batch { uint256 batchId; uint256 productId; string batchNumber; uint64 mfgDate; uint64 expiryDate;
                 uint256 declaredBoxCount; uint256 cartonSize; bytes32 merkleRoot; string proofCid;
                 address manufacturer; BatchStatus status; string statusReason; address recalledBy;
                 uint64 registeredAt; uint64 statusUpdatedAt; }
  struct Carton { bytes32 cartonId; string cartonCode; uint256 batchId; uint256 cartonSize;
                  uint256 dispensedCount; address currentHolder; uint256 pendingProposalId;
                  bool quarantined; string quarantineReason; address[] holderHistory; }
  struct TransferProposal { uint256 proposalId; address sender; address recipient; bytes32[] cartonIds;
                            ProposalStatus status; uint64 createdAt; uint64 resolvedAt; }
  struct DispenseRecord { bool isDispensed; address pharmacy; uint64 dispensedAt; }
  struct VerifyResult {
    bool cartonExists; bool proofValid; bool isDispensed; bool batchExpired;
    DispenseRecord dispenseRecord; Carton carton; Batch batch; Product product;
    Participant currentHolderInfo; Participant manufacturerInfo; Participant dispensingPharmacyInfo;
    Participant[] holderHistoryInfo;      // one entry per carton.holderHistory address, same order
    address[] flaggedPastHolders;         // see rule R7
  }

  mapping(address => Participant) public participants;   address[] public participantAddresses;
  mapping(uint256 => Product) public products;           uint256 public productCount;
  mapping(uint256 => Batch) public batches;              uint256 public batchCount;
  mapping(bytes32 => Carton) public cartons;             bytes32[] public allCartonIds;
  mapping(uint256 => bytes32[]) private batchCartonIds;
  mapping(uint256 => TransferProposal) public proposals; uint256 public proposalCount;
  mapping(bytes32 => DispenseRecord) public dispensedBoxes;
  mapping(address => uint256[]) private activeProposalIdsByParticipant;   // swap-and-pop
  mapping(address => mapping(uint256 => uint256)) private activeProposalIndex; // index+1
  mapping(address => uint256[]) private proposalHistoryByParticipant;     // all proposals ever

  constructor() { _grantRole(DEFAULT_ADMIN_ROLE, msg.sender); _grantRole(ADMIN_ROLE, msg.sender); }
```

### 2.1 Write functions (all revert with `"PR: ..."` strings)

| Function | Caller | Key checks / effects |
|---|---|---|
| `registerParticipant(address account, Role role, string displayName, uint256 cartonSize)` | ADMIN_ROLE | A17 rules; sets `Active`; pushes `participantAddresses`; emits `ParticipantRegistered`. |
| `suspendParticipant(address account, string reason)` | ADMIN_ROLE | status must be `Active` → `Suspended`; auto-cancels every open proposal of `account` (as sender or recipient), unlocking cartons; emits `ParticipantStatusChanged` + one `ProposalCancelled` per proposal. |
| `revokeParticipant(address account, string reason)` | ADMIN_ROLE | status `Active` or `Suspended` → `Revoked` (permanent); same auto-cancel. |
| `reinstateParticipant(address account)` | ADMIN_ROLE | only `Suspended` → `Active`. |
| `registerProduct(string medicineName, string dosageForm) returns (uint256)` | Active Manufacturer | non-empty strings; emits `ProductRegistered`. |
| `registerBatch(uint256 productId, string batchNumber, uint64 mfgDate, uint64 expiryDate, uint256 declaredBoxCount, bytes32 merkleRoot, string proofCid, string[] cartonCodes) returns (uint256)` | Active Manufacturer **and** `products[productId].manufacturer == msg.sender` | product exists; non-empty batchNumber & proofCid; `merkleRoot != 0`; `expiryDate > mfgDate`; `expiryDate > block.timestamp`; `0 < cartonCodes.length <= 50`; `declaredBoxCount <= 5000`; `declaredBoxCount == cartonCodes.length * participants[msg.sender].cartonSize`; each code non-empty; `cartonId = keccak256(bytes(code))` computed **in the contract**; `cartons[cartonId].batchId == 0`; carton initialised with `currentHolder = msg.sender`, `holderHistory = [msg.sender]`, `cartonSize = manufacturer cartonSize`. Emits `BatchRegistered`. |
| `invalidateBatch(uint256 batchId, string reason)` | registering manufacturer while `Active` | batch exists and `Active`; non-empty reason; → `Invalid`; emits `BatchStatusChanged`. |
| `recallBatch(uint256 batchId, string reason)` | registering manufacturer while `Active` or `Suspended`, **or** ADMIN_ROLE | batch exists and `Active`; non-empty reason; → `Recalled`, `recalledBy = msg.sender`. Revoked manufacturer (without ADMIN_ROLE) reverts. |
| `quarantineCartons(bytes32[] cartonIds, string reason)` | ADMIN_ROLE | 1..50 ids, each exists; sets `quarantined=true`, reason; emits `CartonsQuarantined`. |
| `unquarantineCartons(bytes32[] cartonIds)` | ADMIN_ROLE | 1..50 ids, each exists; clears flag + reason; emits `CartonsUnquarantined`. |
| `proposeTransfer(address recipient, bytes32[] cartonIds) returns (uint256)` | Active Manufacturer or Distributor | recipient Active Distributor/Pharmacy; `recipient != msg.sender`; `1..25` cartons; open-proposal cap (A11) for both parties; per carton: exists, `currentHolder == msg.sender`, `pendingProposalId == 0`, `!quarantined`, batch `Active`, not expired, batch manufacturer `Active`. Reserves cartons; adds proposal to both active lists + histories; emits `ProposalCreated`. |
| `acceptProposal(uint256 proposalId)` | named recipient, `Active` | exists & `Proposed`; sender still `Active`; per carton re-validate: holder == sender, batch Active, unexpired, `!quarantined`, manufacturer `Active`. All-or-nothing. Sets holder, pushes history, clears pending, emits `CartonTransferred` per carton then `ProposalAccepted`. |
| `rejectProposal(uint256 proposalId)` | named recipient (any status) | exists & `Proposed`. **No batch/expiry/quarantine checks.** Unlocks; emits `ProposalRejected`. |
| `cancelProposal(uint256 proposalId)` | sender (any status) | exists & `Proposed`. **No batch/expiry/quarantine checks.** Unlocks; emits `ProposalCancelled(…, msg.sender, "Cancelled by sender")`. |
| `dispenseBox(bytes32 cartonId, string serialNumber, bytes32[] merkleProof)` | Active Pharmacy | the 8 guards below, in this order; sets `dispensedBoxes[boxKey]`, `dispensedCount++`; emits `BoxDispensed`. |

**Dispense guards (exact order & messages are the agent's choice but each must have its own `"PR: "` reason):**
1. caller `Active` and role `Pharmacy`; `carton.currentHolder == msg.sender` (carton must exist).
2. `carton.pendingProposalId == 0`.
3. `!carton.quarantined`.
4. `carton.dispensedCount < carton.cartonSize`.
5. `batch.status == Active` and `block.timestamp <= batch.expiryDate`.
6. `participants[batch.manufacturer].status == Active`.
7. `MerkleProof.verifyCalldata(proof, batch.merkleRoot, leaf)`.
8. `!dispensedBoxes[boxKey].isDispensed`.

### 2.2 View / pure functions
```
getParticipant(address) → Participant            getAllParticipants() → Participant[]
getProduct(uint256) → Product                     getAllProducts() → Product[]
getBatch(uint256) → Batch                          getAllBatches() → Batch[]
getBatchCartonIds(uint256) → bytes32[]            isBatchExpired(uint256) → bool
getCarton(bytes32) → Carton                        getCartonCount() → uint256
getAllCartonIds() → bytes32[]                      getCartonsByHolder(address) → Carton[]
getProposal(uint256) → TransferProposal            getProposalsByParticipant(address) → TransferProposal[]  (history, all statuses)
getOpenProposalIds(address) → uint256[]           getDispenseRecord(bytes32 boxKey) → DispenseRecord
cartonIdOf(string cartonCode) pure → bytes32       computeBoxKey(bytes32 cartonId, string serial) pure → bytes32
computeLeaf(bytes32 cartonId, string serial) pure → bytes32
verifyBox(bytes32 cartonId, string serialNumber, bytes32[] merkleProof) view → VerifyResult
```
`verifyBox` never reverts: unknown carton → `cartonExists=false`, everything else zero/empty.

### 2.3 Hashing (bit-exact across Solidity / backend / frontend / tests)
- `cartonId = keccak256(bytes(cartonCode))` ⇔ JS `ethers.id(cartonCode)`.
- Leaf: `keccak256(bytes.concat(keccak256(abi.encode(cartonId, serialNumber))))` ⇔ `StandardMerkleTree.of(values, ["bytes32","string"])` with `values[i] = [cartonId, canonicalSerial]`. **Never `abi.encodePacked`.**
- `boxKey = keccak256(abi.encode(cartonId, serialNumber))` ⇔ `ethers.keccak256(AbiCoder.defaultAbiCoder().encode(["bytes32","string"],[cartonId, serial]))`.
- Proof = `bytes32[]` from `tree.getProof([cartonId, serial])` (or by index).
- Note: the design record wrote `H(encode(Serial, CartonID))`; we lock the order `(cartonId, serial)`.

### 2.4 Events (exact)
```
ParticipantRegistered(address indexed account, Role role, string displayName, uint256 cartonSize)
ParticipantStatusChanged(address indexed account, AccountStatus oldStatus, AccountStatus newStatus, string reason, address indexed by)
ProductRegistered(uint256 indexed productId, address indexed manufacturer, string medicineName, string dosageForm)
BatchRegistered(uint256 indexed batchId, uint256 indexed productId, address indexed manufacturer, string batchNumber, bytes32 merkleRoot, string proofCid, uint256 cartonCount, uint256 declaredBoxCount)
BatchStatusChanged(uint256 indexed batchId, BatchStatus oldStatus, BatchStatus newStatus, string reason, address indexed by)
CartonsQuarantined(bytes32[] cartonIds, string reason, address indexed by)
CartonsUnquarantined(bytes32[] cartonIds, address indexed by)
ProposalCreated(uint256 indexed proposalId, address indexed sender, address indexed recipient, bytes32[] cartonIds)
ProposalAccepted(uint256 indexed proposalId, address indexed sender, address indexed recipient)
ProposalRejected(uint256 indexed proposalId, address indexed sender, address indexed recipient)
ProposalCancelled(uint256 indexed proposalId, address indexed sender, address indexed recipient, address cancelledBy, string reason)
CartonTransferred(bytes32 indexed cartonId, address indexed from, address indexed to, uint256 proposalId)
BoxDispensed(bytes32 indexed boxKey, bytes32 indexed cartonId, address indexed pharmacy, string serialNumber, uint64 dispensedAt)
```

### 2.5 State machines
- **Participant:** `Unregistered → Active` (register) ; `Active ⇄ Suspended` (suspend / reinstate) ; `Active|Suspended → Revoked` (terminal).
- **Batch:** `Active → Recalled` | `Active → Invalid` (both terminal). Expiry is derived (`block.timestamp > expiryDate`), never stored.
- **Proposal:** `Proposed → Accepted | Rejected | Cancelled` (all terminal).
- **Carton:** holder changes only via `acceptProposal`; `pendingProposalId` set by propose, cleared by accept/reject/cancel/auto-cancel; `quarantined` toggled by admin.
- **Box:** implicit `Undispensed → Dispensed` (terminal) keyed by `boxKey`.

### 2.6 Rule R7 — flagged past holders
`flaggedPastHolders` = distinct addresses in `carton.holderHistory[1 .. len-1]` (i.e. excluding index 0 = the manufacturer, which is covered by `manufacturerInfo`) that are **not** the current holder and whose status is `Suspended` or `Revoked`. Dispensing stays allowed; UI shows a red warning naming them. Current holder Suspended/Revoked ⇒ **RESTRICTED** (transfers/dispense blocked by the Active checks).

### 2.7 Required contract tests (`test/PharmaRegistry.test.js`, ≥ 25 `it` blocks, each distinct)
Helpers build trees with `@openzeppelin/merkle-tree` exactly as the backend does.
1. Deployer has ADMIN_ROLE + DEFAULT_ADMIN_ROLE; constants exposed.
2. Admin registers Manufacturer/Distributor/Pharmacy; events; `getAllParticipants`.
3. Registration edge cases revert (non-admin, zero addr, role None, duplicate, cartonSize rules, empty name).
4. Unauthorized (unregistered) account reverts on `registerProduct`, `registerBatch`, `proposeTransfer`, `dispenseBox`, `recallBatch`, admin functions.
5. Product ownership isolation: Manufacturer 2 cannot register a batch for Manufacturer 1's product.
6. Fixed per-manufacturer carton sizes (10 vs 20) stored in batch & cartons; wrong `declaredBoxCount` reverts.
7. Batch validation: expiry ≤ mfg, already-expired, zero root, empty codes, > 50 cartons, > 5000 boxes.
8. Duplicate carton code across batches reverts; duplicate within one batch reverts.
9. `verifyBox` returns `proofValid=true` for every leaf of a backend-style tree; forged serial / wrong carton / tampered proof → false; unknown carton → `cartonExists=false`.
10. Happy path: Manufacturer → Distributor → Pharmacy; `holderHistory` correct; `CartonTransferred` events.
11. Route rules: no self-transfer, no transfer to Manufacturer, Pharmacy cannot propose, unregistered recipient, non-holder cannot propose.
12. Carton already in pending proposal cannot be proposed again; duplicate id inside one proposal reverts; > 25 cartons reverts.
13. Only named recipient can accept/reject; only sender can cancel; double-resolve reverts.
14. Mid-transfer dispense blocked: while a Distributor→Pharmacy proposal is pending, the recipient pharmacy's `dispenseBox` reverts (it is not yet the holder), and after acceptance it succeeds. (Guard 2 is defence-in-depth: pharmacies cannot be senders, so a pharmacy-held carton never has a pending proposal; note this in a test comment.)
15. Dispense happy path; `BoxDispensed`; `verifyBox.isDispensed`; `dispensedCount` increments.
16. Double dispense of same `(carton, serial)` reverts (anti-cloning).
17. Forged proof / serial from another carton reverts on dispense.
18. Carton capacity: build a deliberately malicious tree with more leaves for one carton than `cartonSize`, dispense `cartonSize` boxes then the next reverts on capacity.
19. Dual-authority recall: manufacturer recall works; admin recall works with `recalledBy = admin`; other manufacturer cannot; suspended manufacturer can recall; revoked manufacturer cannot.
20. Invalidate: manufacturer-only; admin cannot invalidate; not twice; recalled batch cannot be invalidated.
21. Recalled/invalid batch: propose, accept and dispense all revert.
22. Expiry: after `time.increaseTo(expiry+1)` propose/accept/dispense revert; `isBatchExpired` true; `verifyBox.batchExpired` true.
23. Manufacturer suspended → O(1) block of propose/accept/dispense for its batches held by others; reinstate restores; revoked → permanent block.
24. Reject and cancel succeed on a proposal whose batch was recalled / carton quarantined / batch expired (no wedging).
25. Auto-cancel on suspension: open proposals (as sender and as recipient) cancelled, cartons unlocked, `ProposalCancelled` emitted, `getOpenProposalIds` empty.
26. Auto-cancel on revocation; reinstate on Revoked reverts; reinstate on Active reverts.
27. Past-suspended distributor: D1 hands to Pharmacy, D1 suspended → dispense **allowed**; `verifyBox.flaggedPastHolders == [D1]`.
28. Admin quarantine overrides → dispense & propose revert; unquarantine restores; non-admin cannot quarantine.
29. Current holder suspended (RESTRICTED): suspended distributor cannot propose; suspended pharmacy cannot dispense.
30. Open-proposal cap (`MAX_OPEN_PROPOSALS_PER_PARTICIPANT`) enforced.
31. `computeLeaf`/`computeBoxKey`/`cartonIdOf` match `ethers` + `StandardMerkleTree.leafHash`.

---

## 3. Off-chain backend — `backend/` (Express on `0.0.0.0:4000`)

### 3.1 Config (env with defaults)
`PORT=4000`, `HOST=0.0.0.0`, `RPC_URL=http://127.0.0.1:8545`, `DATA_DIR=backend/data`, `STORAGE_DIR=backend/storage`,
`CONTRACT_JSON=backend/config/contract.json`, `IPFS_API=http://127.0.0.1:5001`, `PENDING_TTL_MS=900000`, `FRONTEND_PORT=5173`.
`src/app.js` exports `createApp(config)` (returns `{ app, ctx }`) for tests; `src/index.js` listens.
`cors({ origin: "*" })`, `express.json({ limit: "5mb" })`.

### 3.2 Canonical CSV rules (`src/csv.js`, pure function `parseSerialCsv(text)`)
- Strip UTF-8 BOM; split on `\r?\n`; take **first column** (split on `,` or `;`), strip surrounding quotes.
- Header auto-detect: first non-empty row's first cell, lowercased, in `{serial, serial_number, serialnumber, sn}` → skipped.
- Each value: `trim()` then ASCII uppercase. Blank lines **inside** data → error `BLANK_SERIAL` (line no.); trailing empty lines are ignored.
- Allowed format: `/^[A-Z0-9][A-Z0-9._-]{0,63}$/` → else `INVALID_SERIAL_FORMAT`.
- Intra-file duplicates → `DUPLICATE_IN_CSV` (lists serial + lines).
- Count: `> 0`, `<= 5000`, `% cartonSize == 0`, `count / cartonSize <= 50`.
- Returns `{ serials: string[], errors: [{code, line, serial, message}] }`.

### 3.3 sql.js schema (persisted atomically: write `importer.sqlite.tmp` then rename)
```sql
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS prepares (
  prepare_id TEXT PRIMARY KEY, manufacturer TEXT NOT NULL, product_id INTEGER NOT NULL,
  batch_number TEXT NOT NULL, merkle_root TEXT NOT NULL, proof_cid TEXT NOT NULL, ipfs_cid TEXT,
  carton_size INTEGER NOT NULL, box_count INTEGER NOT NULL, carton_count INTEGER NOT NULL,
  first_carton_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','committed','aborted','expired')),
  created_at INTEGER NOT NULL, confirmed_at INTEGER, tx_hash TEXT, batch_id INTEGER);
CREATE TABLE IF NOT EXISTS registered_serials (
  serial TEXT PRIMARY KEY, prepare_id TEXT NOT NULL, carton_code TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','committed')), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS carton_codes (
  carton_code TEXT PRIMARY KEY, carton_id TEXT NOT NULL UNIQUE, prepare_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','committed')));
```
Serial uniqueness is **global** (across manufacturers and batches). All prepare writes happen in one
synchronous `BEGIN … COMMIT` (Node is single-threaded and sql.js is synchronous ⇒ no interleaving between check and insert).

### 3.4 Proof document (stored identically in both replicas)
```json
{ "version": 1, "format": "pharmachain-proof-v1", "leafEncoding": ["bytes32","string"],
  "merkleRoot": "0x…", "manufacturer": "0x…", "productId": 1, "batchNumber": "B2026-001",
  "cartonSize": 10, "declaredBoxCount": 20, "createdAt": "ISO",
  "cartons": [ { "cartonCode": "CTN-B2026-001-001", "cartonId": "0x…", "serials": ["…"] } ],
  "entries": [ { "cartonCode": "…", "cartonId": "0x…", "serial": "…", "proof": ["0x…"] } ],
  "tree": <StandardMerkleTree.dump()> }
```
`proofCid = "sha256-" + hex(sha256(utf8 bytes of the exact stored JSON))`. Serial→carton assignment: serials in
CSV order, chunked sequentially (`serials[0..size-1]` → carton 001, …). Carton code: `CTN-<PREFIX>-<NNN>`
(3-digit, 1-based), `PREFIX` = canonical batch number with every char outside `[A-Z0-9]` replaced by `-`.
Optional IPFS: `POST {IPFS_API}/api/v0/add?pin=true` (multipart, 1500 ms timeout); success stores `ipfs_cid`; failure ignored.

### 3.5 REST API (exact)
| Method & path | Request | Success response | Errors |
|---|---|---|---|
| `GET /api/health` | – | `{ ok:true, chainId, contractAddress, rpcUrl, replicas:{replica1Online,replica2Online}, chainReachable }` | – |
| `GET /api/network-info` | – | `{ lanAddresses:["192.168.1.20",…], frontendPort:5173 }` (non-internal IPv4) | – |
| `GET /api/sample-csv?count=20&prefix=SAIDAL` | count 1..5000 (default 20), prefix `[A-Z0-9]` ≤ 12 | `text/csv`, header `serial`, rows `<PREFIX>-<YYMMDD>-<6 hex rand>-<NNNN>`; guaranteed absent from DB | 400 |
| `POST /api/batches/prepare` | `{ manufacturer, productId, batchNumber, csv }` | `{ prepareId, merkleRoot, proofCid, ipfsCid|null, cartonCodes, cartonIds, cartonSize, cartonCount, declaredBoxCount, previewBoxes:[{cartonCode,cartonId,serial}] (≤10), expiresAt }` | 400 `CSV_INVALID {details}` / `BAD_REQUEST`; 403 `NOT_ACTIVE_MANUFACTURER` / `NOT_PRODUCT_OWNER` (checked on-chain); 409 `DUPLICATE_SERIALS {duplicates}` / `CARTON_CODE_COLLISION`; 503 `CHAIN_UNREACHABLE` |
| `POST /api/batches/confirm` | `{ prepareId, txHash }` | `{ ok:true, batchId }` after verifying on-chain `getCarton(firstCartonId).batchId != 0` and batch root matches | 404 `UNKNOWN_PREPARE`; 409 `NOT_ON_CHAIN` / `ALREADY_FINAL` |
| `POST /api/batches/abort` | `{ prepareId }` | `{ ok:true }` (deletes pending serial/carton rows; status `aborted`) | 404; 409 if committed |
| `GET /api/batches` | – | `{ batches:[prepares rows] }` | – |
| `GET /api/batches/:cid/boxes` | – | `{ cid, merkleRoot, batchNumber, boxes:[{cartonCode,cartonId,serial}] }` (from first online replica) | 404, 503 |
| `GET /api/replica{1,2}/proofs/:cid` | optional `?cartonId=0x…&serial=…` | full doc, or `{ cid, replica:"replica1", found:true, cartonCode, cartonId, serial, proof, merkleRoot }` / `{ cid, replica, found:false }` | 404 `NOT_FOUND`; 502 `INTEGRITY_MISMATCH`; 503 `REPLICA_OFFLINE` |
| `GET /api/demo/replicas` | – | `{ replica1Online, replica2Online }` | – |
| `POST /api/demo/replicas` | `{ replica1Online?, replica2Online? }` | new state | 400 |

`serial` query param is canonicalised (trim+upper) server-side; `cartonId` lower-cased hex compare.
Expired pending reservations are reconciled (A4) at the start of every `prepare` and every 60 s.

### 3.6 Backend tests (`npm --prefix backend test` → `node --test test/`)
- `csv.test.js`: header detection, BOM, CRLF, trimming/uppercase, blank, bad format, intra-file dup, count bounds, divisibility.
- `api.test.js` + `interop.test.js` (may be one file): spawn `npx hardhat node --port 8546` from repo root (Windows: `shell:true`; kill with `taskkill /pid <pid> /T /F`), wait for RPC, deploy `PharmaRegistry` from `artifacts/` with ethers, register roles + product, write a temp `contract.json`, start `createApp` with temp DATA/STORAGE dirs on an ephemeral port. Assert:
  1. prepare → 200; root/cid/codes; files exist in both replicas and hash to the CID.
  2. global duplicate across batches → 409 (pending and committed).
  3. abort releases serials (re-prepare succeeds); confirm before tx → 409 `NOT_ON_CHAIN`.
  4. register batch on-chain with returned values → confirm 200.
  5. **Interop:** proof from `GET /api/replica1/proofs/:cid?…` passes `verifyBox` (`proofValid=true`) and `dispenseBox` succeeds on the live node; second dispense reverts.
  6. Failover: replica1 offline → 503 on replica1, replica2 serves same proof; both offline → both 503.
  7. Tampered replica1 file → 502 `INTEGRITY_MISMATCH`.
  8. Sample CSV returns unique, importable serials.
  9. Non-owner product / non-manufacturer → 403.
  10. DB persisted to disk and reloaded by a fresh `createApp` (duplicates still detected).

---

## 4. Frontend — `frontend/` (Vite `--host 0.0.0.0 --port 5173 --strictPort`)

### 4.1 Network config (`src/config/network.js`) — **no hardcoded 127.0.0.1**
```js
const host = window.location.hostname;
export const RPC_URL     = import.meta.env.VITE_RPC_URL     || `http://${host}:8545`;
export const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || `http://${host}:4000`;
export const CHAIN_ID = 31337;
```
Read-only calls: `new JsonRpcProvider(RPC_URL)`; writes: `new BrowserProvider(window.ethereum)` signer.
Chain guard: if MetaMask chain ≠ 31337 → `wallet_switchEthereumChain`, fallback `wallet_addEthereumChain` with rpc `http://127.0.0.1:8545` (the only place 127.0.0.1 may appear: MetaMask's own network config, not app fetches).
`vite.config.js`: `server: { host: "0.0.0.0", port: 5173, strictPort: true, allowedHosts: true }`, same for `preview`.

### 4.2 QR payload
`${origin}/verify?carton=${encodeURIComponent(cartonCode)}&serial=${encodeURIComponent(serial)}` where `origin` = `window.location.origin`, or `http://<LAN IP>:5173` when the page host is `localhost`/`127.0.0.1` (A2). Nothing else is encoded.

### 4.3 Verification algorithm (shared `lib/verify.js`, used by `/verify` and the pharmacy dispense panel)
1. Canonicalise inputs (trim + uppercase). `cartonId = ethers.id(cartonCode)`.
2. `carton = getCarton(cartonId)`; `batchId == 0` ⇒ **IDENTIFIER NOT VERIFIED** (unknown carton).
3. `batch = getBatch(carton.batchId)`; fetch proof: replica1 → replica2 (`?cartonId&serial`). Record which replica answered (badge).
4. Both unreachable / 503 / 404 / 502 ⇒ **VERIFICATION UNAVAILABLE** (still show on-chain batch safety banners for that carton, clearly labelled as carton-level).
5. `found:false` on every reachable replica ⇒ **IDENTIFIER NOT VERIFIED**.
6. `r = verifyBox(cartonId, serial, proof)`; if `!proofValid` and the other replica not yet tried → try it; still invalid ⇒ **IDENTIFIER NOT VERIFIED**.
7. Safety banners (all that apply, always rendered at the top, even when dispensed): RECALLED (reason, by), INVALID (reason), EXPIRED (date), MANUFACTURER SUSPENDED / REVOKED, QUARANTINED (reason), RESTRICTED (current holder suspended/revoked, undispensed only), PAST HOLDER FLAGGED (red, names each `flaggedPastHolders` entry with display name + address).
8. Primary state: dispensed ⇒ **ALREADY DISPENSED** (pharmacy name + address + time); else first blocking banner in priority RECALLED > INVALID > MANUFACTURER REVOKED > MANUFACTURER SUSPENDED > EXPIRED > QUARANTINED > RESTRICTED; else **REGISTERED IDENTIFIER (VALID)** + notice *"This verifies a registered identifier, not the physical contents of the box."*
9. Details: product, batch (incl. registration tx hash via `queryFilter(BatchRegistered(batchId))`), carton (incl. pending proposal status), custody timeline Factory → Distributor(s) → Pharmacy → Dispensed.

### 4.4 Routes / views
`/` → redirect `/verify`. `/verify`, `/admin`, `/manufacturer`, `/distributor`, `/pharmacy`, `/security-test`.
Header: nav, connected wallet + role/status pill, notification bell (events `ProposalCreated`, `ProposalAccepted`, `ProposalRejected`, `ProposalCancelled`, `BatchStatusChanged`, `BoxDispensed`, relevant to connected account; recalls shown to everyone). Wallet reacts to `accountsChanged`/`chainChanged`. All tx errors shown as decoded revert banners. Exact view contents follow master prompt §2.4 items 1–6.

---

## 5. Seed scripts
- `scripts/deploy.js`: `deployAndExport(hre)` deploys, waits, writes `{ address, chainId, abi, deployBlock, deployBlockHash, deployedAt }` to `backend/config/contract.json` **and** `frontend/src/config/contract.json`.
- `scripts/seed.js`: deploy+export; register #1 Saidal Constantine (Manufacturer, 10), #2 Grossiste Alpha (Alger) (Distributor), #3 Pharmacie El-Amel (Alger) (Pharmacy), #5 Biopharm Algiers (Manufacturer, 20); products: `Paracetamol 500mg / Tablet` (Saidal, from #1), `Amoxicillin 1g / Capsule` (Biopharm, from #5). Prints a table: account #, role, name, address, private key (Hardhat's public test keys), plus #4 "Unauthorized Attacker (unregistered)".
- `scripts/seed-demo-batch.js`: uses backend (`BACKEND_URL` default `http://127.0.0.1:4000`) + RPC: fetch sample CSV (30 serials, prefix SAIDAL) → prepare (Saidal, product 1, batch `PCM-<YYMMDD>-<rand4>`) → `registerBatch` signed by #1 → confirm. Then move carton 001: #1 → #2 accept → #2 → #3 accept; carton 002: #1 → #2 accept; carton 003 stays at factory. Prints 3 ready QR URLs (one per carton) using LAN IP.
- `scripts/reset-data.js`: deletes `backend/data/*.sqlite*` and the JSON files in `backend/storage/replica*/`.

---

## 6. Subtask plan & pass/fail gates

| Step | Owner | Deliverable | PASS criteria (all must hold) |
|---|---|---|---|
| 1 | Opus | this file | written; audit items A1–A20 resolved |
| 2 | Sonnet agent 1 | root project, contract, deploy/seed/reset scripts, contract tests | `npx hardhat compile` 0 errors; `npx hardhat test` all passing, ≥ 25 distinct tests covering §2.7; seed runs against a live node and writes both `contract.json`; contract bytecode size reported |
| 3 | Sonnet agent 2 | backend + tests | `npm --prefix backend test` 100 % pass incl. live interop (verifyBox + dispenseBox) and failover; `grep -r better-sqlite3` empty; server starts on 0.0.0.0:4000 |
| 4 | Sonnet agent 3 | frontend | `npm --prefix frontend run build` 0 errors; `grep -rn "127.0.0.1\|localhost" frontend/src` only in MetaMask add-network config / LAN-substitution logic; all 6 routes render |
| 5 | Opus | E2E | three services up; seed + demo batch; browser check of all 6 routes with 0 console errors; QR URL contains only `carton` and `serial`; phone-style `/verify?carton=&serial=` auto-verifies; failover demo works |
| 6 | Sonnet agent 4 | README, DEMO_RUNBOOK, report PDF, slides PDF | files exist, non-empty; Opus renders every page to PNG and inspects: no overlap/clipping, cover info exact, 12–14 16:9 slides |
| 7 | Opus | final summary | every gate reported with real command output |

**Final acceptance gates** = master prompt §5 Gates 1–5.
