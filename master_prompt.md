# AUTONOMOUS MASTER PROMPT — PHARMACEUTICAL ANTI-COUNTERFEIT VERIFICATION DAPP
**Course:** Introduction to Blockchain Lab (2026/2027) — ENSIA (École Nationale Supérieure en Intelligence Artificielle)
**Instructors:** Dr. Noureddine Lasla & Dr. Karim Lounis
**Proposal:** #2 — Pharmaceutical Anti-Counterfeit Verification
**Team:** BAATCHIA Abderrahmane, GARAMIDA Adel Abderraouf, BOUZOUL Mehdi — **Group 10, Section 2**

---

## 0. ORCHESTRATION & MODEL DELEGATION PROTOCOL (STRICT REQUIREMENT)

Operate **100% autonomously from start to finish** until every deliverable is built, tested, verified, and packaged—without stopping to ask the user questions unless a required local runtime (e.g., Node.js) is literally missing.

### Token-Optimized Model Allocation
- **YOU (Primary Orchestrator — Claude `opus`):**
  - Inspect all files in this folder (`Introduction to Blockchain Lab Mini-Project Proposals 2026 2027.pdf`, `Pharmaceutical_Anti_Counterfeit_Design_Decisions.pdf`, and any lab PDFs if present).
  - Perform full architectural analysis, audit for bugs/gaps/race conditions, lock exact smart contract/API/QR schemas, define explicit **Pass/Fail Verification Criteria** for every subtask, review every sub-agent's output, and run final end-to-end verification.
  - **Do NOT waste Opus tokens writing routine boilerplate code, UI pages, or repetitive tests yourself.**
- **SUB-AGENTS (Implementation Workers — Claude `sonnet`):**
  - Spawn dedicated sub-agents explicitly configured with **`model: "sonnet"`** (latest Sonnet alias) for all implementation subtasks (Smart Contract + Tests, Backend + Merkle Engine, Frontend UI, Report + Slides PDFs).
  - Give each `sonnet` sub-agent: exact file paths, exact contract signatures/ABI/API specs decided by Opus, all edge cases to handle, and exact verification commands it must execute and pass before returning.
  - If any gate fails, Opus diagnoses the root cause and dispatches a focused `sonnet` fix-agent until the gate passes 100%.

---

## 1. PHASE 0 — MANDATORY INSPECTION, SELF-AUDIT & PLANNING (OPUS)

1. Read `Introduction to Blockchain Lab Mini-Project Proposals 2026 2027.pdf` and `Pharmaceutical_Anti_Counterfeit_Design_Decisions.pdf` in full.
2. Cross-check both documents against **all Locked Decisions in Section 2**. Identify any remaining edge cases, security loopholes, ABI mismatches, or UX gaps, propose fixes, and incorporate them.
3. Create `ARCHITECTURE_AND_PLAN.md` containing:
   - Exact smart contract data structures, events, modifiers, and state machine transitions.
   - Exact canonical CSV, `cartonCode -> bytes32` deterministic hashing, and OpenZeppelin Merkle tree encoding spec.
   - Exact Backend REST API & Replica failover spec.
   - Exact QR payload URL spec & LAN/mobile phone networking setup.
   - Ordered Subtask Plan with measurable **Pass/Fail Verification Metrics** per subtask + **Final Acceptance Gates**.

---

## 2. LOCKED ARCHITECTURAL DECISIONS & BUG FIXES (NON-NEGOTIABLE)

Every rule below is final and supersedes any conflicting open item or bug in `Pharmaceutical_Anti_Counterfeit_Design_Decisions.pdf`:

