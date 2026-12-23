"use client";

import { useEffect, useState } from "react";

import { WalletPicker } from "../../../WalletPicker";
import type { WalletOption } from "../../../wallets";

function firstAddress(accounts: unknown) {
  const address = Array.isArray(accounts) ? accounts[0] : undefined;
  return typeof address === "string" && /^0x[0-9a-f]{40}$/i.test(address) ? address : undefined;
}

export function WalletConnection() {
  const [address, setAddress] = useState<string>();
  const [selected, setSelected] = useState<WalletOption>();
  const [choosing, setChoosing] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!address) return;
    const wallet = selected?.provider;
    const accountChanged = (accounts: unknown) => setAddress(firstAddress(accounts));
    wallet?.on?.("accountsChanged", accountChanged);
    return () => wallet?.removeListener?.("accountsChanged", accountChanged);
  }, [address, selected]);

  async function connect(option: WalletOption) {
    setChoosing(false);
    const wallet = option.provider;
    setSelected(option);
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
        <span>{address ? selected?.name : "Wallet address"}</span>
        {address ? <code>{address}</code> : <p>Connect to view your public address.</p>}
      </div>
      {message && <p className="feedback" role="status">{message}</p>}
      {address
        ? <button className="secondary" type="button" onClick={() => setAddress(undefined)}>Disconnect from this page</button>
        : <button type="button" disabled={pending} onClick={() => setChoosing(true)}>{pending ? "Check your wallet…" : "Connect wallet"}</button>}
      {choosing && <WalletPicker onSelect={connect} onCancel={() => setChoosing(false)} />}
    </section>
  );
}
