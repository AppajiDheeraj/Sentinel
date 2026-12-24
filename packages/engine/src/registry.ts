import { verifyMessage, type Address, type Hex } from "viem";
import { chainClient, contractAddress, ConfigError } from "@sentinel/engine/config";
import { registryAbi } from "@sentinel/engine/sentinel-abi";
import { sellers } from "@sentinel/engine/sellers";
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
      message === `Sentinel vendor "${name}" receives payments at ${wallet} on chain 84532` &&
      await verifyMessage({ address, message, signature: signature as Hex });
  } catch {
    return false;
  }
}

async function loadRegistry() {
  try {
    const client = await chainClient();
    const address = contractAddress("REGISTRY");
    // Known sellers are read alongside the active list, so the whole load takes one round trip.
    const [[wallets, names, tiers], details] = await Promise.all([
      client.readContract({ address, abi: registryAbi, functionName: "activeVendors" }),
      Promise.all(sellers.map(s => client.readContract({ address, abi: registryAbi, functionName: "getVendor", args: [s.wallet as Address] }).catch(() => undefined))),
    ]);
    const rows = await Promise.all(wallets.map(async (wallet, i) => {
      if (!tiers[i]) return;
      const seller = await verifiedSeller(names[i], wallet);
      if (!seller) return;
      const v = details[sellers.indexOf(seller)];
      if (!v?.listed || v.name !== names[i] || (v.tier !== 1 && v.tier !== 2)) return;
      return { ...seller, wallet, tier: v.tier as 1 | 2, positives: v.positives, negatives: v.negatives };
    }));
    return rows.filter(row => row !== undefined);
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new Error("Could not read the Base Sepolia vendor registry. Check the RPC and registry address.");
  }
}

let cache: ReturnType<typeof loadRegistry> | undefined;
let until = 0;
export function activeSellers(fresh = false) {
  if (fresh || !cache || Date.now() >= until) {
    until = Date.now() + 5000;
    cache = loadRegistry();
  }
  return cache;
}

export const registryVendors = async () => (await activeSellers()).map(({ name, wallet }) => ({ name, wallet }));