### 2.1 Portable Tech Stack (Must Run Cleanly After Zipping Without `node_modules`)
- **Blockchain:** **Hardhat v2** (pin `hardhat@^2.22.0` + `@nomicfoundation/hardhat-toolbox@^5.0.0` to avoid Hardhat v3 ESM/plugin breaking changes), Solidity `^0.8.20`, OpenZeppelin Contracts v5 (`@openzeppelin/contracts@^5.0.0`: `AccessControl`, `MerkleProof`). Local network on `0.0.0.0:8545` (Chain ID `31337`). **No public mainnet, no currency, no tradable tokens.**
- **Smart Contract Tests:** Hardhat + Mocha + Chai.
- **Off-Chain Backend:** Node.js + Express + `cors` + **`sql.js`** (pure JS/WASM SQLite persisted to `backend/data/importer.sqlite` — **STRICTLY FORBID `better-sqlite3` or any native C++ addon** so the project works cleanly on any Windows/Mac/Linux PC after `npm install`) + `@openzeppelin/merkle-tree` (`StandardMerkleTree`).
- **Frontend:** React + Vite + Tailwind CSS + `ethers.js` v6 + `lucide-react` + `qrcode.react` + `html5-qrcode`.
- **LAN / Mobile Phone Compatibility (CRITICAL FOR LIVE DEMO):**
  - Hardhat MUST start with `npx hardhat node --hostname 0.0.0.0` (so a phone on the same Wi-Fi/hotspot can reach `:8545`).
  - Express MUST bind to `0.0.0.0:4000` with `cors({ origin: "*" })`.
  - Vite MUST run with `--host 0.0.0.0` on port `5173`.
  - Frontend MUST resolve RPC and Backend URLs dynamically from `window.location.hostname` (i.e. `http://${window.location.hostname}:8545` and `http://${window.location.hostname}:4000`, with optional env override) — **NEVER hardcode `127.0.0.1` in frontend fetch/provider code**, otherwise mobile phone QR scans over LAN fail!
- **Root Scripts:** Provide a root `package.json` with convenient cross-platform scripts (`install:all`, `test:all`, `start:chain`, `deploy:seed`, `start:backend`, `start:frontend`).

### 2.2 Single Smart Contract Specification (`contracts/PharmaRegistry.sol`)
Deploy **one single main contract** (`PharmaRegistry.sol`) inheriting OpenZeppelin `AccessControl` (`DEFAULT_ADMIN_ROLE` / `ADMIN_ROLE`) and using OpenZeppelin `MerkleProof.verify()`. Auto-export ABI + deployed contract address to `backend/config/contract.json` and `frontend/src/config/contract.json`.

#### Operational Limits (Gas & DoS Bounds)
- `MAX_CARTONS_PER_BATCH = 50`
- `MAX_CARTONS_PER_PROPOSAL = 25`
- `MAX_BOXES_PER_CSV = 5000`

#### Deterministic IDs & Canonical Hashing (Zero Ambiguity)
- **`cartonCode` → `bytes32 cartonId`:** Human-readable code (e.g., `CTN-B1-001`) maps deterministically via `keccak256(bytes(cartonCode))` in Solidity and `ethers.id(cartonCode)` in JS/Backend/Frontend.
- **Merkle Leaf Encoding:** Use `@openzeppelin/merkle-tree` `StandardMerkleTree.of(entries, ["bytes32", "string"])` where each entry is `[cartonId, canonicalSerial]`, matching Solidity's exact double-hashed `abi.encode` leaf (NEVER `abi.encodePacked`):
  ```solidity
  bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(cartonId, serialNumber))));
  ```
- **Dispense Key:** `bytes32 boxKey = keccak256(abi.encode(cartonId, serialNumber));`

#### On-Chain Entities ("Tables")
1. **`Participant` (`mapping(address => Participant) public participants` + `address[] public participantAddresses`):**
   - `address account` (public wallet address ONLY — NEVER store private keys anywhere)
   - `Role role` (`None`, `Manufacturer`, `Distributor`, `Pharmacy`)
   - `AccountStatus status` (`Unregistered`, `Active`, `Suspended`, `Revoked`)
   - `string displayName` (e.g., `"Saidal Constantine"`, `"Grossiste Alpha"`, `"Pharmacie El-Amel"`)
   - `uint256 cartonSize` — **Fixed carton size per Manufacturer** (`> 0` for Manufacturers; `0` for Distributors/Pharmacies). Different manufacturers can have different fixed sizes (e.g., Saidal = 10, Biopharm = 20), permanently guaranteeing uniform box counts per carton for that manufacturer.
   - `uint64 registeredAt`, `uint64 updatedAt`
