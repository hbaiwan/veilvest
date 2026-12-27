// End-to-end demo seed + verification on BSC testnet.
// Encrypts tranche amounts with the Zama SDK (relayer), creates a schedule
// on the deployed VeilVest, then decrypts a tranche and the total back.
// Uses the testnet-only deployer wallet; never put real assets in it.
import { createPublicClient, createWalletClient, defineChain, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createFhevmClient, initFhevmRuntime, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { bscTestnet as fhevmBscTestnet, sepolia as fhevmSepolia } from '@fhevm/sdk/chains';
import { sepolia } from 'viem/chains';
import { readFileSync } from 'node:fs';

const VEILVEST = '0x500052d61c3cf2da9065e2c1136937bdc605d52e';
const chain = defineChain({
  id: 97,
  name: 'BNB Smart Chain Testnet',
  nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
  rpcUrls: { default: { http: ['https://data-seed-prebsc-1-s1.bnbchain.org:8545'] } },
});
const abi = JSON.parse(
  readFileSync(new URL('../../artifacts/contracts/VeilVest.sol/VeilVest.json', import.meta.url), 'utf8'),
).abi;
// Testnet-only deployer key, supplied via environment — never commit it:
//   DEPLOYER_PRIVATE_KEY=0x... node scripts/e2e-demo.mjs
if (!process.env.DEPLOYER_PRIVATE_KEY) {
  throw new Error('Set DEPLOYER_PRIVATE_KEY (BSC testnet only) before running.');
}
const account = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY);
const publicClient = createPublicClient({ chain, transport: http() });
const walletClient = createWalletClient({ account, chain, transport: http() });

setFhevmRuntimeConfig({});
await initFhevmRuntime();
const sepoliaClient = createPublicClient({ chain: sepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') });
const fhevm = createFhevmClient({
  publicClient,
  chain: fhevmBscTestnet,
  options: { keyVerification: { chain: fhevmSepolia, client: sepoliaClient } },
});

const existing = await publicClient.readContract({ address: VEILVEST, abi, functionName: 'scheduleCount' });
if (existing > 0n) {
  console.log('schedule already exists, verifying decrypt on id 0');
} else {
const amounts = [100_000000n, 200_000000n, 300_000000n]; // 100/200/300 cUSDC (6 decimals)
const encrypted = [];
for (const value of amounts) {
  encrypted.push(
    await fhevm.encryptValue({
      value: { type: 'uint64', value },
      contractAddress: VEILVEST,
      userAddress: account.address,
    }),
  );
}
console.log('encrypted 3 amounts via relayer');

const now = BigInt(Math.floor(Date.now() / 1000));
const hash = await walletClient.writeContract({
  address: VEILVEST,
  abi,
  functionName: 'createSchedule',
  args: [
    account.address,
    [now - 60n, now + 3600n, now + 7200n],
    encrypted.map((e) => e.encryptedValue),
    encrypted.map((e) => e.inputProof),
  ],
});
const receipt = await publicClient.waitForTransactionReceipt({ hash });
const createdId = (await publicClient.readContract({ address: VEILVEST, abi, functionName: 'scheduleCount' })) - 1n;
console.log('createSchedule tx', hash, 'status', receipt.status, 'scheduleId', createdId.toString());
}
const scheduleId = 0n;

async function decrypt(handle) {
  const transportKeyPair = await fhevm.generateTransportKeyPair();
  const signedPermit = await fhevm.signDecryptionPermit({
    contractAddresses: [VEILVEST],
    startTimestamp: Math.floor(Date.now() / 1000),
    durationSeconds: 86400,
    signerAddress: account.address,
    signer: account,
    transportKeyPair,
  });
  const result = await fhevm.decryptValue({
    encryptedValue: handle,
    contractAddress: VEILVEST,
    transportKeyPair,
    signedPermit,
  });
  return BigInt(result.value);
}

const tranche0 = await publicClient.readContract({
  address: VEILVEST,
  abi,
  functionName: 'getTrancheAmount',
  args: [scheduleId, 0],
});
console.log('tranche0 decrypted', (await decrypt(tranche0)).toString(), '(expect 100000000)');

// Authorize self as auditor, then decrypt the total.
const authHash = await walletClient.writeContract({
  address: VEILVEST,
  abi,
  functionName: 'authorizeAuditor',
  args: [scheduleId, account.address],
});
await publicClient.waitForTransactionReceipt({ hash: authHash });
const total = await publicClient.readContract({ address: VEILVEST, abi, functionName: 'getTotal', args: [scheduleId] });
console.log('total decrypted', (await decrypt(total)).toString(), '(expect 600000000)');
console.log('E2E OK scheduleId', scheduleId.toString());
