import { activeSellers } from "@sentinel/engine/registry";
import { sellers, type SellerId } from "@sentinel/engine/sellers";
import { sellerByWallet, tierRefusal, type Spent, type Tier, type Tiers } from "@sentinel/engine/trust";
import type { Task } from "@sentinel/engine/purchases";
import type { Bot } from "./tasks";
import { mintReceipt } from "./mint";

// Vendor tiers and order receipts, shared by Slack, the dashboard and the purchase workflow.

export type Store = ReturnType<Bot["getState"]>;
export type Review = { stars: number; tags: string[]; comment: string };
export type VendorRecord = { id: SellerId; positives: number; negatives: number; tier: Tier };

export type Receipt = {
  payment?: { paymentId: string; hash: string; buyer: string; tier: Tier };
  mintHash?: string;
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
};

const ttl = 30 * 24 * 60 * 60 * 1000;
const receiptKey = (id: string) => `sentinel:receipt:${id}`;
const receiptList = "sentinel:receipts";

export async function readVendors(fresh = false): Promise<VendorRecord[]> {
  return (await activeSellers(fresh)).map(({ id, tier, positives, negatives }) => ({ id, tier, positives, negatives }));
}

export async function readTiers(_store: Store) {
  const active = await activeSellers();
  return Object.fromEntries(sellers.map(({ id }) => [id, active.find(v => v.id === id)?.tier ?? 0])) as Tiers;
}

export async function readReceipts(store: Store) {
  const ids = [...new Set(await store.getList<string>(receiptList))].reverse();
  const receipts = await Promise.all(ids.map(id => store.get<Receipt>(receiptKey(id))));
  await Promise.all(receipts.map(async r => { if (r?.payment) r.mintHash = await store.get<string>("sentinel:mint:" + r.id) ?? undefined; }));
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
  return tierRefusal(task, wallet, amount, await readTiers(store), task.tierCaps ? {} : await tierSpent(store, taskId));
}

/** One receipt per approved run. */
export async function createReceipt(store: Store, order: {
  id: string; taskId: string; wallet: string; amount: string; description: string; contract: Receipt["contract"]; payment?: Receipt["payment"];
}) {
  const seller = sellerByWallet(order.wallet);
  if (!seller || await store.get(receiptKey(order.id))) return;
  const number = (await readReceipts(store)).length + 1;
  const receipt: Receipt = {
    id: order.id, number, name: `Sentinel Receipt #${String(number).padStart(4, "0")}`, description: order.description,
    image: `/agents/${seller.id}.svg`, taskId: order.taskId, sellerId: seller.id, payment: order.payment, tier: order.payment?.tier ?? (await readTiers(store))[seller.id],
    amount: order.amount, approvedAt: Date.now(), contract: order.contract, mint: "waiting",
  };
  await store.set(receiptKey(order.id), receipt, ttl);
  await store.appendToList(receiptList, order.id, { maxLength: 100, ttlMs: ttl });
}

export async function updateReceipt(store: Store, id: string, action: "mint" | Review) {
  const lock = await store.acquireLock(`${receiptKey(id)}:lock`, 8_000);
  if (!lock) throw new Error("Another update is in progress. Try again.");
  try {
    const receipt = await store.get<Receipt>(receiptKey(id));
    if (!receipt || receipt.payment) return;
    if (action === "mint") {
      if (receipt.mint === "minted") return receipt;
      Object.assign(receipt, { mint: "minted", ...await mintReceipt(receipt) });
    } else {
      if (receipt.review) return receipt;
      receipt.review = action;
    }
    await store.set(receiptKey(id), receipt, ttl);
    return receipt;
  } finally {
    await store.releaseLock(lock);
  }
}
