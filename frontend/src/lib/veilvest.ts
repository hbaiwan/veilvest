import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  fallback,
  http,
  type Address,
  type Hash,
  type WalletClient,
} from 'viem';
import { bscTestnet as fhevmBscTestnet, sepolia as fhevmSepolia } from '@fhevm/sdk/chains';
import { sepolia } from 'viem/chains';
import { createFhevmClient, initFhevmRuntime, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';

export const VEILVEST_ADDRESS = '0x500052d61c3cf2da9065e2c1136937bdc605d52e' as Address;
export const CUSDC_ADDRESS = '0xbD875FBC6048461f703691793049Da082CeF9e78' as Address;
export const CUSDC_DECIMALS = 6;
export const EXPLORER = 'https://testnet.bscscan.com';

export const bscTestnet = defineChain({
  id: 97,
  name: 'BNB Smart Chain Testnet',
  nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
  rpcUrls: { default: { http: ['https://data-seed-prebsc-1-s1.bnbchain.org:8545'] } },
  blockExplorers: { default: { name: 'BscScan', url: EXPLORER } },
  testnet: true,
});

export const publicClient = createPublicClient({
  chain: bscTestnet,
  transport: fallback([
    http('https://data-seed-prebsc-1-s1.bnbchain.org:8545'),
    http('https://data-seed-prebsc-2-s1.bnbchain.org:8545'),
    http('https://bsc-testnet-rpc.publicnode.com'),
  ]),
});

export const veilVestAbi = [
  {
    type: 'function',
    name: 'createSchedule',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'beneficiary', type: 'address' },
      { name: 'unlockTimes', type: 'uint64[3]' },
      { name: 'encryptedAmounts', type: 'bytes32[3]' },
      { name: 'inputProofs', type: 'bytes[3]' },
    ],
    outputs: [{ name: 'scheduleId', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'getScheduleMeta',
    stateMutability: 'view',
    inputs: [{ name: 'scheduleId', type: 'uint256' }],
    outputs: [
      { name: 'creator', type: 'address' },
      { name: 'beneficiary', type: 'address' },
      { name: 'unlockTimes', type: 'uint64[3]' },
      { name: 'claimed', type: 'bool[3]' },
    ],
  },
  {
    type: 'function',
    name: 'getTrancheAmount',
    stateMutability: 'view',
    inputs: [
      { name: 'scheduleId', type: 'uint256' },
      { name: 'trancheIndex', type: 'uint8' },
    ],
    outputs: [{ name: '', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'getTotal',
    stateMutability: 'view',
    inputs: [{ name: 'scheduleId', type: 'uint256' }],
    outputs: [{ name: '', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'getClaimedAmount',
    stateMutability: 'view',
    inputs: [
      { name: 'scheduleId', type: 'uint256' },
      { name: 'trancheIndex', type: 'uint8' },
    ],
    outputs: [{ name: '', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'authorizeAuditor',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'scheduleId', type: 'uint256' },
      { name: 'auditor', type: 'address' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'claim',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'scheduleId', type: 'uint256' },
      { name: 'trancheIndex', type: 'uint8' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'scheduleCount',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'event',
    name: 'ScheduleCreated',
    inputs: [
      { name: 'scheduleId', type: 'uint256', indexed: true },
      { name: 'creator', type: 'address', indexed: true },
      { name: 'beneficiary', type: 'address', indexed: true },
    ],
  },
] as const;

export type ScheduleMeta = {
  creator: Address;
  beneficiary: Address;
  unlockTimes: readonly [bigint, bigint, bigint];
  claimed: readonly [boolean, boolean, boolean];
};

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown }) => Promise<unknown>;
      on?: (event: string, handler: (...args: unknown[]) => void) => void;
      removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
    };
  }
}

export async function connectWallet(): Promise<{ account: Address; walletClient: WalletClient }> {
  if (!window.ethereum) {
    throw new Error('No injected wallet found. Install MetaMask and reload.');
  }
  const walletClient = createWalletClient({ chain: bscTestnet, transport: custom(window.ethereum) });
  const [account] = await walletClient.requestAddresses();
  try {
    await walletClient.switchChain({ id: bscTestnet.id });
  } catch {
    await walletClient.addChain({ chain: bscTestnet });
    await walletClient.switchChain({ id: bscTestnet.id });
  }
  return { account, walletClient };
}

let fhevmClientPromise: ReturnType<typeof createFhevmClient> | undefined;
let runtimeReady: Promise<void> | undefined;

export function getFhevmClient() {
  if (!fhevmClientPromise) {
    // SDK requires the runtime config to be set before any client/runtime.
    setFhevmRuntimeConfig({});
    // Chain 97 has no KMSGeneration contract; the SDK verifies the FHE key
    // against Ethereum Sepolia, so it needs a Sepolia client for that read.
    const sepoliaClient = createPublicClient({
      chain: sepolia,
      transport: http('https://ethereum-sepolia-rpc.publicnode.com'),
    });
    fhevmClientPromise = createFhevmClient({
      publicClient,
      chain: fhevmBscTestnet,
      options: { keyVerification: { chain: fhevmSepolia, client: sepoliaClient } },
    });
  }
  return fhevmClientPromise;
}

async function ensureRuntime() {
  if (!runtimeReady) runtimeReady = initFhevmRuntime();
  await runtimeReady;
}

/** Encrypt one tranche amount as externalEuint64 + inputProof for createSchedule. */
export async function encryptAmount(
  value: bigint,
  userAddress: Address,
): Promise<{ encryptedValue: `0x${string}`; inputProof: `0x${string}` }> {
  await ensureRuntime();
  const fhevm = getFhevmClient();
  const { encryptedValue, inputProof } = await fhevm.encryptValue({
    value: { type: 'uint64', value },
    contractAddress: VEILVEST_ADDRESS,
    userAddress,
  });
  return {
    encryptedValue: encryptedValue as unknown as `0x${string}`,
    inputProof: inputProof as `0x${string}`,
  };
}

/**
 * User-decrypt one encrypted handle owned by the connected wallet.
 * Generates a transport key pair and asks the wallet to sign an EIP-712
 * decryption permit, then decrypts via the Zama relayer.
 */
export async function decryptHandle(
  handle: `0x${string}`,
  walletClient: WalletClient,
  account: Address,
): Promise<bigint> {
  await ensureRuntime();
  const fhevm = getFhevmClient();
  const transportKeyPair = await fhevm.generateTransportKeyPair();
  const signedPermit = await fhevm.signDecryptionPermit({
    contractAddresses: [VEILVEST_ADDRESS],
    startTimestamp: Math.floor(Date.now() / 1000),
    durationSeconds: 24 * 60 * 60,
    signerAddress: account,
    signer: walletClient,
    transportKeyPair,
  });
  const result = await fhevm.decryptValue({
    encryptedValue: handle,
    contractAddress: VEILVEST_ADDRESS,
    transportKeyPair,
    signedPermit,
  });
  return BigInt(result.value as bigint);
}

export async function readScheduleMeta(id: bigint): Promise<ScheduleMeta> {
  const [creator, beneficiary, unlockTimes, claimed] = await publicClient.readContract({
    address: VEILVEST_ADDRESS,
    abi: veilVestAbi,
    functionName: 'getScheduleMeta',
    args: [id],
  });
  return { creator, beneficiary, unlockTimes, claimed };
}

export function txLink(hash: Hash): string {
  return `${EXPLORER}/tx/${hash}`;
}

export function formatCusdc(raw: bigint): string {
  const base = 10n ** BigInt(CUSDC_DECIMALS);
  const whole = raw / base;
  const frac = (raw % base).toString().padStart(CUSDC_DECIMALS, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole.toString();
}

export function parseCusdc(input: string): bigint {
  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(trimmed)) {
    throw new Error(`Invalid amount "${input}" (max 6 decimals).`);
  }
  const [whole, frac = ''] = trimmed.split('.');
  return BigInt(whole) * 10n ** BigInt(CUSDC_DECIMALS) + BigInt(frac.padEnd(CUSDC_DECIMALS, '0') || '0');
}

export function friendlyError(err: unknown): string {
  if (err instanceof Error) {
    const msg = err.message;
    if (/user rejected|denied/i.test(msg)) return 'Transaction rejected in wallet.';
    if (/ScheduleNotFound/i.test(msg)) return 'Schedule not found.';
    if (/NotBeneficiary/i.test(msg)) return 'Only the beneficiary can claim this tranche.';
    if (/NotCreator/i.test(msg)) return 'Only the schedule creator can authorize an auditor.';
    if (/NotYetUnlocked/i.test(msg)) return 'This tranche is not unlocked yet.';
    if (/AlreadyClaimed/i.test(msg)) return 'This tranche was already claimed.';
    if (/UnlockTimesNotIncreasing/i.test(msg)) return 'Unlock times must be strictly increasing.';
    if (/ZeroBeneficiary/i.test(msg)) return 'Beneficiary address cannot be the zero address.';
    if (/ZeroAuditor/i.test(msg)) return 'Auditor address cannot be the zero address.';
    if (/not allowed|ACL|permission/i.test(msg)) {
      return 'Decryption not permitted for this wallet. You may not be authorized to view this amount.';
    }
    // viem errors carry a shortMessage; prefer the first line of the message.
    const short = (err as { shortMessage?: string }).shortMessage;
    return short ?? msg.split('\n')[0];
  }
  return String(err);
}
