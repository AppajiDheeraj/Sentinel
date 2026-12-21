"use client";

import { Loader } from "lucide-react";
import { useState } from "react";
import { AgentAvatar } from "./Avatar";
import { api } from "./api";

export function Login({ configured }: { configured: boolean }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <main className="login">
      <div className="start-hero">
        <AgentAvatar id="sentinel" size={64} asleep />
        <h1>Sentinel</h1>
        <p>{configured ? "Enter the owner passcode to review tasks and approve payments." : "Set SENTINEL_DASHBOARD_PASSWORD on the server to turn on the dashboard."}</p>
        <a className="btn secondary sm" href="/wallet">Wallet setup</a>
      </div>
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
          <label className="field">
            <span className="field-label">Owner passcode</span>
            <input type="password" value={password} autoComplete="current-password" autoFocus required
              aria-invalid={!!error || undefined} aria-describedby={error ? "login-error" : undefined} onChange={(e) => setPassword(e.target.value)} />
            {error && <span className="field-error" id="login-error" role="alert">{error}</span>}
          </label>
          <button className="btn primary" type="submit" disabled={busy || !password}>{busy && <Loader size={14} className="spin" />} Sign in</button>
        </form>
      )}
    </main>
  );
}
