import { activeSellers } from "@sentinel/engine/registry";
import { usdc, type Order, type Task } from "@sentinel/engine/purchases";
import { sellerIdOf, type Exchange, type Offer } from "@sentinel/engine/sellers";
import { tierBudget, type Spent } from "@sentinel/engine/trust";
import type { z } from "zod";
import { offerSchema, responseSchema, type SellerRequest } from "./a2a";
import type { Candidate } from "./shortlist";
import { ask, openVendor, type Vendor } from "./vendors";

type WireOffer = z.output<typeof offerSchema>;
type Wanted = { product: string; quantity: number; deliverBy?: number };

/** Most vendors to haggle with for one order. Trusted tiers come first. */
const vendorLimit = 12;

/** Names are for people and stay on our side. The seller gets back exactly the fields it sent. */
const wire = (offer: Offer): WireOffer => offerSchema.parse(offer);
const sameTerms = (a: Offer, b?: WireOffer) => !!b && JSON.stringify({ ...wire(a), sellerId: undefined }) === JSON.stringify({ ...b, sellerId: undefined });

export async function negotiatePurchase(task: Task, origin: string, spent: Spent = {}) {
  const order = task.order?.kind === "goods" ? task.order : undefined;
  if (!order) return { selected: [] as Vendor[], conversation: [] as Exchange[], invalid: [] as Offer[], offer: undefined, candidates: [] as Candidate[], backups: [] as Offer[] };
  // Tier 0 is never contacted; Tier 1 only when the task allows it.
  const registry = await activeSellers(true);
  const candidates: Candidate[] = [];
  const eligible: { vendor: Vendor; wanted: Wanted }[] = [];
  for (const { name, wallet } of task.vendors) {
    const vendor = registry.find(entry => entry.wallet.toLowerCase() === wallet.toLowerCase());
    const listing = order.matches.find(match => match.wallet.toLowerCase() === wallet.toLowerCase());
    const note = !vendor ? "Not active in the vendor registry."
      : !listing ? "Does not list this item."
      : tierBudget(task, vendor.tier) <= BigInt(0) ? "This task does not buy from Tier 1 vendors." : undefined;
    if (vendor && listing && !note) eligible.push({ vendor, wanted: { product: listing.product, quantity: order.quantity, deliverBy: order.deliverBy } });
    else candidates.push({ sellerId: sellerIdOf(wallet), sellerName: name, tier: vendor?.tier ?? 0, state: "not-contacted", note: note! });
  }
  eligible.sort((a, b) => b.vendor.tier - a.vendor.tier);
  for (const { vendor } of eligible.splice(vendorLimit)) candidates.push({ sellerId: vendor.id, sellerName: vendor.name, tier: vendor.tier, state: "not-contacted", note: "Enough other vendors were asked." });

  const talks = await Promise.all(eligible.map(({ vendor, wanted }) => haggle(task, vendor, wanted, order, origin, spent)));
  const conversation = talks.flatMap(talk => talk.conversation);
  const invalid = talks.flatMap(talk => talk.invalid ?? []);
  for (const { vendor, note } of talks) if (note) candidates.push({ sellerId: vendor.id, sellerName: vendor.name, tier: vendor.tier, state: "walked-away", note });
  const offers = talks.flatMap(({ offer, accept, vendor }) => offer && accept ? [{ offer, accept, vendor }] : []);

  // A trusted vendor wins over a cheaper unproven one.
  offers.sort(({ vendor: a, offer: x }, { vendor: b, offer: y }) => b.tier - a.tier || (BigInt(x.amount) < BigInt(y.amount) ? -1 : BigInt(x.amount) > BigInt(y.amount) ? 1 : x.deliveryHours - y.deliveryHours));
  let chosen = 0;
  while (chosen < offers.length) {
    const exchange = await offers[chosen].accept().catch(() => undefined);
    if (exchange) conversation.push(...exchange.turns);
    if (exchange?.agreed) break;
    chosen++;
  }
  const ranked: Candidate[] = offers.map(({ offer, vendor }, i) => ({ sellerId: vendor.id, sellerName: vendor.name, tier: vendor.tier, offer,
    state: i < chosen ? "walked-away" : i === chosen ? "chosen" : "backup",
    note: i < chosen ? "Did not confirm its offer." : i === chosen ? "Best eligible offer." : "Ranked backup." }));
  // The remaining offers stay as ranked backups in case the contract refuses this one.
  return { selected: eligible.map(entry => entry.vendor), conversation, invalid, offer: offers[chosen]?.offer, candidates: [...ranked, ...candidates], backups: offers.slice(chosen + 1).map(entry => entry.offer) };
}

type Talk = { vendor: Vendor; conversation: Exchange[]; note?: string; invalid?: Offer; offer?: Offer; accept?: () => Promise<{ turns: Exchange[]; agreed: boolean }> };

