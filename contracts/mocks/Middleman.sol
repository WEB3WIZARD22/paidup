// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {PaidUpFactory} from "../PaidUpFactory.sol";

/// @dev Only for tests: a contract that uses the factory for itself, such as a shared team wallet.
contract Middleman {
    function create(PaidUpFactory factory, IERC7984 token, uint256 payday, uint256 collectionTime) external {
        factory.createPayPeriod(token, payday, collectionTime);
    }
}
