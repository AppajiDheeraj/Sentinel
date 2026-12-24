import { createPublicClient, getAddress, http, isAddress, zeroAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

export class ConfigError extends Error {}

export function contractAddress(contract: "MANDATE" | "REGISTRY" | "TOKEN" | "RECEIPT", env = process.env) {
  const key = `SENTINEL_${contract}_ADDRESS`;
  const address = env[key];
  if (!address || !isAddress(address) || address === zeroAddress) throw new ConfigError("Missing or invalid " + key);
  return getAddress(address);
}

export function agentAddress(env = process.env) {
  const key = env.SENTINEL_AGENT_PRIVATE_KEY?.replace(/^0x/, "");
  if (key && /^[a-f0-9]{64}$/i.test(key)) {
    try {
      return privateKeyToAccount(`0x${key}`).address;
    } catch { /* Report only the variable name. */ }
  }
  throw new ConfigError("Missing or invalid SENTINEL_AGENT_PRIVATE_KEY");
}

const clients = new Map<string, ReturnType<typeof verify>>();

/** One verified client per RPC URL. Checking the chain costs a network round trip, so do it once, not per read. */
export function chainClient(env = process.env): ReturnType<typeof verify> {
  if (env.SENTINEL_CHAIN_ID !== "84532") return Promise.reject(new ConfigError("Set SENTINEL_CHAIN_ID to 84532."));
  if (!["true", "false"].includes(env.SENTINEL_LIVE_PAYMENTS ?? "false")) {
    return Promise.reject(new ConfigError("Set SENTINEL_LIVE_PAYMENTS to true or false."));
  }
  const rpc = env.SENTINEL_RPC_URL;
  if (!rpc || !URL.canParse(rpc) || !/^https?:\/\//.test(rpc)) return Promise.reject(new ConfigError("Missing or invalid SENTINEL_RPC_URL"));
  const cached = clients.get(rpc);
  if (cached) return cached;
  const client = verify(rpc);
  // A failed check must not stick: the next call tries again.
  client.catch(() => clients.delete(rpc));
  clients.set(rpc, client);
  return client;
}

async function verify(rpc: string) {
  const client = createPublicClient({ chain: baseSepolia, transport: http(rpc, { timeout: 15_000, retryCount: 0 }) });
  if (await client.getChainId() !== baseSepolia.id) throw new ConfigError("RPC must use Base Sepolia.");
  return client;
}