2. **`Product` (`mapping(uint256 => Product) public products`):**
   - `uint256 productId`, `string medicineName`, `string dosageForm`, `address manufacturer` (no external product code, strength, or pack-size field per design record).
   - **Ownership Rule:** Only `product.manufacturer` (while `Active`) can register batches for `productId`. Another manufacturer CANNOT create batches or cartons for a product they don't own.
3. **`Batch` (`mapping(uint256 => Batch) public batches`):**
   - `uint256 batchId`, `uint256 productId`, `string batchNumber`, `uint64 mfgDate`, `uint64 expiryDate`, `uint256 declaredBoxCount`, `uint256 cartonSize`, `bytes32 merkleRoot`, `string proofCid`, `address manufacturer`, `BatchStatus status` (`Active`, `Recalled`, `Invalid`), `string statusReason`, `address recalledBy`, `uint64 registeredAt`, `uint64 statusUpdatedAt`.
   - Enforce `expiryDate > mfgDate`, `cartonCodes.length > 0 && cartonCodes.length <= MAX_CARTONS_PER_BATCH`, `declaredBoxCount <= MAX_BOXES_PER_CSV`, and `declaredBoxCount == cartonCodes.length * participants[msg.sender].cartonSize`.
   - Batch core fields and `merkleRoot` are immutable after registration.
4. **`Carton` (`mapping(bytes32 => Carton) public cartons` + `bytes32[] public allCartonIds`):**
   - `bytes32 cartonId`, `string cartonCode`, `uint256 batchId`, `uint256 cartonSize`, `uint256 dispensedCount`, `address currentHolder`, `uint256 pendingProposalId`, `bool quarantined`, `string quarantineReason`, `address[] holderHistory` (initialized to `[manufacturer]`, appended on every accepted transfer).
   - Enforce `cartons[cartonId].batchId == 0` on registration (no duplicate carton IDs ever).
   - Membership is fixed; cartons are never repacked or split in this prototype.
5. **`TransferProposal` (`mapping(uint256 => TransferProposal) public proposals`):**
   - `uint256 proposalId`, `address sender`, `address recipient`, `bytes32[] cartonIds`, `ProposalStatus status` (`Proposed`, `Accepted`, `Rejected`, `Cancelled`), `uint64 createdAt`, `uint64 resolvedAt`.
6. **`DispenseRecord` (`mapping(bytes32 => DispenseRecord) public dispensedBoxes`):**
   - Keyed by `boxKey = keccak256(abi.encode(cartonId, serialNumber))`: `bool isDispensed`, `address pharmacy`, `uint64 dispensedAt`.

#### Critical Security & Edge-Case Rules (Enforced Directly in Solidity)
1. **Protocol-Level Access Control:** Every write function MUST revert unauthorized callers on-chain with descriptive error messages (never rely on frontend UI hiding).
2. **Dynamic `O(1)` Manufacturer Status Check:** Inside `proposeTransfer()`, `acceptProposal()`, `dispenseBox()`, and `verifyBox()`, check `participants[batch.manufacturer].status` dynamically in **`O(1)` time** (NO looping over batches when revoking a manufacturer!):
   - `Revoked` manufacturer → permanently blocks transfers, acceptances, and dispensing of all undispensed batches by that manufacturer.
   - `Suspended` manufacturer → temporarily freezes transfers, acceptances, and dispensing until reinstated or revoked.
3. **Dual-Authority Recall vs. Manufacturer-Only Invalidation:**
   - `invalidateBatch(uint256 batchId, string calldata reason)`: ONLY the registering manufacturer (while `Active`), with recorded reason.
   - `recallBatch(uint256 batchId, string calldata reason)`: EITHER the registering manufacturer (allowed while `Active` OR `Suspended` for safety; blocked if `Revoked`) OR `ADMIN_ROLE` (Regulator emergency recall), storing `recalledBy = msg.sender` and `statusReason = reason`.
