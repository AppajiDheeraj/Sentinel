import { chainClient, contractAddress } from "@sentinel/engine/config";
import { usdc } from "@sentinel/engine/purchases";
import { mandateAbi } from "@sentinel/engine/sentinel-abi";
import { products, sellers, type Goods, type Offer } from "@sentinel/engine/sellers";
import { keccak256, parseEventLogs, toHex, type Hex } from "viem";
import { z } from "zod";
import { catalogs } from "./a2a";
import { goodsPatterns } from "./negotiation";

// A paid API. Vendor 2 sells price reports: the first request gets HTTP 402 with the price, and the buyer comes back
// with proof of a mandate payment. The proof is the text behind the payment's on-chain hash, which only the payer knows.

const seller = sellers[1];
const price = "50000";
export const dataPath = "/api/data/prices";
export const paymentHeader = "x-sentinel-payment";
const network = "eip155:84532";

export const isGoods = (value: unknown): value is Goods => typeof value === "string" && Object.hasOwn(goodsPatterns, value);

/** "Buy price data for wireless mice" names a report instead of goods. */
export function planData(description: string): Goods | undefined {
  for (const product of Object.keys(goodsPatterns) as Goods[]) {
    if (new RegExp(`^buy\\s+(?:the\\s+)?price\\s+data\\s+(?:for|on)\\s+${goodsPatterns[product]}\\b`, "i").test(description.trim())) return product;
  }
}

/** Everything the payment was for. Its hash goes on-chain as the payment's reason. */
export const paymentReason = (taskId: string, runId: string, description: string, wallet: string, amount: string) =>
  JSON.stringify([taskId, runId, description, wallet, amount]);

const terms = z.object({ payTo: z.string().regex(/^0x[0-9a-fA-F]{40}$/), amount: z.string().regex(/^[1-9]\d{0,23}$/), asset: z.literal("USDC"), network: z.literal(network), expiresAt: z.number().int() });
const report = z.object({ product: z.string(), sellers: z.array(z.object({ name: z.string(), opening: z.string(), negotiated: z.string(), stock: z.number(), deliveryHours: z.number() })) });
const proofSchema = z.object({ hash: z.string().regex(/^0x[0-9a-f]{64}$/i), reason: z.string().max(1_000) });

const paymentRequired = (error: string) => Response.json({
  error, payTo: seller.wallet, amount: price, asset: "USDC", network, expiresAt: Date.now() + 30 * 60_000,
}, { status: 402, headers: { "Cache-Control": "no-store" } });

/** Each payment buys one report. The first request to present a valid proof uses it up. */
type Claim = (proof: string) => Promise<boolean>;
const claimOnce: Claim = async proof => (await (await import("./accounts")).accountStore()).setIfNotExists("sentinel:data-proof:" + proof, true);

export async function serveReport(request: Request, claim = claimOnce) {
  const product = new URL(request.url).searchParams.get("product");
  if (!isGoods(product)) return Response.json({ error: "Choose a product from the catalog." }, { status: 400 });
  const header = request.headers.get(paymentHeader);
  if (!header) return paymentRequired("Payment required.");
  const proof = await paidFor(product, header).catch(() => undefined);
  if (!proof) return paymentRequired("This payment does not cover the report.");
  if (!await claim(proof)) return paymentRequired("This payment was already used.");
  return Response.json({ product, sellers: sellers.flatMap(({ id, name }) => {
    const listing = catalogs[id][product];
    return listing ? [{ name, opening: String(listing.list), negotiated: String(listing.volume), stock: listing.stock, deliveryHours: listing.hours }] : [];
  }) }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Returns the payment this proof stands for, or nothing when it does not cover the report. */
async function paidFor(product: Goods, header: string) {
  if (header.length > 4_000) return;
  const { hash, reason } = proofSchema.parse(JSON.parse(Buffer.from(header, "base64url").toString("utf8")));
  const [, , description] = z.array(z.string()).length(5).parse(JSON.parse(reason));
  // The reason names the report, so a payment for one product cannot unlock another.
  if (planData(description) !== product) return;
  const receipt = await (await chainClient()).getTransactionReceipt({ hash: hash as Hex });
  const mandate = contractAddress("MANDATE").toLowerCase();
  const reasonHash = keccak256(toHex(reason));
  const paid = receipt.status === "success" && parseEventLogs({ abi: mandateAbi, eventName: "Paid", logs: receipt.logs }).some(log =>
    log.address.toLowerCase() === mandate && log.args.vendor.toLowerCase() === seller.wallet &&
    log.args.amount >= BigInt(price) && log.args.reasonHash === reasonHash);
  return paid ? `${hash.toLowerCase()}:${reasonHash}` : undefined;
}

const reportUrl = (origin: string, product: Goods) => new URL(`${dataPath}?product=${product}`, origin);
const options = () => ({ redirect: "error", signal: AbortSignal.timeout(20_000) }) as const;

/** Ask for the report without paying and turn the 402 answer into an offer. The usual checks and approval follow. */
export async function requestReport(origin: string, product: Goods, wallets: string[]): Promise<Offer | undefined> {
  const response = await fetch(reportUrl(origin, product), options());
  if (response.status !== 402) return;
  const { payTo, amount, expiresAt } = terms.parse(await response.json());
  const payee = payTo.toLowerCase() as Offer["payee"];
  const vendor = sellers.find(entry => entry.wallet === payee && wallets.some(wallet => wallet.toLowerCase() === payee));
  if (!vendor) return;
  return { id: crypto.randomUUID(), sellerId: vendor.id, product: "price-report", quantity: 1, amount, asset: "USDC", payee, deliveryHours: 0,
    expiresAt: Math.min(expiresAt, Date.now() + 30 * 60_000) };
}

/** Repeat the request with proof of payment and format the answer for the task thread. */
export async function collectReport(origin: string, product: Goods, hash: string, reason: string) {
  const response = await fetch(reportUrl(origin, product), { ...options(), headers: { [paymentHeader]: Buffer.from(JSON.stringify({ hash, reason })).toString("base64url") } });
  if (!response.ok) throw new Error(`The data API answered ${response.status}.`);
  const rows = report.parse(await response.json()).sellers.sort((a, b) => Number(BigInt(a.negotiated) - BigInt(b.negotiated)));
  return [`${products[product]} price report, paid for through your mandate:`,
    ...rows.map(row => `${row.name}: opens at ${usdc(row.opening)} each, settles at ${usdc(row.negotiated)}. ${row.stock} in stock, ${row.deliveryHours}h delivery.`)].join("\n");
}
