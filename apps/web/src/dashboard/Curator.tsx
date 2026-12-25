"use client";

import { ArrowLeft, Check, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import type { Address, Hex } from "viem";
import { registryAbi } from "@sentinel/engine/sentinel-abi";
import type { Registration } from "../server/vendor-registration";
import type { Decision } from "../server/curator";
import type { WalletOption } from "../wallets";
import { WalletPicker } from "../WalletPicker";
import { useWalletSession } from "./WalletSession";
import { call, formatUsdc, shortWallet } from "./api";
import { connect, scan, walletError } from "./chain";

type Application = Omit<Registration, "proof">;

export function Curator({ curator, pending }: { curator: Address; pending: Application[] }) {
  const [wallet, setWallet] = useWalletSession();
  const [rows, setRows] = useState(pending);
  const [picking, setPicking] = useState<Application>();
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [hash, setHash] = useState<Hex>();
  const [error, setError] = useState("");

  async function review(row: Application, approve: boolean, option?: WalletOption) {
    const submit = (action: Decision["action"]) => call<{ status: Registration["status"]; registry?: Address }>(
      "/api/vendors/curator", { method: "POST", body: { action, id: row.id, wallet: row.wallet } });
    setPicking(undefined);
    setBusy(row.id);
    setHash(undefined);
    setError("");
    setNotice("Checking the registry…");
    try {
      const result = await submit(approve ? "prepare" : "reject");
      if (result.status === "pending") {
        if (!option || !result.registry) throw new Error("Connect the curator wallet.");
        const { account, client, wallet: signer, confirm } = await connect(option.provider, setNotice);
        if (account !== curator) throw new Error("Connect the curator wallet " + shortWallet(curator) + ".");
        setWallet({ ...option, account });
        const { request } = await client.simulateContract({
          address: result.registry, abi: registryAbi, functionName: "addVendor",
          args: [row.wallet, row.name, row.agentCard], account,
        });
        setNotice("Confirm the Tier 1 listing in your wallet.");
        const tx = await signer.writeContract(request);
        setHash(tx);
        setNotice("Waiting for confirmation on Base Sepolia…");
        await confirm(tx);
        setNotice("Verifying the listing…");
        await submit("approve");
      }
      setRows(current => current.filter(item => item.id !== row.id));
      setNotice(row.name + (approve ? " approved." : " rejected."));
    } catch (e) {
      setNotice("");
      setError(walletError(e));
    } finally {
      setBusy("");
    }
  }

  return <main className="page" style={{ maxWidth: 760, overflowWrap: "anywhere" }}>
    <div className="tile-head">
      <a className="tile-link" href="/dashboard"><ArrowLeft size={15} /> Dashboard</a>
      <span className="spacer" />
      <span className="tag" title={curator}><ShieldCheck size={14} /> Curator · {shortWallet(curator)}</span>
    </div>
    <div className="tile-head">
      <h1 style={{ fontSize: 24, lineHeight: 1.25 }}>Vendor applications</h1>
      <span className="tag">{rows.length} pending</span>
      <span className="spacer" />
      <button className="icon-btn" aria-label="Refresh applications" disabled={!!busy} onClick={() => location.reload()}><RefreshCw size={16} /></button>
    </div>
    <p className="page-lead">Approve a vendor to list their wallet at Tier 1 on Base Sepolia. Rejection only updates the application.</p>
    <div role="status">{notice}</div>
    {error && <p role="alert">{error}</p>}
    {hash && <a className="tile-link" href={scan + hash} target="_blank" rel="noreferrer">View transaction on BaseScan ↗</a>}
    {!rows.length && <p className="card tile">No pending applications.</p>}
    {rows.map(row => <article className="card tile" key={row.id} style={{ marginTop: 16 }}>
      <div className="tile-head">
        <h2 className="tile-title">{row.name}</h2><span className="spacer" />
        <span className="muted">{new Date(row.createdAt).toISOString().slice(0, 10)}</span>
      </div>
      <p className="tile-text">{row.description}</p>
      <div className="tile-text">{row.contactName} · {row.contactEmail}{row.website && <div>{row.website}</div>}</div>
      <div className="history">
        <strong>Payout wallet</strong><div className="mono" dir="ltr">{row.wallet}</div>
        <strong>Agent Card</strong><div dir="ltr">{row.agentCard}</div>
      </div>
      <details style={{ width: "100%" }}>
        <summary>Catalog · {row.catalog.items.length} products · {row.catalog.source}</summary>
        {row.catalog.url}
        {row.catalog.items.map((item, i) => <p key={i} className="tile-text">{item.name} · {item.price ? formatUsdc(item.price) : "Quote on request"}
          {item.stock != null && " · " + item.stock + " in stock"}{item.deliveryHours && " · " + item.deliveryHours + "h delivery"}</p>)}
      </details>
      <div className="tile-head">
        <button className="btn primary" disabled={!!busy} onClick={() => wallet ? void review(row, true, wallet) : setPicking(row)}>
          <Check size={16} /> {busy === row.id ? "Reviewing…" : "Approve"}
        </button>
        <button className="btn secondary" disabled={!!busy} onClick={() => {
          if (window.confirm("Reject " + row.name + "? This decision cannot be undone here.")) void review(row, false);
        }}><X size={16} /> Reject</button>
      </div>
    </article>)}
    {picking && <WalletPicker onCancel={() => setPicking(undefined)} onSelect={option => void review(picking, true, option)} />}
  </main>;
}
