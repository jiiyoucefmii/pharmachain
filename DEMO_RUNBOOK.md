# PharmaChain - Demo Runbook

Everything you need to set up MetaMask in about two minutes, show the system on a phone, and run the
3-minute live defense. Group 10, Section 2 - ENSIA Introduction to Blockchain Lab 2026/2027.

---

## 1. Start the stack (5 terminals, in order)

```bash
npm run install:all      # once
npm run start:chain      # terminal 1: Hardhat node 0.0.0.0:8545 (keep open)
npm run deploy:seed      # terminal 2: deploy + seed (prints the 6 keys again if you lose them)
npm run start:backend    # terminal 3: Express 0.0.0.0:4000
npm run start:frontend   # terminal 4: Vite 0.0.0.0:5173
npm run seed:demo        # terminal 5 (optional): demo batch + 3 ready-to-scan QR URLs
```

Open <http://localhost:5173> (use `localhost`, not a LAN IP, on the presenting laptop: the in-page camera
scanner only works on `localhost`).

## 2. MetaMask setup (about 2 minutes)

### 2.1 Add the local network

MetaMask -> network selector -> **Add a custom network** (or Settings -> Networks -> Add):

| Field | Value |
|---|---|
| Network name | `Hardhat Local` |
| New RPC URL | `http://127.0.0.1:8545` |
| Chain ID | `31337` |
| Currency symbol | `ETH` |

(The app also offers to add/switch the network automatically when you click **Connect wallet**.)

### 2.2 Import the six demo accounts

MetaMask -> account menu -> **Add account or hardware wallet -> Import account -> Private key**. Paste one key per
import and rename each account so you never pick the wrong one on stage.

These are Hardhat's **public** test keys (mnemonic `test test test test test test test test test test test junk`,
path `m/44'/60'/0'/0/i`). They hold fake ETH on a local chain only. Never use them anywhere real.

| # | MetaMask name (suggested) | Role in the app | Address | Private key |
|---|---|---|---|---|
| 0 | `0 Admin` | Regulator "ANPP Regulator" | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | `0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80` |
| 1 | `1 Saidal` | Manufacturer "Saidal Constantine" (10 boxes/carton) | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | `0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d` |
| 2 | `2 Grossiste` | Distributor "Grossiste Alpha (Alger)" | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | `0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a` |
| 3 | `3 Pharmacie` | Pharmacy "Pharmacie El-Amel (Alger)" | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` | `0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6` |
| 4 | `4 Attacker` | Unregistered "Unauthorized Attacker" | `0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65` | `0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a` |
| 5 | `5 Biopharm` | Manufacturer "Biopharm Algiers" (20 boxes/carton) | `0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc` | `0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba` |

(`npm run deploy:seed` prints the same table. The keys can be re-derived with ethers `HDNodeWallet.fromPhrase`.)

### 2.3 The "Nonce too high" fix (do this after EVERY Hardhat restart)

Restarting `npm run start:chain` resets the chain to block 0, but MetaMask remembers the old nonce, so the
next transaction fails with **"Nonce too high"** / "Internal JSON-RPC error". Fix:

1. MetaMask -> **Settings -> Advanced -> Clear activity tab data** (older versions: *Reset account*).
2. Confirm. Repeat for each imported account you plan to use (the setting is per account/network).
3. Reload the app page.

Also remember that a chain restart means: `npm run deploy:seed` again, restart the backend (it archives the old
serial index automatically), optionally `npm run reset:data` for a spotless demo.

## 3. Phone QR scan over Wi-Fi / mobile hotspot

1. Put the laptop and the phone on the **same network**: the same Wi-Fi, or (most reliable) the **phone's hotspot**
   with the laptop connected to it.
2. On the laptop run `ipconfig` and note the **IPv4 Address of the Wi-Fi adapter** (for example `192.168.43.15`).
   Ignore virtual adapters (Hyper-V / WSL / VirtualBox, often `192.168.96.x`, `172.x`) - the phone cannot use them.
3. The first time Node listens on the network, Windows shows a **Firewall prompt**. Tick **Private networks**
   and click *Allow access* for Node.js. If you missed it: Windows Security -> Firewall -> Allow an app -> Node.js
   -> Private. Ports needed: **5173** (web app), **4000** (backend), **8545** (chain).
4. On the laptop go to `/manufacturer` -> **My batches -> Box QR**. In the modal choose the Wi-Fi/hotspot IP in the
   **"LAN address for phones"** selector (the app lists every non-internal IPv4 the backend sees). Each QR now encodes
   `http://<that-ip>:5173/verify?carton=<cartonCode>&serial=<serial>` and nothing else.
5. Open the phone's **native camera app**, point it at the QR, tap the link. The page loads and **auto-verifies**
   (no wallet needed). Phones block webcam access on plain-HTTP LAN pages, which is why the native camera is used
   instead of the in-page scanner.
6. To show the safety states on the phone, scan again after each action (dispense, suspend, recall) and reload.

