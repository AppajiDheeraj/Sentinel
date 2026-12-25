import { chainClient, contractAddress } from "@sentinel/engine/config";
import { usdc, type Task } from "@sentinel/engine/purchases";
import { mandateAbi } from "@sentinel/engine/sentinel-abi";
import { sellerIdOf, sellers, type Offer } from "@sentinel/engine/sellers";
import { keccak256, parseEventLogs, toHex, type Hex } from "viem";
import { z } from "zod";
import { vendorCatalogs, type VendorCatalog } from "./vendors";

// A paid API. Vendor 2 sells price reports: the first request gets HTTP 402 with the price, and the buyer comes back
// with proof of a mandate payment. The proof is the text behind the payment's on-chain hash, which only the payer knows.

const seller = sellers[1];
const price = "50000";
export const dataPath = "/api/data/prices";
export const paymentHeader = "x-sentinel-payment";
const network = "eip155:84532";

/** The product a report order asks about, as the first matching vendor lists it. */
export const reportProduct = (task: Pick<Task, "order">) => task.order?.kind === "report" ? task.order.matches[0].product : undefined;

/** What a payment is for. A report payment names its product, so it cannot unlock another report. */
const reportSubject = (product: string) => `Price report: ${product}`;
export const paymentSubject = (task: Pick<Task, "order" | "description">) => {
  const product = reportProduct(task);
  return product ? reportSubject(product) : task.description;
};

/** Everything the payment was for. Its hash goes on-chain as the payment's reason. */
export const paymentReason = (taskId: string, runId: string, subject: string, wallet: string, amount: string) =>
  JSON.stringify([taskId, runId, subject, wallet, amount]);

const terms = z.object({ payTo: z.string().regex(/^0x[0-9a-fA-F]{40}$/), amount: z.string().regex(/^[1-9]\d{0,23}$/), asset: z.literal("USDC"), network: z.literal(network), expiresAt: z.number().int() });
const report = z.object({ product: z.string(), sellers: z.array(z.object({ name: z.string(), opening: z.string().optional(), stock: z.number().optional(), deliveryHours: z.number().optional() })) });
const proofSchema = z.object({ hash: z.string().regex(/^0x[0-9a-f]{64}$/i), reason: z.string().max(1_000) });

const paymentRequired = (error: string) => Response.json({
  error, payTo: seller.wallet, amount: price, asset: "USDC", network, expiresAt: Date.now() + 30 * 60_000,
}, { status: 402, headers: { "Cache-Control": "no-store" } });

/** Each payment buys one report. The first request to present a valid proof uses it up. */
type Claim = (proof: string) => Promise<boolean>;
const claimOnce: Claim = async proof => (await (await import("./accounts")).accountStore()).setIfNotExists("sentinel:data-proof:" + proof, true);

/** The market as its vendors describe it right now, read from their own catalogs. */
function listings(product: string, catalogs: VendorCatalog[]) {
  const name = catalogs.flatMap(entry => entry.items).find(item => (item.sku ?? item.name) === product)?.name.toLowerCase();
  return name === undefined ? [] : catalogs.flatMap(({ vendor, items }) => items.filter(item => item.name.toLowerCase() === name)
    .map(item => ({ name: vendor.name, opening: item.price, stock: item.stock, deliveryHours: item.deliveryHours })));
}

export async function serveReport(request: Request, claim = claimOnce, catalogs: () => Promise<VendorCatalog[]> = vendorCatalogs) {
  const product = new URL(request.url).searchParams.get("product");
  const rows = product ? listings(product, await catalogs()) : [];
  if (!product || !rows.length) return Response.json({ error: "Choose a product from the catalog." }, { status: 400 });
  const header = request.headers.get(paymentHeader);
  if (!header) return paymentRequired("Payment required.");
  const proof = await paidFor(product, header).catch(() => undefined);
  if (!proof) return paymentRequired("This payment does not cover the report.");
  if (!await claim(proof)) return paymentRequired("This payment was already used.");
  return Response.json({ product, sellers: rows }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Returns the payment this proof stands for, or nothing when it does not cover the report. */
async function paidFor(product: string, header: string) {
  if (header.length > 4_000) return;
  const { hash, reason } = proofSchema.parse(JSON.parse(Buffer.from(header, "base64url").toString("utf8")));
  const [, , subject] = z.array(z.string()).length(5).parse(JSON.parse(reason));
  if (subject !== reportSubject(product)) return;
  const receipt = await (await chainClient()).getTransactionReceipt({ hash: hash as Hex });
  const mandate = contractAddress("MANDATE").toLowerCase();
  const reasonHash = keccak256(toHex(reason));
  const paid = receipt.status === "success" && parseEventLogs({ abi: mandateAbi, eventName: "Paid", logs: receipt.logs }).some(log =>
    log.address.toLowerCase() === mandate && log.args.vendor.toLowerCase() === seller.wallet &&
    log.args.amount >= BigInt(price) && log.args.reasonHash === reasonHash);
  return paid ? `${hash.toLowerCase()}:${reasonHash}` : undefined;
}

const reportUrl = (origin: string, product: string) => new URL(`${dataPath}?product=${encodeURIComponent(product)}`, origin);
const options = () => ({ redirect: "error", signal: AbortSignal.timeout(20_000) }) as const;

/** Ask for the report without paying and turn the 402 answer into an offer. The usual checks and approval follow. */
export async function requestReport(origin: string, product: string, vendors: Task["vendors"]): Promise<Offer | undefined> {
  const response = await fetch(reportUrl(origin, product), options());
  if (response.status !== 402) return;
  const { payTo, amount, expiresAt } = terms.parse(await response.json());
  const payee = payTo.toLowerCase() as Offer["payee"];
  const vendor = vendors.find(entry => entry.wallet.toLowerCase() === payee);
  if (!vendor) return;
  return { id: crypto.randomUUID(), sellerId: sellerIdOf(payee), sellerName: vendor.name, product: "price-report", productName: "Price report", quantity: 1, amount, asset: "USDC", payee, deliveryHours: 0,
    expiresAt: Math.min(expiresAt, Date.now() + 30 * 60_000) };
}

/** Repeat the request with proof of payment and format the answer for the task thread. */
export async function collectReport(origin: string, product: string, item: string, hash: string, reason: string) {
  const response = await fetch(reportUrl(origin, product), { ...options(), headers: { [paymentHeader]: Buffer.from(JSON.stringify({ hash, reason })).toString("base64url") } });
  if (!response.ok) throw new Error(`The data API answered ${response.status}.`);
  const rows = report.parse(await response.json()).sellers.sort((a, b) => Number(a.opening ?? Infinity) - Number(b.opening ?? Infinity) || 0);
  return [`Price report for ${item}, paid for through your mandate:`,
    ...rows.map(row => `${row.name}: ${[row.opening ? `opens at ${usdc(row.opening)} each` : "quotes on request", row.stock !== undefined && `${row.stock} in stock`, row.deliveryHours && `${row.deliveryHours}h delivery`].filter(Boolean).join(", ")}.`)].join("\n");
}
