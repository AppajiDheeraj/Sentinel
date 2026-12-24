"use client";

import { Loader, Wallet } from "lucide-react";
import { useState } from "react";
import { WalletPicker } from "../WalletPicker";
import type { WalletOption } from "../wallets";
import { api } from "./api";
import { connect, walletError } from "./chain";

export function WalletSignIn({ className, onSignedIn }: {
  className: string;
  onSignedIn?: (owner: WalletOption & { account: string }) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  return <>
    <button className={className} type="button" disabled={busy} onClick={() => setChoosing(true)}>
      {busy ? <><Loader className="spin" size={16} /> Check your wallet</> : <><Wallet size={16} /> Connect wallet</>}
    </button>
    {choosing && <WalletPicker onCancel={() => setChoosing(false)} onSelect={async option => {
      setChoosing(false);
      setBusy(true);
      setError("");
      try {
        const { account, wallet } = await connect(option.provider, setStatus);
        const { message } = await api.challenge(account);
        setStatus("Sign the Sentinel sign-in message in your wallet.");
        await api.signIn(await wallet.signMessage({ account, message }));
        if (onSignedIn) onSignedIn({ ...option, account });
        else window.location.assign("/dashboard");
      } catch (e) {
        setError(walletError(e));
      } finally {
        setBusy(false);
        setStatus("");
      }
    }} />}
    {(status || error) && <p className="wallet-auth-message" role={error ? "alert" : "status"}>{error || status}</p>}
  </>;
}