4. **Two-Step Carton Transfers & Allowed Routes:**
   - Routes: `Manufacturer -> Distributor/Pharmacy`; `Distributor -> Distributor/Pharmacy`. No self-transfers, no sending to a Manufacturer, no returns.
   - Sender and recipient must both be `Active`.
   - Every carton in `proposeTransfer()` must be owned by `msg.sender`, have `pendingProposalId == 0`, `!quarantined`, active & unexpired batch, and `Active` manufacturer. Proposal reserves all listed cartons (`pendingProposalId = proposalId`).
   - `acceptProposal()` (named recipient, `Active`): all-or-nothing; re-validates every carton's batch health, expiry, quarantine flag, sender `Active`, and manufacturer `Active`; updates `currentHolder`, appends recipient to `holderHistory`, clears `pendingProposalId = 0`, emits `CartonTransferred` for each carton and `ProposalAccepted`.
   - `rejectProposal()` (named recipient) and `cancelProposal()` (sender): **MUST remain callable even if a batch was subsequently recalled/expired/quarantined**, so proposals never stay permanently wedged; unlocks all cartons (`pendingProposalId = 0`) and emits `ProposalRejected` / `ProposalCancelled`.
5. **Bounded Auto-Cancel on Suspension / Revocation:**
   - Maintain `mapping(address => uint256[]) private activeProposalIdsByParticipant` with `O(1)` swap-and-pop removal when proposals close.
   - When Admin calls `suspendParticipant(addr, reason)` or `revokeParticipant(addr, reason)`, automatically cancel all open proposals involving `addr` (as sender OR recipient), clear `pendingProposalId = 0` on affected cartons, and emit `ProposalCancelled`.
   - Admin can call `reinstateParticipant(addr)` ONLY on `Suspended` accounts (`Revoked` is permanent).
6. **Dispense Guards (All 8 Enforced Atomically in `dispenseBox`):**
   1. Caller is `Active` `Pharmacy` and `carton.currentHolder == msg.sender`.
   2. `carton.pendingProposalId == 0` (blocks mid-transfer dispensing!).
   3. `!carton.quarantined`.
   4. `carton.dispensedCount < carton.cartonSize` (blocks over-dispensing beyond carton size!).
   5. `batch.status == BatchStatus.Active` and `block.timestamp <= batch.expiryDate`.
   6. `participants[batch.manufacturer].status == AccountStatus.Active` (`O(1)` check).
   7. `MerkleProof.verify(merkleProof, batch.merkleRoot, leaf)` passes on-chain.
   8. `!dispensedBoxes[boxKey].isDispensed` (anti-cloning double-spend lock).
7. **Past-Suspended Distributor Policy (ALLOWED WITH RED WARNING + OPTIONAL ADMIN QUARANTINE):**
   - If `carton.currentHolder` is `Suspended` or `Revoked` → Carton is `RESTRICTED`; transfers and dispensing are blocked.
   - If a **past holder** in `carton.holderHistory` (e.g., a distributor suspended *after* handing off to a pharmacy) is `Suspended` or `Revoked` → **`dispenseBox()` IS ALLOWED**, while `verifyBox()` and the UI return `flaggedPastHolders` naming that exact distributor so Pharmacies (pre-acceptance & pre-dispense) and Patients (QR scan) see a **prominent RED WARNING naming that exact distributor**.
   - Admin also has `quarantineCartons(bytes32[] calldata cartonIds, string calldata reason)` and `unquarantineCartons(bytes32[] calldata cartonIds)` to hard-block specific downstream cartons if tampering is confirmed.
8. **Zero-Gas On-Chain `verifyBox()` View Function:**
   - Returns: `cartonExists`, `proofValid`, `isDispensed`, `dispenseRecord`, `carton`, `batch`, `product`, `currentHolderInfo`, `manufacturerInfo`, `holderHistory`, and `flaggedPastHolders` (array of past holders whose status is `Suspended` or `Revoked`).
9. **Rich Events:** Emit `ParticipantRegistered`, `ParticipantStatusChanged`, `ProductRegistered`, `BatchRegistered`, `BatchStatusChanged`, `CartonsQuarantined`, `ProposalCreated`, `ProposalAccepted`, `ProposalRejected`, `ProposalCancelled`, `CartonTransferred`, `BoxDispensed`.

