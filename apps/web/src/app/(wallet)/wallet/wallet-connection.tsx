"use client";

import { useEffect, useState } from "react";
import { call } from "../../../dashboard/api";

type Agent = { address?: string; demo?: string };

export function WalletConnection() {
  const [agent, setAgent] = useState<Agent>();
  const [linked, setLinked] = useState<boolean>();
  const [importing, setImporting] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    call<Agent>("/api/account/agent").then(setAgent).catch(e => setError(e.message));
    call<{ linked: boolean }>("/api/account/slack").then(result => setLinked(result.linked)).catch(e => setError(e.message));
  }, []);
  const save = async (action: "create" | "connect") => {
    setBusy(true);
    setError("");
    try {
      const next = await call<Agent>("/api/account/agent", { method: "POST", body: {
        action, ...(action === "connect" ? { privateKey: key.trim() } : {}),
      } });
      setAgent(next);
      setImporting(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the agent wallet.");
    } finally {
      setKey("");
      setBusy(false);
    }
  };

  return <>
    <section className="wallet-panel" aria-labelledby="wallet-heading">
      <div className="wallet-heading">
        <h2 id="wallet-heading">Agent wallet</h2>
        <span className={agent?.address ? "connected" : "connection-state"}>
          {agent?.address ? "Ready" : agent?.demo ? "Shared demo agent available" : agent ? "Setup required" : "Loading…"}
        </span>
      </div>
      {agent?.address ? <div className="account">
        <span>Base Sepolia address</span>
        <code>{agent.address}</code>
        <p>This agent pays the transaction fees for your purchases. When it runs low, Sentinel asks your wallet to send it a little Base Sepolia ETH as you create a task.</p>
        <p><a href={`https://sepolia.basescan.org/address/${agent.address}`} target="_blank" rel="noreferrer">View on BaseScan</a></p>
      </div> : <>
        {agent?.demo && <div className="account"><span>Shared demo agent address</span><code>{agent.demo}</code></div>}
        <div className="wallet-actions">
          <button type="button" disabled={!agent || busy} onClick={() => save("create")}>Create agent wallet</button>
          <button className="secondary" type="button" disabled={!agent || busy} aria-expanded={importing} onClick={() => {
            setImporting(!importing);
            setKey("");
          }}>Connect agent wallet</button>
        </div>
        {importing && <form className="agent-import" onSubmit={event => { event.preventDefault(); void save("connect"); }}>
          <label htmlFor="agent-key">Dedicated testnet agent private key</label>
          <p className="note" id="agent-key-note">Use a separate Base Sepolia wallet. Sentinel stores this key to sign payments for your mandates.</p>
          <input id="agent-key" type="password" required value={key} onChange={event => setKey(event.target.value)}
            autoComplete="off" spellCheck={false} maxLength={66} aria-describedby="agent-key-note" />
          <button type="submit" disabled={busy}>{busy ? "Saving…" : "Connect"}</button>
        </form>}
      </>}
      {!importing && busy && <p role="status">Saving the agent wallet…</p>}
      {error && <p className="feedback" role="alert">{error}</p>}
    </section>
    <section className="wallet-panel slack-settings" aria-labelledby="slack-heading">
      <h2 id="slack-heading">Slack</h2>
      <p className="note">{linked === undefined ? "Checking link status…" : linked
        ? "This wallet receives task threads and approvals in a private Sentinel conversation."
        : "Open Sentinel Home in Slack and choose Link wallet to receive your tasks and approvals there."}</p>
    </section>
  </>;
}
