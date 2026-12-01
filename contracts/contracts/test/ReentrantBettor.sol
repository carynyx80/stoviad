// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IStovia} from "../interfaces/IStovia.sol";

/// @dev Test-only: a bettor whose receive() tries to claim again.
contract ReentrantBettor {
    IStovia public immutable stovia;
    address public immutable token;
    bool public attack = true;

    constructor(IStovia stovia_, address token_) {
        stovia = stovia_;
        token = token_;
    }

    function commit(uint8 side, bytes32 salt) external payable {
        stovia.commitBet{value: msg.value}(token, stovia.commitmentFor(token, address(this), side, salt));
    }

    function reveal(uint8 side, bytes32 salt) external {
        stovia.revealBet(token, side, salt);
    }

    function claim() external {
        stovia.claimWinnings(token);
    }

    function setAttack(bool a) external {
        attack = a;
    }

    receive() external payable {
        if (attack) stovia.claimWinnings(token);
    }
}
