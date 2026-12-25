import { proofUri, verifyCard } from "@sentinel/engine/registry";
import assert from "node:assert/strict";
import test from "node:test";
import { ClientFactory } from "@a2a-js/sdk/client";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { sellers } from "@sentinel/engine/sellers";

// The app's imports leave out file extensions, which Next resolves and Node does not.
registerHooks({ resolve: (specifier, context, next) => {
  try { return next(specifier, context); } catch (error) {
    if (specifier.startsWith(".")) return next(`${specifier}.ts`, context);
    throw error;
  }
} });
const { agentCard, agentIds, cardPath, iconPath, message, messageData, respondToA2A } = await import("../src/server/a2a.ts");

test("all ten Agent Cards advertise a callable A2A 1.0 JSON-RPC interface", async () => {
  assert.equal(new Set(agentIds).size, 10);
  const factory = new ClientFactory();
  for (const id of agentIds) {
    const card = agentCard(id, "http://localhost");
    assert.equal(card.supportedInterfaces[0].url, `http://localhost/api/a2a/${id}`);
    assert.equal(card.supportedInterfaces[0].protocolVersion, "1.0");
    assert.ok(card.skills.length > 0);
    assert.equal(card.iconUrl, `http://localhost${iconPath(id)}`);
    assert.ok(existsSync(new URL(`../public${iconPath(id)}`, import.meta.url)), `missing icon for ${id}`);
    assert.ok(await factory.createFromAgentCard(card));
  }
});

test("the four seller Agent Cards publish distinct mascot icons", () => {
  const origin = "https://sentinel.example";
  const icons = sellers.map(seller => {
    const { iconUrl } = agentCard(seller.id, origin);
    assert.ok(iconUrl, `${seller.name} needs a published mascot icon`);
    return new URL(iconUrl);
  });
  for (const icon of icons) assert.equal(icon.origin, origin);
  assert.equal(new Set(icons.map(icon => icon.href)).size, sellers.length);
});

test("the official client and seller SDK exchange structured demo quotes over HTTP", async t => {
  const { createServer } = await import("node:http");
  let origin;
  const server = createServer(async (req, res) => {
    const seller = sellers.find(seller => req.url === cardPath(seller.id) || req.url === `/api/a2a/${seller.id}`);
    if (!seller) { res.writeHead(404).end(); return; }
    const card = agentCard(seller.id, origin);
    if (req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(card));
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await respondToA2A(new Request(origin + req.url, {
      method: "POST", headers: req.headers, body: Buffer.concat(chunks),
    }), seller.id, card);
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text());
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  origin = `http://127.0.0.1:${server.address().port}`;

  for (const [index, seller] of sellers.entries()) {
    const proof = agentCard(seller.id, origin).capabilities.extensions.find(e => e.uri === proofUri).params;
    assert.ok(await verifyCard(seller.name, seller.wallet, proof));
    const client = await new ClientFactory().createFromUrl(origin, cardPath(seller.id));
    let contextId = "";
    const send = async data => {
      const response = await client.sendMessage({ message: message(data, undefined, contextId) });
      assert.ok("parts" in response);
      contextId = response.contextId;
      assert.ok(contextId);
      return messageData(response);
    };
    const request = { product: "wireless-mouse", quantity: 10 };
    const opening = await send({ kind: "quote", ...request });
    assert.equal(opening.kind, "offer");
    assert.equal(opening.offer.amount, ["840000", "940000", "600000", "900000"][index]);
    const counter = await send({ kind: "counter", ...request, offer: opening.offer,
      amount: (BigInt(opening.offer.amount) * 85n / 100n).toString() });
    assert.equal(counter.offer.amount, ["760000", "860000", "600000", "820000"][index]);
    assert.equal(counter.offer.quantity, 10);
    assert.equal(counter.offer.asset, "USDC");
    assert.equal(counter.offer.payee, index === 2 ? "0x4444444444444444444444444444444444444444" : seller.wallet);
    if (index === 2) {
      assert.equal((await send({ kind: "walk-away", offer: counter.offer })).kind, "declined");
    } else {
      assert.deepEqual((await send({ kind: "accept", offer: counter.offer })).offer, counter.offer);
    }
    if (index === 3) {
      const hubs = await send({ kind: "quote", product: "usb-c-hub", quantity: 20 });
      assert.equal(hubs.offer.amount, "4000000");
      const keyboard = await send({ kind: "quote", product: "mechanical-keyboard", quantity: 1 });
      assert.equal(keyboard.offer.amount, "400000");
    }
    assert.equal((await send({ kind: "quote", ...request, quantity: 100 })).kind, "declined");
  }
});
