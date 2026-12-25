"use client";

import { ArrowLeft, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { vendorMascot } from "./crew";
import { TIERS } from "@sentinel/engine/trust";
import { AgentAvatar } from "./Avatar";
import { api, call, formatUsdc, shortWallet, type Catalogs, type VendorRecord } from "./api";

export function VendorsView({ vendors, profileId, onBack }: {
  vendors: VendorRecord[];
  profileId?: string;
  onBack?: () => void;
}) {
  const [profile, setProfile] = useState<VendorRecord>();
  const [error, setError] = useState("");
  const [catalogs, setCatalogs] = useState<Catalogs>();
  const [curator, setCurator] = useState(false);
  useEffect(() => {
    void call<{ curator: boolean }>("/api/vendors/curator").then(result => setCurator(result.curator)).catch(() => setCurator(false));
  }, []);
  // Stock moves as people buy, so keep reading it while this view is open.
  useEffect(() => {
    let active = true;
    const read = () => api.catalogs().then(({ catalogs }) => { if (active) setCatalogs(catalogs); }).catch(() => { if (active) setCatalogs(current => current ?? {}); });
    void read();
    const poll = setInterval(read, 20_000);
    return () => { active = false; clearInterval(poll); };
  }, []);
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
      {vendor && <VendorCard vendor={vendor} items={catalogs && (catalogs[vendor.id] ?? [])} full />}
      {error ? <p className="form-failure" role="alert">{error}</p> : !vendor && <p role="status">Loading vendor profile…</p>}
    </div>;
  }

  return (
    <div className="page">
      <p className="page-lead">Verified vendors on Base Sepolia. Review completed payments to change vendor tiers.</p>
      {curator && <p><Link href="/curator" className="btn secondary">Review vendor applications</Link></p>}
      {!vendors.length && <span>No verified active vendors.</span>}
      <ul className="tile-grid vendor-grid">
        {vendors.map(vendor => <li key={vendor.id}><VendorCard vendor={vendor} items={catalogs && (catalogs[vendor.id] ?? [])} /></li>)}
      </ul>
    </div>
  );
}

const listed = 4;

function VendorCard({ vendor, items, full }: { vendor: VendorRecord; items?: Catalogs[string]; full?: boolean }) {
  const tier = TIERS[vendor.tier];
  return <article className="card tile vendor-card">
    <div className="tile-head">
      <span className="vendor-tile"><AgentAvatar id={vendorMascot(vendor.id, vendor.name)} size={28} /></span>
      <div className="vendor-main">
        <h2 className="tile-title">{vendor.name}</h2>
        <div className="vendor-wallet" title={vendor.wallet}>Wallet · <span className="mono">{shortWallet(vendor.wallet)}</span></div>
      </div>
    </div>
    {vendor.description && <p className="tile-text">{vendor.description}</p>}
    <span className={`status-pill ${tier.tone}`}>{tier.label}</span>
    <p className="tile-text">{tier.blurb}</p>
    <p className="tile-text">{vendor.positives} positive / {vendor.negatives} negative</p>
    {!items ? <p className="tile-text">Reading its catalog…</p> : !items.length ? <p className="tile-text">No products listed right now.</p>
      : <ul className="vendor-items" aria-label={`What ${vendor.name} sells`}>
        {items.slice(0, full ? undefined : listed).map((item, index) => <li key={index}><span>{item.name}{item.stock !== undefined && <small>{item.stock ? `${item.stock} in stock` : "Sold out"}</small>}</span><span className="amt">{item.price ? formatUsdc(item.price) : "On request"}</span></li>)}
        {!full && items.length > listed && <li>and {items.length - listed} more</li>}
      </ul>}
    <div className="vendor-actions">
      <a className="tile-link" href={vendor.agentCard} target="_blank" rel="noreferrer"
        aria-label={`${vendor.name} Agent Card (opens in a new tab)`}>Agent Card <ExternalLink size={11} aria-hidden /></a>
      <a className="tile-link" href={`https://sepolia.basescan.org/address/${vendor.wallet}`} target="_blank" rel="noreferrer">Wallet on BaseScan <ExternalLink size={11} aria-hidden /></a>
    </div>
  </article>;
}
