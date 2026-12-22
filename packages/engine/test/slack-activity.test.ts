import assert from "node:assert/strict";
import test from "node:test";
import { slackActivity } from "../src/slack-activity.ts";

test("Slack thread activity has accessible speaker text and the matching mascot", () => {
  const offer = {
    id: "turn-1", from: "Circuit Depot", to: "Negotiator", reason: "We can deliver in 36 hours. <!channel>", amount: "86000000",
  };
  const activity = { conversation: [offer], notes: [
    { agent: "Planner" as const, text: "Source 10 wireless mice." },
    { agent: "Scout" as const, text: "Circuit Depot is approved." },
  ] };
  const reply = slackActivity(activity, "https://sentinel.example");
  assert.ok(reply);
  const sections = reply.blocks.filter(block => block.type === "section");
  assert.deepEqual(sections.map(section => section.accessory?.type === "image" && section.accessory.image_url), [
    "https://sentinel.example/agents/circuit-depot.png",
    "https://sentinel.example/agents/planner.png",
    "https://sentinel.example/agents/scout.png",
  ]);
  assert.equal(sections[0].text?.type, "plain_text");
  assert.match(reply.text, /Circuit Depot → Negotiator · 86 USDC/);
  assert.match(reply.text, /Scout: Circuit Depot is approved/);
  assert.equal(slackActivity(activity)?.blocks.some(block => block.type === "section" && block.accessory), false);
  assert.equal(slackActivity({}), undefined);
});
