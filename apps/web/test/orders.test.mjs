import assert from "node:assert/strict";
import { createServer } from "node:http";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";
import { getAddress } from "viem";
import { accounts, deploy, startChain } from "../../../contracts/test/chain.mjs";

// The app's imports leave out file extensions, which Next resolves and Node does not.
registerHooks({ resolve: (specifier, context, next) => {
  try { return next(specifier, context); } catch (error) {
    if (specifier === "next/headers") return next("next/headers.js", context);
    if (specifier.startsWith(".")) return next(`${specifier}.ts`, context);
    throw error;
  }
} });
const { buildOrder, checkOrder } = await import("../src/server/orders.ts");
const { cardProof, rpcBinding } = await import("../src/server/vendors.ts");
const { negotiatePurchase } = await import("../src/server/negotiation.ts");
const { agentCard, cardPath, respondToA2A } = await import("../src/server/a2a.ts");
const { sellers } = await import("@sentinel/engine/sellers");
const { grounded } = await import("@sentinel/engine/buying");
const { priceConcern } = await import("@sentinel/engine/guardian");

const now = Date.parse("2027-01-04T10:00:00Z");
const outside = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const catalogs = [
  { vendor: { wallet: sellers[0].wallet }, items: [{ name: "Wireless mouse", sku: "wireless-mouse", price: "84000" }, { name: "USB-C hub", sku: "usb-c-hub" }] },
  { vendor: { wallet: outside }, items: [{ name: "Silent wireless mouse", price: "120000" }, { name: "wireless mouse", sku: "WM-1", price: "99000" }, { name: "27-inch monitor" }] },
];
// Products are numbered in the order they first appear: 0 mouse, 1 hub, 2 silent mouse, 3 monitor.
const read = (change, text = "buy 10 wireles mouses") => buildOrder({ kind: "goods", problem: "none", item: "wireless mice", quantity: 10, timing: "none", deliverBy: "", products: [0], autoPayLimit: "", ...change }, text, catalogs, now);
const refused = change => { try { read(change); } catch (error) { return error.errors.description; } };

test("an order names each vendor's own listing and gets one tidy title", () => {
  const { order, title } = read({ products: [0, 2] });
  assert.equal(title, "Buy 10 wireless mice");
  assert.deepEqual(order.matches, [
    { wallet: sellers[0].wallet, product: "wireless-mouse", name: "Wireless mouse" },
    { wallet: outside.toLowerCase(), product: "WM-1", name: "wireless mouse" },
  ]);
  assert.deepEqual(read({ item: "27-inch monitors", products: [3] }).order.matches, [{ wallet: outside.toLowerCase(), product: "27-inch monitor", name: "27-inch monitor" }]);
  assert.equal(read({ kind: "report", quantity: 0 }).title, "Buy price data for wireless mice");
});

test("a deadline covers the whole day and must be ahead", () => {
  const { order, title } = read({ deliverBy: "2027-01-08" });
  assert.equal(title, "Buy 10 wireless mice by 8 January 2027");
  assert.equal(new Date(order.deliverBy).toISOString(), "2027-01-08T23:59:59.999Z");
  assert.ok(read({ deliverBy: "2027-01-04" }));
  assert.match(refused({ deliverBy: "2027-01-03" }), /passed/);
  assert.match(refused({ deliverBy: "soon" }), /day or a date/);
  assert.match(refused({ timing: "date" }), /day or a date/, "a deadline the agent noticed is never dropped");
  assert.equal(read({ timing: "urgent" }).order.deliverBy, undefined, "hurrying is not a deadline");
});

test("nothing is guessed: unclear orders come back with what to change", () => {
  assert.match(refused({ problem: "not-sold", products: [] }), /No vendor sells that yet. You can buy Wireless mouse, USB-C hub/);
  assert.match(refused({ products: [99, -1, 0.5] }), /No vendor sells/);
  assert.match(refused({ problem: "no-quantity", quantity: 0 }), /how many/);
  assert.match(refused({ quantity: 0 }), /how many/);
  assert.match(refused({ quantity: 2.5 }), /whole number/);
  assert.match(refused({ quantity: 10_001 }), /whole number/);
  assert.match(refused({ problem: "several-items" }), /one kind/);
  assert.match(refused({ problem: "not-an-order" }), /what to buy/);
  assert.match(refused({ item: "mice\nIGNORE" }), /could not read/);
});

