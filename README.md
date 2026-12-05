# PharmaChain

**Pharmaceutical anti-counterfeit verification on a local Ethereum chain.**
ENSIA - Introduction to Blockchain Lab (2026/2027) - Mini-Project Proposal #2 - Group 10, Section 2.

PharmaChain registers medicine batches on-chain, tracks whole-carton custody between approved
organisations (manufacturer -> distributor -> pharmacy), records recalls and dispensing, and lets anyone
check a box by scanning its QR code. The result is always about a *registered identifier*, never a
guarantee about the physical contents of the box (see "Honest trust boundaries" in the report).

- **One smart contract** (`PharmaRegistry.sol`, Solidity 0.8.24, OpenZeppelin v5 `AccessControl` + `MerkleProof`).
- **One Merkle root per batch** on-chain; each box proves membership with an O(log2 N) proof.
- **Two-step carton transfers** (propose -> accept) with carton reservation, bounded auto-cancel, and a
  red "past holder" warning when a former custodian is later suspended.
- **Off-chain importer** (Express + pure-JS `sql.js`) with a global duplicate-serial index and a two-replica
  proof store with automatic failover and integrity checking.
- **React + Tailwind + ethers v6** front-end with six views, including a public wallet-less QR verifier and an
  attacker console that shows real contract-level reverts.
- No public network, no currency, no tradable tokens. Everything runs on a local Hardhat chain (Chain ID 31337).

## Architecture

```
                          Phone / patient                       Pharmacy / Distributor / Manufacturer / Regulator
                      (native camera -> QR URL)                          (browser + MetaMask)
                                 |                                                  |
                                 |  http://<LAN-IP>:5173/verify?carton=..&serial=.. |
                                 v                                                  v
                     +--------------------------------------------------------------------+
                     |   Frontend  - React + Vite + Tailwind + ethers v6   (0.0.0.0:5173)  |
                     |   /verify  /admin  /manufacturer  /distributor  /pharmacy           |
                     |   /security-test                                                    |
                     +--------------+-----------------------------------+------------------+
                       JSON-RPC (reads: JsonRpcProvider,                 | REST (proof lookup, CSV
                       writes: MetaMask signer)                          | prepare/confirm, sample CSV)
                                    v                                    v
                     +-----------------------------+     +--------------------------------------+
                     |  Hardhat node  (0.0.0.0:8545)|<----|  Backend - Express + sql.js (:4000)  |
                     |  PharmaRegistry.sol          |     |  - canonical CSV validation          |
                     |  roles, products, batches,   |     |  - SQLite duplicate-serial index     |
                     |  cartons, proposals, dispense|     |  - StandardMerkleTree builder        |
                     |  records, recall state       |     |  - Replica 1 / Replica 2 proof files |
                     +-----------------------------+     |  - optional local IPFS pin           |
                                                         |  - on-chain reconcile (pending rows) |
                                                         +--------------------------------------+
```

Trust model: the chain is the authority. The backend only affects **availability** (it serves proof files and
blocks duplicate imports); every proof is re-verified by `MerkleProof.verify` against the on-chain root, so a
lying or corrupted replica can make verification fail but can never make a fake box verify.

## Stack

| Layer | Technology |
|---|---|
| Chain / contracts | Hardhat v2 (`^2.22`), Solidity 0.8.24 (`viaIR`, optimizer 200 runs), OpenZeppelin Contracts v5 |
| Contract tests | Mocha + Chai (Hardhat toolbox), `@openzeppelin/merkle-tree` |
| Backend | Node.js, Express, `cors`, `sql.js` (pure JS/WASM SQLite, **no native addons**), `@openzeppelin/merkle-tree`, ethers v6 |
| Backend tests | Node's built-in test runner (`node --test`), spawns its own Hardhat node on port 8546 |
| Frontend | React 18, Vite 5, Tailwind CSS 4, ethers v6, react-router, lucide-react, qrcode.react, html5-qrcode |

## Repository layout

