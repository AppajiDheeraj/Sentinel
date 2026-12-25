import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mock, test } from "node:test";

// The app's imports leave out file extensions, which Next resolves and Node does not.
registerHooks({ resolve: (specifier, context, next) => {
  try { return next(specifier, context); } catch (error) {
    if (specifier.startsWith(".")) return next(`${specifier}.ts`, context);
    throw error;
  }
} });
const { restockMs, returnStock, takeStock } = await import("../src/server/stock.ts");

function memory() {
  const values = new Map(), locks = new Set();
  const pause = () => new Promise(resolve => setImmediate(resolve));
  return {
    get: async key => { await pause(); return structuredClone(values.get(key) ?? null); },
    set: async (key, value) => { await pause(); values.set(key, structuredClone(value)); },
    acquireLock: async key => locks.has(key) ? null : (locks.add(key), { key }),
    releaseLock: async ({ key }) => { locks.delete(key); },
  };
}
// Vendor 2 starts with 16 keyboards.
const keyboards = quantity => ({ sellerId: "vendor-2", product: "mechanical-keyboard", quantity });

test("two buyers at once cannot both take the last units", async () => {
  const store = memory();
  const results = await Promise.all([takeStock(store, keyboards(10), "a"), takeStock(store, keyboards(10), "b")]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(await takeStock(store, keyboards(6), "c"), true);
  assert.equal(await takeStock(store, keyboards(1), "d"), false);
});

test("a repeated payment step takes its units once, and a failed payment puts them back", async () => {
  const store = memory();
  assert.equal(await takeStock(store, keyboards(16), "a"), true);
  assert.equal(await takeStock(store, keyboards(16), "a"), true);
  assert.equal(await takeStock(store, keyboards(1), "b"), false);
  await returnStock(store, keyboards(16), "a");
  assert.equal(await takeStock(store, keyboards(16), "b"), true);
});

test("sold units are restocked a day later, and unknown goods are never in stock", async () => {
  const store = memory();
  const now = Date.now();
  assert.equal(await takeStock(store, keyboards(16), "a"), true);
  mock.method(Date, "now", () => now + restockMs + 60_000);
  assert.equal(await takeStock(store, keyboards(16), "b"), true);
  mock.restoreAll();
  assert.equal(await takeStock(store, { ...keyboards(1), product: "pony" }, "c"), false);
  assert.equal(await takeStock(store, { ...keyboards(1), sellerId: "constructor" }, "d"), false);
});
