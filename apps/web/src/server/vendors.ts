import type { AgentCard, Part } from "@a2a-js/sdk";
import { ClientFactory, DefaultAgentCardResolver, JsonRpcTransportFactory, type Client } from "@a2a-js/sdk/client";
import { activeSellers, proofUri, verifyCard, type Vendor } from "@sentinel/engine/registry";
import type { CatalogItem } from "../vendor-registration";
import { agentPath, cardPath, message } from "./a2a";
import { accountStore } from "./accounts";
import { publicFetch } from "./public-fetch";
import { readLink, parseCatalog } from "./vendor-catalog";

// Buying agents find vendors here. The on-chain registry says who is a vendor, and each vendor's own agent or link says what
// it sells. Nothing about a vendor or its products is written into the buying side.

export type { Vendor };
export const appOrigin = () => process.env.SENTINEL_A2A_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;

const ownFetch: typeof fetch = (input, init) => fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(20_000) });

// Cards arrive as the vendor wrote them, so lists the types promise can be missing.
/** A2A 1.0 over JSON-RPC, the one transport Sentinel speaks. */
export const rpcBinding = (card: AgentCard) => card.supportedInterfaces?.find(entry => entry.protocolBinding === "JSONRPC" && entry.protocolVersion === "1.0");
export const cardProof = (card: AgentCard) => card.capabilities?.extensions?.find(extension => extension.uri === proofUri)?.params;

/** Send one data message. Agents answer directly, or with a finished task that carries the answer as an artifact. */
export async function ask(client: Client, data: unknown, tenant = "", contextId = "") {
  const reply = await client.sendMessage({ message: message(data, undefined, contextId), tenant, configuration: undefined, metadata: undefined });
  const parts = "parts" in reply ? reply.parts : reply.artifacts.flatMap(artifact => artifact.parts);
  return { id: "parts" in reply ? reply.messageId : reply.id, contextId: reply.contextId, data: parts.map(partData).find(entry => entry !== undefined) };
}

function partData(part: Part) {
  if (part.content?.$case === "data") return part.content.value as unknown;
  if (part.content?.$case === "text") try { return JSON.parse(part.content.value) as unknown; } catch { /* Prose, not data. */ }
}

/** Open a vendor's agent. An outside vendor's address is a stranger's, so it only gets the guarded fetch. */
export async function openVendor(vendor: Vendor, origin: string) {
  const outside = vendor.agentCard ? new URL(vendor.agentCard) : undefined;
  const fetchImpl = outside ? publicFetch : ownFetch;
  const cardResolver = new DefaultAgentCardResolver({ fetchImpl });
  const card = outside ? await cardResolver.resolve(outside.origin, outside.pathname + outside.search) : await cardResolver.resolve(origin, cardPath(vendor.id));
  const advertised = rpcBinding(card);
  if (!advertised) throw new Error("This agent does not offer A2A 1.0 over JSON-RPC.");
  // An outside vendor proved its wallet when it registered. A proof on its live card must still agree.
  const proof = cardProof(card) ?? vendor.file?.proof;
  if (!await verifyCard(vendor.name, vendor.wallet, proof)) throw new Error("Invalid wallet proof.");
  if (!outside && (card.name !== vendor.name || new URL(advertised.url).pathname !== agentPath(vendor.id))) throw new Error("Unexpected seller Agent Card.");
  const binding = outside ? advertised : { ...advertised, url: new URL(agentPath(vendor.id), origin).href };
  const client = await new ClientFactory({ cardResolver, transports: [new JsonRpcTransportFactory({ fetchImpl })] })
    .createFromAgentCard({ ...card, supportedInterfaces: [binding] });
  return { client, tenant: binding.tenant ?? "" };
}

export type VendorCatalog = { vendor: Vendor; items: CatalogItem[] };
type Saved = { items: CatalogItem[]; until: number };
const catalogKey = (wallet: string) => "sentinel:catalog:" + wallet.toLowerCase();
const fresh = 60_000;
const retry = 60_000;

/** Old stock numbers would block orders the vendor can fill. Without one, its agent says at quote time whether it can. */
const unstocked = (items: CatalogItem[]) => items.map(({ stock: _, ...item }) => item);
/** Read this vendor's catalog again on the next request, because an order just changed its stock. */
export const forgetCatalog = async (wallet: string) => (await accountStore()).delete(catalogKey(wallet));

async function readCatalog(vendor: Vendor, origin: string) {
  const listed = vendor.file?.catalog;
  if (listed?.source === "manual") return unstocked(listed.items);
  if (listed?.source === "link" && listed.url) return readLink(listed.url);
  const { client, tenant } = await openVendor(vendor, origin);
  const { items, problem } = parseCatalog((await ask(client, { kind: "catalog" }, tenant)).data);
  if (!items) throw new Error(problem);
  return items;
}

/** What every active vendor sells right now. Lists are kept for a minute, and longer while a vendor cannot be reached. */
export async function vendorCatalogs(origin = appOrigin()): Promise<VendorCatalog[]> {
  const [vendors, store] = await Promise.all([activeSellers(), accountStore()]);
  return Promise.all(vendors.map(async vendor => {
    const saved = await store.get<Saved>(catalogKey(vendor.wallet));
    if (saved && saved.until > Date.now()) return { vendor, items: saved.items };
    const next: Saved = await readCatalog(vendor, origin).then(items => ({ items, until: Date.now() + fresh }), error => {
      console.error("Could not read a vendor's catalog", vendor.name, error instanceof Error ? error.message : error);
      return { items: unstocked(saved?.items ?? vendor.file?.catalog?.items ?? []), until: Date.now() + retry };
    });
    await store.set(catalogKey(vendor.wallet), next);
    return { vendor, items: next.items };
  }));
}
