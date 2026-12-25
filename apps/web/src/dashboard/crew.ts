import type { AgentName } from "@sentinel/engine/slack";
import { hostedSeller, sellers } from "@sentinel/engine/sellers";

export type AgentId = "sentinel" | Lowercase<AgentName>;

/** bloub shape and colour ids come from ./bloub/skins.ts. */
export type CrewMember = { id: AgentId; name: string; role: string; shape: string; color: string; blurb: string };

export const CREW: Record<AgentId, CrewMember> = {
  sentinel: { id: "sentinel", name: "Sentinel", role: "Router", shape: "nuage", color: "encre", blurb: "Routes requests and brings payment proposals to you." },
  planner: { id: "planner", name: "Planner", role: "Purchase planning", shape: "squircle", color: "bleu", blurb: "Reads your request and works out what to buy, how many and by when." },
  scout: { id: "scout", name: "Scout", role: "Vendor review", shape: "goutte", color: "turquoise", blurb: "Chooses which vendors to ask, from their reviews, stock and prices." },
  negotiator: { id: "negotiator", name: "Negotiator", role: "Quote review", shape: "capsule", color: "ambre", blurb: "Haggles with vendors and picks the best offer." },
  guardian: { id: "guardian", name: "Guardian", role: "Risk review", shape: "hexagone", color: "violet", blurb: "Checks the wallet, limits and price, and reads vendor messages for scams." },
  verifier: { id: "verifier", name: "Verifier", role: "Outcome review", shape: "galet", color: "vert", blurb: "Reads the transaction and checks it against what was agreed." },
};

export const agentId = (name: AgentName) => name.toLowerCase() as AgentId;

/** Demo seller agents get their own bloub, distinct from every crew shape/colour pair. */
const SELLER_MASCOTS: Record<string, { shape: string; color: string }> = {
  "vendor-1": { shape: "triangle", color: "rose" },
  "vendor-2": { shape: "cercle", color: "orange" },
  "vendor-3": { shape: "nuage", color: "brun" },
  "vendor-4": { shape: "triangle", color: "vert" },
};

// Everyone else gets one derived from their name, from pairs the crew and the demo sellers do not use.
const shapes = ["squircle", "hexagone", "galet", "goutte", "capsule"];
const colors = ["rouge", "orange", "brun", "rose", "gris"];
function derived(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return { shape: shapes[hash % shapes.length], color: colors[Math.floor(hash / shapes.length) % colors.length] };
}

/** A crew ID, a demo seller's ID, or an outside vendor's name. */
export type MascotId = AgentId | (string & {});
export const mascot = (id: MascotId): { shape: string; color: string } =>
  Object.hasOwn(CREW, id) ? CREW[id as AgentId] : Object.hasOwn(SELLER_MASCOTS, id) ? SELLER_MASCOTS[id] : derived(id);
export const vendorMascot = (id: string, name: string): MascotId => hostedSeller(id) ? id : name;

/** Maps a recorded A2A participant name ("Negotiator", "Pixel Supply") to its mascot. */
export function participant(name: string): MascotId {
  const crew = name.toLowerCase();
  if (Object.hasOwn(CREW, crew)) return crew as AgentId;
  return sellers.find(seller => seller.name === name)?.id ?? name;
}
