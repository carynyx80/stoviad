// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title StoviaToken: the fixed-supply ERC20 deployed by Stovia for every launch.
/// @notice The whole supply is minted to the Stovia contract, which runs the bonding curve.
///         Stovia may pull tokens from a seller during `Stovia.sell`, so selling needs no approval.
contract StoviaToken is ERC20 {
    error OnlyStovia();

    /// @notice The Stovia contract that launched this token and holds the curve.
    address public immutable stovia;
    /// @notice Token metadata URI (image / JSON), set at launch.
    string public uri;

    constructor(string memory name_, string memory symbol_, string memory uri_, uint256 totalSupply_)
        ERC20(name_, symbol_)
    {
        stovia = msg.sender;
        uri = uri_;
        _mint(msg.sender, totalSupply_);
    }

    /// @notice Moves `amount` tokens from `from` to Stovia. Only callable by Stovia (for sell()).
    function pullFrom(address from, uint256 amount) external {
        if (msg.sender != stovia) revert OnlyStovia();
        _transfer(from, msg.sender, amount);
    }
}
