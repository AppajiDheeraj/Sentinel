import type { AgentName } from "@sentinel/engine/slack";
import { sellers, type SellerId } from "@sentinel/engine/sellers";

export type AgentId = "sentinel" | Lowercase<AgentName>;

/** bloub shape and colour ids come from ./bloub/skins.ts. */
export type CrewMember = { id: AgentId; name: string; role: string; shape: string; color: string; blurb: string };

export const CREW: Record<AgentId, CrewMember> = {
  sentinel: { id: "sentinel", name: "Sentinel", role: "Router", shape: "nuage", color: "encre", blurb: "Routes requests and brings payment proposals to you." },
  planner: { id: "planner", name: "Planner", role: "Purchase planning", shape: "squircle", color: "bleu", blurb: "Breaks the task into purchasing steps within your limits." },
  scout: { id: "scout", name: "Scout", role: "Vendor review", shape: "goutte", color: "turquoise", blurb: "Reads the vendor list and flags missing evidence." },
  negotiator: { id: "negotiator", name: "Negotiator", role: "Quote review", shape: "capsule", color: "ambre", blurb: "Exchanges offers with sellers and compares their commercial terms." },
  guardian: { id: "guardian", name: "Guardian", role: "Risk review", shape: "hexagone", color: "violet", blurb: "Surfaces vendor, wallet, and spending risks before you decide." },
  verifier: { id: "verifier", name: "Verifier", role: "Outcome review", shape: "galet", color: "vert", blurb: "Summarizes the recorded payment outcome or refusal." },
};

export const agentId = (name: AgentName) => name.toLowerCase() as AgentId;

/** Demo seller agents get their own bloub, distinct from every crew shape/colour pair. */
export const SELLER_MASCOTS: Record<SellerId, { shape: string; color: string }> = {
  "vendor-1": { shape: "triangle", color: "rose" },
  "vendor-2": { shape: "cercle", color: "orange" },
  "vendor-3": { shape: "nuage", color: "brun" },
  "vendor-4": { shape: "triangle", color: "vert" },
};

export type MascotId = AgentId | SellerId;
export const mascot = (id: MascotId) => (id in CREW ? CREW[id as AgentId] : SELLER_MASCOTS[id as SellerId]);

/** Maps a recorded A2A participant name ("Negotiator", "Pixel Supply") to its mascot. */
export function participant(name: string): MascotId | undefined {
  const crew = name.toLowerCase();
  if (crew in CREW) return crew as AgentId;
  return sellers.find(seller => seller.name === name)?.id;
}
