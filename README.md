# VeilVest

**Confidential token vesting on BNB Smart Chain testnet, powered by Zama FHE.**
Unlock times are public; every tranche amount stays encrypted on-chain.

Built for the BNB Chain Privacy Hackathon (Zama track). Live demo:
<https://hbaiwan.github.io/veilvest/>

## The problem

On-chain vesting is transparent by default: anyone can read exactly how much a
team member, investor, or contributor is getting, and when. That leaks
compensation, deal terms, and treasury strategy to competitors and attackers.

## The solution

VeilVest keeps the vesting schedule public (who, when) but encrypts the money
(how much) with fully homomorphic encryption:

- A creator creates a 3-tranche schedule for a beneficiary. Each tranche
  amount is encrypted in the browser with the Zama SDK and stored on-chain as
  an FHE ciphertext (`euint64`). Plaintext amounts are never stored or emitted.
- Only the beneficiary can decrypt their own tranche amounts (ACL-enforced;
  third parties are rejected).
- The creator can authorize an auditor to decrypt the schedule **total** —
  computed on-chain with `FHE.add` — without revealing individual tranches.
- At unlock time the beneficiary claims, and the contract settles in
  confidential tokens (ERC-7984 `cUSDCMock`) via `confidentialTransfer`, so
  the payout amount stays encrypted end to end.

### Privacy model

| Data | Visibility |
| --- | --- |
| Creator / beneficiary addresses | Public |
| Unlock times, claim status | Public |
| Tranche amounts | Encrypted — beneficiary only |
| Schedule total | Encrypted — creator-authorized auditor only |
| Claim payout amount | Encrypted (ERC-7984 confidential transfer) |

## Deployed contracts (BSC testnet, chainId 97)

| Contract | Address |
| --- | --- |
| VeilVest | [`0x500052d61c3cf2da9065e2c1136937bdc605d52e`](https://testnet.bscscan.com/address/0x500052d61c3cf2da9065e2c1136937bdc605d52e) |
| cUSDCMock (ERC-7984) | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |

Demo schedule `0` on the live contract holds three encrypted tranches
(100 / 200 / 300 cUSDC). It was created and verified end-to-end against the
real BSC testnet and Zama relayer: tranche 1 decrypts to 100 cUSDC for the
beneficiary, and the authorized total decrypts to 600 cUSDC.

## Architecture

- `contracts/VeilVest.sol` — vesting logic: `createSchedule`,
  `authorizeAuditor`, `claim`, plus encrypted getters. Inherits
  `ZamaMultiChainConfig` for BSC testnet FHE configuration.
- `contracts/interfaces/IERC7984.sol` — minimal ERC-7984 interface
  (`confidentialTransfer`, `confidentialBalanceOf`).
- `contracts/mocks/MockConfidentialToken.sol` — local test double that
  reproduces ERC-7984 behavior, including the silent encrypted-0 transfer on
  insufficient balance.
- `frontend/` — Vite + React + viem app with three pages (Create, My Vesting,
  Audit). Encryption/decryption run in the browser via `@fhevm/sdk`
  (relayer + EIP-712 decryption permit signed by the wallet).
- `test/VeilVest.ts` — Hardhat tests covering encrypted creation, beneficiary
  decryption, third-party rejection, auditor total-only access, claim rules,
  and settlement balance checks.

Two integration details worth noting:

- Chain 97 has no `KMSGeneration` contract, so the SDK must verify the FHE
  public key against Ethereum Sepolia (`options.keyVerification`), and
  `setFhevmRuntimeConfig` must be called before creating the client.
- ERC-7984 `confidentialTransfer` does **not** revert on insufficient
  balance — it silently transfers an encrypted 0. VeilVest therefore stores
  the amount actually transferred per claim (`getClaimedAmount`) so the
  beneficiary can decrypt and verify settlement instead of silently burning
  a claim.

## Run locally

Requirements: Node.js ≥ 22.23.4.

```bash
# Contracts: install, compile, test (10 tests)
npm install
npm test

# Frontend
cd frontend
npm install
npm run dev
```

Deploy your own instance to BSC testnet (keys via Hardhat keystore, never in
the repo):

```bash
npx hardhat keystore set BSC_TESTNET_RPC_URL
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
npm run deploy:bscTestnet
```

`frontend/scripts/e2e-demo.mjs` seeds and verifies a demo schedule against the
deployed contract; it reads a testnet-only key from the
`DEPLOYER_PRIVATE_KEY` environment variable.

## Known limitations (v1)

- **Funding-pool model.** The creator wraps USDCMock into cUSDCMock and
  transfers enough confidential tokens to the VeilVest contract before
  claims. v1 does not enforce on-chain that tranche amounts sum to at most
  the pool; if the pool is short, a claim settles an encrypted 0, which the
  beneficiary can detect by decrypting `getClaimedAmount`. An
  encrypted-sum check at schedule activation is the planned fix.
- Fixed 3 tranches per schedule; no linear vesting, revocation, or transfer
  of schedules.
- Testnet only, using mock confidential tokens. Not audited; do not use with
  real assets.

## Tech stack

Solidity 0.8.27 · Hardhat 3 · Zama FHEVM (`@fhevm/solidity`, `@fhevm/sdk`) ·
ERC-7984 confidential tokens · React + Vite + viem · BNB Smart Chain testnet

Started from the official
[fhevm Hardhat template](https://github.com/zama-ai/fhevm-hardhat-template)
(`FHECounter` and its tasks/tests remain as template reference).
