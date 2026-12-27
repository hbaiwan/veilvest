import { useState } from 'react';
import { isAddress, type Address, type WalletClient } from 'viem';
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

export default function AuditPage({ account, walletClient, onConnect }: Props) {
  const [idInput, setIdInput] = useState('');
  const [scheduleId, setScheduleId] = useState<bigint>();
  const [meta, setMeta] = useState<ScheduleMeta>();
  const [total, setTotal] = useState<string>();
  const [auditor, setAuditor] = useState('');
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  const isCreator = !!account && !!meta && meta.creator.toLowerCase() === account.toLowerCase();

  async function load() {
    setError(undefined);
    setTotal(undefined);
    setNotice(undefined);
    if (!/^\d+$/.test(idInput.trim())) {
      setError('Enter a numeric schedule ID.');
      return;
    }
    const id = BigInt(idInput.trim());
    setBusy('load');
    try {
      setMeta(await readScheduleMeta(id));
      setScheduleId(id);
    } catch (err) {
      setMeta(undefined);
      setScheduleId(undefined);
      setError(friendlyError(err));
    } finally {
      setBusy(undefined);
    }
  }

  async function decryptTotal() {
    if (scheduleId === undefined) return;
    if (!account || !walletClient) {
      onConnect();
      return;
    }
    setBusy('decrypt');
    setError(undefined);
    try {
      const handle = await publicClient.readContract({
        address: VEILVEST_ADDRESS,
        abi: veilVestAbi,
        functionName: 'getTotal',
        args: [scheduleId],
      });
      const value = await decryptHandle(handle, walletClient, account);
      setTotal(formatCusdc(value));
    } catch (err) {
      setError(
        `Could not decrypt the total. If you are the auditor, ask the schedule creator to authorize your address first. (${friendlyError(err)})`,
      );
    } finally {
      setBusy(undefined);
    }
  }

  async function authorize() {
    if (scheduleId === undefined) return;
    if (!account || !walletClient) {
      onConnect();
      return;
    }
    if (!isAddress(auditor)) {
      setError('Auditor is not a valid address.');
      return;
    }
    setBusy('authorize');
    setError(undefined);
    setNotice(undefined);
    try {
      const hash = await walletClient.writeContract({
        account,
        chain: walletClient.chain,
        address: VEILVEST_ADDRESS,
        abi: veilVestAbi,
        functionName: 'authorizeAuditor',
        args: [scheduleId, auditor as Address],
      });
      await publicClient.waitForTransactionReceipt({ hash });
      setNotice(`Auditor ${auditor} authorized to decrypt the total. Tx: ${txLink(hash)}`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section className="card">
      <h2>Audit a schedule</h2>
      <p className="muted">
        Addresses and unlock times are public. The schedule total stays encrypted until the creator authorizes an
        auditor — and even then, individual tranche amounts remain hidden.
      </p>

      <div className="row">
        <label>
          Schedule ID
          <input inputMode="numeric" placeholder="e.g. 0" value={idInput} onChange={(e) => setIdInput(e.target.value)} />
        </label>
        <button onClick={() => void load()} disabled={busy === 'load'}>
          {busy === 'load' ? 'Loading…' : 'Load schedule'}
        </button>
      </div>

      {meta && scheduleId !== undefined && (
        <div className="detail">
          <h3>Schedule #{scheduleId.toString()}</h3>
          <p className="muted">
            Creator {meta.creator}
            <br />
            Beneficiary {meta.beneficiary}
          </p>
          <table>
            <thead>
              <tr>
                <th>Tranche</th>
                <th>Unlock time</th>
                <th>Status</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {[0, 1, 2].map((i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>{new Date(Number(meta.unlockTimes[i]) * 1000).toLocaleString()}</td>
                  <td>{meta.claimed[i] ? 'Claimed' : 'Not claimed'}</td>
                  <td>🔒 encrypted</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="row">
            <button className="primary" onClick={() => void decryptTotal()} disabled={busy === 'decrypt'}>
              {busy === 'decrypt' ? 'Decrypting…' : account ? 'Decrypt schedule total' : 'Connect wallet to decrypt'}
            </button>
            {total && (
              <span className="success">
                Total: <strong>{total} cUSDC</strong>
              </span>
            )}
          </div>

          {isCreator && (
            <div className="detail">
              <h3>Authorize an auditor</h3>
              <p className="muted">
                You created this schedule. Authorizing an address lets it decrypt the total only — never the
                per-tranche amounts.
              </p>
              <div className="row">
                <label>
                  Auditor address
                  <input placeholder="0x…" value={auditor} onChange={(e) => setAuditor(e.target.value)} spellCheck={false} />
                </label>
                <button onClick={() => void authorize()} disabled={busy === 'authorize'}>
                  {busy === 'authorize' ? 'Authorizing…' : 'Authorize auditor'}
                </button>
              </div>
            </div>
          )}
          {account && !isCreator && (
            <p className="muted">Only the creator can authorize auditors; your wallet is not the creator.</p>
          )}
        </div>
      )}

      {notice && <p className="success">{notice}</p>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
