"use client";

import { ArrowRight, Eye, EyeOff, Loader, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { AgentAvatar } from "./Avatar";
import { api } from "./api";
import "./login.css";

export function Login({ configured }: { configured: boolean }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState(false);
  return (
    <main className="login">
      <div className="login-stack">
        <header className="login-hero">
          <AgentAvatar id="sentinel" size={52} asleep />
          <h1>Sign in to Sentinel</h1>
          <p>{configured ? "Review agent tasks and approve payment simulations." : "Set SENTINEL_DASHBOARD_PASSWORD on the server to turn on the dashboard."}</p>
        </header>
        {configured && (
          <form className="card login-card" onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await api.signIn(password);
              window.location.reload();
            } catch (err) {
              setError(err instanceof Error ? err.message : "Sign-in failed.");
              setBusy(false);
            }
          }}>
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
            <p className="login-note"><ShieldCheck size={14} aria-hidden /> Your mandate contract checks each simulation.</p>
          </form>
        )}
        <a className="login-wallet" href="/wallet">
          <span>Need a wallet? <strong>Set one up</strong></span>
          <ArrowRight size={14} aria-hidden />
        </a>
      </div>
    </main>
  );
}
