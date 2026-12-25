"use client";

import { WalletPicker } from "../WalletPicker";
import type { WalletOption } from "../wallets";
import { useEffect, useState } from "react";
import { hostedSeller } from "@sentinel/engine/sellers";
import { call, formatUsdc, shortWallet, type Receipt } from "./api";
import { BadgeCheck, ChevronRight, Link2 } from "lucide-react";
import { review, scan, walletError } from "./chain";
import { vendorMascot } from "./crew";
import { DeliveryTicket } from "./DeliveryTicket";

type Metadata = { name: string; description: string; attributes: { trait_type: string; value: string }[] };
type State = {
  delivery: NonNullable<Receipt["delivery"]>;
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
  const delivery = state?.delivery ?? receipt.delivery;
  const links = [
    ...(nft ? [{ label: "NFT", href: `https://sepolia.basescan.org/nft/${nft.address}/${payment.paymentId}` }] : []),
    { label: "Payment", href: scan + payment.hash },
    ...(receipt.mintHash ? [{ label: "Mint", href: scan + receipt.mintHash }] : []),
  ];
  const note = !delivery ? "Checking the delivery NFT." : delivery === "pending" && !receipt.mintHash ? `The payment is confirmed. ${vendor} has not issued the delivery NFT yet.`
    : delivery === "pending" ? "The payment is confirmed. The delivery NFT is waiting for its block."
    : delivery === "failed" ? "The payment is confirmed. Minting the delivery NFT failed, so the payment stays on record."
    : delivery === "skipped" ? "The payment is confirmed. This demo vendor does not issue delivery NFTs." : undefined;
  return <section className="receipt">
    <DeliveryTicket id={receipt.id} mascot={vendorMascot(receipt.sellerId, vendor)} paidAt={receipt.approvedAt} state={delivery === "pending" && !hostedSeller(receipt.sellerId) ? "expected" : delivery ?? "pending"} art={receipt.image} vendor={vendor} title={receipt.description}
      amount={formatUsdc(receipt.amount)} tokenId={delivery === "minted" ? payment.paymentId : undefined}
      network="ERC-721 · Base Sepolia" links={links} rows={[
        ["Payment", <span key="p" className="ticket-ok"><BadgeCheck size={12} aria-hidden /> Confirmed #{payment.paymentId}</span>],
        ["Vendor tier", state ? "Tier " + state.tier : "Checking"],
        ["Paid", new Date(receipt.approvedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })],
        ...(nft ? [["Held by", state?.minted ? `You · ${shortWallet(nft.owner)}` : shortWallet(nft.owner)] as [string, string]] : []),
      ]}>
      {note && <p className="tile-text">{note}</p>}
      {state?.reviewed ? <p className="tile-text">Delivery reviewed. Thanks.</p> : <div className="ticket-review">
        <button className="btn primary" disabled={offline || busy || !state?.live || !state.minted} onClick={() => setChoice(true)}>Delivered properly</button>
        <button className="btn secondary" disabled={offline || busy || !state?.live || seconds > 0} onClick={() => setChoice(false)}>
          Not received{seconds > 0 && ` (${seconds}s)`}
        </button>
      </div>}
      {nft?.metadata && <details className="ticket-meta">
        <summary><ChevronRight size={14} aria-hidden />NFT metadata</summary>
        <p>{nft.metadata.description}</p>
        <dl className="ticket-rows">
          <div><dt>Contract</dt><dd title={nft.address}>{shortWallet(nft.address)}</dd></div>
          {nft.metadata.attributes.map(trait => { const [label, value, full] = readable(trait); return <div key={trait.trait_type}><dt>{label}</dt><dd title={full}>{value}</dd></div>; })}
        </dl>
      </details>}
      {choice !== undefined && <WalletPicker onSelect={wallet => submit(choice, wallet)} onCancel={() => setChoice(undefined)} />}
      {notice.startsWith("0x") && notice.length === 66 ? <a className="tile-link" href={scan + notice} target="_blank" rel="noreferrer"><Link2 size={13} aria-hidden />Review on BaseScan</a> : notice && <span role="status" className="tile-text">{notice}</span>}
      {offline && <span role="alert" className="tile-text">Could not check delivery. Retrying.</span>}
      {error && <span role="alert" className="field-error">{error}</span>}
    </DeliveryTicket>
  </section>;
}

/** On-chain traits are raw units, timestamps and hashes. Show them the way the rest of the ticket does. */
function readable({ trait_type, value }: Metadata["attributes"][number]): [string, string, string?] {
  if (/^0x[0-9a-f]{40}$/i.test(value)) return [trait_type, shortWallet(value), value];
  if (/^0x[0-9a-f]{64}$/i.test(value)) return [trait_type, `${value.slice(0, 10)}…${value.slice(-6)}`, value];
  if (/usdc units/i.test(trait_type) && /^\d+$/.test(value)) return [trait_type.replace(/\s*\(usdc units\)/i, ""), formatUsdc(value)];
  if (/ at$/i.test(trait_type) && /^\d{9,10}$/.test(value)) {
    return [trait_type, new Date(Number(value) * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })];
  }
  return [trait_type, value];
}
