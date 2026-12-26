// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.34;

/// A buyer whose wallet burns all the gas it gets when money arrives. Test only.
contract BurnsGas {
    /// Lets this contract act as a party: forwards any call to `target`.
    function act(address target, bytes calldata data) external payable {
        (bool ok, bytes memory out) = target.call{value: msg.value}(data);
        if (!ok) {
            assembly {
                revert(add(out, 32), mload(out))
            }
        }
    }

    receive() external payable {
        while (true) {}
    }
}
