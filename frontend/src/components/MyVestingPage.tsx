import { useCallback, useEffect, useState } from 'react';
import type { Address, WalletClient } from 'viem';
import {
  VEILVEST_ADDRESS,
  decryptHandle,
  formatCusdc,
  friendlyError,
  publicClient,
  readScheduleMeta,
  txLink,
  veilVestAbi,
  type ScheduleMeta,
} from '../lib/veilvest';

type Props = {
  account?: Address;
  walletClient?: WalletClient;
  onConnect: () => void;
};

type ScheduleRow = { id: bigint; meta: ScheduleMeta };

export default function MyVestingPage({ account, walletClient, onConnect }: Props) {
  const [rows, setRows] = useState<ScheduleRow[]>([]);
  const [selected, setSelected] = useState<bigint>();
  const [manualId, setManualId] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [claimedAmounts, setClaimedAmounts] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      const count = await publicClient.readContract({
        address: VEILVEST_ADDRESS,
        abi: veilVestAbi,
        functionName: 'scheduleCount',
      });
      const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i));
      const metas = await Promise.all(ids.map((id) => readScheduleMeta(id)));
      setRows(ids.map((id, i) => ({ id, meta: metas[i] })));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const current = rows.find((r) => r.id === selected);
  const now = Math.floor(Date.now() / 1000);
  const isBeneficiary =
    !!account && !!current && current.meta.beneficiary.toLowerCase() === account.toLowerCase();

  function requireWallet(): boolean {
    if (!account || !walletClient) {
      onConnect();
      return false;
    }
    return true;
  }

  async function decryptTranche(id: bigint, index: number) {
    if (!requireWallet() || !account || !walletClient) return;
    const key = `${id}-${index}`;
    setBusyKey(`decrypt-${key}`);
    setError(undefined);
    try {
      const handle = await publicClient.readContract({
        address: VEILVEST_ADDRESS,
        abi: veilVestAbi,
        functionName: 'getTrancheAmount',
        args: [id, index],
      });
      const value = await decryptHandle(handle, walletClient, account);
      setAmounts((prev) => ({ ...prev, [key]: formatCusdc(value) }));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusyKey(undefined);
    }
  }

  async function claim(id: bigint, index: number) {
    if (!requireWallet() || !account || !walletClient) return;
    setBusyKey(`claim-${id}-${index}`);
    setError(undefined);
    setNotice(undefined);
    try {
      const hash = await walletClient.writeContract({
        account,
        chain: walletClient.chain,
        address: VEILVEST_ADDRESS,
        abi: veilVestAbi,
        functionName: 'claim',
        args: [id, index],
      });
      await publicClient.waitForTransactionReceipt({ hash });
      setNotice(`Tranche ${index + 1} claimed. Tx: ${txLink(hash)}`);
      await load();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusyKey(undefined);
    }
  }

  async function decryptClaimed(id: bigint, index: number) {
    if (!requireWallet() || !account || !walletClient) return;
    const key = `${id}-${index}`;
    setBusyKey(`claimed-${key}`);
    setError(undefined);
    try {
      const handle = await publicClient.readContract({
        address: VEILVEST_ADDRESS,
        abi: veilVestAbi,
        functionName: 'getClaimedAmount',
        args: [id, index],
      });
      if (/^0x0+$/.test(handle)) {
        setClaimedAmounts((prev) => ({ ...prev, [key]: 'not claimed yet' }));
        return;
      }
      const value = await decryptHandle(handle, walletClient, account);
      setClaimedAmounts((prev) => ({
        ...prev,
        [key]: value === 0n ? '0 cUSDC (pool was underfunded)' : `${formatCusdc(value)} cUSDC`,
      }));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusyKey(undefined);
    }
  }

  return (
    <section className="card">
      <h2>My vesting schedules</h2>
      <p className="muted">
        All schedules on-chain are listed; amounts stay encrypted. Only the beneficiary of a schedule can decrypt its
        tranche amounts and claim.
      </p>

      <div className="row">
        <label>
          Schedule ID
          <input
            inputMode="numeric"
            placeholder="e.g. 0"
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
          />
        </label>
        <button
          onClick={() => {
            if (/^\d+$/.test(manualId.trim())) setSelected(BigInt(manualId.trim()));
            else setError('Enter a numeric schedule ID.');
          }}
        >
          Open
        </button>
        <button onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {rows.length === 0 && !loading && <p className="muted">No schedules created yet.</p>}
      <ul className="schedule-list">
        {rows.map(({ id, meta }) => {
          const mine = !!account && meta.beneficiary.toLowerCase() === account.toLowerCase();
          return (
            <li key={id.toString()}>
              <button className={selected === id ? 'selected' : ''} onClick={() => setSelected(id)}>
                Schedule #{id.toString()}
                {mine ? ' — yours' : ''}
              </button>
              <span className="muted"> beneficiary {meta.beneficiary}</span>
            </li>
          );
        })}
      </ul>

      {current && (
        <div className="detail">
          <h3>Schedule #{current.id.toString()}</h3>
          <p className="muted">
            Creator {current.meta.creator}
            <br />
            Beneficiary {current.meta.beneficiary}
            {account && !isBeneficiary ? ' (not your wallet — decryption and claims will be rejected)' : ''}
          </p>
          <table>
            <thead>
              <tr>
                <th>Tranche</th>
                <th>Unlock time</th>
                <th>Status</th>
                <th>Amount</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {[0, 1, 2].map((i) => {
                const unlock = Number(current.meta.unlockTimes[i]);
                const claimed = current.meta.claimed[i];
                const unlocked = now >= unlock;
                const key = `${current.id}-${i}`;
                return (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{new Date(unlock * 1000).toLocaleString()}</td>
                    <td>{claimed ? 'Claimed' : unlocked ? 'Unlocked' : 'Locked'}</td>
                    <td>{amounts[key] ? `${amounts[key]} cUSDC` : '🔒 encrypted'}</td>
                    <td className="actions">
                      <button
                        onClick={() => void decryptTranche(current.id, i)}
                        disabled={busyKey === `decrypt-${key}`}
                      >
                        {busyKey === `decrypt-${key}` ? 'Decrypting…' : 'Decrypt my amount'}
                      </button>
                      {!claimed && (
                        <button
                          onClick={() => void claim(current.id, i)}
                          disabled={!unlocked || busyKey === `claim-${key}`}
                          title={unlocked ? '' : 'Not unlocked yet'}
                        >
                          {busyKey === `claim-${key}` ? 'Claiming…' : 'Claim'}
                        </button>
                      )}
                      {claimed && (
                        <button
                          onClick={() => void decryptClaimed(current.id, i)}
                          disabled={busyKey === `claimed-${key}`}
                        >
                          {busyKey === `claimed-${key}` ? 'Decrypting…' : 'Decrypt received'}
                        </button>
                      )}
                      {claimedAmounts[key] && <span className="muted"> received: {claimedAmounts[key]}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {notice && <p className="success">{notice}</p>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
