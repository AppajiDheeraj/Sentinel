import assert from "node:assert/strict";
import test from "node:test";
import { readRefund } from "../src/refund.ts";

test("refund uses one block for the current balance and expiry boundary", async () => {
  const address = "0x1111111111111111111111111111111111111111";
  const owner = "0x2222222222222222222222222222222222222222";
  for (const [status, time, spent, label, method] of [
    [1, 99n, 86000000n, "Active", "revoke"],
    [2, 99n, 86000000n, "Paused", "revoke"],
    [1, 99n, 0n, "Active", "revoke"],
    [1, 100n, 86000000n, "Expired", "closeExpired"],
    [2, 101n, 86000000n, "Expired", "closeExpired"],
    [1, 99n, 100000000n, "Active", null],
    [3, 99n, 86000000n, "Revoked", null],
    [4, 101n, 86000000n, "Closed", null],
    [0, 99n, 0n, "Not found", null],
  ]) {
    const client = {
      getBlock: async () => ({ number: 42n, timestamp: time }),
      async readContract(request) {
        assert.equal(request.address, address);
        assert.equal(request.blockNumber, 42n);
        assert.equal(request.functionName, "getMandate");
        assert.deepEqual(request.args, [7n]);
        return { status, owner, budget: 100000000n, spent, expiresAt: 100n };
      },
    };
    assert.deepEqual(await readRefund(client, address, 7n), {
      address, owner, status: label, method, amount: method ? String(100000000n - spent) : "0", paid: spent > 0n,
    });
  }
});
