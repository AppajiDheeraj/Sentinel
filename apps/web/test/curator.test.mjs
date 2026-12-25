import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import cards from "../../../vendor-cards.json" with { type: "json" };

registerHooks({ resolve(specifier, context, next) {
  if (specifier === "next/headers") return next("next/headers.js", context);
  try { return next(specifier, context); } catch (error) {
    if (specifier.startsWith(".")) return next(specifier + ".ts", context);
    throw error;
  }
} });
const { curatorAccess, decide } = await import("../src/server/curator.ts");
const [proof, other] = cards;
const { name, wallet } = proof;
const agentCard = "https://example.org/card.json";
const curator = other.wallet;
process.env.SENTINEL_REGISTRY_ADDRESS = curator;
process.env.SENTINEL_LIVE_PAYMENTS = "true";

function setup(entry, changes = {}) {
  let row = { wallet, name, proof, agentCard, status: "pending", id: "application", ...changes };
  const db = {
    acquireLock: async () => ({}), releaseLock: async () => {},
    get: async () => structuredClone(row),
    set: async (_, value) => { row = value; },
  };
  const access = { curator, client: { readContract: async () => entry } };
  return { db, review: action => decide(access, { action, wallet, id: "application" }, async () => db) };
}

test("only the current on-chain curator has access and RPC failure denies access", async () => {
  const client = async () => ({ readContract: async ({ functionName }) => {
    assert.equal(functionName, "curator");
    return curator;
  } });
  assert.equal(await curatorAccess(wallet, client), null);
  assert.equal((await curatorAccess(curator, client)).curator, curator);
  await assert.rejects(curatorAccess(wallet, async () => { throw Error(); }), { status: 503 });
});

test("approval requires a verified proof and an exact registry listing", async () => {
  const entry = { listed: false, name, agentCard };
  const { db, review } = setup(entry);
  assert.equal((await review("prepare")).status, "pending");
  await assert.rejects(review("approve"), { status: 409 });
  assert.equal((await db.get()).status, "pending");
  entry.listed = true;
  await assert.rejects(review("reject"), { status: 409 });
  await assert.rejects(setup({ ...entry, agentCard: "other" }).review("approve"), { status: 409 });
  await assert.rejects(setup(entry, { proof: other }).review("approve"), { status: 422 });
  assert.equal((await review("approve")).status, "approved");
  assert.equal((await db.get()).reviewedBy, curator);
  await assert.rejects(review("approve"), { status: 409 });
  assert.equal((await setup(entry).review("prepare")).status, "approved");
});

test("rejection is final for the application and stale reviews cannot overwrite it", async () => {
  const { review, db } = setup({ listed: false });
  await assert.rejects(setup({ listed: false }, { id: "replacement" }).review("reject"), { status: 409 });
  await review("reject");
  assert.equal((await db.get()).status, "rejected");
  await assert.rejects(review("approve"), { status: 409 });
});