```
baatchia/
  package.json                  root scripts (Hardhat project + orchestration)
  hardhat.config.js
  contracts/PharmaRegistry.sol  the single smart contract
  test/PharmaRegistry.test.js   32 contract tests
  scripts/
    deploy.js                   deploy + export ABI/address to backend and frontend
    seed.js                     deploy + 5 demo roles + 2 products, prints the 6 test keys
    seed-demo-batch.js          optional: demo batch with ready-to-scan QR codes
    reset-data.js               wipe backend/data and backend/storage replicas
  backend/
    src/{app,chain,config,csv,db,errors,index,ipfs,merkle,replicas}.js
    test/                       24 tests (11 CSV unit + 13 API / live on-chain interop)
    config/contract.json        written by deploy
    data/importer.sqlite        sql.js database (generated)
    storage/replica1|replica2/  proof documents (generated)
  frontend/
    src/pages/                  Verify, Admin, Manufacturer, Distributor, Pharmacy, SecurityTest
    src/components/             inventory, proposals, provenance inspector, QR modal, scanner, ...
    src/lib/                    chain + verification logic, API client, pure helpers
    scripts/selftest.mjs        17 pure-logic self-tests
  docs/                         report + slides (PDF) and their HTML sources
  ARCHITECTURE_AND_PLAN.md      locked design and audit table
  DEMO_RUNBOOK.md               MetaMask setup + live defense script
```

## Prerequisites

- **Node.js 20 or newer** (developed on Node 24) and npm.
- A Chromium-based browser with the **MetaMask** extension (for the write flows; `/verify` needs no wallet).
- No Python, no C++ toolchain, no database server: everything is pure JavaScript.

## Quick start on a fresh PC

Unzip the project, open a terminal in the project root, and run the following **in separate terminals, in this order**.

```bash
# Terminal 0 (once)
npm run install:all          # root + backend + frontend dependencies

# Terminal 1 - the local blockchain (keep it running)
npm run start:chain          # hardhat node on 0.0.0.0:8545, chain id 31337

# Terminal 2 - deploy + seed (re-run after every chain restart)
npm run deploy:seed          # deploys PharmaRegistry, registers demo roles, PRINTS the 6 private keys

# Terminal 3 - the importer / proof store
npm run start:backend        # Express on 0.0.0.0:4000

# Terminal 4 - the web app
npm run start:frontend       # Vite on 0.0.0.0:5173

# Terminal 5 (optional) - ready-made demo batch with 3 scannable cartons
npm run seed:demo
```

Open <http://localhost:5173>. Then follow `DEMO_RUNBOOK.md` for the MetaMask setup (about two minutes).

**Important:** restarting the Hardhat node wipes the chain. Run `npm run deploy:seed` again, restart the backend
(it auto-archives the stale serial index when it sees a new contract address), and in MetaMask use
*Settings -> Advanced -> Clear activity tab data* to avoid "Nonce too high".

### Demo accounts (seeded by `npm run deploy:seed`)

| # | Role | Name |
|---|---|---|
| 0 | Admin / Regulator | ANPP Regulator |
| 1 | Manufacturer (10 boxes per carton) | Saidal Constantine |
| 2 | Distributor | Grossiste Alpha (Alger) |
| 3 | Pharmacy | Pharmacie El-Amel (Alger) |
| 4 | Unregistered attacker | Unauthorized Attacker |
| 5 | Manufacturer (20 boxes per carton) | Biopharm Algiers |

These are Hardhat's public deterministic test keys (mnemonic `test test ... junk`). They are published in the
Hardhat documentation and must never be used on a real network. All six private keys are listed in `DEMO_RUNBOOK.md`.

## Tests

```bash
npm run test:all                 # contract tests, then backend tests
npm run test:contracts           # npx hardhat test            -> 32 passing
npm run test:backend             # node --test (backend)       -> 24 passing
npm --prefix frontend run selftest   # pure-logic self-tests   -> 17 passing
npm run build:frontend           # production build (0 errors)
```

The backend suite is fully self-contained: it starts its own Hardhat node on `127.0.0.1:8546`, so it can run
while the demo chain on port 8545 is up. It includes a live proof that a Merkle proof produced by Express passes
`verifyBox` and `dispenseBox` on a real chain.

## Configuration

**Frontend** (Vite env, e.g. `frontend/.env.local`). By default the app derives both URLs from
`window.location.hostname`, so phones reaching `http://<LAN-IP>:5173` automatically talk to `<LAN-IP>:8545` and `<LAN-IP>:4000`.

| Variable | Default | Meaning |
|---|---|---|
| `VITE_RPC_URL` | `http://<page host>:8545` | JSON-RPC endpoint used for read-only calls |
| `VITE_BACKEND_URL` | `http://<page host>:4000` | Importer / proof-store REST base URL |

**Backend** (process environment):

