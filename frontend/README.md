# VeilVest Frontend

Confidential token vesting dApp for the BNB Chain Privacy Hackathon (Zama track).
Unlock times are public; tranche amounts are FHE-encrypted — only the beneficiary
can decrypt their own amounts, and an authorized auditor can decrypt the total.

- Network: BNB Smart Chain testnet (chainId 97)
- VeilVest: `0x500052d61c3cf2da9065e2c1136937bdc605d52e`
- Confidential token (cUSDCMock, 6 decimals): `0xbD875FBC6048461f703691793049Da082CeF9e78`

## Run

```bash
npm install
npm run dev     # local development
npm run build   # production build to dist/
```

Connect an injected wallet (MetaMask); the app switches it to BSC testnet.
Note: schedule creators must fund the VeilVest pool with cUSDCMock totalling
the schedule amount, otherwise claims settle as an encrypted 0.
