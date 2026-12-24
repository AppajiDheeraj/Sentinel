"use client";

import { ArrowLeft, ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { sellers } from "@sentinel/engine/sellers";
import { TIERS } from "@sentinel/engine/trust";
import { AgentAvatar } from "./Avatar";
import { api, shortWallet, type VendorRecord } from "./api";

export function VendorsView({ vendors, profileId, onBack }: {
  vendors: VendorRecord[];
  profileId?: string;
  onBack?: () => void;
}) {
  const [profile, setProfile] = useState<VendorRecord>();
  const [error, setError] = useState("");
  const backButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!profileId) return;
    backButton.current?.focus();
    let active = true;
    setError("");
    api.vendor(profileId).then(({ vendor }) => { if (active) setProfile(vendor); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [profileId]);

  if (profileId) {
    const vendor = profile?.id === profileId ? profile : vendors.find(vendor => vendor.id === profileId);
    return <div className="page vendor-profile">
      <button ref={backButton} className="btn ghost" onClick={onBack}><ArrowLeft size={15} /> All vendors</button>
      {vendor && <VendorCard vendor={vendor} />}
      {error ? <p className="form-failure" role="alert">{error}</p> : !vendor && <p role="status">Loading vendor profile…</p>}
    </div>;
  }

  return (
    <div className="page">
      <p className="page-lead">Verified vendors on Base Sepolia. Review completed payments to change vendor tiers.</p>
      {!vendors.length && <span>No verified active vendors.</span>}
      <ul className="tile-grid vendor-grid">
        {vendors.map(vendor => <li key={vendor.id}><VendorCard vendor={vendor} /></li>)}
      </ul>
    </div>
  );
}

function VendorCard({ vendor }: { vendor: VendorRecord }) {
  const seller = sellers.find(entry => entry.id === vendor.id)!;
  const tier = TIERS[vendor.tier];
  return <article className="card tile vendor-card">
    <div className="tile-head">
      <span className="vendor-tile"><AgentAvatar id={seller.id} size={28} /></span>
      <div className="vendor-main">
        <h2 className="tile-title">{seller.name}</h2>
        <div className="vendor-wallet" title={seller.wallet}>{seller.walletLabel} · <span className="mono">{shortWallet(seller.wallet)}</span></div>
      </div>
    </div>
    <span className={`status-pill ${tier.tone}`}>{tier.label}</span>
    <p className="tile-text">{tier.blurb}</p>
    <p className="tile-text">{vendor.positives} positive / {vendor.negatives} negative</p>
    <div className="vendor-actions">
      <a className="tile-link" href={`/api/a2a/${seller.id}/.well-known/agent-card.json`} target="_blank" rel="noreferrer"
        aria-label={`${seller.name} Agent Card (opens in a new tab)`}>Agent Card <ExternalLink size={11} aria-hidden /></a>
      <a className="tile-link" href={`https://sepolia.basescan.org/address/${seller.wallet}`} target="_blank" rel="noreferrer">Wallet on BaseScan <ExternalLink size={11} aria-hidden /></a>
    </div>
  </article>;
}
