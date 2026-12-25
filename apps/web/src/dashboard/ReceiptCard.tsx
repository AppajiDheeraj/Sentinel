"use client";

// NFT receipt card and review. Layout and look live here and under ".receipt" in dashboard.css.
import { PaymentCard } from "./PaymentCard";
import { Loader, Star } from "lucide-react";
import { DeliveryTicket } from "./DeliveryTicket";
import { useState } from "react";
import { sellerName } from "@sentinel/engine/sellers";
import { TIERS, type Tier } from "@sentinel/engine/trust";
import { vendorMascot } from "./crew";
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
  const vendor = sellerName(receipt);
  const minted = receipt.mint === "minted";

  if (receipt.payment) return <PaymentCard receipt={receipt} vendor={vendor} />;

  return (
    <section className="receipt">
      <DeliveryTicket id={receipt.id} mascot={vendorMascot(receipt.sellerId, vendor)} paidAt={receipt.approvedAt} state={busy && !minted ? "pending" : minted ? "minted" : "waiting"} art={receipt.image} vendor={vendor}
        title={receipt.description} amount={formatUsdc(receipt.amount)} tokenId={receipt.tokenId} network="Simulation · no USDC moved" links={[]}
        rows={[
          ["Receipt", receipt.name],
          ["Tier at approval", TIERS[receipt.tier].label],
          ["Approved", new Date(receipt.approvedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })],
          ["Contract check", receipt.contract === "passed" ? "Passed (simulation)" : "Unavailable"],
          ...(tier !== undefined && tier !== receipt.tier ? [["Tier now", TIERS[tier].label] as [string, string]] : []),
        ]}>
        {!minted && <button className="btn primary" disabled={busy} onClick={() => onAction("mint")}>
          {busy && <Loader size={14} className="spin" />} Mint delivery NFT
        </button>}
        <ReviewForm receipt={receipt} vendor={vendor} busy={busy} onAction={onAction} />
      </DeliveryTicket>
    </section>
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
