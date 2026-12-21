import type { AgentName } from "@sentinel/engine/slack";

export type AgentId = "sentinel" | Lowercase<AgentName>;

/** bloub shape and colour ids come from ./bloub/skins.ts. */
export type CrewMember = { id: AgentId; name: string; role: string; shape: string; color: string; blurb: string };

export const CREW: Record<AgentId, CrewMember> = {
  sentinel: { id: "sentinel", name: "Sentinel", role: "Router", shape: "nuage", color: "encre", blurb: "Routes requests and brings payment proposals to you." },
  planner: { id: "planner", name: "Planner", role: "Purchase planning", shape: "squircle", color: "bleu", blurb: "Breaks the task into purchasing steps within your limits." },
  scout: { id: "scout", name: "Scout", role: "Vendor review", shape: "goutte", color: "turquoise", blurb: "Reads the approved vendor list and flags missing evidence." },
  negotiator: { id: "negotiator", name: "Negotiator", role: "Quote review", shape: "capsule", color: "ambre", blurb: "Assesses a quote and suggests a response." },
  guardian: { id: "guardian", name: "Guardian", role: "Risk review", shape: "hexagone", color: "violet", blurb: "Surfaces vendor, wallet, and spending risks before you decide." },
  verifier: { id: "verifier", name: "Verifier", role: "Outcome review", shape: "galet", color: "vert", blurb: "Summarizes the recorded simulation or refusal." },
};

export const agentId = (name: AgentName) => name.toLowerCase() as AgentId;