### 2.3 Off-Chain Importer, Duplicate Index & Hybrid IPFS/Replica Proof Store (`backend/`)
- **Canonical CSV Rules:** UTF-8, auto-detect optional header (`serial`/`serial_number`), trim whitespace, uppercase ASCII normalization, reject blanks, reject intra-CSV duplicates, reject serials already in `sql.js` (`registered_serials` with `UNIQUE` constraint), validate `count > 0 && count <= 5000`, `count % manufacturerCartonSize == 0`, `cartonCount <= 50`.
- **Two-Phase Prepare/Confirm Flow:**
  - `POST /api/batches/prepare`: validates CSV against `sql.js`, generates deterministic `cartonCodes` (`CTN-<batchPrefix>-001...`), computes `cartonId = ethers.id(cartonCode)`, builds `StandardMerkleTree` (`["bytes32", "string"]`), computes SHA-256 `proofCid`, stores proof JSON in `storage/replica1/<cid>.json` AND `storage/replica2/<cid>.json` (also attempts optional pin to local IPFS daemon `http://127.0.0.1:5001/api/v0/add` if running, silently succeeding on local replicas if not), reserves serials as `pending` in `sql.js` (auto-expiring unconfirmed rows after 15 mins), and returns `{ merkleRoot, proofCid, cartonCodes, cartonIds, cartonSize, declaredBoxCount, previewBoxes }`.
  - `POST /api/batches/confirm`: marks `pending` serials as `committed` after the on-chain tx succeeds (plus `POST /api/batches/abort` if MetaMask rejects).
- **Proof Discovery & Replica Failover:**
  - `GET /api/replica1/proofs/:cid` and `GET /api/replica2/proofs/:cid` (supports `?cartonId=...&serial=...` for fast single-proof lookup).
  - `GET /api/demo/replicas` and `POST /api/demo/replicas` (`{ replica1Online, replica2Online }`) so the Admin dashboard can toggle Replica 1 offline (proving automatic failover to Replica 2) or both offline (proving honest `VERIFICATION UNAVAILABLE`).
  - `GET /api/batches/:cid/boxes`: lists `(cartonCode, cartonId, serial)` for rendering demo QR codes.
  - `GET /api/sample-csv?count=20&prefix=SAIDAL`: returns a fresh guaranteed-unique CSV for fast demos.

### 2.4 Minimalist, Modern, Professional Frontend (`frontend/`)
- **Visual Style:** Clean, minimalist, modern medical/supply-chain dashboard (crisp white/slate palette, generous spacing, refined typography, clear color-coded status pills, zero clutter, fully mobile-responsive for phone QR scanning).
- **QR Code Payload & Scanner Resilience:**
  - Every generated Box QR encodes a clean URL containing ONLY `carton` (`cartonCode`) and `serial`: `http://<CURRENT_HOST>:5173/verify?carton=<cartonCode>&serial=<serial>` (never embeds Merkle proofs or external product codes).
  - Because phone browsers block webcam access over plain HTTP LAN IPs, this lets the **phone's native camera app** open and auto-verify immediately; `/verify` ALSO supports `html5-qrcode` camera scan (on `localhost`), QR image file upload scan, and manual `(CartonCode, Serial)` input.
