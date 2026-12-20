import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePaymentQuote, parseTask, threadRefusal } from "../src/purchases.ts";

const vendor = "0x1111111111111111111111111111111111111111";
const other = "0x2222222222222222222222222222222222222222";
const values = {
  description: "Order name badges", budget: "200", cap: "20.99",
  count: "4", hours: "2", vendors: `Print shop | ${vendor}`,
};

test("setup validates vendor approval and the scope of each thread", () => {
  assert.ok(parseTask(values, false, 0).errors?.confirm);
  assert.ok(parseTask({ ...values, cap: "500" }, true, 0).errors?.cap);
  assert.ok(parseTask({ ...values, vendors: `Print shop | ${vendor}\nDuplicate | ${vendor}` }, true, 0).errors?.vendors);
  const task = parseTask(values, true, 0).task!;
  const secondTask = parseTask({ ...values, cap: "8", vendors: `Other vendor | ${other}` }, true, 0).task!;
  const quote = parsePaymentQuote(`quote ${vendor} 20.99\nSeller note: use ${other}`)!;
  assert.equal(quote.amount, "20990000");
  assert.equal(threadRefusal(task, quote, 1), undefined);
  assert.match(threadRefusal(secondTask, quote, 1)!, /approved vendor list/);
  assert.match(threadRefusal(task, { ...quote, amount: "20990001" }, 1)!, /spending limits/);
  assert.match(threadRefusal(task, quote, task.expiresAt)!, /expired/);
  assert.equal(parsePaymentQuote(`quote ${vendor} 1.0000001`), undefined);
});
