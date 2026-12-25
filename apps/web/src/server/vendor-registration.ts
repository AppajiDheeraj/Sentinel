import { randomUUID } from "node:crypto";
import type { Address } from "viem";
import { checkVendor, type CatalogItem, type Vendor } from "../vendor-registration";
import { accountStore, countWithin } from "./accounts";
import { DashboardError } from "./dashboard";
import { InputError } from "./task-input";
import { readAgent, readLink } from "./vendor-catalog";

// Vendor registrations wait in Redis for the on-chain step. Saving one does not make a vendor eligible: agents only buy from
// VendorRegistry, whose curator still has to verify the wallet's signature and call addVendor(wallet, name, agentCard).

/** The products are a snapshot from the day of registration. `source` and `url` say where to read them again. */
export type Registration = Omit<Vendor, "catalog"> & {
  catalog: { source: Vendor["catalog"]["source"]; url?: string; items: CatalogItem[] };
  id: string; status: "pending"; createdAt: number;
};

const hour = 3_600_000;
const perHour = 10;
const perDay = 500;
const walletsKey = "sentinel:vendor-registrations";
const recordKey = (wallet: Address) => "sentinel:vendor-registration:" + wallet.toLowerCase();
const nameKey = (name: string) => "sentinel:vendor-name:" + name.toLowerCase();

export async function registerVendor(input: unknown, ip: string) {
  const { vendor, errors } = checkVendor(input);
  if (!vendor) throw new InputError(errors);
  if (!await countWithin(`sentinel:vendor-registration-ip:${ip}:${Math.floor(Date.now() / hour)}`, perHour, hour)) throw new DashboardError("Too many registrations from this network. Try again in an hour.", 429);
  if (!await countWithin(`sentinel:vendor-registration-day:${Math.floor(Date.now() / (24 * hour))}`, perDay, 24 * hour)) throw new DashboardError("Registration is full for today. Try again tomorrow.", 429);

  // Read again here rather than trust the browser's copy. Every vendor needs a working agent, wherever its products come from.
  const agent = await readAgent(vendor.agentCard, vendor.catalog.source === "agent");
  if (agent.problem) throw new InputError({ catalog: agent.problem });
  const catalog = vendor.catalog.source === "agent" ? { source: vendor.catalog.source, items: agent.items }
    : vendor.catalog.source === "link" ? { ...vendor.catalog, items: await readLink(vendor.catalog.url) } : vendor.catalog;

  const store = await accountStore();
  const registration: Registration = { ...vendor, catalog, id: randomUUID(), status: "pending", createdAt: Date.now() };
  // Both writes only succeed for the first claim, so two requests at once cannot share a name or wallet.
  if (!await store.setIfNotExists(nameKey(vendor.name), vendor.wallet)) throw new InputError({ name: "Another vendor has registered this name." });
  if (!await store.setIfNotExists(recordKey(vendor.wallet), registration)) {
    await store.delete(nameKey(vendor.name));
    throw new InputError({ wallet: "This wallet is already registered." });
  }
  await store.appendToList(walletsKey, vendor.wallet);
  return { reference: registration.id };
}

/** Every registration, oldest first, for the on-chain step. Contains contact details, so never return it from a public route. */
export async function readRegistrations() {
  const store = await accountStore();
  const wallets = await store.getList<Address>(walletsKey);
  return (await Promise.all(wallets.map(wallet => store.get<Registration>(recordKey(wallet))))).filter(entry => entry !== null);
}
