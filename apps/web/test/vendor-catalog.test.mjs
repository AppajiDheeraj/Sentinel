import assert from "node:assert/strict";
import { createServer } from "node:http";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";

// The app's imports leave out file extensions, which Next resolves and Node does not.
registerHooks({ resolve: (specifier, context, next) => {
  try { return next(specifier, context); } catch (error) {
    if (specifier.startsWith(".")) return next(`${specifier}.ts`, context);
    if (specifier === "next/headers") return next("next/headers.js", context);
    throw error;
  }
} });
const { parseCatalog, readAgent, readLink } = await import("../src/server/vendor-catalog.ts");
const { isPublic, publicFetch } = await import("../src/server/public-fetch.ts");
const { agentCard, respondToA2A } = await import("../src/server/a2a.ts");

let server, origin;
before(async () => {
  server = createServer(async (req, res) => {
    const json = (value, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    const card = agentCard("vendor-1", origin);
    if (req.url === "/card.json") return json(card);
    if (req.url === "/old.json") return json({ ...card, supportedInterfaces: [{ ...card.supportedInterfaces[0], protocolVersion: "0.3" }] });
    if (req.url === "/mute.json") return json({ ...card, supportedInterfaces: [{ ...card.supportedInterfaces[0], url: `${origin}/missing` }] });
    if (req.url === "/catalog.json") return json({ products: [{ name: "Desk lamp", price: 24.5 }] });
    if (req.url === "/moved.json") return res.writeHead(302, { location: "/catalog.json" }).end();
    if (req.url === "/page") return res.end("<html>");
    if (req.url === "/huge.json") return res.end("[" + "1,".repeat(600_000) + "1]");
    if (req.url !== "/api/a2a/vendor-1") return json({}, 404);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await respondToA2A(new Request(origin + req.url, { method: "POST", headers: req.headers, body: Buffer.concat(chunks) }), "vendor-1", card);
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text());
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test("an agent is asked for its catalog over A2A", async () => {
  const { agent, items, problem } = await readAgent(`${origin}/card.json`);
  assert.equal(problem, undefined);
  assert.equal(agent.name, "Vendor 1");
  assert.deepEqual(items[0], { name: "Wireless mouse", sku: "wireless-mouse", price: "84000", stock: 30, deliveryHours: 24 });
});

test("a missing card, an old protocol and a silent agent are told apart", async () => {
  await assert.rejects(readAgent(`${origin}/nothing.json`), error => /No Agent Card/.test(error.errors.agentCard));
  await assert.rejects(readAgent(`${origin}/old.json`), error => /A2A 1\.0/.test(error.errors.agentCard));
  const mute = await readAgent(`${origin}/mute.json`);
  assert.match(mute.problem, /did not answer/);
});

test("a linked catalog must be reachable JSON of a sensible size", async () => {
  assert.deepEqual(await readLink(`${origin}/catalog.json`), [{ name: "Desk lamp", sku: undefined, price: "24500000" }]);
  for (const path of ["/moved.json", "/page", "/huge.json", "/nothing"]) await assert.rejects(readLink(origin + path), error => !!error.errors["catalog.url"], path);
});

test("a bad catalog entry is named", () => {
  assert.match(parseCatalog([{ name: "Lamp" }, { price: "1" }]).problem, /Product 2 .*name/);
  assert.match(parseCatalog([{ name: "Lamp", price: "-1" }]).problem, /Product 1 .*price/);
  assert.match(parseCatalog({ kind: "declined" }).problem, /No product list/);
  assert.match(parseCatalog(Array(501).fill({ name: "Lamp" })).problem, /501/);
});

test("vendor addresses cannot reach private networks", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::ffff:127.0.0.1", "fd00::1", "fe80::1", "2002:7f00:1::"]) assert.equal(isPublic(ip), false, ip);
  for (const ip of ["1.1.1.1", "2606:4700:4700::1111"]) assert.equal(isPublic(ip), true, ip);
  // The second one is a name, so it is refused by the lookup instead of the literal check.
  for (const url of ["https://169.254.169.254/latest", "https://localhost/", "https://[::1]/", "https://2130706433/", "http://10.0.0.1/", "file:///etc/passwd"]) await assert.rejects(publicFetch(url), /Private address/, url);
});

test("production refuses agents on the server itself", async t => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  t.after(() => { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; });
  await assert.rejects(publicFetch(`${origin}/card.json`), /Private address/);
});
