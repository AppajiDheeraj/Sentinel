"use client";

// NFT receipt card and review. Layout and look live here and under ".receipt" in dashboard.css.
import { Loader, RotateCw, Star, TrendingDown } from "lucide-react";
import { useState } from "react";
import { sellers } from "@sentinel/engine/sellers";
import { TIERS, type Tier } from "@sentinel/engine/trust";
import { formatUsdc, type Receipt, type ReceiptAction } from "./api";

const GOOD_TAGS = ["On time", "As described", "Good packaging"];
const BAD_TAGS = ["Never arrived", "Wrong item", "Late", "Damaged"];

export function ReceiptCard({ receipt, tier, busy, onAction }: {
  receipt: Receipt;
  /** The vendor's tier now, which can differ from the tier at approval. */
  tier?: Tier;
  busy: boolean;
  onAction: (change: ReceiptAction) => void;
}) {
  const vendor = sellers.find((entry) => entry.id === receipt.sellerId)?.name ?? receipt.sellerId;
  const minted = receipt.mint === "minted";
  const [flipped, setFlipped] = useState(false);

  // Tilt towards the pointer. CSS ignores the variables when motion is reduced.
  const tilt = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--rx", `${((e.clientY - box.top) / box.height - 0.5) * -14}deg`);
    e.currentTarget.style.setProperty("--ry", `${((e.clientX - box.left) / box.width - 0.5) * 14}deg`);
  };
  const settle = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.style.removeProperty("--rx");
    e.currentTarget.style.removeProperty("--ry");
  };

  return (
    <div className="card tile receipt">
      <div className="nft-stage" onPointerMove={tilt} onPointerLeave={settle}>
        <button type="button" className="nft" data-flipped={flipped || undefined} data-minted={minted || undefined}
          onClick={() => setFlipped((f) => !f)} aria-pressed={flipped} aria-label={`Flip ${receipt.name}`}>
          <span className="nft-face" aria-hidden={flipped}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a plain SVG, the same file the NFT metadata names */}
            <img src={receipt.image} alt={`${vendor} mascot`} width={96} height={96} />
          </span>
          <span className="nft-face nft-back" aria-hidden={!flipped}>
            <span>{vendor}</span>
            <strong>{formatUsdc(receipt.amount)}</strong>
            <span>{receipt.description}</span>
            <span className="mono">{receipt.tokenId ?? "Not minted yet"}</span>
          </span>
        </button>
      </div>
      <div className="receipt-head">
        <h3 className="tile-title">{receipt.name}</h3>
        <span className={`status-pill ${minted ? "success" : "neutral"}`}>{minted ? "Minted (simulated)" : "Waiting to mint"}</span>
      </div>
      <p className="tile-text"><RotateCw size={12} aria-hidden /> Tap the art to flip it.</p>
      <dl className="facts">
        <div><dt>Item</dt><dd>{receipt.description}</dd></div>
        <div><dt>Vendor</dt><dd>{vendor}</dd></div>
        <div><dt>Tier at approval</dt><dd>{TIERS[receipt.tier].label}</dd></div>
        <div><dt>Amount</dt><dd>{formatUsdc(receipt.amount)}</dd></div>
        <div><dt>Approved</dt><dd>{new Date(receipt.approvedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</dd></div>
        <div><dt>Contract check</dt><dd>{receipt.contract === "passed" ? "Passed (simulation)" : "Unavailable"}</dd></div>
      </dl>
      {!minted && <button className="btn primary" disabled={busy} onClick={() => onAction("mint")}>
        {busy && <Loader size={14} className="spin" />} Mint NFT (simulated)
      </button>}
      <ReviewForm receipt={receipt} vendor={vendor} busy={busy} onAction={onAction} />
      <div className="receipt-foot">
        {tier !== undefined && <span className={`status-pill ${TIERS[tier].tone}`}>Now {TIERS[tier].label}</span>}
        {receipt.demoted ? <span className="tile-text muted">You demoted this vendor.</span>
          : <button className="btn ghost sm" disabled={busy || tier === 0} onClick={() => onAction("demote")}><TrendingDown size={13} /> Demote {vendor}</button>}
      </div>
    </div>
  );
}

function ReviewForm({ receipt, vendor, busy, onAction }: { receipt: Receipt; vendor: string; busy: boolean; onAction: (change: ReceiptAction) => void }) {
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");

  if (receipt.review) {
    const { review } = receipt;
    return (
      <p className="tile-text review-done">
        <span className="stars" role="img" aria-label={`You rated ${review.stars} of 5 stars`}>{"★".repeat(review.stars)}{"☆".repeat(5 - review.stars)}</span>
        {[...review.tags, review.comment].filter(Boolean).join(" · ")}
      </p>
    );
  }

  const pick = (value: number) => {
    if ((value >= 4) !== (stars >= 4)) setTags([]);
    setStars(value);
  };
  return (
    <form className="review" onSubmit={(e) => { e.preventDefault(); onAction({ stars, tags, comment }); }}>
      <div className="review-title">How was {vendor}?</div>
      <div className="stars" role="radiogroup" aria-label={`Rate ${vendor}`}>
        {[1, 2, 3, 4, 5].map((value) => (
          <button key={value} type="button" role="radio" aria-checked={stars === value} aria-label={`${value} ${value === 1 ? "star" : "stars"}`}
            data-on={value <= stars || undefined} onClick={() => pick(value)}><Star size={22} /></button>
        ))}
      </div>
      {stars > 0 && (
        <>
          <div className="chips">
            {(stars >= 4 ? GOOD_TAGS : BAD_TAGS).map((tag) => (
              <button key={tag} type="button" className="chip" aria-pressed={tags.includes(tag)}
                onClick={() => setTags((all) => all.includes(tag) ? all.filter((t) => t !== tag) : [...all, tag])}>{tag}</button>
            ))}
          </div>
          <label className="field">
            <span className="field-label">Comment (optional)</span>
            <input value={comment} maxLength={200} onChange={(e) => setComment(e.target.value)} />
          </label>
          <span className="field-hint">{stars >= 4 ? "Submitting moves this vendor up a tier." : stars <= 2 ? "Submitting moves this vendor down a tier." : "Three stars keeps the tier."}</span>
          <button className="btn secondary" type="submit" disabled={busy}>Submit review</button>
        </>
      )}
    </form>
  );
}