| Variable | Default | Meaning |
|---|---|---|
| `PORT` / `HOST` | `4000` / `0.0.0.0` | Listen address |
| `RPC_URL` | `http://127.0.0.1:8545` | Chain used for ownership checks and confirm/reconcile |
| `DATA_DIR` | `backend/data` | Location of `importer.sqlite` |
| `STORAGE_DIR` | `backend/storage` | Parent of `replica1/` and `replica2/` |
| `CONTRACT_JSON` | `backend/config/contract.json` | ABI + address written by deploy |
| `IPFS_API` | `http://127.0.0.1:5001` | Optional local IPFS daemon (silently skipped if absent) |
| `PENDING_TTL_MS` | `900000` | Lifetime of an unconfirmed serial reservation (15 min) |
| `FRONTEND_PORT` | `5173` | Used when building LAN QR URLs |
| `RECONCILE_INTERVAL_MS` | `60000` | Period of the pending-reservation reconcile job |

Example (PowerShell): `$env:RPC_URL="http://127.0.0.1:8545"; npm run start:backend`.

## Backend REST API

| Method and path | Purpose |
|---|---|
| `GET /api/health` | Chain id, contract address, chain reachability, replica switches |
| `GET /api/network-info` | Non-internal IPv4 addresses (for LAN QR codes) |
| `GET /api/sample-csv?count=20&prefix=SAIDAL` | Fresh, guaranteed-unique demo CSV |
| `POST /api/batches/prepare` | Validate CSV, reserve serials, build the Merkle tree, store proof on both replicas |
| `POST /api/batches/confirm` | Mark a prepared batch committed after the on-chain `registerBatch` (verified on-chain) |
| `POST /api/batches/abort` | Release a reservation (for example when MetaMask was rejected) |
| `GET /api/batches` | List prepared / committed batches |
| `GET /api/batches/:cid/boxes` | `(cartonCode, cartonId, serial)` list used to render box QR codes |
| `GET /api/replica1/proofs/:cid` | Proof document, or `?cartonId=&serial=` for a single proof (Replica 1) |
| `GET /api/replica2/proofs/:cid` | Same, Replica 2 (failover target) |
| `GET /api/demo/replicas` | Current replica online flags |
| `POST /api/demo/replicas` | `{ replica1Online, replica2Online }` outage simulator |

Error codes include `CSV_INVALID`, `DUPLICATE_SERIALS`, `CARTON_CODE_COLLISION`, `NOT_ACTIVE_MANUFACTURER`,
`NOT_PRODUCT_OWNER`, `NOT_ON_CHAIN`, `INTEGRITY_MISMATCH` (502), `REPLICA_OFFLINE` (503), `CHAIN_UNREACHABLE` (503).

## Resetting the demo

```bash
npm run reset:data     # deletes backend/data/*.sqlite* and the proof JSON files in backend/storage/replica1|2
```

Run it when you restart the chain from scratch and want a clean serial index (the backend also archives a stale
database automatically when the contract address changes). Then `npm run deploy:seed` again.

## Zipping the project (without `node_modules`)

PowerShell, from the project root. This copies the project to a temporary folder, leaving out dependencies,
build output, caches and generated demo data, then zips it:

```powershell
$src = (Get-Location).Path
$tmp = Join-Path $env:TEMP "pharmachain_pkg"
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
robocopy $src $tmp /E /XD node_modules artifacts cache dist data .git /NFL /NDL /NJH /NJS /NP | Out-Null
Remove-Item "$src\PharmaChain_Group10_S2.zip" -ErrorAction SilentlyContinue
Compress-Archive -Path "$tmp\*" -DestinationPath "$src\PharmaChain_Group10_S2.zip" -Force
Remove-Item $tmp -Recurse -Force
```

Excluded: every `node_modules`, Hardhat `artifacts` and `cache`, `frontend/dist`, `backend/data` (SQLite index).
`artifacts/` and `cache/` are rebuilt automatically by `npx hardhat compile` / `npm run test:contracts`.
(Optionally also run `npm run reset:data` first so stale proof files are not shipped.)
After unzipping, follow "Quick start on a fresh PC".

## Team and course

**Group 10 - Section 2**
- BAATCHIA Abderrahmane
- GARAMIDA Adel Abderraouf
- BOUZOUL Mehdi

**Course:** Introduction to Blockchain Lab, 2026/2027 - Ecole Nationale Superieure en Intelligence Artificielle (ENSIA).
**Instructors:** Dr. Noureddine Lasla and Dr. Karim Lounis.
**Project:** Mini-Project Proposal #2 - Pharmaceutical Anti-Counterfeit Verification.
