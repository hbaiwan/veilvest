// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "./interfaces/IERC7984.sol";

/// @title VeilVest — confidential token vesting (BNB Chain Privacy Hackathon, Zama track)
/// @notice Unlock times are public; each tranche amount is FHE-encrypted on-chain.
///         Only the beneficiary can decrypt their own tranche amounts. The creator
///         may authorize an auditor to decrypt the schedule total — never the
///         individual tranches.
/// @dev Funding-pool model: the creator wraps USDCMock into cUSDCMock and
///      transfers enough confidential tokens to this contract before claims.
///      ERC-7984 transfers an encrypted 0 instead of reverting when the pool
///      is short, so claim() stores the amount actually transferred and lets
///      the beneficiary decrypt it to verify settlement. v1 does not enforce
///      on-chain that tranche amounts sum to the pool (documented limitation).
///      Amounts are never stored or emitted in plaintext.
contract VeilVest is ZamaMultiChainConfig {
    uint8 public constant TRANCHE_COUNT = 3;

    IERC7984 public immutable confidentialToken;

    constructor(address confidentialToken_) {
        confidentialToken = IERC7984(confidentialToken_);
    }

    struct Tranche {
        uint64 unlockTime;
        euint64 amount;
        bool claimed;
    }

    struct Schedule {
        address creator;
        address beneficiary;
        Tranche[TRANCHE_COUNT] tranches;
        euint64 total;
        bool exists;
    }

    mapping(uint256 => Schedule) private _schedules;
    /// @dev Amount actually transferred per claim (encrypted), for beneficiary verification.
    mapping(uint256 => mapping(uint8 => euint64)) private _claimedAmounts;
    uint256 public scheduleCount;

    event ScheduleCreated(uint256 indexed scheduleId, address indexed creator, address indexed beneficiary);
    event AuditorAuthorized(uint256 indexed scheduleId, address indexed auditor);
    event TrancheClaimed(uint256 indexed scheduleId, uint8 trancheIndex, address indexed beneficiary);

    error ZeroBeneficiary();
    error UnlockTimesNotIncreasing();
    error ScheduleNotFound();
    error InvalidTranche();
    error NotCreator();
    error NotBeneficiary();
    error NotYetUnlocked();
    error AlreadyClaimed();
    error ZeroAuditor();

    /// @notice Create a 3-tranche vesting schedule with encrypted amounts.
    /// @param beneficiary Who can decrypt the amounts and claim after unlock.
    /// @param unlockTimes Public unlock timestamps, strictly increasing.
    /// @param encryptedAmounts One externalEuint64 per tranche.
    /// @param inputProofs One input proof per encrypted amount.
    function createSchedule(
        address beneficiary,
        uint64[TRANCHE_COUNT] calldata unlockTimes,
        externalEuint64[TRANCHE_COUNT] calldata encryptedAmounts,
        bytes[TRANCHE_COUNT] calldata inputProofs
    ) external returns (uint256 scheduleId) {
        if (beneficiary == address(0)) revert ZeroBeneficiary();
        for (uint8 i = 1; i < TRANCHE_COUNT; i++) {
            if (unlockTimes[i] <= unlockTimes[i - 1]) revert UnlockTimesNotIncreasing();
        }

        scheduleId = scheduleCount++;
        Schedule storage schedule = _schedules[scheduleId];
        schedule.creator = msg.sender;
        schedule.beneficiary = beneficiary;
        schedule.exists = true;

        euint64 total;
        for (uint8 i = 0; i < TRANCHE_COUNT; i++) {
            euint64 amount = FHE.fromExternal(encryptedAmounts[i], inputProofs[i]);
            schedule.tranches[i] = Tranche({unlockTime: unlockTimes[i], amount: amount, claimed: false});

            // Only this contract and the beneficiary may ever decrypt a tranche.
            FHE.allowThis(amount);
            FHE.allow(amount, beneficiary);

            total = i == 0 ? amount : FHE.add(total, amount);
        }
        schedule.total = total;
        // Total stays decryptable by nobody until the creator authorizes an auditor.
        FHE.allowThis(total);

        emit ScheduleCreated(scheduleId, msg.sender, beneficiary);
    }

    /// @notice Authorize an auditor to decrypt the schedule total (selective disclosure).
    /// @dev The auditor gains no access to individual tranche amounts.
    function authorizeAuditor(uint256 scheduleId, address auditor) external {
        Schedule storage schedule = _getSchedule(scheduleId);
        if (msg.sender != schedule.creator) revert NotCreator();
        if (auditor == address(0)) revert ZeroAuditor();

        FHE.allow(schedule.total, auditor);
        emit AuditorAuthorized(scheduleId, auditor);
    }

    /// @notice Claim an unlocked tranche: settles in confidential tokens from the pool.
    /// @dev Marks claimed before the external transfer (CEI). The token contract
    ///      gets transient (single-transaction) access to the tranche amount only.
    function claim(uint256 scheduleId, uint8 trancheIndex) external {
        Schedule storage schedule = _getSchedule(scheduleId);
        if (trancheIndex >= TRANCHE_COUNT) revert InvalidTranche();
        if (msg.sender != schedule.beneficiary) revert NotBeneficiary();

        Tranche storage tranche = schedule.tranches[trancheIndex];
        if (block.timestamp < tranche.unlockTime) revert NotYetUnlocked();
        if (tranche.claimed) revert AlreadyClaimed();

        tranche.claimed = true;

        FHE.allowTransient(tranche.amount, address(confidentialToken));
        euint64 transferred = confidentialToken.confidentialTransfer(msg.sender, tranche.amount);

        _claimedAmounts[scheduleId][trancheIndex] = transferred;
        FHE.allowThis(transferred);
        FHE.allow(transferred, msg.sender);

        emit TrancheClaimed(scheduleId, trancheIndex, msg.sender);
    }

    /// @notice Encrypted amount actually transferred for a claim.
    /// @dev Only the beneficiary can decrypt it; an encrypted 0 means the pool was short.
    function getClaimedAmount(uint256 scheduleId, uint8 trancheIndex) external view returns (euint64) {
        _getSchedule(scheduleId);
        if (trancheIndex >= TRANCHE_COUNT) revert InvalidTranche();
        return _claimedAmounts[scheduleId][trancheIndex];
    }

    function getScheduleMeta(
        uint256 scheduleId
    )
        external
        view
        returns (
            address creator,
            address beneficiary,
            uint64[TRANCHE_COUNT] memory unlockTimes,
            bool[TRANCHE_COUNT] memory claimed
        )
    {
        Schedule storage schedule = _getSchedule(scheduleId);
        creator = schedule.creator;
        beneficiary = schedule.beneficiary;
        for (uint8 i = 0; i < TRANCHE_COUNT; i++) {
            unlockTimes[i] = schedule.tranches[i].unlockTime;
            claimed[i] = schedule.tranches[i].claimed;
        }
    }

    /// @notice Encrypted tranche amount handle. Decryption is ACL-gated by FHEVM:
    ///         only the beneficiary holds permission.
    function getTrancheAmount(uint256 scheduleId, uint8 trancheIndex) external view returns (euint64) {
        Schedule storage schedule = _getSchedule(scheduleId);
        if (trancheIndex >= TRANCHE_COUNT) revert InvalidTranche();
        return schedule.tranches[trancheIndex].amount;
    }

    /// @notice Encrypted total handle. Only an authorized auditor can decrypt it.
    function getTotal(uint256 scheduleId) external view returns (euint64) {
        return _getSchedule(scheduleId).total;
    }

    function _getSchedule(uint256 scheduleId) private view returns (Schedule storage schedule) {
        schedule = _schedules[scheduleId];
        if (!schedule.exists) revert ScheduleNotFound();
    }
}
