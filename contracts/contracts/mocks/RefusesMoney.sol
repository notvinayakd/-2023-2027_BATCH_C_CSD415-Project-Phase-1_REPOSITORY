// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.34;

/// A seller whose wallet refuses money until `open` is set. Test only.
contract RefusesMoney {
    bool public open;

    function setOpen(bool value) external {
        open = value;
    }

    /// Lets this contract act as a party: forwards any call to `target`.
    function act(address target, bytes calldata data) external {
        (bool ok, bytes memory out) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(out, 32), mload(out))
            }
        }
    }

    receive() external payable {
        require(open, "No thanks");
    }
}
