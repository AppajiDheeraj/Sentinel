import { activeSellers, verifyCard, proofUri } from "@sentinel/engine/registry";
import { ClientFactory, DefaultAgentCardResolver, JsonRpcTransportFactory } from "@a2a-js/sdk/client";
import { dollars, usdc, type Task } from "@sentinel/engine/purchases";
import { tierBudget, type Spent, type Tiers } from "@sentinel/engine/trust";
import { approvedSellers, products, type Exchange, type Goods, type Offer, type Purchase, type SellerId } from "@sentinel/engine/sellers";
import { agentPath, cardPath, message, messageData, responseSchema, type SellerRequest } from "./a2a";
import type { Candidate } from "./shortlist";

export const goodsPatterns = {
  "wireless-mouse": "wireless (?:mouse|mice)",
  "usb-c-hub": "usb-c hubs?",
  "mechanical-keyboard": "mechanical keyboards?",
} as const;
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function planRequest(description: string, now: number): Purchase | undefined {
  for (const product of Object.keys(goodsPatterns) as Purchase["product"][]) {
    const match = new RegExp(`^buy\\s+(one|[1-9]\\d{0,2})\\s+${goodsPatterns[product]}\\b`, "i").exec(description.trim());
    if (!match) continue;
    const quantity = match[1].toLowerCase() === "one" ? 1 : Number(match[1]);
    if (quantity > 100) return;
    const deadline = /\bby\s+([^.!,]+?)(?=[.!,]|$)/i.exec(description)?.[1].trim();
    if (!deadline) return { product, quantity };
    const weekday = weekdays.findIndex(day => day.toLowerCase() === deadline.toLowerCase());
    const date = new Date(now);
    if (weekday >= 0) {
      date.setUTCDate(date.getUTCDate() + (7 + weekday - date.getUTCDay()) % 7);
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
      date.setTime(Date.parse(deadline));
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== deadline) return;
    } else return;
    date.setUTCHours(23, 59, 59, 999);
    if (date.getTime() > now) return { product, quantity, deliverBy: date.getTime() };
  }
}

export function requestedAutoLimit(description: string) {
  return dollars(/\b(?:spend )?up to (\d+(?:\.\d+)?) USDC automatically\b/i.exec(description)?.[1]);
}

export async function negotiatePurchase(task: Task, origin: string, tiers: Tiers, spent: Spent = {}, now = Date.now()) {
  const purchase = planRequest(task.description, now);
  // Tier 0 is never contacted; Tier 1 only when the task allows it.
  const registry = await activeSellers(true);
  const selected = approvedSellers(task.vendors).filter(seller => registry.some(v => v.id === seller.id && v.tier === tiers[seller.id] && tierBudget(task, v.tier) > BigInt(0)));
  const cardResolver = new DefaultAgentCardResolver({ fetchImpl: boundedFetch });
  const factory = new ClientFactory({
    cardResolver,
    transports: [new JsonRpcTransportFactory({ fetchImpl: boundedFetch })],
  });
  const conversation: Exchange[] = [];
  const offers: (Offer & { product: Goods })[] = [];
  const invalid: Offer[] = [];
  const finalize = new Map<string, (offer: Offer & { product: Goods }) => Promise<boolean>>();
  const candidates: Candidate[] = approvedSellers(task.vendors).filter(seller => !selected.includes(seller)).map(seller => {
    const tier = tiers[seller.id];
    return { sellerId: seller.id, tier, state: "not-contacted", note: !registry.some(v => v.id === seller.id) ? "Not active in the vendor registry."
      : tier === 0 ? "Tier 0 vendors never receive orders." : "This task does not buy from Tier 1 vendors." };
  });
  const skip = (sellerId: SellerId, note: string) => candidates.push({ sellerId, tier: tiers[sellerId], state: "walked-away", note });

  if (!purchase) return { purchase, selected, conversation, invalid, offer: undefined, candidates, backups: [] };
  for (const seller of selected) {
    try {
      const card = await cardResolver.resolve(origin, cardPath(seller.id));
      const vendor = registry.find(v => v.id === seller.id)!;
      const proof = card.capabilities?.extensions.find(ext => ext.uri === proofUri)?.params;
      if (!await verifyCard(seller.name, vendor.wallet, proof)) throw new Error("Invalid wallet proof.");
      const advertised = card.supportedInterfaces.find(binding => binding.protocolBinding === "JSONRPC" && binding.protocolVersion === "1.0");
      if (!advertised || new URL(advertised.url).pathname !== agentPath(seller.id) || card.name !== seller.name) {
        throw new Error("Unexpected seller Agent Card.");
      }
      const client = await factory.createFromAgentCard({
        ...card, supportedInterfaces: [{ ...advertised, url: new URL(agentPath(seller.id), origin).href }],
      });
      let contextId = "";
      const send = async (request: SellerRequest, reason: string) => {
        const outgoing = message({ ...request, reason }, undefined, contextId);
        conversation.push({ id: outgoing.messageId, from: "Negotiator", to: seller.name, reason,
          amount: request.kind === "counter" ? request.amount : "offer" in request ? request.offer.amount : undefined });
        const reply = await client.sendMessage({ message: outgoing, tenant: "", configuration: undefined, metadata: undefined });
        if (!("parts" in reply)) throw new Error("Expected an A2A message.");
        contextId = reply.contextId;
        const data = responseSchema.parse(messageData(reply));
        conversation.push({ id: reply.messageId, from: seller.name, to: "Negotiator", reason: data.reason, amount: data.offer?.amount });
        return data;
      };
      const opening = await send({ kind: "quote", ...purchase },
        `Can you quote ${purchase.quantity} × ${products[purchase.product]} with delivery?`);
      if (opening.kind !== "offer" || !matches(opening.offer, purchase, seller.id)) { skip(seller.id, "Could not quote these terms."); continue; }
      const first = opening.offer;
      const bid = (BigInt(first.amount) * BigInt(85)) / BigInt(100);
      const counter = await send({ kind: "counter", ...purchase, offer: first, amount: String(bid || BigInt(1)) },
        "Can you improve the total for this quantity?");
      if (counter.kind !== "offer" || !matches(counter.offer, purchase, seller.id)) { skip(seller.id, "Did not return valid counter terms."); continue; }
      const offer = counter.offer;
      if (offer.payee !== seller.wallet) {
        invalid.push(offer);
        await send({ kind: "walk-away", offer }, "The receiving wallet differs from the approved seller wallet.");
        skip(seller.id, "Asked to be paid at a wallet that is not its registered wallet.");
        continue;
      }
      const tier = tiers[seller.id];
      if (BigInt(offer.amount) > tierBudget(task, tier) - (task.tierCaps ? BigInt(0) : spent[tier] ?? BigInt(0))) {
        await send({ kind: "walk-away", offer }, `This exceeds what is left in the Tier ${tier} budget.`);
        skip(seller.id, `${usdc(offer.amount)} is over what is left in the Tier ${tier} budget.`);
        continue;
      }
      offers.push({ ...offer, payee: vendor.wallet.toLowerCase() as Offer["payee"] });
      finalize.set(offer.id, async candidate => {
        const reply = await send({ kind: "accept", offer: candidate }, "These commercial terms are our best eligible option.");
        return reply.kind === "accepted" && !!reply.offer &&
          JSON.stringify(reply.offer) === JSON.stringify(candidate);
      });
    } catch {
      conversation.push({ id: `${seller.id}-failure`, from: "Negotiator", to: seller.name,
        reason: "Could not obtain a valid reply from this seller." });
      skip(seller.id, "Did not reply in time.");
    }
  }

  // A trusted vendor wins over a cheaper unproven one.
  offers.sort((a, b) => tiers[b.sellerId] - tiers[a.sellerId] || (BigInt(a.amount) < BigInt(b.amount) ? -1 : BigInt(a.amount) > BigInt(b.amount) ? 1 : a.deliveryHours - b.deliveryHours));
  for (const [index, offer] of offers.entries()) {
    if (await finalize.get(offer.id)!(offer).catch(() => false)) {
      // The remaining offers stay as ranked backups in case the contract refuses this one.
      const backups = offers.slice(index + 1);
      const ranked: Candidate[] = offers.map((entry, i) => ({ sellerId: entry.sellerId, tier: tiers[entry.sellerId], offer: entry,
        state: i < index ? "walked-away" : i === index ? "chosen" : "backup",
        note: i < index ? "Did not confirm its offer." : i === index ? "Best eligible offer." : "Ranked backup." }));
      return { purchase, selected, conversation, invalid, offer, candidates: [...ranked, ...candidates], backups };
    }
  }
  return { purchase, selected, conversation, invalid, offer: undefined, candidates: [...offers.map((entry): Candidate => ({
    sellerId: entry.sellerId, tier: tiers[entry.sellerId], offer: entry, state: "walked-away", note: "Did not confirm its offer." })), ...candidates], backups: [] };
}

