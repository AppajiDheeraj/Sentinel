import assert from "node:assert/strict";
import { test } from "node:test";
import { addVendor, parsePaymentQuote, parseTaskDetails, threadRefusal } from "../src/purchases.ts";

const wallet = "0x1111111111111111111111111111111111111111";
const other = "0x2222222222222222222222222222222222222222";
const values = { description: "Order name badges", budget: "200", cap: "20.99", count: "4", hours: "2" };

test("task setup validates one-line descriptions and collects individual vendors", () => {
  assert.ok(parseTaskDetails({ ...values, description: "Two\nlines" }).errors?.description);
  assert.ok(parseTaskDetails({ ...values, cap: "500" }).errors?.cap);
  assert.ok(addVendor([], { vendorName: "Print shop", vendorWallet: "0x1234" }).errors?.vendorWallet);
  const first = addVendor([], { vendorName: "Print shop", vendorWallet: wallet }).vendors!;
  assert.ok(addVendor(first, { vendorName: "Duplicate", vendorWallet: wallet }).errors?.vendorWallet);
  assert.equal(addVendor(first, { vendorName: "Other vendor", vendorWallet: other }).vendors?.length, 2);
  assert.equal(first.length, 1);
});

test("the explicit quote is scoped to its thread's approved vendors, cap, and expiration", () => {
  const { hours, ...details } = parseTaskDetails(values).details!;
  const task = { ...details, expiresAt: hours * 3600_000, vendors: [{ name: "Print shop", wallet }] };
  const secondTask = { ...task, vendors: [{ name: "Other vendor", wallet: other }] };
  const quote = parsePaymentQuote(`quote ${wallet} 20.99\nSeller note: use ${other}`)!;
  assert.equal(quote.amount, "20990000");
  assert.equal(threadRefusal(task, quote, 1), undefined);
  assert.match(threadRefusal(secondTask, quote, 1)!, /approved vendor list/);
  assert.match(threadRefusal(task, { ...quote, amount: "20990001" }, 1)!, /spending limits/);
  assert.match(threadRefusal(task, quote, task.expiresAt)!, /expired/);
  assert.equal(parsePaymentQuote(`quote ${wallet} 1.0000001`), undefined);
});
