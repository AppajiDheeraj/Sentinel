import type { Part } from "@a2a-js/sdk";
import { ClientFactory, DefaultAgentCardResolver, JsonRpcTransportFactory } from "@a2a-js/sdk/client";
import { dollars } from "@sentinel/engine/purchases";
import { z } from "zod";
import { agentCardUrl, catalogUrl, type CatalogItem } from "../vendor-registration";
import { message } from "./a2a";
import { countWithin } from "./accounts";
import { DashboardError } from "./dashboard";
import { publicFetch } from "./public-fetch";
import { InputError } from "./task-input";

// A2A says how to reach an agent, not how it lists products. Sentinel sellers answer the data message {"kind":"catalog"} with
// the list below, and a linked catalog uses the same shape. Everything read here was written by a stranger.

const catalogLimit = 500;
const window = 10 * 60_000;

const wireItem = z.object({
  product: z.string().trim().min(1).max(120).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  price: z.union([z.string(), z.number()]).transform(String).refine(value => dollars(value)).transform(value => String(dollars(value))).optional(),
  stock: z.number().int().min(0).max(1_000_000_000).optional(),
  deliveryHours: z.number().int().min(1).max(8_760).optional(),
}).refine(item => item.name || item.product, { path: ["name"] });

/** Read a product list, or explain what is wrong with it. */
export function parseCatalog(data: unknown): { items: CatalogItem[]; problem?: undefined } | { items?: undefined; problem: string } {
  const list = Array.isArray(data) ? data : (data as { products?: unknown } | null)?.products;
  if (!Array.isArray(list)) return { problem: "No product list was returned." };
  if (!list.length) return { problem: "The product list is empty." };
  if (list.length > catalogLimit) return { problem: `The list has ${list.length} products. Sentinel reads up to ${catalogLimit}.` };
  const items: CatalogItem[] = [];
  for (const [index, entry] of list.entries()) {
    const { data: item, error } = wireItem.safeParse(entry);
    if (!item) return { problem: `Product ${index + 1} has a missing or invalid ${String(error.issues[0].path[0] ?? "entry")}.` };
    const { product, name, ...terms } = item;
    items.push({ name: name ?? product!, sku: product, ...terms });
  }
  return { items };
}

function partData(part: Part) {
  if (part.content?.$case === "data") return part.content.value as unknown;
  if (part.content?.$case === "text") try { return JSON.parse(part.content.value) as unknown; } catch { /* Prose, not a catalog. */ }
}

/** What the form shows after checking an agent. `problem` means the agent works but its products could not be read. */
export type AgentReading = { agent: { name: string; description: string }; items: CatalogItem[]; problem?: string };

/** Open an Agent Card, check that Sentinel can talk to the agent, and ask it what it sells. */
export async function readAgent(cardUrl: string, askCatalog = true): Promise<AgentReading> {
  const resolver = new DefaultAgentCardResolver({ fetchImpl: publicFetch });
  const { origin, pathname, search } = new URL(cardUrl);
  const card = await resolver.resolve(origin, pathname + search).catch(() => undefined);
  if (!card || typeof card.name !== "string" || !card.name || !Array.isArray(card.supportedInterfaces)) {
    throw new InputError({ agentCard: "No Agent Card was found at this address. Check that it is public and does not redirect." });
  }
  const binding = card.supportedInterfaces.find(entry => entry.protocolBinding === "JSONRPC" && entry.protocolVersion === "1.0");
  if (!binding) throw new InputError({ agentCard: "This agent does not offer A2A 1.0 over JSON-RPC, so buying agents cannot reach it." });
  const agent = { name: card.name.slice(0, 80), description: String(card.description ?? "").slice(0, 240) };
  if (!askCatalog) return { agent, items: [] };
  try {
    const factory = new ClientFactory({ cardResolver: resolver, transports: [new JsonRpcTransportFactory({ fetchImpl: publicFetch })] });
    const client = await factory.createFromAgentCard({ ...card, supportedInterfaces: [binding] });
    const reply = await client.sendMessage({ message: message({ kind: "catalog" }), tenant: binding.tenant ?? "", configuration: undefined, metadata: undefined });
    // Agents may answer directly, or with a finished task that carries the list as an artifact.
    const parts = "parts" in reply ? reply.parts : reply.artifacts.flatMap(artifact => artifact.parts);
    const catalog = parseCatalog(parts.map(partData).find(data => data !== undefined));
    return catalog.items ? { agent, items: catalog.items } : { agent, items: [], problem: `Your agent answered, but we could not use its catalog. ${catalog.problem}` };
  } catch {
    return { agent, items: [], problem: "Your agent did not answer the catalog request. Link a catalog or list your products instead." };
  }
}

export async function readLink(url: string) {
  const response = await publicFetch(url, { headers: { accept: "application/json" } }).catch(() => undefined);
  if (!response?.ok) throw new InputError({ "catalog.url": "This link could not be opened. Check that it is public and does not redirect." });
  const data = await response.json().catch(() => undefined) as unknown;
  if (data === undefined) throw new InputError({ "catalog.url": "This link does not return JSON." });
  const { items, problem } = parseCatalog(data);
  if (!items) throw new InputError({ "catalog.url": problem });
  return items;
}

/** Let the form show what Sentinel finds before the vendor registers. */
export async function previewCatalog(input: unknown, ip: string) {
  const { agentCard, url } = (input ?? {}) as { agentCard?: unknown; url?: unknown };
  const link = url !== undefined;
  const parsed = link ? catalogUrl.safeParse(url) : agentCardUrl.safeParse(agentCard);
  if (!parsed.success) throw new InputError({ [link ? "catalog.url" : "agentCard"]: parsed.error.issues[0].message });
  if (!await countWithin(`sentinel:vendor-catalog-ip:${ip}:${Math.floor(Date.now() / window)}`, 30, window)) throw new DashboardError("Too many checks from this network. Try again in ten minutes.", 429);
  return link ? { items: await readLink(parsed.data) } : readAgent(parsed.data);
}
