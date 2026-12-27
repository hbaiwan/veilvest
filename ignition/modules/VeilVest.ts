import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

// Default: cUSDCMock on BNB Smart Chain testnet (verified on-chain 2026-12-26:
// symbol cUSDCMock, 6 decimals). Override with --parameters for other networks.
const BSC_TESTNET_CUSDC_MOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78';

export default buildModule('VeilVestModule', (m) => {
  const confidentialToken = m.getParameter('confidentialToken', BSC_TESTNET_CUSDC_MOCK);
  const veilVest = m.contract('VeilVest', [confidentialToken]);

  return { veilVest };
});