/** One conversation with one vendor: ask for a quote, counter it once, and check the answer. */
async function haggle(task: Task, vendor: Vendor, wanted: Wanted, order: Order, origin: string, spent: Spent): Promise<Talk> {
  const conversation: Exchange[] = [];
  const stop = (note: string, invalid?: Offer): Talk => ({ vendor, conversation, note, invalid });
  try {
    const { client, tenant } = await openVendor(vendor, origin);
    let contextId = "";
    const send = async (request: SellerRequest, reason: string, turns = conversation) => {
      turns.push({ id: crypto.randomUUID(), from: "Negotiator", to: vendor.name, reason,
        amount: request.kind === "counter" ? request.amount : "offer" in request ? request.offer.amount : undefined });
      const reply = await ask(client, { ...request, reason }, tenant, contextId);
      contextId = reply.contextId;
      const data = responseSchema.parse(reply.data);
      turns.push({ id: reply.id, from: vendor.name, to: "Negotiator", reason: data.reason, amount: data.offer?.amount });
      return data;
    };
    const named = (offer: WireOffer): Offer => ({ ...offer, sellerId: vendor.id, sellerName: vendor.name, productName: order.matches.find(match => match.wallet.toLowerCase() === vendor.wallet.toLowerCase())?.name });

    const opening = await send({ kind: "quote", ...wanted }, `Can you quote ${order.quantity} ${order.item} with delivery?`);
    if (opening.kind !== "offer" || !matches(opening.offer, wanted)) return stop("Could not quote these terms.");
    const bid = (BigInt(opening.offer.amount) * BigInt(85)) / BigInt(100);
    const counter = await send({ kind: "counter", ...wanted, offer: opening.offer, amount: String(bid || BigInt(1)) }, "Can you improve the total for this quantity?");
    if (counter.kind !== "offer" || !matches(counter.offer, wanted)) return stop("Did not return valid counter terms.");
    const offer = named(counter.offer);
    if (offer.payee !== vendor.wallet.toLowerCase()) {
      await send({ kind: "walk-away", offer: counter.offer }, "The receiving wallet differs from the approved seller wallet.").catch(() => undefined);
      return stop("Asked to be paid at a wallet that is not its registered wallet.", offer);
    }
    const left = tierBudget(task, vendor.tier) - (task.tierCaps ? BigInt(0) : spent[vendor.tier] ?? BigInt(0));
    if (BigInt(offer.amount) > left) {
      await send({ kind: "walk-away", offer: counter.offer }, `This exceeds what is left in the Tier ${vendor.tier} budget.`).catch(() => undefined);
      return stop(`${usdc(offer.amount)} is over what is left in the Tier ${vendor.tier} budget.`);
    }
    return { vendor, conversation, offer, accept: async () => {
      const turns: Exchange[] = [];
      const reply = await send({ kind: "accept", offer: wire(offer) }, "These commercial terms are our best eligible option.", turns).catch(() => undefined);
      return { turns, agreed: reply?.kind === "accepted" && sameTerms(offer, reply.offer) };
    } };
  } catch (error) {
    console.error("Negotiation failed", vendor.name, error instanceof Error ? error.message : error);
    conversation.push({ id: `${vendor.id}-failure`, from: "Negotiator", to: vendor.name, reason: "Could not obtain a valid reply from this seller." });
    return stop("Did not reply in time.");
  }
}

export const nowBest = "The first choice was refused. These terms are now our best eligible option.";
export const aboutToPay = "The owner approved this order. Please confirm you can still fill it before we pay.";

/** Ask a seller to confirm an offer again, because time has passed since it was made. */
export async function acceptOffer(origin: string, offer: Offer, reason: string) {
  if (offer.expiresAt <= Date.now()) return false;
  const vendor = (await activeSellers(true)).find(entry => entry.id === offer.sellerId && entry.wallet.toLowerCase() === offer.payee);
  if (!vendor) return false;
  const { client, tenant } = await openVendor(vendor, origin);
  const { data } = await ask(client, { kind: "accept", offer: wire(offer), reason }, tenant);
  const reply = responseSchema.parse(data);
  return reply.kind === "accepted" && sameTerms(offer, reply.offer);
}

/** Tell an outside vendor which order was just paid, so it can ship and update its stock. It should check the transaction itself. */
export async function tellPaid(origin: string, offer: Offer, transaction: string) {
  const vendor = (await activeSellers(true)).find(entry => entry.id === offer.sellerId && entry.wallet.toLowerCase() === offer.payee);
  if (!vendor?.agentCard) return;
  const { client, tenant } = await openVendor(vendor, origin);
  await ask(client, { kind: "paid", offer: wire(offer), transaction, reason: "This order is paid. Check the transaction, then ship it." } satisfies SellerRequest & { reason: string }, tenant);
}

function matches(offer: WireOffer | undefined, wanted: Wanted): offer is WireOffer {
  const now = Date.now();
  return !!offer && offer.product === wanted.product && offer.quantity === wanted.quantity &&
    offer.expiresAt > now && offer.expiresAt <= now + 30 * 60_000 &&
    (!wanted.deliverBy || now + offer.deliveryHours * 3_600_000 <= wanted.deliverBy);
}
