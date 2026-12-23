import { chainClient, contractAddress } from "@sentinel/engine/config";
import { mandateAbi, receiptAbi, registryAbi } from "@sentinel/engine/sentinel-abi";
import { api, dashboard, DashboardError } from "../../../server/dashboard";
import { readReceipts, updateReceipt, type Review } from "../../../server/trust";

export async function GET(request: Request) {
  return api(async () => {
    const { bot } = await dashboard();
    const receipts = await readReceipts(bot.getState());
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return { receipts };
    const payment = receipts.find(r => r.id === id)?.payment;
    if (!payment) throw new DashboardError("Payment not found.", 404);
    const client = await chainClient();
    const args = [BigInt(payment.paymentId)] as const;
    const contract = { address: contractAddress("RECEIPT"), abi: receiptAbi };
    const [[vendor, buyer,, paidAt], delay, reviewed, proof] = await Promise.all([
      client.readContract({ address: contractAddress("MANDATE"), abi: mandateAbi, functionName: "paymentInfo", args }),
      client.readContract({ ...contract, functionName: "negativeDelay" }),
      client.readContract({ ...contract, functionName: "reviewed", args }),
      client.readContract({ ...contract, functionName: "proofOf", args }),
    ]);
    const issued = BigInt(proof) !== BigInt(0);
    const [tier, owner, metadata] = await Promise.all([
      client.readContract({ address: contractAddress("REGISTRY"), abi: registryAbi, functionName: "tierOf", args: [vendor] }),
      issued ? client.readContract({ ...contract, functionName: "ownerOf", args }) : null,
      issued ? client.readContract({ ...contract, functionName: "tokenURI", args }).then(decodeMetadata).catch(() => null) : null,
    ]);
    const nft = owner && { address: contract.address, owner, metadata };
    return { tier, reviewed, minted: owner === buyer, nft, readyAt: Number(paidAt + delay) * 1000, live: process.env.SENTINEL_LIVE_PAYMENTS === "true" };
  });
}

function decodeMetadata(uri: string) {
  const prefix = "data:application/json;base64,";
  if (!uri.startsWith(prefix)) return null;
  const data = JSON.parse(Buffer.from(uri.slice(prefix.length), "base64").toString("utf8"));
  if (typeof data?.name !== "string" || typeof data.description !== "string" || !Array.isArray(data.attributes)
    || !data.attributes.every((a: Record<string, unknown>) => typeof a?.trait_type === "string" && typeof a.value === "string")) return null;
  return data;
}

export async function POST(request: Request) {
  return api(async () => {
    const { bot } = await dashboard();
    const { id, action, stars, tags, comment } = await request.json() as Record<string, unknown>;
    let change: "mint" | Review | undefined;
    if (action === "mint") change = action;
    else if (action === "review" && typeof stars === "number" && Number.isInteger(stars) && stars >= 1 && stars <= 5
      && Array.isArray(tags) && tags.every(tag => typeof tag === "string" && tag.length <= 40) && tags.length <= 6
      && typeof comment === "string" && comment.length <= 200) change = { stars, tags, comment: comment.trim() };
    if (typeof id !== "string" || !change) throw new DashboardError("Choose a receipt and give one to five stars.", 422);
    if (!await updateReceipt(bot.getState(), id, change)) throw new DashboardError("Receipt not found.", 404);
    return { receipts: await readReceipts(bot.getState()) };
  }, request);
}
