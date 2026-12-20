"use client";

import { useEffect, useState } from "react";

type WalletProvider = {
  request(args: { method: string }): Promise<unknown>;
  on?(event: "accountsChanged", listener: (value: unknown) => void): void;
  removeListener?(event: "accountsChanged", listener: (value: unknown) => void): void;
};

function provider() {
  return (window as Window & { ethereum?: WalletProvider }).ethereum;
}

function firstAddress(accounts: unknown) {
  const address = Array.isArray(accounts) ? accounts[0] : undefined;
  return typeof address === "string" && /^0x[0-9a-f]{40}$/i.test(address) ? address : undefined;
}

export function WalletConnection() {
  const [address, setAddress] = useState<string>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!address) return;
    const wallet = provider();
    const accountChanged = (accounts: unknown) => setAddress(firstAddress(accounts));
    wallet?.on?.("accountsChanged", accountChanged);
    return () => wallet?.removeListener?.("accountsChanged", accountChanged);
  }, [address]);

  async function connect() {
    const wallet = provider();
    if (!wallet) {
      setMessage("Open this page in a browser with an Ethereum wallet installed.");
      return;
    }
    setPending(true);
    setMessage("");
    try {
      const account = firstAddress(await wallet.request({ method: "eth_requestAccounts" }));
      if (account) setAddress(account);
      else setMessage("The wallet did not share an account.");
    } catch {
      setMessage("The wallet connection was canceled or could not be completed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="wallet-panel" aria-labelledby="wallet-heading">
      <div className="wallet-heading">
        <h2 id="wallet-heading">Browser wallet</h2>
        <span className={address ? "connected" : "connection-state"}>{address ? "Connected" : "Disconnected"}</span>
      </div>
      <div className="account" aria-live="polite">
        <span>Wallet address</span>
        {address ? <code>{address}</code> : <p>Connect to view your public address.</p>}
      </div>
      {message && <p className="feedback" role="status">{message}</p>}
      {address
        ? <button className="secondary" type="button" onClick={() => setAddress(undefined)}>Disconnect from this page</button>
        : <button type="button" disabled={pending} onClick={connect}>{pending ? "Check your wallet…" : "Connect wallet"}</button>}
    </section>
  );
}
