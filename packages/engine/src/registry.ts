import { getAddress, isAddress, verifyMessage, type Address, type Hex } from "viem";
import { chainClient, contractAddress, ConfigError } from "@sentinel/engine/config";
import { registryAbi } from "@sentinel/engine/sentinel-abi";
import { hostedSeller, proofMessage, sellerIdOf, sellers, type SellerId } from "@sentinel/engine/sellers";
import cards from "../../../vendor-cards.json" with { type: "json" };

export const proofUri = "urn:sentinel:vendor-wallet:1";
export const proofFor = (name: string) => cards.find(card => card.name === name);

export async function verifiedSeller(name: string, wallet: Address) {
  // Registry entries can use the A2A ID. The signed message always uses the display name.
  const seller = sellers.find(s => (s.id === name || s.name === name) && s.wallet === wallet.toLowerCase());
  if (seller && await verifyCard(seller.name, wallet, proofFor(seller.name))) return seller;
}

// A card's signature never changes, so check each one once. Live cards come from sellers, so keep the cache bounded.
const verified = new Map<string, Promise<boolean>>();

export function verifyCard(name: string, address: Address, proof: unknown) {
  const key = JSON.stringify([name, address.toLowerCase(), proof]);
  let result = verified.get(key);
  if (!result) {
    if (verified.size >= 256) verified.clear();
    verified.set(key, result = checkCard(name, address, proof));
  }
  return result;
}

async function checkCard(name: string, address: Address, proof: unknown) {
  try {
    const { wallet, message, signature } = proof as typeof cards[number];
    return wallet.toLowerCase() === address.toLowerCase() &&
      message === proofMessage(name, wallet) &&
      await verifyMessage({ address, message, signature: signature as Hex });
  } catch {
    return false;
  }
}

/** What a vendor gave us when it registered. The registry decides who is a vendor; this adds how to reach and check them. */
export type VendorFile = {
  agentCard: string;
  description?: string;
  proof?: { wallet: string; message: string; signature: string };
  catalog?: { source: "agent" | "link" | "manual"; url?: string; items: { name: string; sku?: string; price?: string; stock?: number; deliveryHours?: number }[] };
};
export const vendorFileKey = (wallet: string) => "sentinel:vendor-registration:" + wallet.toLowerCase();

async function vendorFile(wallet: Address) {
  const { withStore } = await import("@sentinel/engine/slack");
  return withStore(store => store.get<VendorFile>(vendorFileKey(wallet)));
}

type Entry = { name: string; agentCard: string; tier: number; positives: number; negatives: number; listed: boolean };

/** Match a registry entry with a signed wallet proof. Without a valid proof there is no vendor. */
async function identify(wallet: Address, entry: Entry) {
  const tier = entry.listed && (entry.tier === 1 || entry.tier === 2) ? entry.tier as 1 | 2 : 0;
  const record = { wallet, tier, positives: entry.positives, negatives: entry.negatives } as const;
  const hosted = await verifiedSeller(entry.name, wallet);
  if (hosted) return { ...record, id: hosted.id, name: hosted.name, file: undefined as VendorFile | undefined, agentCard: undefined as string | undefined };
  // Our own vendors never fall back to a stored file.
  if (sellers.some(seller => seller.wallet === wallet.toLowerCase())) return;
  const file = await vendorFile(wallet).catch(error => { console.error("Could not read a vendor registration", wallet, error instanceof Error ? error.message : error); return null; });
  if (!file || !await verifyCard(entry.name, wallet, file.proof)) return;
  // The curator may have moved the agent. Some entries hold a label instead of an address.
  const agentCard = /^https?:\/\//.test(entry.agentCard) ? entry.agentCard : file.agentCard;
  return { ...record, id: sellerIdOf(wallet), name: entry.name, file, agentCard };
}
export type Vendor = NonNullable<Awaited<ReturnType<typeof identify>>>;

const readEntry = async (wallet: Address) => (await chainClient()).readContract({ address: contractAddress("REGISTRY"), abi: registryAbi, functionName: "getVendor", args: [wallet] });

async function loadRegistry() {
  try {
    const client = await chainClient();
    const [wallets, , tiers] = await client.readContract({ address: contractAddress("REGISTRY"), abi: registryAbi, functionName: "activeVendors" });
    const rows = await Promise.all(wallets.filter((_, i) => tiers[i]).map(async wallet => {
      const entry = await readEntry(wallet).catch(() => undefined);
      const vendor = entry && await identify(wallet, entry);
      return vendor && vendor.tier !== 0 ? { ...vendor, tier: vendor.tier } : undefined;
    }));
    return rows.filter(row => row !== undefined);
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new Error("Could not read the Base Sepolia vendor registry. Check the RPC and registry address.");
  }
}

/** One vendor by ID, including one that has dropped to Tier 0. */
export async function readSeller(id: SellerId) {
  const wallet = hostedSeller(id)?.wallet ?? id;
  if (!isAddress(wallet)) return;
  return identify(getAddress(wallet), await readEntry(getAddress(wallet)));
}

let cache: ReturnType<typeof loadRegistry> | undefined;
let until = 0;
export function invalidateRegistry() {
  until = 0;
}

export function activeSellers(fresh = false) {
  if (fresh || !cache || Date.now() >= until) {
    until = Date.now() + 5000;
    cache = loadRegistry();
  }
  return cache;
}

export const registryVendors = async () => (await activeSellers()).map(({ name, wallet }) => ({ name, wallet }));
