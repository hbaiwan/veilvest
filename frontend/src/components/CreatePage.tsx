import { useState } from 'react';
import { isAddress, type Address, type Hash, type WalletClient } from 'viem';
import {
  CUSDC_ADDRESS,
  VEILVEST_ADDRESS,
  encryptAmount,
  friendlyError,
  parseCusdc,
  publicClient,
  txLink,
  veilVestAbi,
} from '../lib/veilvest';

type Props = {
  account?: Address;
  walletClient?: WalletClient;
  onConnect: () => void;
};

function defaultUnlock(hoursFromNow: number): string {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CreatePage({ account, walletClient, onConnect }: Props) {
  const [beneficiary, setBeneficiary] = useState('');
  const [unlocks, setUnlocks] = useState<[string, string, string]>([
    defaultUnlock(1),
    defaultUnlock(2),
    defaultUnlock(3),
  ]);
  const [amounts, setAmounts] = useState<[string, string, string]>(['100', '200', '300']);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>();
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<{ scheduleId: bigint; hash: Hash }>();

  async function submit() {
    setError(undefined);
    setResult(undefined);
    if (!account || !walletClient) {
      onConnect();
      return;
    }
    try {
      if (!isAddress(beneficiary)) throw new Error('Beneficiary is not a valid address.');
      const unlockTimes = unlocks.map((u) => {
        const ts = Math.floor(new Date(u).getTime() / 1000);
        if (!Number.isFinite(ts)) throw new Error('Please set all three unlock times.');
        return BigInt(ts);
      }) as [bigint, bigint, bigint];
      if (!(unlockTimes[0] < unlockTimes[1] && unlockTimes[1] < unlockTimes[2])) {
        throw new Error('Unlock times must be strictly increasing.');
      }
      const rawAmounts = amounts.map(parseCusdc);
      if (rawAmounts.some((a) => a === 0n)) throw new Error('Each tranche amount must be greater than 0.');

      setBusy(true);
      setStatus('Encrypting tranche amounts with FHE…');
      const encrypted = await Promise.all(rawAmounts.map((a) => encryptAmount(a, account)));

      setStatus('Sending createSchedule transaction…');
      const hash = await walletClient.writeContract({
        account,
        chain: walletClient.chain,
        address: VEILVEST_ADDRESS,
        abi: veilVestAbi,
        functionName: 'createSchedule',
        args: [
          beneficiary as Address,
          unlockTimes,
          encrypted.map((e) => e.encryptedValue) as [`0x${string}`, `0x${string}`, `0x${string}`],
          encrypted.map((e) => e.inputProof) as [`0x${string}`, `0x${string}`, `0x${string}`],
        ],
      });
      setStatus('Waiting for confirmation…');
      await publicClient.waitForTransactionReceipt({ hash });
      const count = await publicClient.readContract({
        address: VEILVEST_ADDRESS,
        abi: veilVestAbi,
        functionName: 'scheduleCount',
      });
      setResult({ scheduleId: count - 1n, hash });
      setStatus(undefined);
    } catch (err) {
      setError(friendlyError(err));
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  const total = amounts.reduce((sum, a) => {
    try {
      return sum + parseCusdc(a || '0');
    } catch {
      return sum;
    }
  }, 0n);

  return (
    <section className="card">
      <h2>Create a confidential vesting schedule</h2>
      <p className="muted">
        Unlock times are public. Each tranche amount is FHE-encrypted in your browser — only the beneficiary can
        decrypt their own amounts.
      </p>

      <label>
        Beneficiary address
        <input
          placeholder="0x…"
          value={beneficiary}
          onChange={(e) => setBeneficiary(e.target.value)}
          spellCheck={false}
        />
      </label>

      {[0, 1, 2].map((i) => (
        <div className="row" key={i}>
          <label>
            Tranche {i + 1} unlock time
            <input
              type="datetime-local"
              value={unlocks[i]}
              onChange={(e) => {
                const next = [...unlocks] as [string, string, string];
                next[i] = e.target.value;
                setUnlocks(next);
              }}
            />
          </label>
          <label>
            Amount (cUSDC)
            <input
              inputMode="decimal"
              value={amounts[i]}
              onChange={(e) => {
                const next = [...amounts] as [string, string, string];
                next[i] = e.target.value;
                setAmounts(next);
              }}
            />
          </label>
        </div>
      ))}

      <div className="notice">
        <strong>Funding the pool:</strong> after creating the schedule, transfer cUSDCMock (
        <code>{CUSDC_ADDRESS}</code>) totalling the schedule amount to the VeilVest contract (
        <code>{VEILVEST_ADDRESS}</code>). Claims settle from this pool — if it is underfunded, a claim transfers an
        encrypted 0 instead of reverting.
      </div>

      <button className="primary" onClick={submit} disabled={busy}>
        {busy ? 'Working…' : account ? 'Encrypt & create schedule' : 'Connect wallet to create'}
      </button>
      {total > 0n && <p className="muted">Schedule total to fund: {(Number(total) / 1e6).toString()} cUSDC</p>}
      {status && <p className="status">{status}</p>}
      {error && <p className="error">{error}</p>}
      {result && (
        <p className="success">
          Schedule <strong>#{result.scheduleId.toString()}</strong> created.{' '}
          <a href={txLink(result.hash)} target="_blank" rel="noreferrer">
            View transaction on BscScan
          </a>
        </p>
      )}
    </section>
  );
}
