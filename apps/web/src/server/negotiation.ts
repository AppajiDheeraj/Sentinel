import { activeSellers } from "@sentinel/engine/registry";
import * as buying from "@sentinel/engine/buying";
import { dollars, usdc, usdcDecimal, type Order, type Task } from "@sentinel/engine/purchases";
import type { AgentNote } from "@sentinel/engine/slack";
import { sellerIdOf, type Exchange, type Offer } from "@sentinel/engine/sellers";
import { tierBudget, type Spent } from "@sentinel/engine/trust";
import type { z } from "zod";
import { offerSchema, responseSchema, type SellerRequest } from "./a2a";
import type { Candidate } from "./shortlist";
import { ask, openVendor, vendorCatalogs, type Vendor, type VendorCatalog } from "./vendors";

type WireOffer = z.output<typeof offerSchema>;
type Wanted = { product: string; quantity: number; deliverBy?: number };

/** Most vendors to haggle with for one order, and most counteroffers to each. */
const vendorLimit = 12;
const rounds = 2;

/** Names are for people and stay on our side. The seller gets back exactly the fields it sent. */
const wire = (offer: Offer): WireOffer => offerSchema.parse(offer);
const sameTerms = (a: Offer, b?: WireOffer) => !!b && JSON.stringify({ ...wire(a), sellerId: undefined }) === JSON.stringify({ ...b, sellerId: undefined });

/** The agents behind each decision. Tests pass their own. */
export type Crew = Pick<typeof buying, "scoutVendors" | "planCounters" | "rankOffers">;

type Prospect = { vendor: Vendor; wanted: Wanted; facts: buying.Vendor };
type Talk = Prospect & { conversation: Exchange[]; send: (request: SellerRequest, reason: string, turns?: Exchange[]) => Promise<z.output<typeof responseSchema>>; opening: WireOffer; current: WireOffer; settled?: boolean; note?: string; invalid?: Offer };