- **6 Clear Views:**
  1. **Public QR Verify (`/verify` — default, walletless via `JsonRpcProvider`):** Auto-verifies URL query params. Tries Replica 1 → fails over to Replica 2 → shows replica source badge. Displays exact honest status per design record:
     - **Priority Safety Rule:** Even if a box is **`ALREADY DISPENSED`**, ALWAYS prominently display any Batch **RECALLED / INVALID / EXPIRED / MANUFACTURER SUSPENDED / MANUFACTURER REVOKED / QUARANTINED** banner at the top so a patient scanning a recalled box at home is immediately warned!
     - Distinct states: `REGISTERED IDENTIFIER (VALID)` (with explicit honest notice: *verifies registered identifier, not physical box contents*), `ALREADY DISPENSED` (exact pharmacy name/address + timestamp), `RECALLED / INVALID / EXPIRED / QUARANTINED / MANUFACTURER SUSPENDED or REVOKED`, `RESTRICTED` (current holder suspended/revoked), `VERIFICATION UNAVAILABLE` (both replicas offline), `IDENTIFIER NOT VERIFIED` (unknown carton or invalid proof, with honest disclaimer).
     - Displays Product, Batch (including **registration transaction hash** from `BatchRegistered` event), Carton (including **pending proposal status** if any), visual **Custody Timeline (`Factory → Distributor → Pharmacy → Dispensed`)**, and a **prominent RED WARNING naming any suspended/revoked past distributor**.
  2. **Admin Dashboard (`/admin`):** Register/Approve participants (Role, Display Name, and Fixed `cartonSize` for Manufacturers); Suspend / Reinstate / Revoke participants (displaying auto-cancelled proposals); Emergency Regulator Batch Recall; Carton Quarantine/Unquarantine; Replica 1 & Replica 2 Outage Simulator toggles.
  3. **Manufacturer Dashboard (`/manufacturer`):** Register multiple Products; Upload CSV (or 1-click Generate Unique Sample CSV) using their fixed `cartonSize` to prepare Merkle tree & register Batch on-chain; **Full Multi-Product/Multi-Batch Inventory** table (filterable by product/batch/status); multi-carton selector to **Propose Transfer** (displaying selected Carton IDs, **boxes per carton (`cartonSize`)**, carton count, **total boxes**, products/batches, and recipient dropdown + manual address input); Box QR Modal (printable/scannable); Recall or Invalidate batch with reason.
  4. **Distributor Dashboard (`/distributor`):** **Incoming Proposals** with **Pre-Acceptance Provenance Inspector** (Origin Badge: *Single Manufacturer* vs *Mixed Manufacturers*, exact boxes/carton & total boxes, per-carton Product/Batch/Expiry/Manufacturer/Full Custody Trajectory + **RED warning naming any suspended/revoked past holder**, Accept / Reject buttons); **Full Multi-Product Inventory**; multi-carton **Propose Transfer** & **Outgoing Proposals** (with Cancel).
  5. **Pharmacy Dashboard (`/pharmacy`):** **Incoming Proposals** with the exact same **Pre-Acceptance Provenance Inspector** before Accepting/Rejecting; **Full Multi-Product Inventory** (showing remaining undispensed boxes per carton); **Dispense Box** panel (select box or scan QR → auto-fetches proof via Replica 1/2 failover → displays prominent red warning if any past distributor is suspended while still allowing dispense → submits `dispenseBox()` on-chain).
  6. **Security / Attacker Test Console (`/security-test`):** Lets you switch MetaMask to unauthorized Account #4 and click buttons for protected contract actions (`registerProduct`, `recallBatch`, `acceptProposal`, `dispenseBox`) to display real Solidity contract-level revert errors live during the defense.
- **Wallet & Live Notifications:** MetaMask `BrowserProvider` auto-reacting to `accountsChanged` / `chainChanged`, decoded Solidity revert banners, and a live notification bell powered by Solidity events (`ProposalCreated`, `ProposalAccepted`, `BatchRecalled`).

### 2.5 Pre-Seeded Demo Script (`scripts/seed.js`)
Deploys `PharmaRegistry.sol`, exports ABI/address, approves 5 demo roles from Hardhat's deterministic accounts:
- `Account #0`: Admin — `"ANPP Regulator"`
- `Account #1`: Manufacturer 1 — `"Saidal Constantine"` (`cartonSize = 10`)
- `Account #2`: Distributor 1 — `"Grossiste Alpha (Alger)"`
- `Account #3`: Pharmacy 1 — `"Pharmacie El-Amel (Alger)"`
- `Account #4`: Unauthorized Attacker (Unregistered)
- `Account #5`: Manufacturer 2 — `"Biopharm Algiers"` (`cartonSize = 20`) — proves different fixed carton sizes per manufacturer and mixed-manufacturer proposals!
Pre-registers 2 products (`Paracetamol 500mg — Tablet` by Saidal; `Amoxicillin 1g — Capsule` by Biopharm) and prints all 6 private keys + roles clearly. Also provide an optional `scripts/seed-demo-batch.js` that prepares & registers 1 sample batch through the running backend so ready-to-scan QRs exist immediately if desired.

---

## 3. COURSE LABS 1–4 CONTEXT (FOR REPORT & SLIDES)