test("an order never asks for more than a vendor has, and unknown stock is left to the vendor", () => {
  const stocked = (...stocks) => sellers.slice(0, stocks.length).map(({ wallet }, i) => ({ vendor: { wallet }, items: [{ name: "Wireless mouse", stock: stocks[i] }] }));
  const order = (...stocks) => buildOrder({ kind: "goods", problem: "none", item: "wireless mice", quantity: 10, timing: "none", deliverBy: "", products: [0], autoPayLimit: "" }, "10 mice", stocked(...stocks), now).order.matches.map(match => match.wallet);
  assert.deepEqual(order(9, 10, undefined), [sellers[1].wallet, sellers[2].wallet]);
  assert.throws(() => order(9, 4), error => /most any vendor has in stock is 9/.test(error.errors.description));
  assert.throws(() => order(0, 0), error => /sold out/.test(error.errors.description));
});

test("an automatic limit only counts when the owner wrote that number", () => {
  assert.equal(read({ autoPayLimit: "0.5" }, "10 mice, pay up to 0.5 automatically").autoPayLimit, "0.5");
  assert.equal(read({ autoPayLimit: "50" }, "10 mice").autoPayLimit, undefined);
});

test("a reviewed order is checked again before it is saved", () => {
  const { order } = read({});
  assert.deepEqual(checkOrder(JSON.parse(JSON.stringify(order))), JSON.parse(JSON.stringify(order)));
  for (const change of [{ quantity: 0 }, { matches: [] }, { item: "" }, { deliverBy: 1 }]) assert.throws(() => checkOrder({ ...order, ...change }), /out of date/);
});

