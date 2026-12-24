import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { agentAddress } from "@sentinel/engine/config";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Address, Hex } from "viem";
import { accountStore } from "./accounts";
import { DashboardError } from "./dashboard";

type StoredAgent = { address: Address; sealed: string };
const keyFor = (owner: string) => "sentinel:agent-wallet:" + owner;

function encryptionKey() {
  const key = process.env.SENTINEL_AGENT_KEY_ENCRYPTION_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) throw new DashboardError("Agent wallet storage needs a server encryption key.", 503);
  return Buffer.from(key, "hex");
}

export async function assignedAgent(owner: string) {
  const stored = await (await accountStore()).get<StoredAgent>(keyFor(owner));
  return stored?.address;
}

export async function paymentAgentKey(owner: string | undefined, agent: string | undefined) {
  if (!agent || agent === agentAddressIfConfigured()) return process.env.SENTINEL_AGENT_PRIVATE_KEY ?? "";
  const stored = owner && await (await accountStore()).get<StoredAgent>(keyFor(owner));
  if (!stored || stored.address !== agent) throw new Error("Agent wallet is unavailable.");
  const [iv, tag, data] = stored.sealed.split(".").map(value => Buffer.from(value, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(owner!));
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data), cipher.final()]).toString("utf8");
}

export function agentAddressIfConfigured() {
  try { return agentAddress(); } catch { return undefined; }
}

/** Gives a new account its own agent at sign-in. Sign-in never depends on it: without one, tasks use the shared demo agent. */
export async function ensureAgentWallet(owner: Address) {
  try {
    if (!await assignedAgent(owner)) await setAgentWallet(owner, "create", undefined);
  } catch (error) {
    console.error("Agent wallet was not created at sign-in:", error instanceof Error ? error.message : "unknown error");
  }
}

export async function setAgentWallet(owner: Address, action: "create" | "connect", value: unknown) {
  const key = action === "create" ? generatePrivateKey() : value;
  if (typeof key !== "string" || !/^0x[a-f0-9]{64}$/i.test(key)) throw new DashboardError("Enter the private key of a dedicated Base Sepolia agent wallet.", 422);
  let address: Address;
  try { address = privateKeyToAccount(key as Hex).address; }
  catch { throw new DashboardError("This agent key is invalid.", 422); }
  if (address === owner || address === agentAddressIfConfigured()) throw new DashboardError("Choose a dedicated agent wallet that differs from the owner and demo wallets.", 422);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(owner));
  const data = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
  const sealed = [iv, cipher.getAuthTag(), data].map(part => part.toString("base64url")).join(".");
  const store = await accountStore();
  const lock = await store.acquireLock("sentinel:agent-wallets", 10_000);
  if (!lock) throw new DashboardError("An agent wallet is being saved. Try again.", 409);
  try {
    const existing = await store.get<StoredAgent>(keyFor(owner));
    if (existing) {
      if (action === "create" || existing.address === address) return existing.address;
      throw new DashboardError("This account already has an agent wallet tied to its mandates.", 409);
    }
    const reverseKey = "sentinel:agent-owner:" + address;
    const assigned = await store.get<Address>(reverseKey);
    if (assigned && assigned !== owner) throw new DashboardError("This agent wallet is already connected to another account.", 409);
    await store.set(reverseKey, owner);
    await store.set(keyFor(owner), { address, sealed });
    return address;
  } finally {
    await store.releaseLock(lock);
  }
}
