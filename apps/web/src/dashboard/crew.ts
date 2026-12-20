import type { AgentName } from "@sentinel/engine/slack";

export type AgentId = "sentinel" | Lowercase<AgentName>;

/** bloub shape and colour ids come from ./bloub/skins.ts. */
export type CrewMember = { id: AgentId; name: string; role: string; shape: string; color: string; blurb: string };

export const CREW: Record<AgentId, CrewMember> = {
  sentinel: { id: "sentinel", name: "Sentinel", role: "Lead", shape: "nuage", color: "encre", blurb: "Your one point of contact. Consults the crew and only brings you what needs a decision." },
  planner: { id: "planner", name: "Planner", role: "Plan", shape: "squircle", color: "bleu", blurb: "Breaks the task into purchasing steps within your limits." },
  scout: { id: "scout", name: "Scout", role: "Vendors", shape: "goutte", color: "turquoise", blurb: "Reads the approved vendor list and flags missing evidence." },
  negotiator: { id: "negotiator", name: "Negotiator", role: "Quotes", shape: "capsule", color: "ambre", blurb: "Assesses a quote and suggests a response." },
  guardian: { id: "guardian", name: "Guardian", role: "Risk", shape: "hexagone", color: "violet", blurb: "Surfaces vendor, wallet, and spending risks before you decide." },
  verifier: { id: "verifier", name: "Verifier", role: "Outcome", shape: "galet", color: "vert", blurb: "Summarizes what the contract actually did." },
};

export const agentId = (name: AgentName) => name.toLowerCase() as AgentId;
