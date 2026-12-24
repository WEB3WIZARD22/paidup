// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, euint128, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";

/// @title PaidUp
/// @notice Workers accept their hidden pay, the employer locks private test dollars, and the public can see whether the
/// pay is fully funded. Workers then submit proof of each task for the employer to review, and a neutral person settles
/// disputes. From payday, workers collect what they earned, and the leftovers go back to the employer. Amounts are never
/// made public, but task shares and results are. TEST VERSION: test networks only.
/// @dev Amounts use 6 decimals, so $1 is 1_000_000. Texts such as agreements, proof and reasons stay off the
/// blockchain, and only their fingerprints are stored. Fingerprints are public, so the website must add a random
/// secret to each text first. Otherwise people could guess the text and test their guess.
/// One contract is one pay period, such as a week or a month. Only trust the ones that PaidUpFactory made.
contract PaidUp is ZamaBscConfig, IERC7984Receiver {
    enum Badge {
        NotChecked,
        NotEnoughMoney,
        FullyFunded
    }

    enum OfferStatus {
        None,
        Offered,
        Accepted,
        Declined
    }

    struct Offer {
        OfferStatus status;
        euint64 pay;
        bytes32 agreement;
    }

    enum TaskStatus {
        Open,
        Submitted,
        Objected,
        Approved,
        Rejected,
        Disputed,
        /// @dev The neutral person did not decide in time, so the worker earns half of the task's share.
        Split
    }

    struct Task {
        /// @dev Percentage of the worker's pay. A worker's shares add up to 100.
        uint8 share;
        TaskStatus status;
        /// @dev Last moment for the employer to review (Submitted), for the worker to fix or dispute (Objected), or for
        /// the neutral person to decide (Disputed). Once one of them settles the task, this is when that happened.
        uint64 deadline;
        bytes32 proof;
        bytes32 reason;
        bytes32 reply;
    }

    /// @notice How long the employer has to review proof. No reply counts as approval.
    uint256 public constant REVIEW_TIME = 3 days;

    /// @notice How long the worker has to fix or dispute a task after an objection.
    uint256 public constant FIX_TIME = 2 days;

    /// @notice How long the neutral person has to decide a dispute. No reply splits the task's share equally.
    uint256 public constant DECISION_TIME = 3 days;

    /// @notice The shortest time the employer can give workers to collect. Without it, an employer could take back earned
    /// pay moments after payday.
    uint256 public constant MIN_COLLECTION_TIME = 7 days;

    /// @notice The longest payday and collection time, so a typing mistake cannot trap the money for centuries.
    uint256 public constant MAX_TIME = 365 days;

    /// @notice These two limits keep `close` small enough to fit in one transaction, so the leftovers cannot get stuck.
    uint256 public constant MAX_WORKERS = 50;
    uint256 public constant MAX_TASKS = 50;

    /// @dev Confidential USDC (Mock), the hackathon's private test dollar on BNB testnet.
    address private constant BNB_TESTNET_CUSDC = 0xbD875FBC6048461f703691793049Da082CeF9e78;

    /// @notice The project that hires and pays the workers.
    address public immutable employer;

    /// @notice Settles disputed tasks, without being able to read anyone's pay. This can never change, so a worker
    /// agrees to this person by accepting an offer.
    address public immutable neutralPerson;

    /// @notice The private test dollar used for pay.
    IERC7984 public immutable token;

    /// @notice Last moment to submit proof for a task for the first time.
    uint256 public immutable payday;

    /// @notice How long workers have to collect, chosen by the employer. It is counted from payday, or from the moment
    /// the worker's last task is settled if that is later.
    uint256 public immutable collectionTime;

    /// @notice True once the pay is proven to be fully funded. From then on the employer cannot take money back, change
    /// an offer or remove a worker.
    bool public started;

    /// @notice True once the leftovers have gone back to the employer. Nothing can be collected after that.
    bool public closed;

    /// @notice How many of the listed workers have accepted their current offer.
    uint256 public acceptedCount;

    address[] private _workers;
    mapping(address worker => Offer) private _offers;
    mapping(address worker => Task[]) private _tasks;

    /// @notice The part of a worker's pay that they already collected, in hundredths of a percent.
    mapping(address worker => uint256) public collectedBasisPoints;
    mapping(address worker => euint64) private _collected;

    /// @dev Only counts tokens that really arrived.
    euint64 private _lockedAmount;

    /// @dev Bigger than a single pay (128 bits, not 64), so huge pay amounts cannot make the total wrap back to zero.
    euint128 private _totalPay;

    /// @dev Empty until someone checks, and emptied again whenever the workers, their pay or the locked amount change.
    ebool private _funded;

    Badge private _badge;
    uint256 private _checkedAt;

    error TestNetworksOnly();
    error WrongToken();
    error OnlyEmployer();
    error OnlyToken();
    error PeriodStarted();
    error NothingLocked();
    error InvalidWorker();
    error InvalidAgreement();
    error NoOpenOffer();
    error OfferChanged();
    error NoWorkers();
    error WaitingForWorkers();
    error AlreadyChecked();
    error NothingToPublish();
    error InvalidPayday();
    error PaydayPassed();
    error InvalidShares();
    error NotStarted();
    error InvalidTask();
    error MissingProof();
    error MissingReason();
    error CannotSubmit();
    error NotUnderReview();
    error InvalidNeutralPerson();
    error OnlyNeutralPerson();
    error MissingReply();
    error CannotDispute();
    error NotDisputed();
    error InvalidCollectionTime();
    error TooManyWorkers();
    error TooManyTasks();
    error BeforePayday();
    error NothingToCollect();
    error AlreadyClosed();
    error TasksNotSettled();
    error WaitingForCollection();

    modifier onlyEmployer() {
        if (msg.sender != employer) revert OnlyEmployer();
        _;
    }

    modifier beforeStart() {
        if (started) revert PeriodStarted();
        _;
    }

    modifier afterStart() {
        if (!started) revert NotStarted();
        _;
    }

    /// @param employer_ The project's wallet. The factory always passes the wallet that called it.
    constructor(
        address employer_,
        IERC7984 token_,
        uint256 payday_,
        uint256 collectionTime_,
        address neutralPerson_
    ) {
        // 97 is BNB Smart Chain testnet. 31337 is the pretend blockchain on a developer's computer.
        if (block.chainid != 97 && block.chainid != 31337) revert TestNetworksOnly();
        // On the testnet, a made-up token must not be able to fund a badge.
        if (block.chainid == 97 && address(token_) != BNB_TESTNET_CUSDC) revert WrongToken();
        if (payday_ <= block.timestamp || payday_ > block.timestamp + MAX_TIME) revert InvalidPayday();
        if (collectionTime_ < MIN_COLLECTION_TIME || collectionTime_ > MAX_TIME) revert InvalidCollectionTime();
        if (neutralPerson_ == address(0) || neutralPerson_ == employer_) revert InvalidNeutralPerson();
        employer = employer_;
        neutralPerson = neutralPerson_;
        token = token_;
        payday = payday_;
        collectionTime = collectionTime_;
    }

    /// @notice Offers a worker hidden pay for an agreement. A new offer replaces the old one and must be accepted again.
    /// Only the employer and that worker can read the pay.
    /// @param shares The percentage of the pay that each task is worth. They must add up to 100.
    function offerPay(
        address worker,
        bytes32 agreement,
        uint8[] calldata shares,
        externalEuint64 encryptedPay,
        bytes calldata inputProof
    ) external onlyEmployer beforeStart {
        if (worker == address(0) || worker == employer || worker == neutralPerson) revert InvalidWorker();
        if (agreement == 0) revert InvalidAgreement();

        euint64 pay = FHE.fromExternal(encryptedPay, inputProof);
        Offer storage offer = _offers[worker];
        euint128 total = _totalPay;

        // When an offer is replaced, take the old pay out of the total before adding the new one.
        if (offer.status == OfferStatus.None) {
            if (_workers.length == MAX_WORKERS) revert TooManyWorkers();
            _workers.push(worker);
        } else {
            total = FHE.sub(total, offer.pay);
        }
        if (offer.status == OfferStatus.Accepted) acceptedCount--;

        offer.status = OfferStatus.Offered;
        offer.pay = pay;
        offer.agreement = agreement;
        _setTasks(worker, shares);
        _setTotalPay(FHE.add(total, pay));
        _clearBadge();

        FHE.allowThis(pay);
        FHE.allow(pay, employer);
        FHE.allow(pay, worker);
    }

    /// @notice Accepts the caller's own offer.
    /// @param seenPay The locked box the worker opened to read their pay.
    /// @param seenAgreement The fingerprint of the agreement the worker read.
    /// @param seenShares The task shares the worker saw.
    /// @dev All must match the current offer, so the employer cannot swap it just before the worker accepts.
    function accept(euint64 seenPay, bytes32 seenAgreement, uint8[] calldata seenShares) external {
        Offer storage offer = _offers[msg.sender];
        if (offer.status != OfferStatus.Offered) revert NoOpenOffer();
        if (euint64.unwrap(offer.pay) != euint64.unwrap(seenPay) || offer.agreement != seenAgreement) {
            revert OfferChanged();
        }
        Task[] storage tasks = _tasks[msg.sender];
        if (tasks.length != seenShares.length) revert OfferChanged();
        for (uint256 i = 0; i < seenShares.length; i++) {
            if (tasks[i].share != seenShares[i]) revert OfferChanged();
        }

        offer.status = OfferStatus.Accepted;
        acceptedCount++;
    }

    /// @notice Declines the caller's own offer. The employer can then make a new offer or remove the worker.
    function decline() external {
        Offer storage offer = _offers[msg.sender];
        if (offer.status != OfferStatus.Offered) revert NoOpenOffer();
        offer.status = OfferStatus.Declined;
    }

    /// @notice Takes a worker off the list, for example after they decline.
    function removeWorker(address worker) external onlyEmployer beforeStart {
        Offer storage offer = _offers[worker];
        if (offer.status == OfferStatus.None) revert InvalidWorker();
        if (offer.status == OfferStatus.Accepted) acceptedCount--;

        _setTotalPay(FHE.sub(_totalPay, offer.pay));
        delete _offers[worker];
        delete _tasks[worker];

        uint256 last = _workers.length - 1;
        for (uint256 i = 0; i < last; i++) {
            if (_workers[i] == worker) {
                _workers[i] = _workers[last];
                break;
            }
        }
        _workers.pop();
        _clearBadge();
    }

    /// @notice Locks pay. The token calls this when the employer sends tokens here with `confidentialTransferAndCall`.
    /// Sending more adds to the locked amount. Only the employer can read it.
    /// @param from The wallet that sent the tokens.
    /// @param amount What really arrived. If the sender has too little, the token moves zero instead of failing.
    function onConfidentialTransferReceived(
        address,
        address from,
        euint64 amount,
        bytes calldata
    ) external beforeStart returns (ebool) {
        if (msg.sender != address(token)) revert OnlyToken();
        // If others could add money, they could find out how much is missing by adding a little at a time.
        if (from != employer) revert OnlyEmployer();

        // This cannot wrap around, because the token's whole supply fits in 64 bits.
        euint64 locked = FHE.add(_lockedAmount, amount);
        _lockedAmount = locked;
        _clearBadge();

        FHE.allowThis(locked);
        FHE.allow(locked, employer);

        ebool accepted = FHE.asEbool(true);
        FHE.allowTransient(accepted, msg.sender);
        return accepted;
    }

    /// @notice Sends all the locked tokens back to the employer. Only possible before the pay period starts.
    function unlockFunds() external onlyEmployer beforeStart {
        if (!FHE.isInitialized(_lockedAmount)) revert NothingLocked();
        _clearBadge();
        _returnLockedTokens();
    }

    /// @notice Step 1: compares the hidden locked amount with the total hidden pay. Anyone can ask for this check once
    /// every worker has accepted.
    /// @dev Only the yes or no is made public. A repeat check is refused because the answer cannot have changed, and so
    /// that nobody can keep resetting a published badge.
    function checkFunding() external {
        if (_workers.length == 0) revert NoWorkers();
        if (acceptedCount != _workers.length) revert WaitingForWorkers();
        if (FHE.isInitialized(_funded)) revert AlreadyChecked();

        ebool result = FHE.ge(_lockedAmount, _totalPay);
        _funded = result;
        _checkedAt = block.timestamp;

        FHE.allowThis(result);
        FHE.makePubliclyDecryptable(result);
    }

    /// @notice Step 2: publishes the opened answer. Anyone can send it, but it must carry Zama's signatures. A yes starts
    /// the pay period.
    /// @param isFunded The opened yes or no answer.
    /// @param proof Zama's signatures, which prove that the answer belongs to the latest check.
    function publishBadge(bool isFunded, bytes calldata proof) external {
        if (!FHE.isInitialized(_funded)) revert NothingToPublish();
        // Starting after payday would leave the workers no time to do any task.
        if (block.timestamp >= payday) revert PaydayPassed();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(_funded);
        FHE.checkSignatures(handles, abi.encode(isFunded), proof);

        _badge = isFunded ? Badge.FullyFunded : Badge.NotEnoughMoney;
        if (isFunded) started = true;
    }

    /// @notice Submits proof for one of the caller's own tasks, or a fix after an objection.
    /// @param proof The fingerprint of the proof.
    function submitProof(uint256 taskId, bytes32 proof) external afterStart {
        if (proof == 0) revert MissingProof();
        Task storage task = _taskOf(msg.sender, taskId);
        TaskStatus status = _currentStatus(task);
        if (status != TaskStatus.Open && status != TaskStatus.Objected) revert CannotSubmit();

        task.status = TaskStatus.Submitted;
        task.proof = proof;
        task.deadline = uint64(block.timestamp + REVIEW_TIME);
    }

    /// @notice Approves a task that is under review.
    function approveTask(address worker, uint256 taskId) external onlyEmployer {
        _settle(_taskUnderReview(worker, taskId), TaskStatus.Approved);
    }

    /// @notice Objects to a task that is under review. The worker then has 2 days to fix or dispute it.
    /// @param reason The fingerprint of the reason, which must name the standard that was missed.
    function objectToTask(address worker, uint256 taskId, bytes32 reason) external onlyEmployer {
        if (reason == 0) revert MissingReason();
        Task storage task = _taskUnderReview(worker, taskId);

        task.status = TaskStatus.Objected;
        task.reason = reason;
        task.deadline = uint64(block.timestamp + FIX_TIME);
    }

    /// @notice Asks the neutral person to decide one of the caller's own tasks, instead of fixing it.
    /// @param reply The fingerprint of the worker's reply to the objection.
    function disputeTask(uint256 taskId, bytes32 reply) external {
        if (reply == 0) revert MissingReply();
        Task storage task = _taskOf(msg.sender, taskId);
        if (_currentStatus(task) != TaskStatus.Objected) revert CannotDispute();

        task.status = TaskStatus.Disputed;
        task.reply = reply;
        task.deadline = uint64(block.timestamp + DECISION_TIME);
    }

    /// @notice Settles one disputed task. The decision is final.
    function decideTask(address worker, uint256 taskId, bool approved) external {
        if (msg.sender != neutralPerson) revert OnlyNeutralPerson();
        Task storage task = _taskOf(worker, taskId);
        if (_currentStatus(task) != TaskStatus.Disputed) revert NotDisputed();

        _settle(task, approved ? TaskStatus.Approved : TaskStatus.Rejected);
    }

    /// @notice Pays the caller what they have earned so far, from payday on. If a task is settled later, the worker can
    /// come back for that part, so a dispute never holds back the rest. No part is ever paid twice.
    function collect() external afterStart {
        if (block.timestamp < payday) revert BeforePayday();
        if (closed) revert AlreadyClosed();
        uint256 earned = earnedBasisPoints(msg.sender);
        if (earned == collectedBasisPoints[msg.sender]) revert NothingToCollect();
        collectedBasisPoints[msg.sender] = earned;

        // Works out everything earned so far, then takes off what was already paid, so rounding never adds up. The
        // multiplication needs 128 bits, because a huge pay would not fit in 64.
        euint128 share = FHE.div(FHE.mul(FHE.asEuint128(_offers[msg.sender].pay), uint128(earned)), 10_000);
        euint64 due = FHE.asEuint64(share);
        euint64 before = _collected[msg.sender];
        if (FHE.isInitialized(before)) due = FHE.sub(due, before);

        FHE.allowTransient(due, address(token));
        euint64 paid = token.confidentialTransfer(msg.sender, due);

        // Counts what really left, like when locking.
        euint64 collected = FHE.add(before, paid);
        _collected[msg.sender] = collected;
        FHE.allowThis(collected);

        euint64 locked = FHE.sub(_lockedAmount, paid);
        _lockedAmount = locked;
        FHE.allowThis(locked);
        FHE.allow(locked, employer);
    }

    /// @notice Ends the pay period and returns the leftovers to the employer. Every task must be settled, and every
    /// worker must have collected their pay or run out of time.
    function close() external onlyEmployer afterStart {
        if (closed) revert AlreadyClosed();
        for (uint256 i = 0; i < _workers.length; i++) {
            address worker = _workers[i];
            uint256 lastMoment = collectBy(worker);
            if (lastMoment == 0) revert TasksNotSettled();
            if (block.timestamp <= lastMoment && earnedBasisPoints(worker) != collectedBasisPoints[worker]) {
                revert WaitingForCollection();
            }
        }
        closed = true;
        _returnLockedTokens();
    }

    /// @notice Returns the last moment that a worker's pay is kept for them, or zero while any of their tasks is not
    /// settled. After it they can still collect until the employer closes the pay period.
    function collectBy(address worker) public view returns (uint256) {
        Task[] storage tasks = _tasks[worker];
        uint256 settledAt = payday;
        for (uint256 i = 0; i < tasks.length; i++) {
            TaskStatus status = _currentStatus(tasks[i]);
            if (status != TaskStatus.Approved && status != TaskStatus.Rejected && status != TaskStatus.Split) return 0;
            if (tasks[i].deadline > settledAt) settledAt = tasks[i].deadline;
        }
        return settledAt + collectionTime;
    }

    /// @notice Returns a worker's tasks with their status right now, including any deadline that has passed.
    function tasksOf(address worker) external view returns (Task[] memory tasks) {
        tasks = _tasks[worker];
        for (uint256 i = 0; i < tasks.length; i++) {
            tasks[i].status = _currentStatus(_tasks[worker][i]);
        }
    }

    /// @notice Returns the part of a worker's pay that is earned right now, in hundredths of a percent: 9200 is 92%, and
    /// half of a 5% task is 250. This is public in this version.
    function earnedBasisPoints(address worker) public view returns (uint256 points) {
        Task[] storage tasks = _tasks[worker];
        for (uint256 i = 0; i < tasks.length; i++) {
            TaskStatus status = _currentStatus(tasks[i]);
            if (status == TaskStatus.Approved) points += uint256(tasks[i].share) * 100;
            if (status == TaskStatus.Split) points += uint256(tasks[i].share) * 50;
        }
    }

    /// @notice Returns the public badge, and when the numbers were compared (zero if a new check is needed).
    function badge() external view returns (Badge status, uint256 checkedAt) {
        return (_badge, _checkedAt);
    }

    /// @notice Returns the box holding the yes or no answer. It is zero when a new check is needed.
    function funded() external view returns (ebool) {
        return _funded;
    }

    /// @notice Returns a worker's current offer. The pay is a locked box, not the amount inside it.
    function offerOf(address worker) external view returns (Offer memory) {
        return _offers[worker];
    }

    /// @notice Returns the locked box holding the locked amount, not the amount inside it.
    function lockedAmount() external view returns (euint64) {
        return _lockedAmount;
    }

    /// @notice Returns the workers' wallet addresses, which are public in this version.
    function workers() external view returns (address[] memory) {
        return _workers;
    }

    function _setTasks(address worker, uint8[] calldata shares) private {
        if (shares.length > MAX_TASKS) revert TooManyTasks();
        delete _tasks[worker];
        uint256 sum = 0;
        for (uint256 i = 0; i < shares.length; i++) {
            if (shares[i] == 0) revert InvalidShares();
            sum += shares[i];
            _tasks[worker].push(Task(shares[i], TaskStatus.Open, 0, 0, 0, 0));
        }
        if (sum != 100) revert InvalidShares();
    }

    function _taskOf(address worker, uint256 taskId) private view returns (Task storage) {
        Task[] storage tasks = _tasks[worker];
        if (taskId >= tasks.length) revert InvalidTask();
        return tasks[taskId];
    }

    function _taskUnderReview(address worker, uint256 taskId) private view returns (Task storage task) {
        task = _taskOf(worker, taskId);
        if (_currentStatus(task) != TaskStatus.Submitted) revert NotUnderReview();
    }

    function _settle(Task storage task, TaskStatus result) private {
        task.status = result;
        task.deadline = uint64(block.timestamp);
    }

    function _returnLockedTokens() private {
        euint64 amount = _lockedAmount;
        _lockedAmount = euint64.wrap(0);

        FHE.allowTransient(amount, address(token));
        token.confidentialTransfer(employer, amount);
    }

    /// @dev Blockchain timers do not run by themselves, so a passed deadline is worked out whenever someone looks.
    function _currentStatus(Task storage task) private view returns (TaskStatus status) {
        status = task.status;
        if (status == TaskStatus.Open && block.timestamp > payday) return TaskStatus.Rejected;
        if (status == TaskStatus.Submitted && block.timestamp > task.deadline) return TaskStatus.Approved;
        if (status == TaskStatus.Objected && block.timestamp > task.deadline) return TaskStatus.Rejected;
        if (status == TaskStatus.Disputed && block.timestamp > task.deadline) return TaskStatus.Split;
    }

    function _setTotalPay(euint128 total) private {
        _totalPay = total;
        FHE.allowThis(total);
    }

    /// @dev Used whenever the numbers change, so an old answer is never shown for new numbers.
    function _clearBadge() private {
        _funded = ebool.wrap(0);
        _badge = Badge.NotChecked;
        _checkedAt = 0;
    }
}
