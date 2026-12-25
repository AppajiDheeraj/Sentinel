import assert from "node:assert/strict";
import { test } from "node:test";
import { escalate, judge, probe } from "../src/guardian.ts";

const vendor = "0x1111111111111111111111111111111111111111";
const limits = { vendors: [{ name: "Vendor 1", wallet: vendor }], cap: "800000", budget: "1000000" };
const clear = { flagged: false, reason: "" };
const alarm = { flagged: true, reason: "" };

test("the probe flags unknown wallets and amounts over the limits", () => {
  assert.equal(probe(limits, { payee: vendor, amount: "800000" }).flagged, false);
  assert.match(probe(limits, { payee: "0x4444444444444444444444444444444444444444", amount: "1" }).reason, /not a registered vendor/);
  assert.match(probe(limits, { payee: vendor, amount: "800001" }).reason, /cap per payment/);
  assert.match(probe(limits, { payee: vendor, amount: "1000001" }).reason, /left to spend/);
});

test("the judge can add an alarm but can never clear one", () => {
  assert.equal(escalate(clear, clear), false);
  assert.equal(escalate(clear, alarm), true);
  assert.equal(escalate(alarm, clear), true, "a fooled judge must not clear the probe");
  assert.equal(escalate(clear, undefined), true, "an unavailable judge must not count as a pass");
});

test("a judge that cannot be reached returns nothing", async t => {
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  t.after(() => { if (key !== undefined) process.env.GOOGLE_GENERATIVE_AI_API_KEY = key; });
  assert.equal(await judge({ task: "", messages: [], quote: { payee: vendor, amount: "1" } }), undefined);
});
