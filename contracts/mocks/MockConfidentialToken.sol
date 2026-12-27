// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64, externalEuint64, ebool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "../interfaces/IERC7984.sol";

/// @notice Local stand-in for cUSDCMock (ERC-7984) used only in Hardhat tests.
/// @dev Mirrors the one ERC-7984 behavior VeilVest must survive: an
///      insufficient balance transfers an encrypted 0 instead of reverting.
contract MockConfidentialToken is ZamaMultiChainConfig, IERC7984 {
    mapping(address => euint64) private _balances;

    function mint(address to, externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        _balances[to] = FHE.isInitialized(_balances[to]) ? FHE.add(_balances[to], amount) : amount;
        FHE.allowThis(_balances[to]);
        FHE.allow(_balances[to], to);
    }

    function confidentialTransfer(address to, euint64 amount) external returns (euint64 transferred) {
        euint64 fromBalance = _balances[msg.sender];
        ebool enough = FHE.le(amount, fromBalance);
        transferred = FHE.select(enough, amount, FHE.asEuint64(0));

        _balances[msg.sender] = FHE.sub(fromBalance, transferred);
        _balances[to] = FHE.isInitialized(_balances[to]) ? FHE.add(_balances[to], transferred) : transferred;

        FHE.allowThis(_balances[msg.sender]);
        FHE.allow(_balances[msg.sender], msg.sender);
        FHE.allowThis(_balances[to]);
        FHE.allow(_balances[to], to);
        FHE.allowThis(transferred);
        FHE.allow(transferred, msg.sender);
        FHE.allow(transferred, to);
    }

    function confidentialBalanceOf(address account) external view returns (euint64) {
        return _balances[account];
    }
}
