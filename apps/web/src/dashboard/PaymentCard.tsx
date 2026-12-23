"use client";

import { WalletPicker } from "../WalletPicker";
import type { WalletOption } from "../wallets";
import { useEffect, useState } from "react";
import { call, formatUsdc, shortWallet, type Receipt } from "./api";
import { ExternalLink, BadgeCheck } from "lucide-react";
import { review, scan, walletError } from "./chain";

type Metadata = { name: string; description: string; attributes: { trait_type: string; value: string }[] };
type State = {
  minted: boolean; reviewed: boolean; readyAt: number; tier: number; live: boolean;
  nft: { address: string; owner: string; metadata: Metadata | null } | null;
};

export function PaymentCard({ receipt, vendor }: { receipt: Receipt; vendor: string }) {
  const payment = receipt.payment!;
  const [state, setState] = useState<State>();
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const result = await call<State>("/api/receipts?id=" + encodeURIComponent(receipt.id));
        if (active) { setState(result); setOffline(false); }
      } catch { if (active) setOffline(true); }
    };
    void refresh();
    const poll = setInterval(refresh, 15000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { active = false; clearInterval(poll); clearInterval(tick); };
  }, [receipt.id, busy]);

  const [choice, setChoice] = useState<boolean>();
  const submit = async (positive: boolean, wallet: WalletOption) => {
    setChoice(undefined);
    setBusy(true);
    setError("");
    try {
      await review(BigInt(payment.paymentId), payment.buyer, positive, wallet.provider, setNotice);
      setState(current => current && { ...current, reviewed: true });
      window.dispatchEvent(new Event("sentinel-review"));
    } catch (e) { setError(walletError(e)); }
    finally { setBusy(false); }
  };
  const seconds = Math.max(0, Math.ceil(((state?.readyAt ?? 0) - now) / 1000));
  const nft = state?.nft;
  return <section className="card tile receipt" style={{ overflowWrap: "anywhere" }}>
    <h2 className="tile-title">{vendor} / Payment #{payment.paymentId}</h2>
    <p className="tile-text">{receipt.description}</p>
    <strong>{formatUsdc(receipt.amount)} / {state ? "Tier " + state.tier : "Checking tier"}</strong>
    {nft ? <>
      <a className="delivery-token" href={`https://sepolia.basescan.org/nft/${nft.address}/${payment.paymentId}`} target="_blank" rel="noreferrer">
        <span><BadgeCheck size={17} /> Base Sepolia · ERC-721</span>
        <strong>{nft.metadata?.name ?? "Delivery receipt #" + payment.paymentId}</strong>
        <span>View NFT on BaseScan <ExternalLink size={14} /></span>
      </a>
      <p className="tile-text">{state.minted ? "Held by buyer" : "Transferred to another wallet"} · {shortWallet(nft.owner)}</p>
      <details className="delivery-metadata">
        <summary>NFT metadata</summary>
        {nft.metadata ? <>
          <p className="tile-text">{nft.metadata.description}</p>
          <dl className="facts">
            <div><dt>Token ID</dt><dd>{payment.paymentId}</dd></div>
            <div><dt>Contract</dt><dd>{nft.address}</dd></div>
            <div><dt>Owner</dt><dd>{nft.owner}</dd></div>
            {nft.metadata.attributes.map(({ trait_type, value }) =>
              <div key={trait_type}><dt>{trait_type}</dt><dd>{value}</dd></div>)}
          </dl>
        </> : <p className="tile-text">Metadata unavailable. Retrying automatically.</p>}
      </details>
    </> : <p className="tile-text">{!state ? "Checking delivery..." : "No delivery NFT minted"}</p>}
    <a className="tile-link" href={scan + payment.hash} target="_blank" rel="noreferrer">Payment {shortWallet(payment.hash)} <ExternalLink size={12} /></a>
    {receipt.mintHash && <a className="tile-link" href={scan + receipt.mintHash} target="_blank" rel="noreferrer">Mint transaction <ExternalLink size={12} /></a>}
    {state?.reviewed ? <p>Reviewed</p> : <>
      <button className="btn primary" disabled={offline || busy || !state?.live || !state.minted} onClick={() => setChoice(true)}>Delivered properly</button>
      <button className="btn secondary" disabled={offline || busy || !state?.live || seconds > 0} onClick={() => setChoice(false)}>
        Not received{seconds > 0 && " (" + seconds + "s)"}
      </button>
    </>}
    {choice !== undefined && <WalletPicker onSelect={wallet => submit(choice, wallet)} onCancel={() => setChoice(undefined)} />}
    {notice.startsWith("0x") && notice.length === 66 ? <a href={scan + notice}>Review on BaseScan</a> : <span role="status">{notice}</span>}
    {offline && <span role="alert">Could not check delivery. Retrying.</span>}
    {error && <span role="alert">{error}</span>}
  </section>;
}