Embed accurate connections to the team's ENSIA Blockchain Labs 1–4 in both the Report and Slides:
- **Lab 1 (Blocks, `previous_hash`, SHA-256, PoW, REST API):** Local Ethereum chain (`Hardhat`) chains signed blocks cryptographically; explains why PoW is replaced by Proof-of-Authority / QBFT in a real Algerian pharmaceutical consortium (zero energy waste, deterministic finality, licensed institutional validators like ANPP/Saidal/PCH).
- **Lab 2 (Merkle Tree, `build_merkle_tree`, `merkle_proof`, `verify_merkle_proof`):** Commits thousands of serialized boxes as one 32-byte `merkleRoot` per batch on-chain and proves individual box membership in `O(log₂ N)` (~16 hashes for 50,000 boxes) without bloating node storage.
- **Lab 3 (SECP256k1 ECDSA Signatures, UTXO & Double-Spend Prevention):** Every custody handover and dispense requires real ECDSA private-key signing (`msg.sender`); box dispensing enforces UTXO-style single-spend protection (`dispensedBoxes[boxKey]`) so cloned QR labels cannot be dispensed twice.
- **Lab 4 (Solidity `^0.8`, `O(1)` Mappings vs `O(n)` Loops, Gas Optimization, Contract RBAC, Web3 Frontend):** Uses `O(1)` mappings (`bytes32 => Carton`, `bytes32 => DispenseRecord`), dynamic `O(1)` manufacturer revocation checks (avoiding `O(n)` batch loops), contract-level reverts (`AccessControl` + `require`), and a React + `ethers.js` Web3 frontend.
- **Off-Chain Storage Justification (Critical Defense Q&A):** Explicitly explain the separation between (a) the SQLite duplicate-serial import index (needed because content-addressed IPFS cannot run global relational duplicate queries across CSV batches) and (b) immutable content-addressed Merkle proof storage (hybrid local IPFS + Replica 1/2 failover), proving that off-chain storage affects **availability only, never cryptographic integrity** because Solidity verifies every proof against the on-chain `merkleRoot`.

---

## 4. MANDATORY DELIVERABLES

1. **Complete Portable Codebase:** `contracts/`, `test/`, `scripts/`, `backend/`, `frontend/`, `ARCHITECTURE_AND_PLAN.md`, `README.md`.
2. **Automated Tests:**
   - `test/PharmaRegistry.test.js`: minimum 25 tests covering all happy paths + every security rule & edge case in Section 2.2 (unauthorized reverts, product ownership isolation, fixed per-manufacturer carton sizes, duplicate carton rejection, Merkle proof verification & forgery rejection, double-dispense block, mid-transfer dispense block, carton capacity block, dual-authority recall, manufacturer-only invalidation, expiry enforcement, `O(1)` manufacturer suspension/revocation dynamic blocking, cancel/reject allowed on recalled/quarantined proposals, past-suspended distributor allowed dispense + `flaggedPastHolders` returned + admin quarantine override, and bounded auto-cancel of pending proposals on suspension/revocation).
   - Backend API + live on-chain Merkle interop test suite (CSV validation, global duplicate blocking across batches, prepare/confirm/abort, Replica 1 → Replica 2 failover, and proving backend-generated proofs pass live Solidity `verifyBox()` and `dispenseBox()`).
3. **`DEMO_RUNBOOK.md`:** Step-by-step 2-minute MetaMask setup (`http://127.0.0.1:8545`, Chain ID `31337`), all 6 test private keys, **explicit MetaMask `"Nonce too high"` fix (`Settings → Advanced → Clear activity tab data` after restarting Hardhat)**, exact mobile-hotspot phone QR scanning steps, and a 3-minute 6-scene live defense script.
4. **Written Report PDF (`docs/Report_PharmaChain_Group10_S2.pdf`):**
   - Formal cover page: ENSIA, Introduction to Blockchain Lab (2026/2027), Dr. Noureddine Lasla & Dr. Karim Lounis, Proposal #2, **BAATCHIA Abderrahmane, GARAMIDA Adel Abderraouf, BOUZOUL Mehdi — Group 10, Section 2**.
   - Full coverage of all required sections: Problem & Algerian context (batch definition, MIPH/ANPP), **Why Blockchain vs. Centralized Database** (competitor distrust, rogue DBA silent `UPDATE`/`DELETE`, non-repudiation, shared recall state, plus honest off-chain boundaries), System Architecture & Labs 1–4 Mapping, Data Model & Cryptography (`StandardMerkleTree`, SQLite duplicate index vs. IPFS/Replica proof storage), Custom Extensions Beyond Base Proposal, Security Analysis & Automated Test Results, Honest Trust Boundaries (physical box swapping, copied QR limits, offline KYC), and Real-World Algerian Deployment Path (consortium Besu network, GS1 DataMatrix bridge, Chifa POS software with invisible app-managed keys).
