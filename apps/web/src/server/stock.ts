import type { Offer, SellerId } from "@sentinel/engine/sellers";
import inventory from "../../demo-inventory.json" with { type: "json" };
import { accountStore } from "./accounts";
import type { Store } from "./trust";

// What our own demo sellers have on their shelves. demo-inventory.json holds the full shelf, and Redis holds the units sold
// from it. Outside vendors keep their own stock: Sentinel asks them and never counts for them.

/** The demo shops restock a day after each sale, so the demo never runs dry for good. */
export const restockMs = 24 * 60 * 60_000;

/** Prices are per item in six-decimal USDC base units. `floor` is the seller's secret. */
type Listing = { name: string; stock: number; hours: number; list: number; volume: number; floor: number };
type Sale = { id: string; units: number; backAt: number };
type Goods = Pick<Offer, "sellerId" | "product" | "quantity">;
type Shelf = Pick<Store, "get" | "set" | "acquireLock" | "releaseLock">;

const shelves: Record<SellerId, Record<string, Listing>> = inventory;
const salesKey = (seller: string, product: string) => `sentinel:stock:${seller}:${product}`;
const readSales = async (store: Pick<Shelf, "get">, seller: string, product: string) =>
  (await store.get<Sale[]>(salesKey(seller, product)) ?? []).filter(sale => sale.backAt > Date.now());
const left = (listing: Listing, sales: Sale[]) => Math.max(0, sales.reduce((stock, sale) => stock - sale.units, listing.stock));

/** One demo seller's products with the units it has right now. */
export async function readShelf(seller: SellerId): Promise<Record<string, Listing>> {
  // Without Redis nothing can be ordered, so nothing has been sold.
  const store = process.env.REDIS_URL ? await accountStore() : undefined;
  return Object.fromEntries(await Promise.all(Object.entries(shelves[seller]).map(async ([product, listing]) =>
    [product, store ? { ...listing, stock: left(listing, await readSales(store, seller, product)) } : listing] as const)));
}

/** Change one product's sales while nobody else can. */
async function withSales<T>(store: Shelf, { sellerId, product }: Goods, change: (sales: Sale[]) => { sales?: Sale[]; result: T }) {
  const key = salesKey(sellerId, product);
  let lock = await store.acquireLock(key + ":lock", 5_000);
  for (let tries = 0; !lock && tries < 20; tries++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    lock = await store.acquireLock(key + ":lock", 5_000);
  }
  if (!lock) throw new Error("Stock is busy.");
  try {
    const { sales, result } = change(await readSales(store, sellerId, product));
    if (sales) await store.set(key, sales, restockMs);
    return result;
  } finally {
    await store.releaseLock(lock);
  }
}

/** Take units off the shelf for one payment. False means there are not enough left. Asking twice for the same payment takes them once. */
export function takeStock(store: Shelf, goods: Goods, id: string) {
  const listing = Object.hasOwn(shelves, goods.sellerId) && Object.hasOwn(shelves[goods.sellerId], goods.product) ? shelves[goods.sellerId][goods.product] : undefined;
  if (!listing) return Promise.resolve(false);
  return withSales(store, goods, sales => sales.some(sale => sale.id === id) ? { result: true }
    : left(listing, sales) < goods.quantity ? { result: false }
    : { sales: [...sales, { id, units: goods.quantity, backAt: Date.now() + restockMs }], result: true });
}

/** Put units back after a payment that certainly did not happen. */
export const returnStock = (store: Shelf, goods: Goods, id: string) =>
  withSales(store, goods, sales => ({ sales: sales.filter(sale => sale.id !== id), result: undefined }));
