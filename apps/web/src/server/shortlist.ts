import { usdc } from "@sentinel/engine/purchases";
import { sellers, type Offer, type SellerId } from "@sentinel/engine/sellers";
import type { Tier } from "@sentinel/engine/trust";
import type { Store } from "./trust";

// Every vendor Sentinel considered for a task, in ranked order. Slack and the dashboard answer
// "who was next?" from this record, and the workflow updates it when a vendor is refused.

export type Candidate = {
  sellerId: SellerId;
  tier: Tier;
  offer?: Offer;
  state: "chosen" | "backup" | "refused" | "walked-away" | "not-contacted";
  note: string;
};
export type Shortlist = { candidates: Candidate[]; updatedAt: number };

const key = (threadId: string) => `sentinel:shortlist:${threadId}`;
const ttl = 30 * 24 * 60 * 60 * 1000;
export const vendorName = (id: SellerId) => sellers.find(seller => seller.id === id)?.name ?? id;

export const readShortlist = (store: Store, threadId: string) => store.get<Shortlist>(key(threadId));
export const saveShortlist = (store: Store, threadId: string, candidates: Candidate[]) =>
  store.set(key(threadId), { candidates, updatedAt: Date.now() }, ttl);

/** Mark the refused vendor and promote the next one. */
export async function recordFallback(store: Store, threadId: string, refused: SellerId, reason: string, next?: SellerId) {
  const list = await readShortlist(store, threadId);
  if (!list) return;
  await saveShortlist(store, threadId, list.candidates.map(candidate =>
    candidate.sellerId === refused ? { ...candidate, state: "refused", note: reason }
      : candidate.sellerId === next ? { ...candidate, state: "chosen", note: "Next best offer after the refusal." } : candidate));
}

const terms = (offer: Offer) => `${usdc(offer.amount)} · ${offer.deliveryHours}h delivery`;

/** A short ranked answer. `bold` wraps emphasis for the target client: `*` in Slack, `**` on the web. */
export function describeShortlist(list: Shortlist | null | undefined, bold: string) {
  if (!list?.candidates.length) return "Sentinel has not compared vendors for this task yet.";
  const b = (text: string) => bold + text + bold;
  const ranked = list.candidates.filter(c => c.offer);
  const chosen = ranked.find(c => c.state === "chosen");
  const next = ranked.find(c => c.state === "backup");
  const lines = ranked.map((c, i) => `${i + 1}. ${b(vendorName(c.sellerId))} · Tier ${c.tier} · ${terms(c.offer!)} · ${label(c)}`);
  const others = list.candidates.filter(c => !c.offer).map(c => `• ${vendorName(c.sellerId)}: ${c.note}`);
  return [
    next ? `Next best vendor: ${b(vendorName(next.sellerId))} at ${terms(next.offer!)} (Tier ${next.tier}).`
      : chosen ? `There is no backup offer. ${vendorName(chosen.sellerId)} was the only eligible vendor.` : "No vendor returned an eligible offer.",
    "",
    b("Ranking") + " (trusted tiers first, then price)",
    ...lines,
    ...(others.length ? ["", b("Not ranked"), ...others] : []),
  ].join("\n");
}

function label(c: Candidate) {
  if (c.state === "chosen") return "chosen";
  if (c.state === "refused") return `refused: ${c.note}`;
  return "backup";
}

export const asksAboutVendors = (text: string) =>
  /\b(next|second|runner[- ]?up|backup|alternative|other|cheapest|best)\b[^.?!]*\b(vendors?|sellers?|options?|offers?)\b|\b(vendors?|sellers?|offers?)\b[^.?!]*\b(rank|ranking|compared?|considered|chosen|picked|refused)\b|\bwho else\b/i.test(text);
