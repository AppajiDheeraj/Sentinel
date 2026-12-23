import assert from "node:assert/strict";
import { test } from "node:test";
import { sellers, taskVendors } from "../src/sellers.ts";
import { tierRefusal, type Tiers } from "../src/trust.ts";

const [one, two] = sellers;
const tiers: Tiers = { "vendor-1": 2, "vendor-2": 1, "vendor-3": 0, "vendor-4": 1 };
const task = { description: "Buy 10 wireless mice", budget: "150000000", cap: "100000000", count: 2, expiresAt: 1,
  vendors: taskVendors(), tier2Budget: "100000000", tier1Budget: "50000000" };

test("Tier 0 never receives an order and Tier 2 only excludes Tier 1", () => {
  assert.match(tierRefusal(task, sellers[2].wallet, "1", tiers)!, /malicious/);
  assert.match(tierRefusal({ ...task, trustedOnly: true }, two.wallet, "1", tiers)!, /only buys from Tier 2/);
  assert.equal(tierRefusal({ ...task, trustedOnly: true }, one.wallet, "1", tiers), undefined);
});

test("each tier has its own budget, reduced by earlier approved orders", () => {
  assert.equal(tierRefusal(task, one.wallet, "100000000", tiers), undefined);
  assert.match(tierRefusal(task, two.wallet, "50000001", tiers)!, /Tier 1 budget/);
  assert.match(tierRefusal(task, one.wallet, "40000001", tiers, { 2: 60000000n })!, /Tier 2 budget/);
  assert.equal(tierRefusal(task, two.wallet, "50000000", tiers, { 2: 100000000n }), undefined);
});

test("new mandates apply the current tier cap to each payment independently", () => {
  const current = { ...task, tierCaps: true };
  assert.equal(tierRefusal(current, one.wallet, "100000000", tiers, { 2: 60000000n }), undefined);
  assert.match(tierRefusal(current, one.wallet, "50000001", { ...tiers, "vendor-1": 1 })!, /Tier 1 cap/);
  assert.match(tierRefusal({ ...current, trustedOnly: true }, two.wallet, "1", tiers)!, /Tier 2/);
});
