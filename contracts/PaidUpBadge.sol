// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, euint128, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title PaidUp badge
/// @notice Shows the public whether the hidden locked amount covers the workers' total hidden pay. Only that yes or no
/// is ever made public, never an amount. TEST VERSION: test networks only.
/// @dev Amounts use 6 decimals, so $1 is 1_000_000.
/// The locked amount is only a number typed by the employer for now. It does not hold any tokens, so it proves
/// nothing about real funding until it is replaced by a real token transfer.
contract PaidUpBadge is ZamaBscConfig {
    enum Status {
        NotChecked,
        NotEnoughMoney,
        FullyFunded
    }

    /// @notice The project that hires and pays the workers.
    address public immutable employer;

    address[] private _workers;
    mapping(address worker => euint64) private _pay;
    euint64 private _lockedAmount;

    /// @dev Bigger than a single pay (128 bits, not 64), so huge pay amounts cannot make the total wrap back to zero.
    euint128 private _totalPay;

    /// @dev Empty until someone checks, and emptied again whenever pay or the locked amount changes.
    ebool private _funded;

    Status private _status;
    uint256 private _checkedAt;

    error TestNetworksOnly();
    error OnlyEmployer();
    error InvalidWorker();
    error NoWorkers();
    error AlreadyChecked();
    error NothingToPublish();

    modifier onlyEmployer() {
        if (msg.sender != employer) revert OnlyEmployer();
        _;
    }

    constructor() {
        // 97 is BNB Smart Chain testnet. 31337 is the pretend blockchain on a developer's computer.
        if (block.chainid != 97 && block.chainid != 31337) revert TestNetworksOnly();
        employer = msg.sender;
    }

    /// @notice Sets or changes one worker's hidden pay. Only the employer and that worker can read it.
    function setPay(address worker, externalEuint64 encryptedPay, bytes calldata inputProof) external onlyEmployer {
        if (worker == address(0) || worker == employer) revert InvalidWorker();

        euint64 pay = FHE.fromExternal(encryptedPay, inputProof);
        euint64 oldPay = _pay[worker];
        euint128 total = _totalPay;

        // When pay changes, take the old amount out of the total before adding the new one.
        if (FHE.isInitialized(oldPay)) {
            total = FHE.sub(total, oldPay);
        } else {
            _workers.push(worker);
        }
        total = FHE.add(total, pay);

        _pay[worker] = pay;
        _totalPay = total;
        _clearBadge();

        FHE.allowThis(total);

        FHE.allowThis(pay);
        FHE.allow(pay, employer);
        FHE.allow(pay, worker);
    }

    /// @notice Sets the hidden locked amount. Only the employer can read it.
    function setLockedAmount(externalEuint64 encryptedAmount, bytes calldata inputProof) external onlyEmployer {
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        _lockedAmount = amount;
        _clearBadge();

        FHE.allowThis(amount);
        FHE.allow(amount, employer);
    }

    /// @notice Step 1: compares the hidden locked amount with the total hidden pay. Anyone can ask for this check.
    /// @dev Only the yes or no is made public. A repeat check is refused because the answer cannot have changed, and so
    /// that nobody can keep resetting a published badge.
    function checkFunding() external {
        if (_workers.length == 0) revert NoWorkers();
        if (FHE.isInitialized(_funded)) revert AlreadyChecked();

        ebool result = FHE.ge(_lockedAmount, _totalPay);
        _funded = result;
        _checkedAt = block.timestamp;

        FHE.allowThis(result);
        FHE.makePubliclyDecryptable(result);
    }

    /// @notice Step 2: publishes the opened answer. Anyone can send it, but it must carry Zama's signatures.
    /// @param isFunded The opened yes or no answer.
    /// @param proof Zama's signatures, which prove that the answer belongs to the latest check.
    function publishBadge(bool isFunded, bytes calldata proof) external {
        if (!FHE.isInitialized(_funded)) revert NothingToPublish();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(_funded);
        FHE.checkSignatures(handles, abi.encode(isFunded), proof);

        _status = isFunded ? Status.FullyFunded : Status.NotEnoughMoney;
    }

    /// @notice Returns the public badge, and when the numbers were compared (zero if a new check is needed).
    function badge() external view returns (Status status, uint256 checkedAt) {
        return (_status, _checkedAt);
    }

    /// @notice Returns the box holding the yes or no answer. It is zero when a new check is needed.
    function funded() external view returns (ebool) {
        return _funded;
    }

    /// @notice Returns the locked box holding a worker's pay, not the amount inside it.
    function payOf(address worker) external view returns (euint64) {
        return _pay[worker];
    }

    /// @notice Returns the locked box holding the locked amount, not the amount inside it.
    function lockedAmount() external view returns (euint64) {
        return _lockedAmount;
    }

    /// @notice Returns the workers' wallet addresses, which are public in this version.
    function workers() external view returns (address[] memory) {
        return _workers;
    }

    /// @dev Used whenever pay or the locked amount changes, so an old answer is never shown for new numbers.
    function _clearBadge() private {
        _funded = ebool.wrap(0);
        _status = Status.NotChecked;
        _checkedAt = 0;
    }
}
