"use client";

import { ExternalLink } from "lucide-react";
import { sellers } from "@sentinel/engine/sellers";
import { TIERS } from "@sentinel/engine/trust";
import { AgentAvatar } from "./Avatar";
import { shortWallet, type VendorRecord } from "./api";

export function VendorsView({ vendors, busy, onDemote }: {
  vendors: VendorRecord[];
  busy: boolean;
  onDemote: (id: string) => void;
}) {
  return (
    <div className="page">
      <p className="page-lead">Four demo vendors, each with its own seller agent. Sentinel is built to work with many. Every vendor starts at Tier 1. Good reviews move a vendor up; bad reviews or a demotion move it down.</p>
      {!vendors.length && <span className="shimmer">Loading vendors…</span>}
      <ul className="tile-grid">
        {vendors.map((vendor) => {
          const seller = sellers.find((entry) => entry.id === vendor.id)!;
          const tier = TIERS[vendor.tier];
          return (
            <li key={vendor.id} className="card tile">
              <div className="tile-head">
                <span className="vendor-tile"><AgentAvatar id={seller.id} size={28} /></span>
                <div className="vendor-main">
                  <h2 className="tile-title">{seller.name}</h2>
                  <div className="vendor-wallet" title={seller.wallet}>{seller.walletLabel} · <span className="mono">{shortWallet(seller.wallet)}</span></div>
                </div>
              </div>
              <span className={`status-pill ${tier.tone}`}>{tier.label}</span>
              <p className="tile-text">{tier.blurb}</p>
              {vendor.history.length ? (
                <ul className="history">
                  {vendor.history.slice(0, 3).map((event) => (
                    <li key={`${event.at}-${event.text}`}>{event.text} <span className="muted">{new Date(event.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span></li>
                  ))}
                </ul>
              ) : <p className="tile-text muted">No reviews or tier changes yet.</p>}
              <button className="btn secondary sm" disabled={busy || vendor.tier === 0} onClick={() => onDemote(vendor.id)}
                aria-label={`Demote ${seller.name}`}>Demote</button>
              <a className="tile-link" href={`/api/a2a/${seller.id}/.well-known/agent-card.json`} target="_blank" rel="noreferrer"
                aria-label={`${seller.name} Agent Card (opens in a new tab)`}>Agent Card <ExternalLink size={11} aria-hidden /></a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
