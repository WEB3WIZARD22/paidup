// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, euint128, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";

/// @title PaidUp
/// @notice Workers accept their hidden pay, the employer locks private test dollars, and the public can see whether the
/// pay is fully funded. Only that yes or no is ever made public, never an amount. TEST VERSION: test networks only.
/// @dev Amounts use 6 decimals, so $1 is 1_000_000.
/// UNFINISHED: workers cannot collect yet, so tokens stay in this contract once the pay period starts.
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
        /// @dev Fingerprint of the written agreement. It is public, so the website must add a random secret to the
        /// text before making the fingerprint. Otherwise people could guess the text and test their guess.
        bytes32 agreement;
    }

    /// @dev Confidential USDC (Mock), the hackathon's private test dollar on BNB testnet.
    address private constant BNB_TESTNET_CUSDC = 0xbD875FBC6048461f703691793049Da082CeF9e78;

    /// @notice The project that hires and pays the workers.
    address public immutable employer;

    /// @notice The private test dollar used for pay.
    IERC7984 public immutable token;

    /// @notice True once the pay is proven to be fully funded. From then on the employer cannot take money back, change
    /// an offer or remove a worker.
    bool public started;

    /// @notice How many of the listed workers have accepted their current offer.
    uint256 public acceptedCount;

    address[] private _workers;
    mapping(address worker => Offer) private _offers;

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

    modifier onlyEmployer() {
        if (msg.sender != employer) revert OnlyEmployer();
        _;
    }

    modifier beforeStart() {
        if (started) revert PeriodStarted();
        _;
    }

    constructor(IERC7984 token_) {
        // 97 is BNB Smart Chain testnet. 31337 is the pretend blockchain on a developer's computer.
        if (block.chainid != 97 && block.chainid != 31337) revert TestNetworksOnly();
        // On the testnet, a made-up token must not be able to fund a badge.
        if (block.chainid == 97 && address(token_) != BNB_TESTNET_CUSDC) revert WrongToken();
        employer = msg.sender;
        token = token_;
    }

    /// @notice Offers a worker hidden pay for an agreement. A new offer replaces the old one and must be accepted again.
    /// Only the employer and that worker can read the pay.
    function offerPay(
        address worker,
        bytes32 agreement,
        externalEuint64 encryptedPay,
        bytes calldata inputProof
    ) external onlyEmployer beforeStart {
        if (worker == address(0) || worker == employer) revert InvalidWorker();
        if (agreement == 0) revert InvalidAgreement();

        euint64 pay = FHE.fromExternal(encryptedPay, inputProof);
        Offer storage offer = _offers[worker];
        euint128 total = _totalPay;

        // When an offer is replaced, take the old pay out of the total before adding the new one.
        if (offer.status == OfferStatus.None) {
            _workers.push(worker);
        } else {
            total = FHE.sub(total, offer.pay);
        }
        if (offer.status == OfferStatus.Accepted) acceptedCount--;

        offer.status = OfferStatus.Offered;
        offer.pay = pay;
        offer.agreement = agreement;
        _setTotalPay(FHE.add(total, pay));
        _clearBadge();

        FHE.allowThis(pay);
        FHE.allow(pay, employer);
        FHE.allow(pay, worker);
    }

    /// @notice Accepts the caller's own offer.
    /// @param seenPay The locked box the worker opened to read their pay.
    /// @param seenAgreement The fingerprint of the agreement the worker read.
    /// @dev Both must match the current offer, so the employer cannot swap it just before the worker accepts.
    function accept(euint64 seenPay, bytes32 seenAgreement) external {
        Offer storage offer = _offers[msg.sender];
        if (offer.status != OfferStatus.Offered) revert NoOpenOffer();
        if (euint64.unwrap(offer.pay) != euint64.unwrap(seenPay) || offer.agreement != seenAgreement) {
            revert OfferChanged();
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
        euint64 amount = _lockedAmount;
        if (!FHE.isInitialized(amount)) revert NothingLocked();

        _lockedAmount = euint64.wrap(0);
        _clearBadge();

        FHE.allowTransient(amount, address(token));
        token.confidentialTransfer(employer, amount);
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

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(_funded);
        FHE.checkSignatures(handles, abi.encode(isFunded), proof);

        _badge = isFunded ? Badge.FullyFunded : Badge.NotEnoughMoney;
        if (isFunded) started = true;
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
