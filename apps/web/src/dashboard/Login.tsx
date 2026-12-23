"use client";

import { ArrowLeft, Eye, EyeOff, Loader, ShieldCheck, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { WalletPicker } from "../WalletPicker";
import { useWalletSession } from "./WalletSession";
import { connect, walletError } from "./chain";
import { useState } from "react";
import { AgentAvatar } from "./Avatar";
import { api, shortWallet } from "./api";
import "./login.css";

export function Login({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [owner, setOwner] = useWalletSession();
  const [choosing, setChoosing] = useState(false);
  const [skip, setSkip] = useState(false);
  const [network, setNetwork] = useState("");
  const ready = !!owner || skip;
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState(false);
  return (
    <main className="login">
      <div className="login-stack">
        <header className="login-hero">
          <a href="/" aria-label="Sentinel home"><AgentAvatar id="sentinel" size={64} asleep /></a>
          <div className="login-steps" aria-label={ready ? "Step 2 of 2" : "Step 1 of 2"}>
            <span>01 Wallet</span><span data-active={ready}>02 Passcode</span>
          </div>
          <h1>{ready ? "Sign in to Sentinel" : "Connect your wallet"}</h1>
          <p>{!configured ? "Set SENTINEL_DASHBOARD_PASSWORD on the server to turn on the dashboard."
            : ready ? "Enter the owner passcode to open your dashboard."
            : "Use your Base Sepolia wallet to create mandates and review deliveries."}</p>
        </header>
        {configured && !ready && (
          <div className="card login-card">
            <button className="btn primary login-submit" type="button" disabled={busy} onClick={() => setChoosing(true)}>
              {busy ? <><Loader className="spin" size={16} /> Check your wallet</> : <><Wallet size={17} /> Connect wallet</>}
            </button>
            {choosing && <WalletPicker onCancel={() => setChoosing(false)} onSelect={async option => {
              setChoosing(false);
              setError(null);
              setBusy(true);
              try {
                const { account } = await connect(option.provider, setNetwork);
                setOwner({ ...option, account });
              } catch (e) {
                setError(walletError(e));
              } finally {
                setNetwork("");
                setBusy(false);
              }
            }} />}
            {network && <p role="status" className="login-note">{network}</p>}
            {error && <span role="alert" className="field-error">{error}</span>}
            <p className="login-note"><ShieldCheck size={14} /> Connecting won't move funds or sign a transaction.</p>
          </div>
        )}
        {configured && ready && (
          <form className="card login-card" onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await api.signIn(password);
              router.refresh();
            } catch (err) {
              setError(err instanceof Error ? err.message : "Sign-in failed.");
              setBusy(false);
            }
          }}>
            {owner && <div className="login-account"><Wallet size={15} />{owner.name} · {shortWallet(owner.account)}</div>}
            <div className="field">
              <label className="field-label" htmlFor="login-passcode">Owner passcode</label>
              <div className="login-input">
                <input id="login-passcode" type={reveal ? "text" : "password"} value={password} autoComplete="current-password"
                  autoFocus required spellCheck={false} autoCapitalize="off"
                  aria-invalid={!!error || undefined} aria-describedby={error ? "login-error" : undefined} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" className="login-reveal" aria-label={reveal ? "Hide passcode" : "Show passcode"} aria-pressed={reveal}
                  aria-controls="login-passcode" onClick={() => setReveal((r) => !r)}>
                  {reveal ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
                </button>
              </div>
              {error && <span className="field-error" id="login-error" role="alert">{error}</span>}
            </div>
            <button className="btn primary login-submit" type="submit" disabled={busy} aria-busy={busy || undefined}>
              {busy ? <><Loader size={14} className="spin" aria-hidden /> Signing in…</> : "Sign in"}
            </button>
            <p className="login-note"><ShieldCheck size={14} aria-hidden /> Your mandate contract checks each payment.</p>
          </form>
        )}
        {configured && <button className="login-wallet" type="button" disabled={busy} onClick={() => {
          setOwner(undefined);
          setSkip(!ready);
          setPassword("");
          setReveal(false);
          setError(null);
        }}>{ready ? <><ArrowLeft size={14} /> Back to wallet setup</> : "Continue without wallet"}</button>}
      </div>
    </main>
  );
}
