import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { decodeErrorResult, encodeFunctionData, zeroHash } from "viem";
import { accounts, deploy, startChain } from "./chain.mjs";

const [, owner, agent, tier1, tier2, stranger, tier0] = accounts;
let chain, client, app;
before(async () => {
  chain = await startChain();
  client = chain.client;
  app = await deploy(chain);
});
after(() => chain?.stop());

const balance = address => client.readContract({ ...app.token, functionName: "balanceOf", args: [address] });
const pay = (id, to, amount, account = agent) =>
  client.writeContract({ account, ...app.mandate, functionName: "pay", args: [id, to, amount, zeroHash], gas: 300_000n })
    .then(hash => client.waitForTransactionReceipt({ hash }));

/** Sends the payment for real, skipping any preflight, then proves it failed for the expected reason and moved nothing. */
async function refuses(error, id, to, amount, { account = agent, reason } = {}) {
  const read = () => Promise.all([balance(app.mandate.address), balance(to), client.readContract({ ...app.mandate, functionName: "getMandate", args: [id] })]);
  const start = await read();
  const receipt = await pay(id, to, amount, account);
  assert.equal(receipt.status, "reverted", `${error}: the transaction must fail`);
  assert.equal(receipt.logs.length, 0, `${error}: no event may be emitted`);
  assert.deepEqual(await read(), start, `${error}: balances and the mandate must not change`);

  const { error: failure } = await client.request({ method: "eth_call", params: [{ from: account.address, to: app.mandate.address,
    data: encodeFunctionData({ ...app.mandate, functionName: "pay", args: [id, to, amount, zeroHash] }) }, "latest"] })
    .then(() => assert.fail("pay must revert"), cause => ({ error: cause }));
  const data = failure.walk(cause => typeof cause.data === "string").data;
  assert.equal(decodeErrorResult({ abi: app.mandate.abi, data }).errorName, error);

  // The preflight the app relies on must agree with what pay does.
  if (reason !== undefined) assert.deepEqual(await client.readContract({ ...app.mandate, functionName: "checkPayment", args: [id, to, amount] }), [false, reason]);
}

test("an eligible payment inside every limit goes through", async () => {
  const id = await app.mandateWith();
  const start = await balance(tier2.address);
  assert.equal((await pay(id, tier2.address, 800_000n)).status, "success");
  assert.equal(await balance(tier2.address) - start, 800_000n);
});

test("NotAgent: only the mandate's agent can pay, not a stranger or even the owner", async () => {
  const id = await app.mandateWith();
  await refuses("NotAgent", id, tier2.address, 1n, { account: stranger });
  await refuses("NotAgent", id, tier2.address, 1n, { account: owner });
});

test("NotAgent: a mandate that does not exist has no agent, and checkPayment reports NoSuchMandate", async () => {
  await refuses("NotAgent", 999_999n, tier2.address, 1n, { reason: 1 });
});

test("VendorNotEligible: unlisted, Tier 0, owner, agent and contract wallets", async () => {
  const id = await app.mandateWith();
  for (const to of [stranger, tier0, owner, agent, app.mandate]) await refuses("VendorNotEligible", id, to.address, 1n, { reason: 5 });
});

test("VendorNotEligible: a vendor demoted after the mandate was signed", async () => {
  const id = await app.mandateWith();
  await app.send(accounts[0], app.registry, "setTier", [tier1.address, 0]);
  await refuses("VendorNotEligible", id, tier1.address, 1n, { reason: 5 });
  await app.send(accounts[0], app.registry, "setTier", [tier1.address, 1]);
});

test("TierNotAllowed: a zero Tier 1 cap disables Tier 1", async () => {
  await refuses("TierNotAllowed", await app.mandateWith({ tier1Cap: 0n }), tier1.address, 1n, { reason: 6 });
});

test("ZeroAmount: an empty payment cannot use up the payment count", async () => {
  await refuses("ZeroAmount", await app.mandateWith(), tier2.address, 0n, { reason: 7 });
});

test("OverTierCap: one unit over either cap", async () => {
  const id = await app.mandateWith();
  await refuses("OverTierCap", id, tier1.address, 500_001n, { reason: 8 });
  await refuses("OverTierCap", id, tier2.address, 800_001n, { reason: 8 });
  await refuses("OverTierCap", id, tier2.address, 2n ** 256n - 1n, { reason: 8 });
});

test("PaymentLimitReached: the payment after the last allowed one", async () => {
  const id = await app.mandateWith({ count: 1 });
  assert.equal((await pay(id, tier2.address, 1n)).status, "success");
  await refuses("PaymentLimitReached", id, tier2.address, 1n, { reason: 9 });
});

test("OverBudget: payments under the cap cannot add up to more than the budget", async () => {
  const id = await app.mandateWith();
  assert.equal((await pay(id, tier2.address, 800_000n)).status, "success");
  await refuses("OverBudget", id, tier2.address, 200_001n, { reason: 10 });
  assert.equal((await pay(id, tier2.address, 200_000n)).status, "success");
});

test("MandatePausedError: paused by the owner, then usable again", async () => {
  const id = await app.mandateWith();
  await app.send(owner, app.mandate, "pause", [id]);
  await refuses("MandatePausedError", id, tier2.address, 1n, { reason: 2 });
  await app.send(owner, app.mandate, "resume", [id]);
  assert.equal((await pay(id, tier2.address, 1n)).status, "success");
});

test("MandateEndedError: revoking returns the escrow and stops payments", async () => {
  const id = await app.mandateWith();
  const start = await balance(owner.address);
  await app.send(owner, app.mandate, "revoke", [id]);
  assert.equal(await balance(owner.address) - start, 1_000_000n);
  await refuses("MandateEndedError", id, tier2.address, 1n, { reason: 3 });
});

// Moves the local clock, so it stays last.
test("MandateExpired: refused from the expiry second onwards", async () => {
  const id = await app.mandateWith({ hours: 1 });
  await client.increaseTime({ seconds: 3600 });
  await client.mine({ blocks: 1 });
  await refuses("MandateExpired", id, tier2.address, 1n, { reason: 4 });
});