5. **Presentation Slides PDF (`docs/Presentation_PharmaChain_Group10_S2.pdf`):**
   - 12–14 clean, modern, minimalist widescreen (16:9) visual slides covering problem, why blockchain, architecture, 4-level hierarchy + Merkle proofs, two-step proposals + safety rules, Labs 1–4 link, automated test results, honest limits, and 3-minute live demo flow.

---

## 5. STRICT VERIFICATION GATES (OPUS MUST VERIFY WITH REAL COMMAND OUTPUTS)

- **Gate 1 — Smart Contract & Tests:** `npx hardhat compile` = 0 errors; `npx hardhat test` = 100% passing (≥ 25 distinct test cases covering all rules in Section 2.2).
- **Gate 2 — Backend & Live On-Chain Merkle Interop:** Backend tests pass 100%, including a live test confirming a proof built by Express + `@openzeppelin/merkle-tree` passes `PharmaRegistry.sol`'s `verifyBox()` and `dispenseBox()` on a live Hardhat node, plus Replica 1 → Replica 2 failover.
- **Gate 3 — Frontend Build & Runtime Smoke Test:** `npm run build` in `frontend/` succeeds with 0 errors; live check against running Hardhat + Backend confirms all 6 routes load cleanly with 0 console errors, no hardcoded `127.0.0.1` in frontend fetch/RPC config, and QR URL encodes `carton` + `serial` cleanly.
- **Gate 4 — Portability Audit:** Confirm `better-sqlite3` and native C++ addons are completely absent (`sql.js` used and persists cleanly to disk); confirm clean root scripts work.
- **Gate 5 — PDFs Visually Audited:** Both `docs/Report_PharmaChain_Group10_S2.pdf` and `docs/Presentation_PharmaChain_Group10_S2.pdf` exist, are non-empty, and are visually inspected (rendered pages checked) for crisp typography, diagrams, and zero text overlap/clipping.

---

## 6. AUTONOMOUS EXECUTION ORDER (BEGIN IMMEDIATELY)

1. **[Opus]** Read both PDFs, run self-audit, and write `ARCHITECTURE_AND_PLAN.md`.
2. **[Sonnet Sub-Agent 1 — `model: "sonnet"`]** Build `PharmaRegistry.sol`, `scripts/deploy.js`, `scripts/seed.js`, `scripts/seed-demo-batch.js`, and `test/PharmaRegistry.test.js` → Pass Gate 1.
3. **[Sonnet Sub-Agent 2 — `model: "sonnet"`]** Build `backend/` (`sql.js`, `@openzeppelin/merkle-tree`, hybrid IPFS + Replica 1/2 failover, sample CSV generator, API + live Hardhat interop tests) → Pass Gate 2.
4. **[Sonnet Sub-Agent 3 — `model: "sonnet"`]** Build `frontend/` (React + Vite + Tailwind + `ethers.js` v6, all 6 views, multi-product inventory, pre-acceptance provenance inspector, QR generator/scanner, live notifications, attacker console, dynamic LAN hostname config) → Pass Gate 3.
5. **[Opus]** Run full end-to-end integration test across all 3 running services, dispatch `sonnet` fix-agents for any bug found, verify Gate 4, and write `README.md` + `DEMO_RUNBOOK.md`.
6. **[Sonnet Sub-Agent 4 — `model: "sonnet"`]** Generate `docs/Report_PharmaChain_Group10_S2.pdf` and `docs/Presentation_PharmaChain_Group10_S2.pdf` (using available PDF tooling such as Playwright/Headless Chromium or ReportLab) → **[Opus]** Inspect & verify Gate 5.
7. **[Opus]** Output final summary with every Gate's pass result, exact fresh-PC commands after unzipping, and a reminder to zip the project folder excluding all `node_modules` directories.