// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";

/// @notice Minimal ERC-7984 surface VeilVest depends on.
/// @dev The full standard (OpenZeppelin confidential-contracts) currently peers
///      fhevm solidity 0.11.x while this template uses 0.14.x, so VeilVest
///      talks to the deployed cUSDCMock through this narrow interface instead
///      of importing the whole library. Signatures match ERC-7984:
///      confidentialTransfer returns the amount actually transferred, which is
///      an encrypted 0 (not a revert) when the sender balance is insufficient.
interface IERC7984 {
    function confidentialTransfer(address to, euint64 amount) external returns (euint64 transferred);

    function confidentialBalanceOf(address account) external view returns (euint64);
}