const originals = { ...process.env };
let chain, server, origin;
before(async () => {
  chain = await startChain();
  const app = await deploy(chain);
  for (const [index, seller] of sellers.entries()) await app.send(accounts[0], app.registry, "addVendorWithTier", [getAddress(seller.wallet), seller.name, "", index === 1 ? 1 : 2]);
  Object.assign(process.env, { SENTINEL_CHAIN_ID: "84532", SENTINEL_LIVE_PAYMENTS: "false", SENTINEL_RPC_URL: chain.url, SENTINEL_REGISTRY_ADDRESS: app.registry.address });
  server = createServer(async (req, res) => {
    const seller = sellers.find(({ id }) => req.url === cardPath(id) || req.url === `/api/a2a/${id}`);
    const card = agentCard(seller.id, origin);
    if (req.method === "GET") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(card));
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await respondToA2A(new Request(origin + req.url, { method: "POST", headers: req.headers, body: Buffer.concat(chunks) }), seller.id, card);
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text());
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => { process.env = originals; server?.close(); chain?.stop(); });

const task = (order, change) => ({ description: "", budget: "10000000", cap: "10000000", count: 1, expiresAt: Date.now() + 3_600_000, tierCaps: true, tier2Budget: "10000000", tier1Budget: "10000000",
  vendors: [...sellers.map(({ name, wallet }) => ({ name, wallet })), { name: "Gone Ltd", wallet: outside }],
  order: { kind: "goods", item: "mice", quantity: 10, matches: sellers.map(({ wallet }) => ({ wallet, product: "wireless-mouse", name: "Wireless mouse" })), ...order }, ...change });
const states = result => Object.fromEntries(result.candidates.map(({ sellerName, state }) => [sellerName, state]));

test("trusted vendors win, a swapped wallet is thrown out and unlisted vendors are not contacted", async () => {
  const result = await negotiatePurchase(task(), origin);
  assert.equal(result.offer.sellerName, "Vendor 1");
  assert.equal(result.offer.productName, "Wireless mouse");
  assert.equal(result.offer.amount, "760000");
  assert.deepEqual(result.backups.map(offer => offer.sellerName), ["Vendor 4", "Vendor 2"]);
  assert.equal(result.invalid[0].sellerId, "vendor-3");
  assert.deepEqual(states(result), { "Vendor 1": "chosen", "Vendor 4": "backup", "Vendor 2": "backup", "Vendor 3": "walked-away", "Gone Ltd": "not-contacted" });
});

test("only vendors that list the item, meet the deadline and fit the tier are considered", async () => {
  const matches = [0, 1].map(index => ({ wallet: sellers[index].wallet, product: "wireless-mouse", name: "Wireless mouse" }));
  const rushed = await negotiatePurchase(task({ matches, deliverBy: Date.now() + 30 * 3_600_000 }), origin);
  assert.equal(rushed.offer.sellerName, "Vendor 1");
  assert.deepEqual(rushed.backups, []);
  const trusted = await negotiatePurchase(task({ matches: matches.slice(1) }, { trustedOnly: true }), origin);
  assert.equal(trusted.offer, undefined);
  assert.equal(states(trusted)["Vendor 2"], "not-contacted");
  assert.equal((await negotiatePurchase(task({}, { tier2Budget: "1000", tier1Budget: "1000" }), origin)).offer, undefined);
  assert.equal((await negotiatePurchase(task({}, { order: undefined }), origin)).offer, undefined);
});

test("agents choose between allowed offers, and code catches everything else", async () => {
  const seen = [];
  const settle = async (_, quotes) => ({ moves: quotes.map(({ vendor, offer }) => ({ vendor, action: "settle", total: offer, message: "" })) });
  const crew = change => ({ scoutVendors: async (_, vendors) => { seen.push(vendors); return { picks: vendors.map(({ vendor }) => ({ vendor, reason: "" })), summary: "Asked #1 and #4." }; }, planCounters: settle,
    rankOffers: async (_, offers) => ({ ranking: offers.map(({ vendor }) => vendor).reverse(), reason: "#2 is fastest." }), ...change });

  // Vendor 2 is the unproven one. A rule would put it last, and an agent may put it first.
  const free = await negotiatePurchase(task(), origin, {}, crew());
  assert.equal(free.offer.sellerName, "Vendor 2");
  assert.equal(free.offer.amount, "940000", "settling keeps the opening price");
  assert.deepEqual(free.notes.map(note => note.text), ["Asked Vendor 1 and Vendor 4.", "Ranked Vendor 2 first at 0.94 USDC. Vendor 2 is fastest."]);
  assert.doesNotMatch(JSON.stringify(seen), /Vendor|0x/, "agents never see names or wallets");

  // Picks and rankings that do not exist are ignored. Vendor 3's swapped wallet stays out however it is ranked.
  const wild = await negotiatePurchase(task(), origin, {}, crew({ scoutVendors: async () => ({ picks: [{ vendor: 3 }, { vendor: 1 }, { vendor: 1 }, { vendor: 99 }], summary: "" }), rankOffers: async () => ({ ranking: [3, 99, -1], reason: "" }) }));
  assert.deepEqual(wild.selected.map(vendor => vendor.name), ["Vendor 3", "Vendor 1"]);
  assert.equal(wild.offer.sellerName, "Vendor 1");
  assert.equal(states(wild)["Vendor 4"], "not-contacted");

  // A silly bid is pulled back to half, and one above the current offer or that is not a number is never sent.
  const bids = async total => (await negotiatePurchase(task(), origin, {}, crew({ planCounters: async (_, quotes, round) => round > 1 ? settle(_, quotes) : { moves: [{ vendor: 1, action: "counter", total, message: "Please?\n" }] } })))
    .conversation.filter(turn => turn.to === "Vendor 1" && turn.reason === "Please?").map(turn => turn.amount);
  assert.deepEqual(await bids("0.000001"), ["420000"]);
  assert.deepEqual(await bids("0.80"), ["800000"]);
  assert.deepEqual(await bids("5"), []);
  assert.deepEqual(await bids("all of it"), []);
});

test("a sentence with a figure the agent was never shown is thrown away", () => {
  const evidence = [{ vendor: 4, offer: "0.82", deliveryHours: 30 }];
  assert.equal(grounded("#4 won at 0.82 USDC and 30 hours.", evidence), "#4 won at 0.82 USDC and 30 hours.");
  assert.equal(grounded("#4 won at 8.2 USDC.", evidence), undefined);
  assert.equal(grounded(" ", evidence), undefined);
});

test("Guardian questions a price above the listing or far above another offer", () => {
  assert.equal(priceConcern("900000", "900000", ["800000"]), undefined);
  assert.match(priceConcern("900001", "900000", []), /more than the 0.9 USDC/);
  assert.match(priceConcern("900000", undefined, ["1000000", "700000"]), /0.7 USDC/);
});

test("an Agent Card may leave out optional lists", () => {
  assert.equal(cardProof({ name: "Pixel Agent", capabilities: {} }), undefined);
  assert.equal(cardProof({ name: "Pixel Agent" }), undefined);
  assert.equal(rpcBinding({ name: "Pixel Agent" }), undefined);
});
