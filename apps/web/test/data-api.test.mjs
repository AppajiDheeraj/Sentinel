import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";
import { getAddress, keccak256, toHex } from "viem";
import { accounts, deploy, startChain } from "../../../contracts/test/chain.mjs";

// The app's imports leave out file extensions, which Next resolves and Node does not.
registerHooks({ resolve: (specifier, context, next) => {
  try { return next(specifier, context); } catch (error) {
    if (specifier.startsWith(".")) return next(`${specifier}.ts`, context);
    throw error;
  }
} });
const { paymentHeader, paymentReason, planData, serveReport } = await import("../src/server/data-api.ts");
const { planRequest } = await import("../src/server/negotiation.ts");
const { sellers } = await import("@sentinel/engine/sellers");

const [curator, , agent, , other] = accounts;
const wallet = getAddress(sellers[1].wallet);
const originals = { ...process.env };
let chain, app;
before(async () => {
  chain = await startChain();
  app = await deploy(chain);
  await app.send(curator, app.registry, "addVendorWithTier", [wallet, "Vendor 2", "", 2]);
  Object.assign(process.env, { SENTINEL_CHAIN_ID: "84532", SENTINEL_LIVE_PAYMENTS: "true", SENTINEL_RPC_URL: chain.url, SENTINEL_MANDATE_ADDRESS: app.mandate.address });
});
after(() => { process.env = originals; chain?.stop(); });

const used = new Set();
const claim = async proof => !used.has(proof) && !!used.add(proof);
const ask = (product, proof) => serveReport(new Request(`http://localhost/api/data/prices?product=${product}`,
  proof && { headers: { [paymentHeader]: typeof proof === "string" ? proof : Buffer.from(JSON.stringify(proof)).toString("base64url") } }), claim);
async function pay(description, amount, to = wallet) {
  const reason = paymentReason("task", "run", description, to, amount);
  const receipt = await app.send(agent, app.mandate, "pay", [await app.mandateWith(), to, BigInt(amount), keccak256(toHex(reason))]);
  return { hash: receipt.transactionHash, reason };
}

test("a data order is told apart from a goods order", () => {
  assert.equal(planData("Buy price data for wireless mice"), "wireless-mouse");
  assert.equal(planRequest("Buy price data for wireless mice", Date.now()), undefined);
  assert.equal(planData("Buy 10 wireless mice"), undefined);
});

test("the API answers 402 with its price until a mandate payment proves the purchase", async () => {
  const unpaid = await ask("wireless-mouse");
  assert.equal(unpaid.status, 402);
  const { payTo, amount } = await unpaid.json();
  assert.equal(getAddress(payTo), wallet);
  const paid = await ask("wireless-mouse", await pay("Buy price data for wireless mice", amount));
  assert.equal(paid.status, 200);
  assert.equal((await paid.json()).sellers.length, 4);
  assert.equal((await ask("nonsense")).status, 400);
});

test("underpaying, paying someone else, buying another report or copying the hash unlocks nothing", async () => {
  const good = await pay("Buy price data for wireless mice", "50000");
  assert.equal((await ask("usb-c-hub", good)).status, 402);
  assert.equal((await ask("wireless-mouse", { ...good, reason: good.reason.replace("run", "guess") })).status, 402);
  assert.equal((await ask("wireless-mouse", await pay("Buy price data for wireless mice", "49999"))).status, 402);
  assert.equal((await ask("wireless-mouse", await pay("Buy price data for wireless mice", "50000", other.address))).status, 402);
  assert.equal((await ask("wireless-mouse", "garbage")).status, 402);
});

test("one payment buys one report", async () => {
  const proof = await pay("Buy price data for wireless mice", "50000");
  assert.equal((await ask("usb-c-hub", proof)).status, 402);
  const answers = await Promise.all([ask("wireless-mouse", proof), ask("wireless-mouse", { ...proof, hash: "0x" + proof.hash.slice(2).toUpperCase() })]);
  assert.deepEqual(answers.map(answer => answer.status).sort(), [200, 402], "a wrong product must not use the proof up, and only one request may win");
  assert.match((await (await ask("wireless-mouse", proof)).json()).error, /already used/);
});