/** Confirm a ranked backup offer with its seller before asking the owner to approve it. */
export async function acceptOffer(origin: string, offer: Offer) {
  const seller = approvedSellers([{ wallet: offer.payee }]).find(entry => entry.id === offer.sellerId);
  if (!seller || offer.expiresAt <= Date.now() || !isGoodsOffer(offer)) return false;
  const cardResolver = new DefaultAgentCardResolver({ fetchImpl: boundedFetch });
  const card = await cardResolver.resolve(origin, cardPath(seller.id));
  const vendor = (await activeSellers(true)).find(v => v.id === seller.id);
  const proof = card.capabilities?.extensions.find(ext => ext.uri === proofUri)?.params;
  if (!vendor || !await verifyCard(seller.name, vendor.wallet, proof)) return false;
  const advertised = card.supportedInterfaces.find(binding => binding.protocolBinding === "JSONRPC" && binding.protocolVersion === "1.0");
  if (!advertised || new URL(advertised.url).pathname !== agentPath(seller.id)) return false;
  const client = await new ClientFactory({ cardResolver, transports: [new JsonRpcTransportFactory({ fetchImpl: boundedFetch })] })
    .createFromAgentCard({ ...card, supportedInterfaces: [{ ...advertised, url: new URL(agentPath(seller.id), origin).href }] });
  const reply = await client.sendMessage({ message: message({ kind: "accept", offer, reason: "The first choice was refused. These terms are now our best eligible option." }),
    tenant: "", configuration: undefined, metadata: undefined });
  if (!("parts" in reply)) return false;
  const data = responseSchema.parse(messageData(reply));
  return data.kind === "accepted" && JSON.stringify(data.offer) === JSON.stringify(offer);
}

const isGoodsOffer = (offer: Offer): offer is Offer & { product: Goods } => offer.product !== "price-report";

function matches(offer: Offer | undefined, request: Purchase, sellerId: SellerId): offer is Offer & { product: Goods } {
  const now = Date.now();
  return !!offer && offer.product === request.product && offer.quantity === request.quantity &&
    offer.sellerId === sellerId && offer.expiresAt > now && offer.expiresAt <= now + 30 * 60_000 &&
    (!request.deliverBy || now + offer.deliveryHours * 3_600_000 <= request.deliverBy);
}

const boundedFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(20_000) });