## 4. Pre-demo checklist

- [ ] `npm run start:chain` running; `npm run deploy:seed` executed on this chain; the 6 keys imported and renamed.
- [ ] MetaMask network `Hardhat Local` (31337); **Clear activity tab data** done on accounts #0 to #3 and #5.
- [ ] Backend (`:4000`) and frontend (`:5173`) running; <http://localhost:4000/api/health> shows `"chainReachable": true`.
- [ ] Fresh start for the defense: `npm run reset:data` then restart backend (ensures no stale serial index).
      Skip `npm run seed:demo` if you want to create the batch live in Scene 2; run it if you only want ready-made QRs.
- [ ] Phone on the same network, firewall allowed, correct IP selected in the QR modal; one test scan done.
- [ ] Browser zoom 100 percent, notifications off, one tab for the app and one for `ipconfig` / terminal.
- [ ] Replica simulator in `/admin` shows both replicas **Online**.
- [ ] Know your fallback: if a transaction hangs, check the Hardhat terminal and redo "Nonce too high" fix.

## 5. The 3-minute live defense (6 scenes, about 30 seconds each)

Tip: pre-open one browser tab per role and switch MetaMask accounts (Account menu in MetaMask; the app reacts to
`accountsChanged` and shows your name and role pill in the header).

### Scene 1 - Admin and roles (0:00 - 0:30) - MetaMask: **#0 Admin**
1. Open `/admin`, click **Connect wallet**. Header shows "ANPP Regulator" with an Admin pill.
2. Point at the **Participants** table: Saidal (carton size 10), Biopharm (20), Grossiste Alpha, Pharmacie El-Amel.
3. **Say:** "The regulator approves every participant on-chain. Roles are permanent, carton size is fixed per
   manufacturer, and the contract itself refuses anyone else - not just the buttons."

### Scene 2 - Manufacturer registers a batch (0:30 - 1:00) - MetaMask: **#1 Saidal**
1. Switch to #1, open `/manufacturer`. In **Register batch** pick product *Paracetamol 500mg (Tablet)*.
2. Batch number `DEMO-001`, pick manufacture date and an expiry date in the future.
3. Set Count `20`, prefix `SAIDAL`, click **Generate sample CSV** (20 unique serials appear).
4. Click **Prepare Merkle tree**. Show the preview: **Merkle root**, **Proof CID**, 2 cartons x 10 boxes = 20 boxes.
5. Click **Register on-chain (MetaMask)** and confirm. Toast: batch confirmed.
6. In **My batches** click **Box QR**: show the QR codes and the text under them.
7. **Say:** "Twenty serials became one 32-byte Merkle root on the blockchain. The QR contains only the carton code
   and the serial. The proof lives off-chain, but the root cannot be forged."

### Scene 3 - Two-step carton transfer + provenance inspector (1:00 - 1:30) - **#1 then #2**
1. Still #1, **Inventory**: tick both cartons of batch DEMO-001. In **Propose transfer** choose
   *Grossiste Alpha (Alger)*, click **Propose transfer**, confirm. Cartons show a pending badge (reserved).
2. Switch MetaMask to **#2 Grossiste**, open `/distributor`.
3. In **Incoming proposals** open the **Pre-Acceptance Provenance Inspector**: origin badge *Single Manufacturer*,
   boxes per carton, total boxes, product / batch / expiry / manufacturer, full custody trajectory.
4. Click **Accept** and confirm. Inventory now lists both cartons.
5. **Say:** "A proposal is only a reservation. Custody changes only when the recipient signs the acceptance, after
   seeing exactly what they are accepting. It is all-or-nothing."

### Scene 4 - Pharmacy dispense and phone scan (1:30 - 2:00) - **#2 then #3**
1. Still #2: in **Inventory** tick carton 001, propose it to *Pharmacie El-Amel (Alger)*.
2. Switch to **#3 Pharmacie**, open `/pharmacy`, inspect and **Accept** the incoming proposal.
3. In **Dispense a box**: choose the carton and an undispensed serial, the app fetches the proof from Replica 1 and
   checks it on-chain; click **Dispense this box** and confirm.
4. Scan the same box's QR with the phone (or open its `/verify?...` link): **ALREADY DISPENSED** with pharmacy name
   and time. Try dispensing the same serial again: the transaction is refused (double-dispense blocked).
5. **Say:** "Each box can be dispensed exactly once - a cloned label cannot be dispensed twice. This is the same
   single-spend idea as UTXOs in Lab 3."

### Scene 5 - Safety: suspend, recall, replica outage (2:00 - 2:30) - MetaMask: **#0 Admin**
1. Switch to #0, `/admin` -> Participants -> **Suspend** *Grossiste Alpha (Alger)*, enter a reason, confirm.
2. Reload the dispensed box's `/verify` page: a **red PAST HOLDER FLAGGED** warning names "Grossiste Alpha (Alger)"
   (the dispense was still allowed - past holders only trigger a warning; a *current* holder is RESTRICTED).
