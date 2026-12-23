import { createWalletClient, http, keccak256, parseEventLogs, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { agentAddress, chainClient, contractAddress } from "@sentinel/engine/config";
import { activeSellers } from "@sentinel/engine/registry";
import { mandateAbi, receiptAbi } from "@sentinel/engine/sentinel-abi";
import { refusals } from "@sentinel/engine/mandate";
import { sellers } from "@sentinel/engine/sellers";
import { usdc, type PaymentQuote, type Task } from "@sentinel/engine/purchases";
import type { Store } from "./trust";
import { createReceipt } from "./trust";

const explorer = "https://sepolia.basescan.org/tx/";
const unavailable = (summary: string) => ({ title: "Payment unavailable", status: "unavailable" as const, summary });

function signer(key: string) {
  if (process.env.SENTINEL_LIVE_PAYMENTS !== "true" || process.env.SENTINEL_CHAIN_ID !== "84532") throw new Error("Live payments disabled.");
  const account = privateKeyToAccount(("0x" + key.replace(/^0x/, "")) as Hex);
  return createWalletClient({ account, chain: baseSepolia, transport: http(process.env.SENTINEL_RPC_URL, { retryCount: 0 }) });
}

export async function payOnce(store: Store, task: Task, taskId: string, id: string, quote: PaymentQuote, deadline: number) {
  if (!task.buyer || !task.mandateId || !id) return unavailable("Create a wallet-backed task first.");
  let hash: Hex | undefined;
  let attempted = false;
  try {
    const vendor = (await activeSellers(true)).find(v => v.wallet.toLowerCase() === quote.payee.toLowerCase());
    if (!vendor) return unavailable("Vendor is inactive or its wallet proof failed.");
    const client = await chainClient();
    const address = contractAddress("MANDATE");
    const receipt = contractAddress("RECEIPT");
    const mandate = BigInt(task.mandateId);
    const amount = BigInt(quote.amount);
    const args = [mandate, vendor.wallet, amount] as const;
    const agent = agentAddress();
    const terms = await client.readContract({ address, abi: mandateAbi, functionName: "getMandate", args: [mandate] });
    if (terms.owner !== task.buyer || terms.agent !== agent) return unavailable("Mandate owner or agent changed.");
    const [ok, reason] = await client.readContract({ address, abi: mandateAbi, functionName: "checkPayment", args });
    if (!ok || reason) return { title: "Payment refused", status: "rejected" as const, summary: refusals[reason] || "Contract refused payment." };
    const proof = keccak256(toHex(JSON.stringify([taskId, id, task.description, vendor.wallet, quote.amount])));
    const { request } = await client.simulateContract({ address, abi: mandateAbi, functionName: "pay", account: agent, args: [...args, proof] });
    const bad = process.env.SENTINEL_BAD_VENDOR ?? sellers.at(-1)!.name;
    const seller = vendor.name === bad ? undefined : signer(JSON.parse(process.env.SENTINEL_VENDOR_KEYS ?? "{}")[vendor.name]);
    if (seller && seller.account.address !== vendor.wallet) return unavailable("Vendor signer mismatch.");
    const wallet = signer(process.env.SENTINEL_AGENT_PRIVATE_KEY!);
    if (wallet.account.address !== agent) return unavailable("Agent signer changed.");
    const key = "sentinel:payment:" + taskId + ":" + id;
    const lock = await store.acquireLock(key + ":lock", 30000);
    if (!lock) return unavailable("This payment is already being processed.");
    // Retain the reservation even when the RPC loses the broadcast response.
    try {
      if (await store.get(key)) return unavailable("Payment already attempted. Check BaseScan.");
      await store.set(key, "reserved", 31 * 86400000);
    } finally {
      await store.releaseLock(lock);
    }
    if (Date.now() >= deadline) return unavailable("Approval expired before payment.");
    attempted = true;
    hash = await wallet.writeContract({ ...request, account: wallet.account });
    await store.set(key, hash, 31 * 86400000);
    const tx = await client.waitForTransactionReceipt({ hash, timeout: 90000 });
    if (tx.status !== "success") return unavailable("Payment reverted. " + explorer + hash);
    const paid = parseEventLogs({ abi: mandateAbi, eventName: "Paid", logs: tx.logs }).find(log =>
      log.address.toLowerCase() === address.toLowerCase() && log.args.id === mandate && log.args.vendor === vendor.wallet &&
      log.args.amount === amount && log.args.reasonHash === proof);
    if (!paid) return unavailable("Check the payment event at " + explorer + hash);
    const { paymentId, tier } = paid.args;
    const payment = { paymentId: String(paymentId), hash, buyer: task.buyer, tier: tier as 1 | 2 };
    await store.set(key, payment, 31 * 86400000);
    await createReceipt(store, { id, taskId, wallet: vendor.wallet, amount: quote.amount, description: task.description, contract: "passed", payment });
    if (seller) {
      const mint = await client.simulateContract({ address: receipt, abi: receiptAbi, functionName: "mintReceipt",
        account: vendor.wallet, args: [paymentId, proof] });
      const mintHash = await seller.writeContract({ ...mint.request, account: seller.account });
      await store.set("sentinel:mint:" + id, mintHash, 30 * 86400000);
    }
    return { title: "Payment confirmed", status: "paid" as const,
      summary: `Paid ${usdc(quote.amount)} to ${vendor.name}. Payment #${paymentId}. ${explorer}${hash}\n\n` +
        (vendor.name === bad ? "Demo delivery failed. No NFT." : "Delivery NFT submitted.") };
  } catch {
    return unavailable(hash ? `Check payment and delivery for ${usdc(quote.amount)}. Do not resend. ${explorer}${hash}`
      : attempted ? "Broadcast uncertain. Check the agent wallet before taking any action. Do not resend." : "Payment preflight failed. Check the mandate, signer and RPC.");
  }
}
