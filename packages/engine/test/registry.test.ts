import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeFunctionResult, getAddress, toFunctionSelector, zeroAddress } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { agentAddress, chainClient, contractAddress } from "../src/config.ts";
import { activeSellers, proofFor, verifiedSeller, verifyCard } from "../src/registry.ts";
import { registryAbi as abi } from "../src/sentinel-abi.ts";
import { sellers } from "../src/sellers.ts";
import { dollars, usdcDecimal } from "../src/purchases.ts";

const [one, two] = sellers;

test("registry IDs resolve to signed names only for the matching wallet", async () => {
  assert.equal(await verifiedSeller(one.id, one.wallet), one);
  assert.equal(await verifiedSeller(one.name, one.wallet), one);
  assert.equal(await verifiedSeller(two.id, one.wallet), undefined);
  assert.equal(await verifiedSeller("unknown", one.wallet), undefined);
});

test("wallet proof binds the exact message, network, vendor and registry wallet", async () => {
  const proof = proofFor(one.name)!;
  assert.ok(await verifyCard(one.name, one.wallet, proof));
  assert.ok(!await verifyCard(two.name, one.wallet, proof));
  assert.ok(!await verifyCard(one.name, two.wallet, proof));
  assert.ok(!await verifyCard(one.name, one.wallet, { ...proof, message: proof.message.replace("84532", "1") }));
  assert.ok(!await verifyCard(one.name, one.wallet, { ...proof, signature: proofFor(two.name)!.signature }));
});

test("configuration rejects invalid settings and derives only the public identity", async () => {
  assert.throws(() => contractAddress("TOKEN", { SENTINEL_TOKEN_ADDRESS: zeroAddress }), /TOKEN_ADDRESS/);
  assert.throws(() => agentAddress({}), /PRIVATE_KEY/);
  const key = generatePrivateKey();
  assert.ok(agentAddress({ SENTINEL_AGENT_PRIVATE_KEY: key }) === privateKeyToAccount(key).address);
  await assert.rejects(chainClient({ SENTINEL_CHAIN_ID: "1" }), /84532/);
  await assert.rejects(chainClient({ SENTINEL_CHAIN_ID: "84532", SENTINEL_RPC_URL: "invalid" }), /RPC_URL/);
  await assert.rejects(chainClient({ SENTINEL_CHAIN_ID: "84532", SENTINEL_LIVE_PAYMENTS: "yes" }), /LIVE_PAYMENTS/);
});

test("MockUSDC has six decimals and excess precision is rejected", () => {
  assert.equal(dollars("0.000001"), 1n);
  assert.equal(dollars("76.123456"), 76123456n);
  assert.equal(usdcDecimal("76123456"), "76.123456");
  assert.equal(dollars("1.0000001"), undefined);
  assert.equal(dollars("1e3"), undefined);
});

test("registry RPC rejects wrong networks, hides inactive sellers and never falls back", async t => {
  const saved = process.env;
  process.env = { ...saved, SENTINEL_CHAIN_ID: "84532", SENTINEL_LIVE_PAYMENTS: "false",
    SENTINEL_RPC_URL: "http://127.0.0.1", SENTINEL_REGISTRY_ADDRESS: one.wallet };
  t.after(() => { process.env = saved; });
  let chain = "0x1";
  let failed = false;
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    const { id, method, params } = JSON.parse(String(init.body));
    if (failed) throw new Error("Offline");
    const result = method === "eth_chainId" ? chain :
      params[0].data === toFunctionSelector("activeVendors()")
        ? encodeFunctionResult({ abi, functionName: "activeVendors", result: [[one.wallet, two.wallet], [one.name, two.name], [1, 0]] })
        : encodeFunctionResult({ abi, functionName: "getVendor", result: {
          name: one.name, agentCard: "", tier: 1, positives: 2, negatives: 0, listed: true,
        } });
    return Response.json({ id, jsonrpc: "2.0", result });
  });
  await assert.rejects(activeSellers(true), /Base Sepolia/);
  chain = "0x14a34";
  const active = await activeSellers(true);
  assert.deepEqual(active.map(v => v.wallet), [getAddress(one.wallet)]);
  failed = true;
  await assert.rejects(activeSellers(true), /registry/);
});
