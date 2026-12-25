import { randomUUID } from "node:crypto";
import { vendorFileKey, verifyCard, type VendorFile } from "@sentinel/engine/registry";
import { proofMessage } from "@sentinel/engine/sellers";
import type { Address } from "viem";
import { checkVendor, type CatalogItem, type Vendor } from "../vendor-registration";
import { accountStore, countWithin } from "./accounts";
import { DashboardError } from "./dashboard";
import { InputError } from "./task-input";
import { readAgent, readLink } from "./vendor-catalog";

// Vendor registrations live in Redis. Saving one does not make a vendor eligible: agents only buy from VendorRegistry, whose
// curator calls addVendor(wallet, name, agentCard) with the same name. From then on buyers find the vendor through its wallet,
// check the proof saved here, and read its products from `catalog`. No code changes and no deployment are needed.

/** The products are a snapshot from the day of registration. `source` and `url` say where to read them again. */
export type Registration = Omit<Vendor, "catalog" | "signature"> & {
  proof: NonNullable<VendorFile["proof"]>;
  catalog: { source: Vendor["catalog"]["source"]; url?: string; items: CatalogItem[] };
  id: string; status: "pending" | "approved" | "rejected"; createdAt: number;
};

const hour = 3_600_000;
const perHour = 10;
const perDay = 500;
const walletsKey = "sentinel:vendor-registrations";
const nameKey = (name: string) => "sentinel:vendor-name:" + name.toLowerCase();

export async function registerVendor(input: unknown, ip: string) {
  const { vendor, errors } = checkVendor(input);
  if (!vendor) throw new InputError(errors);
  if (!await countWithin(`sentinel:vendor-registration-ip:${ip}:${Math.floor(Date.now() / hour)}`, perHour, hour)) throw new DashboardError("Too many registrations from this network. Try again in an hour.", 429);
  if (!await countWithin(`sentinel:vendor-registration-day:${Math.floor(Date.now() / (24 * hour))}`, perDay, 24 * hour)) throw new DashboardError("Registration is full for today. Try again tomorrow.", 429);

  // Read again here rather than trust the browser's copy. Every vendor needs a working agent, wherever its products come from.
  const agent = await readAgent(vendor.agentCard, vendor.catalog.source === "agent");
  const { signature, ...details } = vendor;
  // Either proof will do: one published in the Agent Card, or a signature made on the registration page.
  const proofs = [agent.agent.proof, signature && { wallet: vendor.wallet, message: proofMessage(vendor.name, vendor.wallet), signature }];
  let proof: Registration["proof"] | undefined;
  for (const candidate of proofs) if (candidate && await verifyCard(vendor.name, vendor.wallet, candidate)) proof = candidate as Registration["proof"];
  if (!proof) throw new InputError({ wallet: "Sign with this wallet to prove it is yours. The signature covers your vendor name, so sign again after changing either." });
  if (agent.problem) throw new InputError({ catalog: agent.problem });
  const catalog = vendor.catalog.source === "agent" ? { source: vendor.catalog.source, items: agent.items }
    : vendor.catalog.source === "link" ? { ...vendor.catalog, items: await readLink(vendor.catalog.url) } : vendor.catalog;

  const store = await accountStore();
  const registration: Registration = { ...details, proof, catalog, id: randomUUID(), status: "pending", createdAt: Date.now() };
  // Both writes only succeed for the first claim, so two requests at once cannot share a name or wallet.
  if (!await store.setIfNotExists(nameKey(vendor.name), vendor.wallet)) throw new InputError({ name: "Another vendor has registered this name." });
  if (!await store.setIfNotExists(vendorFileKey(vendor.wallet), registration)) {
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
  return (await Promise.all(wallets.map(wallet => store.get<Registration>(vendorFileKey(wallet))))).filter(entry => entry !== null);
}
