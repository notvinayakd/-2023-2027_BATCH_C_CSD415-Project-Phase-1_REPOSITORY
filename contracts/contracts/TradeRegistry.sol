// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.34;

import {TradeEscrow} from "./TradeEscrow.sol";

/// @title TrustLC registry
/// @notice Creates every escrow, remembers who is named in it, and makes sure a
///         courier's tracking number is used for one deal only.
///
///         Every escrow is a clone (EIP-1167): a tiny contract that borrows its
///         code from one shared `TradeEscrow`. That makes a new deal several
///         times cheaper than deploying all the code again.
contract TradeRegistry {
    TradeEscrow public immutable escrowCode;

    mapping(address => bool) public isEscrow;
    mapping(string => address) public escrowOfTracking;
    mapping(address => address[]) private escrowsOf;

    event Proposed(address indexed escrow, address indexed buyer, address indexed seller);

    /// @param stake What each attestor stakes, in wei. A deal is at most twice this.
    constructor(uint256 stake) {
        escrowCode = new TradeEscrow(stake);
    }

    function propose(
        address seller,
        address arbitrator,
        address[3] calldata attestors,
        TradeEscrow.Terms calldata terms
    ) external returns (address escrow) {
        escrow = _clone(address(escrowCode));
        TradeEscrow(escrow).start(msg.sender, seller, arbitrator, attestors, terms);
        isEscrow[escrow] = true;
        escrowsOf[msg.sender].push(escrow);
        escrowsOf[seller].push(escrow);
        escrowsOf[arbitrator].push(escrow);
        for (uint256 i = 0; i < 3; i++) {
            escrowsOf[attestors[i]].push(escrow);
        }
        emit Proposed(escrow, msg.sender, seller);
    }

    /// @notice Every escrow that names this wallet, oldest first.
    function listFor(address who) external view returns (address[] memory) {
        return escrowsOf[who];
    }

    /// @dev Only an escrow made here may use a number. Capitals, digits and
    ///      dashes only, so "trk-1" and "TRK-1" cannot count as two numbers.
    function useTrackingNumber(string calldata trackingNumber) external {
        require(isEscrow[msg.sender], "Not an escrow");
        bytes calldata text = bytes(trackingNumber);
        require(text.length >= 5 && text.length <= 40, "Bad tracking number");
        for (uint256 i = 0; i < text.length; i++) {
            bytes1 c = text[i];
            require(
                (c >= "0" && c <= "9") || (c >= "A" && c <= "Z") || c == "-",
                "Bad tracking number"
            );
        }
        require(escrowOfTracking[trackingNumber] == address(0), "Tracking number already used");
        escrowOfTracking[trackingNumber] = msg.sender;
    }

    /// @dev The standard EIP-1167 minimal proxy.
    function _clone(address code) private returns (address made) {
        assembly ("memory-safe") {
            mstore(0x00, or(shr(0xe8, shl(0x60, code)), 0x3d602d80600a3d3981f3363d3d373d3d3d363d73000000))
            mstore(0x20, or(shl(0x78, code), 0x5af43d82803e903d91602b57fd5bf3))
            made := create(0, 0x09, 0x37)
        }
        require(made != address(0), "Could not create");
    }
}