export async function negotiatePurchase(task: Task, origin: string, spent: Spent = {}, crew: Crew = buying) {
  const order = task.order?.kind === "goods" ? task.order : undefined;
  if (!order) return { selected: [] as Vendor[], conversation: [] as Exchange[], invalid: [] as Offer[], offer: undefined, candidates: [] as Candidate[], backups: [] as Offer[], notes: [] as AgentNote[] };
  const need: buying.Need = { item: order.item, quantity: order.quantity, priority: order.priority ?? "balanced", deliverBy: order.deliverBy ? new Date(order.deliverBy).toISOString().slice(0, 10) : undefined };
  const candidates: Candidate[] = [];
  const notes: AgentNote[] = [];
  const skip = (vendor: Vendor, state: Candidate["state"], note: string) => candidates.push({ sellerId: vendor.id, sellerName: vendor.name, tier: vendor.tier, state, note });

  // Code decides who may be asked. Tier 0 is never contacted; Tier 1 only when the task allows it.
  const [registry, catalogs] = await Promise.all([activeSellers(true), vendorCatalogs(origin).catch((): VendorCatalog[] => [])]);
  const eligible: Prospect[] = [];
  for (const { name, wallet } of task.vendors) {
    const same = (entry: { wallet: string }) => entry.wallet.toLowerCase() === wallet.toLowerCase();
    const vendor = registry.find(same);
    const listing = order.matches.find(same);
    const note = !vendor ? "Not active in the vendor registry."
      : !listing ? "Does not list this item."
      : tierBudget(task, vendor.tier) <= BigInt(0) ? "This task does not buy from Tier 1 vendors." : undefined;
    if (!vendor || !listing || note) { candidates.push({ sellerId: sellerIdOf(wallet), sellerName: name, tier: vendor?.tier ?? 0, state: "not-contacted", note: note! }); continue; }
    const item = catalogs.find(entry => same(entry.vendor))?.items.find(entry => (entry.sku ?? entry.name) === listing.product);
    eligible.push({ vendor, wanted: { product: listing.product, quantity: order.quantity, deliverBy: order.deliverBy }, facts: {
      vendor: eligible.length + 1, trust: vendor.tier === 2 ? "trusted" : "unproven", goodReviews: vendor.positives, badReviews: vendor.negatives,
      listedTotal: item?.price && usdcDecimal(String(BigInt(item.price) * BigInt(order.quantity))), inStock: item?.stock, deliveryHours: item?.deliveryHours } });
  }
  const numbered = (number: number) => eligible.find(entry => entry.facts.vendor === number);
  /** Agents write "#2". The owner reads the vendor's name. */
  const named = (text: string) => text.replace(/#(\d+)/g, (match, number) => numbered(Number(number))?.vendor.name ?? match).trim().slice(0, 550);

  // Scout decides who is asked, from that list only.
  const scouted = eligible.length > 1 ? await crew.scoutVendors(need, eligible.map(entry => entry.facts), vendorLimit) : undefined;
  const picks = [...new Set((scouted?.picks ?? []).map(pick => numbered(pick.vendor)).filter(entry => entry !== undefined))];
  const asked = (picks.length ? picks : [...eligible].sort((a, b) => b.vendor.tier - a.vendor.tier)).slice(0, vendorLimit);
  for (const entry of eligible) if (!asked.includes(entry)) skip(entry.vendor, "not-contacted", "Scout chose other vendors to ask.");
  if (eligible.length) notes.push({ agent: "Scout", text: picks.length ? named(buying.grounded(scouted?.summary, eligible.map(entry => entry.facts)) ?? `Asking ${asked.map(entry => entry.vendor.name).join(", ")}.`)
    : eligible.length === 1 ? `${eligible[0].vendor.name} is the only eligible vendor.` : `${byRule} Asking every eligible vendor.` });

  const failed: Exchange[] = [];
  const talks = (await Promise.all(asked.map(async prospect => {
    const talk = await openTalk(prospect, order, origin);
    if ("opening" in talk) return talk;
    failed.push(...talk.conversation);
    skip(prospect.vendor, "walked-away", talk.note);
  }))).filter(talk => talk !== undefined);

  // Negotiator decides how hard to push each vendor, and looks again once they have answered.
  let decided = true;
  for (let round = 1; round <= rounds; round++) {
    const open = talks.filter(talk => !talk.note && !talk.settled);
    if (!open.length) break;
    const plan = await crew.planCounters(need, open.map(quoteOf), round, rounds);
    if (!plan) {
      if (round > 1) break;
      decided = false;
    }
    await Promise.all(open.map(talk => counter(talk, plan ? moveFor(plan.moves, talk, open) : { action: "counter", total: usdcDecimal(String(BigInt(talk.current.amount) * BigInt(85) / BigInt(100) || BigInt(1))), message: "Can you improve the total for this quantity?" })));
    if (!plan) break;
  }

  // Code drops any offer that breaks a rule, whatever the agents think of it.
  await Promise.all(talks.map(talk => checkTalk(talk, task, spent, order)));
  const conversation = [...failed, ...talks.flatMap(talk => talk.conversation)];
  const invalid = talks.flatMap(talk => talk.invalid ?? []);
  for (const talk of talks) if (talk.note) skip(talk.vendor, "walked-away", talk.note);
  const offers = talks.filter(talk => !talk.note).map(talk => ({ talk, offer: offerOf(talk, order) }));

  // By rule, a trusted vendor wins over a cheaper unproven one. Negotiator may see it differently.
  offers.sort(({ talk: { vendor: a }, offer: x }, { talk: { vendor: b }, offer: y }) => b.tier - a.tier || (BigInt(x.amount) < BigInt(y.amount) ? -1 : BigInt(x.amount) > BigInt(y.amount) ? 1 : x.deliveryHours - y.deliveryHours));
  const verdict = offers.length > 1 ? await crew.rankOffers(need, offers.map(entry => quoteOf(entry.talk))) : undefined;
  const place = new Map([...new Set(verdict?.ranking ?? [])].map((number, index) => [number, index]));
  // The sort is stable, so offers the agent left out keep their rule-based order at the end.
  if (place.size) offers.sort((a, b) => (place.get(a.talk.facts.vendor) ?? Infinity) - (place.get(b.talk.facts.vendor) ?? Infinity) || 0);

  let chosen = 0;
  while (chosen < offers.length) {
    const { talk, offer } = offers[chosen];
    const reply = await talk.send({ kind: "accept", offer: talk.current }, "These commercial terms are our best eligible option.", conversation).catch(() => undefined);
    if (reply?.kind === "accepted" && sameTerms(offer, reply.offer)) break;
    chosen++;
  }
  if (offers.length) notes.push({ agent: "Negotiator", text: [!decided && `${byRule} Asked every vendor for 15% off.`,
    offers.length === 1 ? `${offers[0].talk.vendor.name} made the only offer that fits, at ${usdc(offers[0].offer.amount)}.` : place.size ? `Ranked ${offers[0].talk.vendor.name} first at ${usdc(offers[0].offer.amount)}. ${named(buying.grounded(verdict?.reason, offers.map(entry => quoteOf(entry.talk))) ?? "")}`.trim() : `${byRule} Trusted vendors first, then the lowest price.`,
    chosen > 0 && chosen < offers.length && `${offers[chosen].talk.vendor.name} is next, because the first choice did not confirm.`].filter(Boolean).join(" ") });
  const ranked: Candidate[] = offers.map(({ offer, talk: { vendor } }, i) => ({ sellerId: vendor.id, sellerName: vendor.name, tier: vendor.tier, offer,
    state: i < chosen ? "walked-away" : i === chosen ? "chosen" : "backup",
    note: i < chosen ? "Did not confirm its offer." : i === chosen ? "Best eligible offer." : "Ranked backup." }));
  // The remaining offers stay as ranked backups in case the contract refuses this one.
  return { selected: asked.map(entry => entry.vendor), conversation, invalid, offer: offers[chosen]?.offer, candidates: [...ranked, ...candidates], backups: offers.slice(chosen + 1).map(entry => entry.offer), notes,
    listed: offers[chosen]?.talk.facts.listedTotal && String(dollars(offers[chosen].talk.facts.listedTotal)) };
}

/** Said whenever a model did not answer and a plain rule decided instead. */
const byRule = "The AI did not answer, so a fixed rule decided.";

const quoteOf = ({ facts, opening, current }: Talk): buying.Quote => ({ ...facts, offer: usdcDecimal(current.amount), firstOffer: usdcDecimal(opening.amount), offeredDeliveryHours: current.deliveryHours });
const offerOf = ({ vendor, current }: Talk, order: Order): Offer => ({ ...current, sellerId: vendor.id, sellerName: vendor.name,
  productName: order.matches.find(match => match.wallet.toLowerCase() === vendor.wallet.toLowerCase())?.name });

/** Open a conversation with one vendor and ask for a quote. */
async function openTalk(prospect: Prospect, order: Order, origin: string): Promise<Talk | { conversation: Exchange[]; note: string }> {
  const { vendor, wanted } = prospect;
  const conversation: Exchange[] = [];
  try {
    const { client, tenant } = await openVendor(vendor, origin);
    let contextId = "";
    const send: Talk["send"] = async (request, reason, turns = conversation) => {
      turns.push({ id: crypto.randomUUID(), from: "Negotiator", to: vendor.name, reason,
        amount: request.kind === "counter" ? request.amount : "offer" in request ? request.offer.amount : undefined });
      const reply = await ask(client, { ...request, reason }, tenant, contextId);
      contextId = reply.contextId;
      const data = responseSchema.parse(reply.data);
      turns.push({ id: reply.id, from: vendor.name, to: "Negotiator", reason: data.reason, amount: data.offer?.amount });
      return data;
    };
    const { kind, offer } = await send({ kind: "quote", ...wanted }, `Can you quote ${order.quantity} ${order.item} with delivery?`);
    if (kind !== "offer" || !matches(offer, wanted)) return { conversation, note: "Could not quote these terms." };
    return { ...prospect, conversation, send, opening: offer, current: offer };
  } catch (error) {
    noReply(vendor, conversation, error);
    return { conversation, note: silent };
  }
}

const silent = "Did not reply in time.";
function noReply(vendor: Vendor, conversation: Exchange[], error: unknown) {
  console.error("Negotiation failed", vendor.name, error instanceof Error ? error.message : error);
  conversation.push({ id: `${vendor.id}-failure`, from: "Negotiator", to: vendor.name, reason: "Could not obtain a valid reply from this seller." });
}

/** The agent's move for one vendor, without a message that gets a figure wrong. */
function moveFor(moves: { vendor: number; action: string; total: string; message: string }[], talk: Talk, open: Talk[]) {
  const move = moves.find(entry => entry.vendor === talk.facts.vendor);
  return move && { ...move, message: buying.grounded(move.message, [move.total, open.map(quoteOf)]) ?? "" };
}

/** Send one counteroffer. A total outside half to all of the current offer is not a serious bid, so code pulls it back in. */
async function counter(talk: Talk, move: { action: string; total: string; message: string } | undefined) {
  const now = BigInt(talk.current.amount);
  const bid = move?.action === "counter" ? dollars(move.total) : undefined;
  if (!move || bid === undefined || bid >= now) { talk.settled = true; return; }
  const least = now / BigInt(2) || BigInt(1);
  const message = move.message.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 240) || "Can you improve the total for this quantity?";
  try {
    const { kind, offer } = await talk.send({ kind: "counter", ...talk.wanted, offer: talk.current, amount: String(bid < least ? least : bid) }, message);
    // A vendor that will not move, or asks for more, still stands by its last offer. Accepting it settles whether that is true.
    if (kind !== "offer" || !matches(offer, talk.wanted)) talk.note = "Did not return valid counter terms.";
    else if (BigInt(offer.amount) <= now) talk.current = offer;
    else talk.settled = true;
  } catch (error) {
    noReply(talk.vendor, talk.conversation, error);
    talk.note = silent;
  }
}

/** The rules no agent can bend: the registered wallet, and what is left in the tier's budget. */
async function checkTalk(talk: Talk, task: Task, spent: Spent, order: Order) {
  if (talk.note) return;
  const { vendor, current } = talk;
  if (current.payee !== vendor.wallet.toLowerCase()) {
    talk.note = "Asked to be paid at a wallet that is not its registered wallet.";
    talk.invalid = offerOf(talk, order);
    await talk.send({ kind: "walk-away", offer: current }, "The receiving wallet differs from the approved seller wallet.").catch(() => undefined);
    return;
  }
  const left = tierBudget(task, vendor.tier) - (task.tierCaps ? BigInt(0) : spent[vendor.tier] ?? BigInt(0));
  if (BigInt(current.amount) <= left) return;
  talk.note = `${usdc(current.amount)} is over what is left in the Tier ${vendor.tier} budget.`;
  await talk.send({ kind: "walk-away", offer: current }, "This total is more than we can spend with you.").catch(() => undefined);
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
