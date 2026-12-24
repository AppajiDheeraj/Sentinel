import assert from "node:assert/strict";
import test from "node:test";
import { asksAboutVendors, describeShortlist } from "../src/server/shortlist.ts";

const offer = (sellerId, amount, deliveryHours) => ({ id: sellerId, sellerId, product: "wireless-mouse", quantity: 10, amount, asset: "USDC",
  payee: "0x0000000000000000000000000000000000000001", deliveryHours, expiresAt: Date.now() + 60_000 });

test("vendor questions are recognized without catching ordinary purchase requests", () => {
  for (const text of ["What was the next best vendor?", "who else did you consider", "Which vendors were compared?", "why was the vendor refused"]) {
    assert.ok(asksAboutVendors(text), text);
  }
  for (const text of ["Buy 10 wireless mice", "status", "plan this purchase for Friday"]) assert.ok(!asksAboutVendors(text), text);
});

test("the ranking names the next best vendor, its price, and why others were skipped", () => {
  const answer = describeShortlist({ updatedAt: 0, candidates: [
    { sellerId: "vendor-1", tier: 1, offer: offer("vendor-1", "760000", 48), state: "refused", note: "Contract refused payment." },
    { sellerId: "vendor-2", tier: 1, offer: offer("vendor-2", "800000", 24), state: "chosen", note: "Next best offer after the refusal." },
    { sellerId: "vendor-4", tier: 1, offer: offer("vendor-4", "900000", 30), state: "backup", note: "Ranked backup." },
    { sellerId: "vendor-3", tier: 1, state: "walked-away", note: "Asked to be paid at a wallet that is not its registered wallet." },
  ] }, "*");
  assert.match(answer, /^Next best vendor: \*Vendor 4\* at 0\.9 USDC · 30h delivery/);
  assert.match(answer, /1\. \*Vendor 1\* · Tier 1 · 0\.76 USDC · 48h delivery · refused: Contract refused payment\./);
  assert.match(answer, /2\. \*Vendor 2\*.*· chosen/);
  assert.match(answer, /• Vendor 3: Asked to be paid at a wallet/);
  assert.equal(describeShortlist(null, "*"), "Sentinel has not compared vendors for this task yet.");
});
