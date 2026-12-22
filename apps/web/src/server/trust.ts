import { sellers, type SellerId } from "@sentinel/engine/sellers";
import { DEFAULT_TIER, sellerByWallet, tierRefusal, type Spent, type Tier, type Tiers } from "@sentinel/engine/trust";
import type { Task } from "@sentinel/engine/purchases";
import type { Bot } from "./tasks";
import { mintReceipt } from "./mint";

// Vendor tiers and order receipts, shared by Slack, the dashboard and the purchase workflow.

export type Store = ReturnType<Bot["getState"]>;
export type VendorEvent = { at: number; tier: Tier; text: string; ref?: string };
export type Review = { stars: number; tags: string[]; comment: string };
export type VendorRecord = { id: SellerId; tier: Tier; history: VendorEvent[] };

export type Receipt = {
  id: string;
  number: number;
  name: string;
  description: string;
  image: string;
  taskId: string;
  sellerId: SellerId;
  tier: Tier;
  amount: string;
  approvedAt: number;
  contract: "passed" | "unavailable";
  mint: "waiting" | "minted";
  tokenId?: string;
  review?: Review;
  demoted?: boolean;
};

const ttl = 30 * 24 * 60 * 60 * 1000;
const vendorKey = (id: SellerId) => `sentinel:vendor:${id}`;
const receiptKey = (id: string) => `sentinel:receipt:${id}`;
const receiptList = "sentinel:receipts";

export async function readVendors(store: Store): Promise<VendorRecord[]> {
  return Promise.all(sellers.map(async ({ id }) =>
    await store.get<VendorRecord>(vendorKey(id)) ?? { id, tier: DEFAULT_TIER, history: [] }));
}

export async function readTiers(store: Store) {
  return Object.fromEntries((await readVendors(store)).map(vendor => [vendor.id, vendor.tier])) as Tiers;
}

async function recordVendor(store: Store, id: SellerId, text: string, change: -1 | 0 | 1, ref?: string) {
  const lock = await store.acquireLock(`${vendorKey(id)}:lock`, 8_000);
  if (!lock) throw new Error("Another update is in progress. Try again.");
  try {
    const current = (await readVendors(store)).find(vendor => vendor.id === id)!;
    // One change per order or run, however often the button is pressed.
    if (ref && current.history.some(event => event.ref === ref)) return;
    const tier = Math.max(0, Math.min(2, current.tier + change)) as Tier;
    const moved = tier === current.tier ? `Stays at Tier ${tier}.` : `Moved to Tier ${tier}.`;
    await store.set(vendorKey(id), { id, tier, history: [{ at: Date.now(), tier, text: `${text} ${moved}`, ref }, ...current.history].slice(0, 20) }, ttl);
  } finally {
    await store.releaseLock(lock);
  }
}

export async function demoteVendor(store: Store, id: SellerId, ref?: string) {
  await recordVendor(store, id, ref ? "Demoted from a task." : "Demoted by you.", -1, ref);
}

export async function readReceipts(store: Store) {
  const ids = [...new Set(await store.getList<string>(receiptList))].reverse();
  const receipts = await Promise.all(ids.map(id => store.get<Receipt>(receiptKey(id))));
  return receipts.filter((receipt): receipt is Receipt => !!receipt);
}

export async function tierSpent(store: Store, taskId: string): Promise<Spent> {
  const spent: Spent = {};
  for (const receipt of await readReceipts(store)) {
    if (receipt.taskId === taskId) spent[receipt.tier] = (spent[receipt.tier] ?? BigInt(0)) + BigInt(receipt.amount);
  }
  return spent;
}

export async function refusalFor(store: Store, taskId: string, task: Task, wallet: string, amount: string) {
  return tierRefusal(task, wallet, amount, await readTiers(store), await tierSpent(store, taskId));
}

/** One receipt per approved run. */
export async function createReceipt(store: Store, order: {
  id: string; taskId: string; wallet: string; amount: string; description: string; contract: Receipt["contract"];
}) {
  const seller = sellerByWallet(order.wallet);
  if (!seller || await store.get(receiptKey(order.id))) return;
  const number = (await readReceipts(store)).length + 1;
  const receipt: Receipt = {
    id: order.id, number, name: `Sentinel Receipt #${String(number).padStart(4, "0")}`, description: order.description,
    image: `/agents/${seller.id}.svg`, taskId: order.taskId, sellerId: seller.id, tier: (await readTiers(store))[seller.id],
    amount: order.amount, approvedAt: Date.now(), contract: order.contract, mint: "waiting",
  };
  await store.set(receiptKey(order.id), receipt, ttl);
  await store.appendToList(receiptList, order.id, { maxLength: 100, ttlMs: ttl });
}

export async function updateReceipt(store: Store, id: string, action: "mint" | "demote" | Review) {
  const lock = await store.acquireLock(`${receiptKey(id)}:lock`, 8_000);
  if (!lock) throw new Error("Another update is in progress. Try again.");
  try {
    const receipt = await store.get<Receipt>(receiptKey(id));
    if (!receipt) return;
    if (action === "mint") {
      if (receipt.mint === "minted") return receipt;
      Object.assign(receipt, { mint: "minted", ...await mintReceipt(receipt) });
    } else if (action === "demote") {
      if (receipt.demoted) return receipt;
      receipt.demoted = true;
      await recordVendor(store, receipt.sellerId, `Demoted from ${receipt.name}.`, -1, `${id}:demote`);
    } else {
      if (receipt.review) return receipt;
      receipt.review = action;
      // Stand-in for the other team's scoring: 4-5 stars move a vendor up, 1-2 move it down.
      const detail = [...action.tags, action.comment].filter(Boolean).join(". ");
      await recordVendor(store, receipt.sellerId, `${action.stars}★ review${detail ? `: ${detail}` : ""}.`,
        action.stars >= 4 ? 1 : action.stars <= 2 ? -1 : 0, `${id}:review`);
    }
    await store.set(receiptKey(id), receipt, ttl);
    return receipt;
  } finally {
    await store.releaseLock(lock);
  }
}
