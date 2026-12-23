"use client";

import { ExternalLink } from "lucide-react";
import { sellers } from "@sentinel/engine/sellers";
import { TIERS } from "@sentinel/engine/trust";
import { AgentAvatar } from "./Avatar";
import { shortWallet, type VendorRecord } from "./api";

export function VendorsView({ vendors }: { vendors: VendorRecord[] }) {
  return (
    <div className="page">
      <p className="page-lead">Verified vendors on Base Sepolia. Review completed payments to change vendor tiers.</p>
      {!vendors.length && <span>No verified active vendors.</span>}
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
              <p>{vendor.positives} positive / {vendor.negatives} negative</p>
              <a className="tile-link" href={`/api/a2a/${seller.id}/.well-known/agent-card.json`} target="_blank" rel="noreferrer"
                aria-label={`${seller.name} Agent Card (opens in a new tab)`}>Agent Card <ExternalLink size={11} aria-hidden /></a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