3. **Emergency batch recall**: choose batch DEMO-001, reason "Contamination reported", **Recall batch**.
   Reload `/verify`: the **BATCH RECALLED** banner sits **above** ALREADY DISPENSED (a patient with a recalled box at
   home is warned first).
4. **Replica outage simulator**: click **Take offline** on Replica 1, reload `/verify`: still verifies, badge reads
   "Proof served by Replica 2 (failover)". Take **both offline**: **VERIFICATION UNAVAILABLE** (honest, never a fake pass).
   Click **Bring online** on both.
5. **Say:** "Recall and suspension are shared state that nobody can quietly edit. And if proof storage is down, we
   say so - we never guess."

### Scene 6 - Attacker console (2:30 - 3:00) - MetaMask: **#4 Attacker**
1. Switch to #4, open `/security-test`. In **Acting account** choose mode *Send through the connected wallet*
   (the default *Simulate* mode needs no wallet and shows the same reverts).
2. Click each protected action and read the result banner:
   - `registerProduct` -> "PR: caller is not active manufacturer"
   - `recallBatch(1, "attack")` -> "PR: not authorized to recall"
   - `acceptProposal(1)` -> "PR: caller is not proposal recipient"
   - `dispenseBox(...)` -> "PR: caller is not active pharmacy"
   - `registerParticipant(...)` and `quarantineCartons(...)` -> "PR: caller is not admin"
3. **Say:** "These are real Solidity reverts, decoded from the chain. Authorization is enforced by the contract,
   so hiding buttons in the UI is not our security."

Closing line: "PharmaChain proves a registered identifier and its custody - it does not claim to see inside the box.
We document those limits honestly in the report."

### Re-running the demo
Restart the chain (`Ctrl+C`, `npm run start:chain`), `npm run deploy:seed`, `npm run reset:data`, restart the
backend, **Clear activity tab data** in MetaMask for every account, then repeat.

## 6. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| MetaMask: "Nonce too high" / "Internal JSON-RPC error" | Chain restarted, wallet kept old nonce | Settings -> Advanced -> **Clear activity tab data**, reload page |
| "Wrong network" / tx never appears | MetaMask not on Chain ID 31337 | Switch to `Hardhat Local`; click **Connect wallet** to auto-switch |
| Pages show empty tables / "contract not found" | Chain restarted but `deploy:seed` not re-run, or frontend not reloaded | `npm run deploy:seed`, restart backend, hard-reload browser |
| Prepare says `DUPLICATE_SERIALS` | Serials already in the importer index (previous run) | Use **Generate sample CSV** (always unique), or `npm run reset:data` + restart backend |
| Prepare says `CHAIN_UNREACHABLE` / 503 | Hardhat node not running or `RPC_URL` wrong | Start `npm run start:chain`, check `GET :4000/api/health` |
| Prepare says `NOT_ACTIVE_MANUFACTURER` / `NOT_PRODUCT_OWNER` | Wrong MetaMask account or product of another manufacturer | Use #1 for Paracetamol, #5 for Amoxicillin |
| Revert "PR: box count mismatch" | CSV rows not a multiple of the manufacturer's carton size | Saidal = multiples of 10, Biopharm = multiples of 20 |
| Phone cannot open the QR link | Wrong IP selected, different Wi-Fi, or firewall | Pick the Wi-Fi/hotspot IP in the QR modal; allow Node.js on Private networks (ports 5173, 4000, 8545) |
| Phone page loads but shows "unavailable" | Backend (4000) or chain (8545) blocked by firewall | Allow ports 4000 and 8545 too; check `http://<ip>:4000/api/health` in the phone browser |
| In-page "Scan with camera" does nothing on phone | Browsers block the camera on plain HTTP LAN pages | Use the phone's native camera app on the QR; or the *Scan QR image* upload / paste link |
| QR modal shows several IPs | Hyper-V / WSL / VPN virtual adapters | Select the address that matches `ipconfig` for your Wi-Fi |
| `Port 5173 is already in use` | Old Vite still running (strict port) | Close the old terminal / `taskkill /IM node.exe` for the stale process |
| Hardhat `EADDRINUSE 8545` | Previous node still running | Stop it; only one chain on 8545 |
| Verify shows IDENTIFIER NOT VERIFIED for a real box | Typo in codes, or chain was reset after the QR was printed | Re-generate QR codes from the current batch; codes are case-insensitive but exact otherwise |
| Verify shows VERIFICATION UNAVAILABLE | Both replicas switched off in `/admin`, or backend down | Turn replicas back online; start the backend |
| Backend log "stale database archived" | Contract address changed (chain restarted) | Expected: old index renamed to `importer.<timestamp>.bak.sqlite`, fresh DB created |
| `npm run seed:demo` fails | Backend not running or serials from an earlier run | Start backend first; `npm run reset:data` then re-run |
