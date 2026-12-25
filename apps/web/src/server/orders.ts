import { createHash } from "node:crypto";
import { readOrderText, type OrderReading } from "@sentinel/engine/agents";
import { dollars, orderTitle, type Order } from "@sentinel/engine/purchases";
import { z } from "zod";
import { maxQuantity } from "./a2a";
import type { CatalogItem } from "../vendor-registration";
import { accountStore } from "./accounts";
import { DashboardError } from "./dashboard";
import { InputError } from "./task-input";
import { vendorCatalogs, type VendorCatalog } from "./vendors";

// Owners write orders in their own words. An agent reads them once, before the task exists, and everything after that works
// from the structured order. The agent only points at listed products: this file decides what counts as an order.

export type OrderDraft = { order: Order; title: string; autoPayLimit?: string };

const day = 86_400_000;
const productLimit = 2_000; // About 30,000 tokens of names. Past this, narrow the list by search before asking the model.
const refuse = (description: string) => new InputError({ description });

const orderSchema = z.object({
  kind: z.enum(["goods", "report"]),
  item: z.string().trim().min(1).max(80).regex(/^[^\p{C}]+$/u),
  quantity: z.number().int().min(1).max(maxQuantity),
  deliverBy: z.number().int().positive().optional(),
  priority: z.enum(["price", "speed", "balanced"]).optional(),
  matches: z.array(z.object({ wallet: z.string().regex(/^0x[0-9a-fA-F]{40}$/).transform(value => value as `0x${string}`), product: z.string().min(1).max(120), name: z.string().min(1).max(120) })).min(1).max(100),
});

/** An order the owner already reviewed. Wallets here grant nothing: only active vendors are contacted, and the contract checks again. */
export function checkOrder(input: unknown): Order {
  const { data } = orderSchema.safeParse(input);
  if (!data || (data.deliverBy && data.deliverBy <= Date.now())) throw refuse("This order is out of date. Edit the text to check it again.");
  return data;
}

const productNames = (catalogs: VendorCatalog[]) => {
  const names = new Map<string, string>();
  for (const { items } of catalogs) for (const { name } of items) if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  return [...names.values()];
};

/** Check the agent's reading against the live catalogs and turn it into an order, or say what the owner should change. */
export function buildOrder(reading: OrderReading, text: string, catalogs: VendorCatalog[], now: number): OrderDraft {
  const names = productNames(catalogs);
  const examples = names.slice(0, 6).join(", ") + (names.length > 6 ? " and more" : "");
  if (reading.problem === "not-an-order") throw refuse(`Say what to buy and how many. Vendors sell ${examples}.`);
  if (reading.problem === "several-items") throw refuse("Order one kind of item per task, so each has its own budget.");
  const report = reading.kind === "report";
  const wanted = new Set(reading.products.map(number => names[number]?.toLowerCase()).filter(name => name !== undefined));
  // A vendor that does not share its stock says at quote time whether it can fill the order.
  const enough = (item: CatalogItem) => item.stock === undefined || item.stock >= reading.quantity;
  const matches = catalogs.flatMap(({ vendor, items }) => {
    // One listing per vendor. When several fit, ask about the one that opens lowest.
    const [best] = items.filter(item => wanted.has(item.name.toLowerCase()) && (report || enough(item))).sort((a, b) => Number(a.price ?? Infinity) - Number(b.price ?? Infinity) || 0);
    return best ? [{ wallet: vendor.wallet.toLowerCase() as `0x${string}`, product: best.sku ?? best.name, name: best.name }] : [];
  });
  const listings = catalogs.flatMap(({ items }) => items.filter(item => wanted.has(item.name.toLowerCase())));
  if (reading.problem === "not-sold" || !listings.length) throw refuse(`No vendor sells that yet. You can buy ${examples}.`);
  if (!report && (reading.problem === "no-quantity" || reading.quantity < 1)) throw refuse("Say how many to buy.");
  if (!report && (!Number.isInteger(reading.quantity) || reading.quantity > maxQuantity)) throw refuse(`Order a whole number, up to ${maxQuantity.toLocaleString("en-US")}.`);
  if (!matches.length) {
    const most = Math.max(...listings.map(item => item.stock ?? 0));
    throw refuse(most ? `The most any vendor has in stock is ${most}. Order ${most} or fewer.` : "That is sold out right now. Try again later.");
  }
  let deliverBy: number | undefined;
  if (!report && (reading.timing === "date" || reading.deliverBy)) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(reading.deliverBy) ? Date.parse(reading.deliverBy) : NaN;
    if (!Number.isFinite(date)) throw refuse("Give the delivery deadline as a day or a date, such as Friday or 14 March.");
    deliverBy = date + day - 1;
    if (deliverBy <= now) throw refuse("That delivery date has passed.");
  }
  const order = orderSchema.safeParse({ kind: reading.kind, item: reading.item, quantity: report ? 1 : reading.quantity, deliverBy, priority: reading.priority, matches }).data;
  if (!order) throw refuse("Sentinel could not read this order. Try wording it differently.");
  // An automatic limit skips a review, so it must be a number the owner actually wrote.
  const limit = reading.autoPayLimit && text.includes(reading.autoPayLimit) && dollars(reading.autoPayLimit) ? reading.autoPayLimit : undefined;
  return { order, title: orderTitle(order), autoPayLimit: limit };
}

export async function readOrder(input: unknown, quick = false): Promise<OrderDraft> {
  const text = typeof input === "string" ? input.trim() : "";
  if (!text || text.length > 150 || /[\r\n]/.test(text)) throw refuse("Describe the order in one line of up to 150 characters.");
  const catalogs = await vendorCatalogs();
  const names = productNames(catalogs);
  if (!names.length) throw new DashboardError("No vendor is listing products right now. Try again in a minute.", 503);
  if (names.length > productLimit) console.error(`Only the first ${productLimit} of ${names.length} products are searched.`);
  const now = Date.now();
  const listed = names.slice(0, productLimit);
  // The same words mean the same order until the day or the catalogs change. Reusing the reading saves the model's quota.
  const store = await accountStore();
  const key = "sentinel:order-reading:" + createHash("sha256").update(JSON.stringify([text.toLowerCase(), new Date(now).toISOString().slice(0, 10), listed])).digest("hex");
  const saved = await store.get<OrderReading>(key);
  const reading = saved ?? await readOrderText(text, listed, now, quick).catch(error => {
    console.error("Could not read an order", error instanceof Error ? error.message : error);
    throw refuse("Sentinel could not read this order just now. Try again in a moment.");
  });
  if (!saved) await store.set(key, reading, day);
  return buildOrder(reading, text, catalogs, now);
}
