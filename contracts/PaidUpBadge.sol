// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, euint128, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title PaidUp badge (stage 1, part 2: compare the hidden numbers)
/// @notice Checks whether the hidden locked amount covers the workers' total hidden pay. The answer is still hidden:
/// only the employer can read it until part 3 publishes it. TEST VERSION: test networks only.
/// @dev Amounts use 6 decimals, so $1 is 1_000_000.
/// The locked amount is only a number typed by the employer for now. It does not hold any tokens, so it proves
/// nothing about real funding until it is replaced by a real token transfer.
contract PaidUpBadge is ZamaBscConfig {
    /// @notice The project that hires and pays the workers.
    address public immutable employer;

    address[] private _workers;
    mapping(address worker => euint64) private _pay;
    euint64 private _lockedAmount;

    /// @dev Bigger than a single pay (128 bits, not 64), so huge pay amounts cannot make the total wrap back to zero.
    euint128 private _totalPay;

    /// @dev Empty until someone checks, and emptied again whenever pay or the locked amount changes.
    ebool private _funded;

    error TestNetworksOnly();
    error OnlyEmployer();
    error InvalidWorker();
    error NoWorkers();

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
        _funded = ebool.wrap(0);

        FHE.allowThis(total);

        FHE.allowThis(pay);
        FHE.allow(pay, employer);
        FHE.allow(pay, worker);
    }

    /// @notice Sets the hidden locked amount. Only the employer can read it.
    function setLockedAmount(externalEuint64 encryptedAmount, bytes calldata inputProof) external onlyEmployer {
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        _lockedAmount = amount;
        _funded = ebool.wrap(0);

        FHE.allowThis(amount);
        FHE.allow(amount, employer);
    }

    /// @notice Compares the hidden locked amount with the total hidden pay. Anyone can ask for this check.
    function checkFunding() external {
        if (_workers.length == 0) revert NoWorkers();

        ebool result = FHE.ge(_lockedAmount, _totalPay);
        _funded = result;

        FHE.allowThis(result);
        FHE.allow(result, employer);
    }

    /// @notice Returns the locked box holding the yes or no answer. It is zero when a new check is needed.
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
}
