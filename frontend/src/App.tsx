import { useCallback, useState } from 'react';
import type { Address, WalletClient } from 'viem';
import CreatePage from './components/CreatePage';
import MyVestingPage from './components/MyVestingPage';
import AuditPage from './components/AuditPage';
import { EXPLORER, VEILVEST_ADDRESS, connectWallet, friendlyError } from './lib/veilvest';

type Tab = 'create' | 'mine' | 'audit';

export default function App() {
  const [tab, setTab] = useState<Tab>('create');
  const [account, setAccount] = useState<Address>();
  const [walletClient, setWalletClient] = useState<WalletClient>();
  const [connectError, setConnectError] = useState<string>();
  const [connecting, setConnecting] = useState(false);

  const onConnect = useCallback(async () => {
    setConnecting(true);
    setConnectError(undefined);
    try {
      const { account: acc, walletClient: wc } = await connectWallet();
      setAccount(acc);
      setWalletClient(wc);
    } catch (err) {
      setConnectError(friendlyError(err));
    } finally {
      setConnecting(false);
    }
  }, []);

  const pageProps = { account, walletClient, onConnect: () => void onConnect() };

  return (
    <div className="app">
      <header>
        <div>
          <h1>VeilVest</h1>
          <p className="muted">
            Confidential token vesting on BNB Chain testnet — unlock times public, amounts FHE-encrypted.
          </p>
        </div>
        <div className="wallet">
          {account ? (
            <span className="account" title={account}>
              {account.slice(0, 6)}…{account.slice(-4)}
            </span>
          ) : (
            <button className="primary" onClick={() => void onConnect()} disabled={connecting}>
              {connecting ? 'Connecting…' : 'Connect wallet'}
            </button>
          )}
        </div>
      </header>
      {connectError && <p className="error">{connectError}</p>}

      <nav className="tabs">
        <button className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>
          Create
        </button>
        <button className={tab === 'mine' ? 'active' : ''} onClick={() => setTab('mine')}>
          My Vesting
        </button>
        <button className={tab === 'audit' ? 'active' : ''} onClick={() => setTab('audit')}>
          Audit
        </button>
      </nav>

      {tab === 'create' && <CreatePage {...pageProps} />}
      {tab === 'mine' && <MyVestingPage {...pageProps} />}
      {tab === 'audit' && <AuditPage {...pageProps} />}

      <footer className="muted">
        VeilVest contract{' '}
        <a href={`${EXPLORER}/address/${VEILVEST_ADDRESS}`} target="_blank" rel="noreferrer">
          {VEILVEST_ADDRESS}
        </a>{' '}
        · BNB Smart Chain testnet (chainId 97) · Built with Zama FHE
      </footer>
    </div>
  );
}
