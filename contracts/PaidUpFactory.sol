// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {PaidUp} from "./PaidUp.sol";

/// @title PaidUp factory
/// @notice Creates every pay period and remembers which ones it made. Anyone can put a contract online that only looks
/// like PaidUp and starts with a made-up "Fully funded" badge, so a badge must only be trusted if this factory made the
/// contract. TEST VERSION: test networks only.
/// @dev Nobody owns or controls the factory, and it never holds money.
contract PaidUpFactory {
    /// @notice True only for pay periods that this factory made.
    mapping(address payPeriod => bool) public isPayPeriod;

    mapping(address employer => address[]) private _payPeriods;

    event PayPeriodCreated(address indexed employer, address indexed payPeriod);

    /// @notice Creates a new pay period. The caller becomes its employer.
    /// @param token The private test dollar used for pay.
    /// @param payday Last moment to submit proof, and the first moment to collect pay.
    /// @param collectionTime How long workers have to collect, in seconds.
    /// @param neutralPerson Settles disputed tasks.
    function createPayPeriod(
        IERC7984 token,
        uint256 payday,
        uint256 collectionTime,
        address neutralPerson
    ) external returns (address payPeriod) {
        payPeriod = address(new PaidUp(msg.sender, token, payday, collectionTime, neutralPerson));
        isPayPeriod[payPeriod] = true;
        _payPeriods[msg.sender].push(payPeriod);
        emit PayPeriodCreated(msg.sender, payPeriod);
    }

    /// @notice Returns an employer's pay periods, oldest first.
    function payPeriodsOf(address employer) external view returns (address[] memory) {
        return _payPeriods[employer];
    }
}
