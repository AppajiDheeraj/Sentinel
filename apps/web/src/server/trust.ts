import { activeSellers, readSeller, type Vendor } from "@sentinel/engine/registry";
import { hostedSeller, sellerIdOf, type SellerId } from "@sentinel/engine/sellers";
import { tierRefusal, type Spent, type Tier } from "@sentinel/engine/trust";
import type { Task } from "@sentinel/engine/purchases";
import type { Bot } from "./tasks";
import { cardPath } from "./a2a";
import { mintReceipt } from "./mint";

// Vendor tiers and order receipts, shared by Slack, the dashboard and the purchase workflow.

export type Store = ReturnType<Bot["getState"]>;
export type Review = { stars: number; tags: string[]; comment: string };
/** What the dashboard may show. The rest of a vendor's registration, such as its contact details, is private. */
export type VendorRecord = { id: SellerId; name: string; wallet: string; description?: string; agentCard: string; positives: number; negatives: number; tier: Tier };

export type Receipt = {
  payment?: { paymentId: string; hash: string; buyer: string; tier: Tier };
  mintHash?: string;
  delivery?: "pending" | "minted" | "skipped" | "failed";
  account?: string;
  id: string;
  number: number;
  name: string;
  description: string;
  image: string;
  taskId: string;
  sellerId: SellerId;
  sellerName?: string;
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
const accountReceipts = (account: string) => receiptList + ":" + account;
const taskReceipts = (taskId: string) => receiptList + ":task:" + taskId;

const record = ({ id, name, wallet, tier, positives, negatives, file, agentCard }: Vendor): VendorRecord =>
  ({ id, name, wallet, tier, positives, negatives, description: file?.description, agentCard: agentCard ?? cardPath(id) });

export async function readVendor(id: string): Promise<VendorRecord | undefined> {
  const vendor = await readSeller(id);
  return vendor && record(vendor);
}

export const readVendors = async (fresh = false): Promise<VendorRecord[]> => (await activeSellers(fresh)).map(record);

/** The vendor behind a wallet. One the task knows but the registry no longer lists has dropped to Tier 0. */
async function vendorAt(task: Task, wallet: string) {
  const same = (entry: { wallet: string }) => entry.wallet.toLowerCase() === wallet.toLowerCase();
  const known = task.vendors.find(same);
  return (await activeSellers()).find(same) ?? (known && { name: known.name, tier: 0 as const });
}

async function readReceiptList(store: Store, keys: string[]) {
  const lists = await Promise.all(keys.map(key => store.getList<string>(key)));
  const ids = [...new Set(lists.flat())];
  const receipts = await Promise.all(ids.map(id => store.get<Receipt>(receiptKey(id))));
  return receipts.filter((receipt): receipt is Receipt => !!receipt).sort((a, b) => b.approvedAt - a.approvedAt);
}

export async function readReceipts(store: Store, wallet: string) {
  const receipts = await readReceiptList(store, [receiptList, accountReceipts(wallet)]);
  const own = receipts.filter(receipt => (receipt.account ?? receipt.payment?.buyer) === wallet);
  await Promise.all(own.map(async receipt => {
    if (receipt.payment && !receipt.delivery) receipt.mintHash = await store.get<string>("sentinel:mint:" + receipt.id) ?? undefined;
  }));
  return own;
}

export async function tierSpent(store: Store, taskId: string): Promise<Spent> {
  const spent: Spent = {};
  for (const receipt of await readReceiptList(store, [receiptList, taskReceipts(taskId)])) {
    if (receipt.taskId === taskId) spent[receipt.tier] = (spent[receipt.tier] ?? BigInt(0)) + BigInt(receipt.amount);
  }
  return spent;
}

export async function refusalFor(store: Store, taskId: string, task: Task, wallet: string, amount: string) {
  return tierRefusal(task, await vendorAt(task, wallet), amount, task.tierCaps ? {} : await tierSpent(store, taskId));
}

/** One receipt per approved run. */
export async function createReceipt(store: Store, order: {
  id: string; taskId: string; account?: string; delivery?: Receipt["delivery"]; wallet: string; amount: string; description: string; contract: Receipt["contract"]; payment?: Receipt["payment"];
}) {
  if (await store.get(receiptKey(order.id))) return;
  const id = sellerIdOf(order.wallet);
  const vendor = (await activeSellers().catch((): Vendor[] => [])).find(entry => entry.id === id);
  const index = order.account ? accountReceipts(order.account) : receiptList;
  const number = (await store.getList<string>(index)).length + 1;
  const receipt: Receipt = {
    id: order.id, number, name: `Sentinel Receipt #${String(number).padStart(4, "0")}`, description: order.description,
    image: `/agents/${hostedSeller(id) ? id : "vendor"}.svg`, taskId: order.taskId, sellerId: id, sellerName: vendor?.name, payment: order.payment, tier: order.payment?.tier ?? vendor?.tier ?? 0,
    amount: order.amount, account: order.account, delivery: order.delivery, approvedAt: Date.now(), contract: order.contract, mint: "waiting",
  };
  await store.appendToList(index, order.id, { maxLength: 500, ttlMs: ttl });
  if (!order.payment && order.account) await store.appendToList(taskReceipts(order.taskId), order.id, { ttlMs: ttl });
  await store.set(receiptKey(order.id), receipt, ttl);
}

export async function updateDelivery(store: Store, id: string, delivery: Receipt["delivery"], mintHash?: string) {
  const receipt = await store.get<Receipt>(receiptKey(id));
  if (!receipt?.payment) return;
  await store.set(receiptKey(id), { ...receipt, delivery, mintHash }, ttl);
}

export async function updateReceipt(store: Store, id: string, action: "mint" | Review, wallet: string) {
  const lock = await store.acquireLock(`${receiptKey(id)}:lock`, 8_000);
  if (!lock) throw new Error("Another update is in progress. Try again.");
  try {
    const receipt = await store.get<Receipt>(receiptKey(id));
    if (!receipt || receipt.payment || receipt.account !== wallet) return;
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
