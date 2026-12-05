// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title PharmaRegistry
/// @notice Pharmaceutical anti-counterfeit registry: participants, products, batches (Merkle-committed
///         box serials), cartons, two-step custody transfers and single-spend box dispensing.
/// @dev No currency, no payable functions, no external calls. Local/consortium demo contract.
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

    struct Participant {
        address account;
        Role role;
        AccountStatus status;
        string displayName;
        uint256 cartonSize;
        uint64 registeredAt;
        uint64 updatedAt;
    }

    struct Product {
        uint256 productId;
        string medicineName;
        string dosageForm;
        address manufacturer;
    }

    struct Batch {
        uint256 batchId;
        uint256 productId;
        string batchNumber;
        uint64 mfgDate;
        uint64 expiryDate;
        uint256 declaredBoxCount;
        uint256 cartonSize;
        bytes32 merkleRoot;
        string proofCid;
        address manufacturer;
        BatchStatus status;
        string statusReason;
        address recalledBy;
        uint64 registeredAt;
        uint64 statusUpdatedAt;
    }

    struct Carton {
        bytes32 cartonId;
        string cartonCode;
        uint256 batchId;
        uint256 cartonSize;
        uint256 dispensedCount;
        address currentHolder;
        uint256 pendingProposalId;
        bool quarantined;
        string quarantineReason;
        address[] holderHistory;
    }

    struct TransferProposal {
        uint256 proposalId;
        address sender;
        address recipient;
        bytes32[] cartonIds;
        ProposalStatus status;
        uint64 createdAt;
        uint64 resolvedAt;
    }

    struct DispenseRecord {
        bool isDispensed;
        address pharmacy;
        uint64 dispensedAt;
    }

    struct VerifyResult {
        bool cartonExists;
        bool proofValid;
        bool isDispensed;
        bool batchExpired;
        DispenseRecord dispenseRecord;
        Carton carton;
        Batch batch;
        Product product;
        Participant currentHolderInfo;
        Participant manufacturerInfo;
        Participant dispensingPharmacyInfo;
        Participant[] holderHistoryInfo; // one entry per carton.holderHistory address, same order
        address[] flaggedPastHolders;    // rule R7
    }

    mapping(address => Participant) public participants;
    address[] public participantAddresses;
    mapping(uint256 => Product) public products;
    uint256 public productCount;
    mapping(uint256 => Batch) public batches;
    uint256 public batchCount;
    mapping(bytes32 => Carton) public cartons;
    bytes32[] public allCartonIds;
    mapping(uint256 => bytes32[]) private batchCartonIds;
    mapping(uint256 => TransferProposal) public proposals;
    uint256 public proposalCount;
    mapping(bytes32 => DispenseRecord) public dispensedBoxes;
    mapping(address => uint256[]) private activeProposalIdsByParticipant;
    mapping(address => mapping(uint256 => uint256)) private activeProposalIndex; // index + 1
    mapping(address => uint256[]) private proposalHistoryByParticipant;

    // ------------------------------------------------------------------ events
    event ParticipantRegistered(address indexed account, Role role, string displayName, uint256 cartonSize);
    event ParticipantStatusChanged(address indexed account, AccountStatus oldStatus, AccountStatus newStatus, string reason, address indexed by);
    event ProductRegistered(uint256 indexed productId, address indexed manufacturer, string medicineName, string dosageForm);
    event BatchRegistered(uint256 indexed batchId, uint256 indexed productId, address indexed manufacturer, string batchNumber, bytes32 merkleRoot, string proofCid, uint256 cartonCount, uint256 declaredBoxCount);
    event BatchStatusChanged(uint256 indexed batchId, BatchStatus oldStatus, BatchStatus newStatus, string reason, address indexed by);
    event CartonsQuarantined(bytes32[] cartonIds, string reason, address indexed by);
    event CartonsUnquarantined(bytes32[] cartonIds, address indexed by);
    event ProposalCreated(uint256 indexed proposalId, address indexed sender, address indexed recipient, bytes32[] cartonIds);
    event ProposalAccepted(uint256 indexed proposalId, address indexed sender, address indexed recipient);
    event ProposalRejected(uint256 indexed proposalId, address indexed sender, address indexed recipient);
    event ProposalCancelled(uint256 indexed proposalId, address indexed sender, address indexed recipient, address cancelledBy, string reason);
    event CartonTransferred(bytes32 indexed cartonId, address indexed from, address indexed to, uint256 proposalId);
    event BoxDispensed(bytes32 indexed boxKey, bytes32 indexed cartonId, address indexed pharmacy, string serialNumber, uint64 dispensedAt);

    // --------------------------------------------------------------- modifiers
    modifier onlyAdmin() {
        require(hasRole(ADMIN_ROLE, msg.sender), "PR: caller is not admin");
        _;
    }

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(ADMIN_ROLE, msg.sender);
    }

    // ============================================================ participants

    /// @notice Register a new participant (Regulator only). Roles are immutable.
    function registerParticipant(address account, Role role, string calldata displayName, uint256 cartonSize)
        external
        onlyAdmin
    {
        require(account != address(0), "PR: zero address");
        require(role != Role.None, "PR: invalid role");
        require(participants[account].status == AccountStatus.Unregistered, "PR: already registered");
        require(bytes(displayName).length > 0, "PR: empty display name");
        if (role == Role.Manufacturer) {
            require(cartonSize > 0, "PR: manufacturer needs carton size");
        } else {
            require(cartonSize == 0, "PR: carton size only for manufacturer");
        }
        Participant storage p = participants[account];
        p.account = account;
        p.role = role;
        p.status = AccountStatus.Active;
        p.displayName = displayName;
        p.cartonSize = cartonSize;
        p.registeredAt = uint64(block.timestamp);
        p.updatedAt = uint64(block.timestamp);
        participantAddresses.push(account);
        emit ParticipantRegistered(account, role, displayName, cartonSize);
    }

    /// @notice Suspend an Active participant and auto-cancel all of its open proposals.
    function suspendParticipant(address account, string calldata reason) external onlyAdmin {
        require(participants[account].status == AccountStatus.Active, "PR: participant not active");
        _setStatus(account, AccountStatus.Suspended, reason);
        _autoCancelOpenProposals(account, "Participant suspended");
    }

    /// @notice Permanently revoke an Active or Suspended participant and auto-cancel its open proposals.
    function revokeParticipant(address account, string calldata reason) external onlyAdmin {
        AccountStatus s = participants[account].status;
        require(s == AccountStatus.Active || s == AccountStatus.Suspended, "PR: cannot revoke");
        _setStatus(account, AccountStatus.Revoked, reason);
        _autoCancelOpenProposals(account, "Participant revoked");
    }

    /// @notice Reinstate a Suspended participant (Revoked is permanent).
    function reinstateParticipant(address account) external onlyAdmin {
        require(participants[account].status == AccountStatus.Suspended, "PR: participant not suspended");
        _setStatus(account, AccountStatus.Active, "Reinstated");
    }

    function _setStatus(address account, AccountStatus newStatus, string memory reason) private {
        Participant storage p = participants[account];
        AccountStatus old = p.status;
        p.status = newStatus;
        p.updatedAt = uint64(block.timestamp);
        emit ParticipantStatusChanged(account, old, newStatus, reason, msg.sender);
    }

    // ================================================================ products

    /// @notice Register a medicine product owned by the calling Active Manufacturer.
    function registerProduct(string calldata medicineName, string calldata dosageForm) external returns (uint256) {
        require(_isActiveRole(msg.sender, Role.Manufacturer), "PR: caller is not active manufacturer");
        require(bytes(medicineName).length > 0, "PR: empty medicine name");
        require(bytes(dosageForm).length > 0, "PR: empty dosage form");
        uint256 id = ++productCount;
        products[id] = Product(id, medicineName, dosageForm, msg.sender);
        emit ProductRegistered(id, msg.sender, medicineName, dosageForm);
        return id;
    }

    // ================================================================= batches

    /// @notice Register a batch: commits the Merkle root of all box serials and creates its cartons.
    function registerBatch(
        uint256 productId,
        string calldata batchNumber,
        uint64 mfgDate,
        uint64 expiryDate,
        uint256 declaredBoxCount,
        bytes32 merkleRoot,
        string calldata proofCid,
        string[] calldata cartonCodes
    ) external returns (uint256) {
        require(_isActiveRole(msg.sender, Role.Manufacturer), "PR: caller is not active manufacturer");
        require(products[productId].productId != 0, "PR: product does not exist");
        require(products[productId].manufacturer == msg.sender, "PR: not product owner");
        require(bytes(batchNumber).length > 0, "PR: empty batch number");
        require(bytes(proofCid).length > 0, "PR: empty proof cid");
        require(merkleRoot != bytes32(0), "PR: zero merkle root");
        require(expiryDate > mfgDate, "PR: expiry before manufacture");
        require(expiryDate > block.timestamp, "PR: batch already expired");
        require(cartonCodes.length > 0, "PR: no cartons");
        require(cartonCodes.length <= MAX_CARTONS_PER_BATCH, "PR: too many cartons");
        require(declaredBoxCount <= MAX_BOXES_PER_CSV, "PR: too many boxes");
        uint256 size = participants[msg.sender].cartonSize;
        require(declaredBoxCount == cartonCodes.length * size, "PR: box count mismatch");

        uint256 batchId = ++batchCount;
        Batch storage b = batches[batchId];
        b.batchId = batchId;
        b.productId = productId;
        b.batchNumber = batchNumber;
        b.mfgDate = mfgDate;
        b.expiryDate = expiryDate;
        b.declaredBoxCount = declaredBoxCount;
        b.cartonSize = size;
        b.merkleRoot = merkleRoot;
        b.proofCid = proofCid;
        b.manufacturer = msg.sender;
        b.status = BatchStatus.Active;
        b.registeredAt = uint64(block.timestamp);
        b.statusUpdatedAt = uint64(block.timestamp);

        for (uint256 i = 0; i < cartonCodes.length; i++) {
            require(bytes(cartonCodes[i]).length > 0, "PR: empty carton code");
            bytes32 cid = keccak256(bytes(cartonCodes[i]));
            Carton storage c = cartons[cid];
            require(c.batchId == 0, "PR: carton already registered");
            c.cartonId = cid;
            c.cartonCode = cartonCodes[i];
            c.batchId = batchId;
            c.cartonSize = size;
            c.currentHolder = msg.sender;
            c.holderHistory.push(msg.sender);
            allCartonIds.push(cid);
            batchCartonIds[batchId].push(cid);
        }
        emit BatchRegistered(batchId, productId, msg.sender, batchNumber, merkleRoot, proofCid, cartonCodes.length, declaredBoxCount);
        return batchId;
    }

    /// @notice Mark a batch Invalid. Registering manufacturer only, while Active.
    function invalidateBatch(uint256 batchId, string calldata reason) external {
        Batch storage b = batches[batchId];
        require(b.batchId != 0, "PR: batch does not exist");
        require(b.manufacturer == msg.sender, "PR: not batch manufacturer");
        require(participants[msg.sender].status == AccountStatus.Active, "PR: manufacturer not active");
        require(b.status == BatchStatus.Active, "PR: batch not active");
        require(bytes(reason).length > 0, "PR: empty reason");
        _setBatchStatus(b, BatchStatus.Invalid, reason);
    }

    /// @notice Recall a batch. Registering manufacturer (Active or Suspended) or the Regulator.
    function recallBatch(uint256 batchId, string calldata reason) external {
        Batch storage b = batches[batchId];
        require(b.batchId != 0, "PR: batch does not exist");
        bool isAdmin = hasRole(ADMIN_ROLE, msg.sender);
        if (!isAdmin) {
            require(b.manufacturer == msg.sender, "PR: not authorized to recall");
            AccountStatus s = participants[msg.sender].status;
            require(s == AccountStatus.Active || s == AccountStatus.Suspended, "PR: manufacturer revoked");
        }
        require(b.status == BatchStatus.Active, "PR: batch not active");
        require(bytes(reason).length > 0, "PR: empty reason");
        b.recalledBy = msg.sender;
        _setBatchStatus(b, BatchStatus.Recalled, reason);
    }

    function _setBatchStatus(Batch storage b, BatchStatus newStatus, string calldata reason) private {
        BatchStatus old = b.status;
        b.status = newStatus;
        b.statusReason = reason;
        b.statusUpdatedAt = uint64(block.timestamp);
        emit BatchStatusChanged(b.batchId, old, newStatus, reason, msg.sender);
    }

    // ============================================================== quarantine

    /// @notice Regulator hard-blocks specific cartons.
    function quarantineCartons(bytes32[] calldata cartonIds, string calldata reason) external onlyAdmin {
        require(cartonIds.length > 0 && cartonIds.length <= MAX_CARTONS_PER_QUARANTINE, "PR: bad carton count");
        for (uint256 i = 0; i < cartonIds.length; i++) {
            Carton storage c = cartons[cartonIds[i]];
            require(c.batchId != 0, "PR: carton does not exist");
            c.quarantined = true;
            c.quarantineReason = reason;
        }
        emit CartonsQuarantined(cartonIds, reason, msg.sender);
    }

    /// @notice Regulator lifts quarantine on cartons.
    function unquarantineCartons(bytes32[] calldata cartonIds) external onlyAdmin {
        require(cartonIds.length > 0 && cartonIds.length <= MAX_CARTONS_PER_QUARANTINE, "PR: bad carton count");
        for (uint256 i = 0; i < cartonIds.length; i++) {
            Carton storage c = cartons[cartonIds[i]];
            require(c.batchId != 0, "PR: carton does not exist");
            c.quarantined = false;
            c.quarantineReason = "";
        }
        emit CartonsUnquarantined(cartonIds, msg.sender);
    }

    // ============================================================== transfers

    /// @notice Propose a custody transfer of cartons to a distributor or pharmacy; reserves the cartons.
    function proposeTransfer(address recipient, bytes32[] calldata cartonIds) external returns (uint256) {
        require(
            _isActiveRole(msg.sender, Role.Manufacturer) || _isActiveRole(msg.sender, Role.Distributor),
            "PR: caller cannot send cartons"
        );
        require(
            _isActiveRole(recipient, Role.Distributor) || _isActiveRole(recipient, Role.Pharmacy),
            "PR: invalid recipient"
        );
        require(recipient != msg.sender, "PR: self transfer");
        require(cartonIds.length > 0 && cartonIds.length <= MAX_CARTONS_PER_PROPOSAL, "PR: bad carton count");
        require(
            activeProposalIdsByParticipant[msg.sender].length < MAX_OPEN_PROPOSALS_PER_PARTICIPANT,
            "PR: sender open proposal cap"
        );
        require(
            activeProposalIdsByParticipant[recipient].length < MAX_OPEN_PROPOSALS_PER_PARTICIPANT,
            "PR: recipient open proposal cap"
        );

        uint256 pid = ++proposalCount;
        for (uint256 i = 0; i < cartonIds.length; i++) {
            Carton storage c = cartons[cartonIds[i]];
            require(c.batchId != 0, "PR: carton does not exist");
            require(c.currentHolder == msg.sender, "PR: not carton holder");
            require(c.pendingProposalId == 0, "PR: carton in pending proposal");
            _requireCartonTransferable(c);
            c.pendingProposalId = pid;
        }

        TransferProposal storage p = proposals[pid];
        p.proposalId = pid;
        p.sender = msg.sender;
        p.recipient = recipient;
        p.cartonIds = cartonIds;
        p.status = ProposalStatus.Proposed;
        p.createdAt = uint64(block.timestamp);

        _addActive(msg.sender, pid);
        _addActive(recipient, pid);
        proposalHistoryByParticipant[msg.sender].push(pid);
        proposalHistoryByParticipant[recipient].push(pid);
        emit ProposalCreated(pid, msg.sender, recipient, cartonIds);
        return pid;
    }

    /// @notice Named recipient accepts; all-or-nothing, every carton is re-validated.
    function acceptProposal(uint256 proposalId) external {
        TransferProposal storage p = proposals[proposalId];
        require(p.proposalId != 0, "PR: proposal does not exist");
        require(p.recipient == msg.sender, "PR: caller is not proposal recipient");
        require(participants[msg.sender].status == AccountStatus.Active, "PR: recipient not active");
        require(p.status == ProposalStatus.Proposed, "PR: proposal not open");
        require(participants[p.sender].status == AccountStatus.Active, "PR: sender not active");

        for (uint256 i = 0; i < p.cartonIds.length; i++) {
            Carton storage c = cartons[p.cartonIds[i]];
            require(c.currentHolder == p.sender, "PR: sender no longer holder");
            _requireCartonTransferable(c);
        }
        p.status = ProposalStatus.Accepted;
        p.resolvedAt = uint64(block.timestamp);
        _removeActive(p.sender, proposalId);
        _removeActive(p.recipient, proposalId);
        for (uint256 i = 0; i < p.cartonIds.length; i++) {
            Carton storage c = cartons[p.cartonIds[i]];
            c.currentHolder = p.recipient;
            c.holderHistory.push(p.recipient);
            c.pendingProposalId = 0;
            emit CartonTransferred(c.cartonId, p.sender, p.recipient, proposalId);
        }
        emit ProposalAccepted(proposalId, p.sender, p.recipient);
    }

    /// @notice Named recipient rejects. Always callable while Proposed (no batch/expiry checks).
    function rejectProposal(uint256 proposalId) external {
        TransferProposal storage p = proposals[proposalId];
        require(p.proposalId != 0, "PR: proposal does not exist");
        require(p.recipient == msg.sender, "PR: caller is not proposal recipient");
        require(p.status == ProposalStatus.Proposed, "PR: proposal not open");
        p.status = ProposalStatus.Rejected;
        p.resolvedAt = uint64(block.timestamp);
        _unlockCartons(p, proposalId);
        _removeActive(p.sender, proposalId);
        _removeActive(p.recipient, proposalId);
        emit ProposalRejected(proposalId, p.sender, p.recipient);
    }

    /// @notice Sender cancels. Always callable while Proposed (no batch/expiry checks).
    function cancelProposal(uint256 proposalId) external {
        TransferProposal storage p = proposals[proposalId];
        require(p.proposalId != 0, "PR: proposal does not exist");
        require(p.sender == msg.sender, "PR: caller is not proposal sender");
        require(p.status == ProposalStatus.Proposed, "PR: proposal not open");
        _cancelInternal(p, msg.sender, "Cancelled by sender");
    }

    function _cancelInternal(TransferProposal storage p, address by, string memory reason) private {
        p.status = ProposalStatus.Cancelled;
        p.resolvedAt = uint64(block.timestamp);
        _unlockCartons(p, p.proposalId);
        _removeActive(p.sender, p.proposalId);
        _removeActive(p.recipient, p.proposalId);
        emit ProposalCancelled(p.proposalId, p.sender, p.recipient, by, reason);
    }

    function _autoCancelOpenProposals(address account, string memory reason) private {
        // memory copy: _removeActive mutates the storage list while we iterate
        uint256[] memory open = activeProposalIdsByParticipant[account];
        for (uint256 i = 0; i < open.length; i++) {
            TransferProposal storage p = proposals[open[i]];
            if (p.status == ProposalStatus.Proposed) {
                _cancelInternal(p, msg.sender, reason);
            }
        }
    }

    function _unlockCartons(TransferProposal storage p, uint256 proposalId) private {
        for (uint256 i = 0; i < p.cartonIds.length; i++) {
            Carton storage c = cartons[p.cartonIds[i]];
            if (c.pendingProposalId == proposalId) {
                c.pendingProposalId = 0;
            }
        }
    }

    function _requireCartonTransferable(Carton storage c) private view {
        require(!c.quarantined, "PR: carton quarantined");
        Batch storage b = batches[c.batchId];
        require(b.status == BatchStatus.Active, "PR: batch not active");
        require(block.timestamp <= b.expiryDate, "PR: batch expired");
        require(participants[b.manufacturer].status == AccountStatus.Active, "PR: manufacturer not active");
    }

    function _addActive(address account, uint256 pid) private {
        activeProposalIdsByParticipant[account].push(pid);
        activeProposalIndex[account][pid] = activeProposalIdsByParticipant[account].length; // index + 1
    }

    function _removeActive(address account, uint256 pid) private {
        uint256 idx = activeProposalIndex[account][pid];
        if (idx == 0) return;
        uint256[] storage list = activeProposalIdsByParticipant[account];
        uint256 lastId = list[list.length - 1];
        list[idx - 1] = lastId;
        activeProposalIndex[account][lastId] = idx;
        list.pop();
        delete activeProposalIndex[account][pid];
    }

    // ============================================================== dispensing

    /// @notice Pharmacy dispenses one box; single-spend per (cartonId, serial). Applies the 8 guards.
    function dispenseBox(bytes32 cartonId, string calldata serialNumber, bytes32[] calldata merkleProof) external {
        // Guard 1: Active Pharmacy that currently holds the (existing) carton
        require(_isActiveRole(msg.sender, Role.Pharmacy), "PR: caller is not active pharmacy");
        Carton storage c = cartons[cartonId];
        require(c.batchId != 0, "PR: carton does not exist");
        require(c.currentHolder == msg.sender, "PR: caller is not carton holder");
        // Guard 2: not mid-transfer
        require(c.pendingProposalId == 0, "PR: carton in pending proposal");
        // Guard 3
        require(!c.quarantined, "PR: carton quarantined");
        // Guard 4
        require(c.dispensedCount < c.cartonSize, "PR: carton fully dispensed");
        // Guard 5
        Batch storage b = batches[c.batchId];
        require(b.status == BatchStatus.Active, "PR: batch not active");
        require(block.timestamp <= b.expiryDate, "PR: batch expired");
        // Guard 6
        require(participants[b.manufacturer].status == AccountStatus.Active, "PR: manufacturer not active");
        // Guard 7
        require(MerkleProof.verifyCalldata(merkleProof, b.merkleRoot, _leaf(cartonId, serialNumber)), "PR: invalid merkle proof");
        // Guard 8
        bytes32 boxKey = _boxKey(cartonId, serialNumber);
        require(!dispensedBoxes[boxKey].isDispensed, "PR: box already dispensed");

        c.dispensedCount += 1;
        dispensedBoxes[boxKey] = DispenseRecord(true, msg.sender, uint64(block.timestamp));
        emit BoxDispensed(boxKey, cartonId, msg.sender, serialNumber, uint64(block.timestamp));
    }

    // ===================================================================== views

    function getParticipant(address account) external view returns (Participant memory) {
        return participants[account];
    }

    function getAllParticipants() external view returns (Participant[] memory out) {
        out = new Participant[](participantAddresses.length);
        for (uint256 i = 0; i < out.length; i++) out[i] = participants[participantAddresses[i]];
    }

    function getProduct(uint256 id) external view returns (Product memory) {
        return products[id];
    }

    function getAllProducts() external view returns (Product[] memory out) {
        out = new Product[](productCount);
        for (uint256 i = 0; i < out.length; i++) out[i] = products[i + 1];
    }

    function getBatch(uint256 id) external view returns (Batch memory) {
        return batches[id];
    }

    function getAllBatches() external view returns (Batch[] memory out) {
        out = new Batch[](batchCount);
        for (uint256 i = 0; i < out.length; i++) out[i] = batches[i + 1];
    }

    function getBatchCartonIds(uint256 batchId) external view returns (bytes32[] memory) {
        return batchCartonIds[batchId];
    }

    function isBatchExpired(uint256 batchId) external view returns (bool) {
        return block.timestamp > batches[batchId].expiryDate;
    }

    function getCarton(bytes32 cartonId) external view returns (Carton memory) {
        return cartons[cartonId];
    }

    function getCartonCount() external view returns (uint256) {
        return allCartonIds.length;
    }

    function getAllCartonIds() external view returns (bytes32[] memory) {
        return allCartonIds;
    }

    function getCartonsByHolder(address holder) external view returns (Carton[] memory out) {
        uint256 n = 0;
        for (uint256 i = 0; i < allCartonIds.length; i++) {
            if (cartons[allCartonIds[i]].currentHolder == holder) n++;
        }
        out = new Carton[](n);
        uint256 k = 0;
        for (uint256 i = 0; i < allCartonIds.length; i++) {
            if (cartons[allCartonIds[i]].currentHolder == holder) out[k++] = cartons[allCartonIds[i]];
        }
    }

    function getProposal(uint256 id) external view returns (TransferProposal memory) {
        return proposals[id];
    }

    /// @notice Full proposal history (all statuses) of a participant.
    function getProposalsByParticipant(address account) external view returns (TransferProposal[] memory out) {
        uint256[] storage ids = proposalHistoryByParticipant[account];
        out = new TransferProposal[](ids.length);
        for (uint256 i = 0; i < ids.length; i++) out[i] = proposals[ids[i]];
    }

    /// @notice Ids of proposals currently open (Proposed) for a participant.
    function getOpenProposalIds(address account) external view returns (uint256[] memory) {
        return activeProposalIdsByParticipant[account];
    }

    function getDispenseRecord(bytes32 boxKey) external view returns (DispenseRecord memory) {
        return dispensedBoxes[boxKey];
    }

    function cartonIdOf(string calldata cartonCode) external pure returns (bytes32) {
        return keccak256(bytes(cartonCode));
    }

    function computeBoxKey(bytes32 cartonId, string calldata serial) external pure returns (bytes32) {
        return _boxKey(cartonId, serial);
    }

    function computeLeaf(bytes32 cartonId, string calldata serial) external pure returns (bytes32) {
        return _leaf(cartonId, serial);
    }

    /// @notice Zero-gas verification of a (carton, serial, proof) triple. Never reverts.
    function verifyBox(bytes32 cartonId, string calldata serialNumber, bytes32[] calldata merkleProof)
        external
        view
        returns (VerifyResult memory r)
    {
        Carton storage c = cartons[cartonId];
        if (c.batchId == 0) return r; // cartonExists = false, everything else zero/empty

        r.cartonExists = true;
        r.carton = c;
        Batch storage b = batches[c.batchId];
        r.batch = b;
        r.product = products[b.productId];
        r.batchExpired = block.timestamp > b.expiryDate;
        r.proofValid = MerkleProof.verifyCalldata(merkleProof, b.merkleRoot, _leaf(cartonId, serialNumber));

        DispenseRecord storage d = dispensedBoxes[_boxKey(cartonId, serialNumber)];
        r.dispenseRecord = d;
        r.isDispensed = d.isDispensed;

        r.currentHolderInfo = participants[c.currentHolder];
        r.manufacturerInfo = participants[b.manufacturer];
        if (d.isDispensed) r.dispensingPharmacyInfo = participants[d.pharmacy];

        uint256 hl = c.holderHistory.length;
        r.holderHistoryInfo = new Participant[](hl);
        address[] memory tmp = new address[](hl);
        uint256 flagged = 0;
        for (uint256 i = 0; i < hl; i++) {
            address h = c.holderHistory[i];
            r.holderHistoryInfo[i] = participants[h];
            if (i == 0 || h == c.currentHolder) continue; // R7: skip manufacturer & current holder
            AccountStatus s = participants[h].status;
            if (s != AccountStatus.Suspended && s != AccountStatus.Revoked) continue;
            bool seen = false;
            for (uint256 j = 0; j < flagged; j++) {
                if (tmp[j] == h) {
                    seen = true;
                    break;
                }
            }
            if (!seen) tmp[flagged++] = h;
        }
        r.flaggedPastHolders = new address[](flagged);
        for (uint256 i = 0; i < flagged; i++) r.flaggedPastHolders[i] = tmp[i];
    }

    // ================================================================= internals

    function _isActiveRole(address account, Role role) private view returns (bool) {
        Participant storage p = participants[account];
        return p.status == AccountStatus.Active && p.role == role;
    }

    function _leaf(bytes32 cartonId, string calldata serial) private pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(cartonId, serial))));
    }

    function _boxKey(bytes32 cartonId, string calldata serial) private pure returns (bytes32) {
        return keccak256(abi.encode(cartonId, serial));
    }
}
