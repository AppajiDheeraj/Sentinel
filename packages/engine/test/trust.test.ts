import assert from "node:assert/strict";
import { test } from "node:test";
import { sellers } from "../src/sellers.ts";
import { tierRefusal } from "../src/trust.ts";

const one = { name: "Vendor 1", tier: 2 } as const;
const two = { name: "Vendor 2", tier: 1 } as const;
const task = { description: "Buy 10 wireless mice", budget: "150000000", cap: "100000000", count: 2, expiresAt: 1,
  vendors: sellers, tier2Budget: "100000000", tier1Budget: "50000000" };

test("Tier 0 never receives an order and Tier 2 only excludes Tier 1", () => {
  assert.match(tierRefusal(task, undefined, "1")!, /not eligible/);
  assert.match(tierRefusal(task, { name: "Vendor 3", tier: 0 }, "1")!, /malicious/);
  assert.match(tierRefusal({ ...task, trustedOnly: true }, two, "1")!, /only buys from Tier 2/);
  assert.equal(tierRefusal({ ...task, trustedOnly: true }, one, "1"), undefined);
});

test("each tier has its own budget, reduced by earlier approved orders", () => {
  assert.equal(tierRefusal(task, one, "100000000"), undefined);
  assert.match(tierRefusal(task, two, "50000001")!, /Tier 1 budget/);
  assert.match(tierRefusal(task, one, "40000001", { 2: 60000000n })!, /Tier 2 budget/);
  assert.equal(tierRefusal(task, two, "50000000", { 2: 100000000n }), undefined);
});

test("new mandates apply the current tier cap to each payment independently", () => {
  const current = { ...task, tierCaps: true };
  assert.equal(tierRefusal(current, one, "100000000", { 2: 60000000n }), undefined);
  assert.match(tierRefusal(current, { ...one, tier: 1 }, "50000001")!, /Tier 1 cap/);
  assert.match(tierRefusal({ ...current, trustedOnly: true }, two, "1")!, /Tier 2/);
});
