import type { KnownBlock, SectionBlock } from "@slack/types";
import { usdc } from "@sentinel/engine/purchases";
import { sellers, type Exchange } from "@sentinel/engine/sellers";
import type { AgentNote } from "@sentinel/engine/slack";

export type Activity = {
  conversation?: Exchange[];
  notes?: AgentNote[];
};

export function slackActivity(activity: Activity, assetOrigin?: string) {
  const turns = activity.conversation ?? [];
  const notes = activity.notes ?? [];
  if (!turns.length && !notes.length) return;

  const blocks: KnownBlock[] = [];
  function line(name: string, headline: string, body: string): SectionBlock {
    const id = sellers.find(seller => seller.name === name)?.id ??
      (["Planner", "Scout", "Negotiator", "Guardian", "Verifier"].includes(name) ? name.toLowerCase() : undefined);
    return {
      type: "section",
      text: { type: "plain_text", text: `${headline}\n${body}`.slice(0, 2900) },
      ...(assetOrigin && id ? {
        accessory: { type: "image", image_url: new URL(`/agents/${id}.png`, assetOrigin).href, alt_text: `${name} mascot` },
      } : {}),
    };
  }

  if (turns.length) {
    blocks.push({ type: "header", text: { type: "plain_text", text: "Seller negotiation" } });
    for (const turn of turns) {
      const price = turn.amount ? ` · ${usdc(turn.amount)}` : "";
      blocks.push(line(turn.from, `${turn.from} → ${turn.to}${price}`, turn.reason));
    }
  }
  if (notes.length) {
    if (turns.length) blocks.push({ type: "divider" });
    blocks.push({ type: "header", text: { type: "plain_text", text: "Crew assessments" } });
    for (const note of notes) blocks.push(line(note.agent, `${note.agent} → Sentinel`, note.text));
  }

  const text = [
    ...(turns.length ? ["Seller negotiation", ...turns.map(turn =>
      `${turn.from} → ${turn.to}${turn.amount ? ` · ${usdc(turn.amount)}` : ""}: ${turn.reason}`)] : []),
    ...(notes.length ? ["Crew assessments", ...notes.map(note => `${note.agent}: ${note.text}`)] : []),
  ].join("\n").slice(0, 3900);
  return { blocks, text };
}
