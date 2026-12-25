import { lookup, type LookupAddress, type LookupOptions } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { localUrl } from "../vendor-registration";

// Vendors give us addresses to open. This fetch only reaches the public internet, so an address cannot be used to read
// cloud metadata or other private services. The check runs on the IP being connected to, which also covers DNS tricks.

const timeoutMs = 8_000;
const maxBytes = 1_000_000;

const privateV4 = new BlockList();
for (const [net, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) privateV4.addSubnet(net, prefix);
// Public IPv6 is 2000::/3. Teredo and 6to4 sit inside it but can wrap a private IPv4 address.
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const wrappedV6 = new BlockList();
wrappedV6.addSubnet("2001::", 32, "ipv6");
wrappedV6.addSubnet("2002::", 16, "ipv6");

export const isPublic = (address: string) => isIP(address) === 4 ? !privateV4.check(address)
  : isIP(address) === 6 && globalV6.check(address, "ipv6") && !wrappedV6.check(address, "ipv6");

function publicLookup(host: string, options: LookupOptions, done: (error: Error | null, address: string | LookupAddress[], family?: number) => void) {
  lookup(host, { ...options, all: true }, (error, addresses) => {
    if (error) return done(error, []);
    if (!addresses.length || !addresses.every(entry => isPublic(entry.address))) return done(new Error("Private address."), []);
    if (options.all) done(null, addresses);
    else done(null, addresses[0].address, addresses[0].family);
  });
}

/** A `fetch` for untrusted addresses: public HTTPS only, no redirects, bounded time and size. */
export const publicFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const local = localUrl(url);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // Node skips the lookup for a literal IP, so check that here.
  if (!local && (url.protocol !== "https:" || (isIP(host) && !isPublic(host)))) throw new Error("Private address.");
  const body = Buffer.from(await request.arrayBuffer());
  return new Promise<Response>((resolve, reject) => {
    const outgoing = (local ? http : https).request(url, {
      method: request.method, headers: { ...Object.fromEntries(request.headers), "content-length": body.length }, agent: false,
      signal: AbortSignal.timeout(timeoutMs), ...(!local && { lookup: publicLookup as never }),
    }, response => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("error", reject);
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) outgoing.destroy(new Error("Response too large."));
        else chunks.push(chunk);
      });
      response.on("end", () => {
        const status = response.statusCode ?? 0;
        if (status < 200 || status > 599 || (status >= 300 && status < 400)) return reject(new Error("Unexpected redirect or status."));
        resolve(new Response(chunks.length ? Buffer.concat(chunks) : null, { status, headers: { "content-type": response.headers["content-type"] ?? "" } }));
      });
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
};
