import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// The app's imports leave out file extensions, which Next resolves and Node does not.
registerHooks({ resolve: (specifier, context, next) => {
  try { return next(specifier, context); } catch (error) {
    if (specifier.startsWith(".")) return next(`${specifier}.ts`, context);
    throw error;
  }
} });
const { checkVendor } = await import("../src/vendor-registration.ts");
const { sellers } = await import("@sentinel/engine/sellers");

const wallet = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const valid = {
  name: " Pixel Supply ", description: "Office electronics.", website: "", contactName: "Asha Rao", contactEmail: "asha@example.com",
  agentCard: "https://example.com/.well-known/agent-card.json", wallet: wallet.toLowerCase(),
  catalog: { source: "manual", items: [{ name: "USB-C hub", price: "0.195", stock: "18", deliveryHours: "30" }] }, deliversReceipts: true,
};
const refused = change => Object.keys(checkVendor({ ...valid, ...change }).errors ?? {});

test("a registration is stored in the units and formats the contracts use", () => {
  const { vendor } = checkVendor(valid);
  assert.equal(vendor.name, "Pixel Supply");
  assert.equal(vendor.website, undefined);
  assert.equal(vendor.wallet, wallet);
  assert.deepEqual(vendor.catalog, { source: "manual", items: [{ name: "USB-C hub", price: "195000", stock: 18, deliveryHours: 30 }] });
});

test("every required field is reported by name", () => {
  assert.deepEqual(Object.keys(checkVendor({}).errors).sort(),
    ["agentCard", "catalog", "contactEmail", "contactName", "deliversReceipts", "description", "name", "wallet"]);
  assert.deepEqual(Object.keys(checkVendor(null).errors), ["form"]);
});

test("names must fit the registry and the wallet proof", () => {
  assert.deepEqual(refused({ name: "é".repeat(41) }), ["name"]);
  assert.deepEqual(refused({ name: 'Pixel" receives payments at' }), ["name"]);
  assert.deepEqual(refused({ name: "vendor 1" }), ["name"]);
  assert.deepEqual(refused({ name: "Guardian" }), ["name"]);
});

test("the wallet rejects typos, the zero address and wallets already in use", () => {
  assert.deepEqual(refused({ wallet: wallet.replace("C8", "c8") }), ["wallet"]);
  assert.deepEqual(refused({ wallet: `0x${"0".repeat(40)}` }), ["wallet"]);
  assert.deepEqual(refused({ wallet: sellers[0].wallet }), ["wallet"]);
});

test("links must be https and the Agent Card must fit on-chain", () => {
  for (const url of ["http://example.com/card.json", "javascript:alert(1)", "https://user:pass@example.com", `https://example.com/${"a".repeat(200)}`]) {
    assert.deepEqual(refused({ agentCard: url }), ["agentCard"], url);
  }
  assert.deepEqual(refused({ website: "example.com" }), ["website"]);
});

test("products can come from the agent, a link or the form", () => {
  assert.deepEqual(refused({ catalog: { source: "agent" } }), []);
  assert.deepEqual(refused({ catalog: { source: "link", url: "https://example.com/catalog.json" } }), []);
  assert.deepEqual(refused({ catalog: { source: "link", url: "http://example.com" } }), ["catalog.url"]);
  assert.deepEqual(refused({ catalog: { source: "manual", items: [] } }), ["catalog.items"]);
  assert.deepEqual(refused({ catalog: { source: "manual", items: [{ name: "", price: "0", stock: "1.5", deliveryHours: "8761" }] } }),
    ["catalog.items.0.name", "catalog.items.0.price", "catalog.items.0.stock", "catalog.items.0.deliveryHours"]);
});

test("delivery receipts are required and a signature must look like one", () => {
  assert.deepEqual(refused({ deliversReceipts: false }), ["deliversReceipts"]);
  assert.deepEqual(refused({ signature: "signed" }), ["signature"]);
});
