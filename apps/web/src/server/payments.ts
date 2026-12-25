import { createWalletClient, http, keccak256, parseEventLogs, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { chainClient, contractAddress } from "@sentinel/engine/config";
import { activeSellers } from "@sentinel/engine/registry";
import { mandateAbi, receiptAbi } from "@sentinel/engine/sentinel-abi";
import { refusals, simulatePayment } from "@sentinel/engine/mandate";
import { sellerName, sellers, type Offer } from "@sentinel/engine/sellers";
import { usdc, type PaymentQuote, type Task } from "@sentinel/engine/purchases";
import { paymentReason, paymentSubject } from "./data-api";
import type { Store } from "./trust";
import { paymentAgentKey } from "./agent-wallet";
import { createReceipt, updateDelivery } from "./trust";
import { returnStock, takeStock } from "./stock";

export const explorer = "https://sepolia.basescan.org/tx/";
export const notConfirmed = (offer: Offer) => ({ title: "Order not confirmed", status: "unavailable" as const, summary: `${sellerName(offer)} can no longer fill this order. Nothing was paid.` });
const unavailable = (summary: string) => ({ title: "Payment unavailable", status: "unavailable" as const, summary });

function signer(key: string) {
  if (process.env.SENTINEL_LIVE_PAYMENTS !== "true" || process.env.SENTINEL_CHAIN_ID !== "84532") throw new Error("Live payments disabled.");
  const account = privateKeyToAccount(("0x" + key.replace(/^0x/, "")) as Hex);
  return createWalletClient({ account, chain: baseSepolia, transport: http(process.env.SENTINEL_RPC_URL, { retryCount: 0 }) });
}

export async function payOnce(store: Store, task: Task, taskId: string, id: string, quote: PaymentQuote, deadline: number, goods?: Offer) {
  if (!task.buyer || !task.mandateId || !id) return unavailable("Create a wallet-backed task first.");
  let hash: Hex | undefined;
  let attempted = false;
  let confirmed: string | undefined;
  try {
    const vendor = (await activeSellers(true)).find(v => v.wallet.toLowerCase() === quote.payee.toLowerCase());
    if (!vendor) return unavailable("Vendor is inactive or its wallet proof failed.");
    const client = await chainClient();
    const address = contractAddress("MANDATE");
    const receipt = contractAddress("RECEIPT");
    const mandate = BigInt(task.mandateId);
    const amount = BigInt(quote.amount);
    const args = [mandate, vendor.wallet, amount] as const;
    const wallet = signer(await paymentAgentKey(task.account, task.agent));
    const agent = wallet.account.address;
    const terms = await client.readContract({ address, abi: mandateAbi, functionName: "getMandate", args: [mandate] });
    if (terms.owner !== task.buyer || terms.agent !== agent) return unavailable("Mandate owner or agent changed.");
    const [ok, reason] = await client.readContract({ address, abi: mandateAbi, functionName: "checkPayment", args });
    if (!ok || reason) return { title: "Payment refused", status: "rejected" as const, summary: refusals[reason] || "Contract refused payment." };
    const proof = keccak256(toHex(paymentReason(taskId, id, paymentSubject(task), vendor.wallet, quote.amount)));
    const { request } = await client.simulateContract({ address, abi: mandateAbi, functionName: "pay", account: agent, args: [...args, proof] });
    const bad = process.env.SENTINEL_BAD_VENDOR ?? sellers.at(-1)!.name;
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
    const signerLock = await store.acquireLock("sentinel:pay-signer:" + agent, 30_000);
    if (!signerLock) return unavailable("The agent is sending another payment. Request a new approval.");
    try {
      if (Date.now() >= deadline) return unavailable("Approval expired before payment.");
      // Our demo sellers' stock comes off the shelf before the money moves, so two buyers cannot pay for the same unit.
      if (goods && !vendor.agentCard && !await takeStock(store, goods, id)) return notConfirmed(goods);
      attempted = true;
      hash = await wallet.writeContract({ ...request, account: wallet.account });
    } finally {
      await store.releaseLock(signerLock).catch(console.error);
    }
    await store.set(key, hash, 31 * 86400000);
    const tx = await client.waitForTransactionReceipt({ hash, timeout: 90000 });
    if (tx.status !== "success" && goods && !vendor.agentCard) await returnStock(store, goods, id).catch(console.error);
    if (tx.status !== "success") return unavailable("Payment reverted. " + explorer + hash);
    const paid = parseEventLogs({ abi: mandateAbi, eventName: "Paid", logs: tx.logs }).find(log =>
      log.address.toLowerCase() === address.toLowerCase() && log.args.id === mandate && log.args.vendor === vendor.wallet &&
      log.args.amount === amount && log.args.reasonHash === proof);
    if (!paid) return unavailable("Check the payment event at " + explorer + hash);
    const { paymentId, tier } = paid.args;
    const payment = { paymentId: String(paymentId), hash, buyer: task.buyer, tier: tier as 1 | 2 };
    confirmed = `Paid ${usdc(quote.amount)} to ${vendor.name}. Payment #${paymentId}. ${explorer}${hash}`;
    await createReceipt(store, { id, taskId, account: task.account, wallet: vendor.wallet, amount: quote.amount,
      description: task.description, contract: "passed", payment, delivery: vendor.name === bad ? "skipped" : "pending" });
    await store.set(key, payment, 31 * 86400000).catch(console.error);
    if (vendor.name === bad) return { title: "Payment confirmed", status: "paid" as const, hash, summary: confirmed + "\n\nDelivery NFT skipped for this demo vendor." };

    let mintHash: Hex | undefined;
    let delivery: "pending" | "minted" | "failed" = "pending";
    // An outside vendor holds its own key and mints from its own agent when it sees the payment.
    if (vendor.agentCard) return { title: "Payment confirmed", status: "paid" as const, hash, summary: `${confirmed}\n\n${vendor.name} issues the delivery NFT.` };
    try {
      const seller = signer(JSON.parse(process.env.SENTINEL_VENDOR_KEYS ?? "{}")[vendor.name]);
      if (seller.account.address !== vendor.wallet) throw new Error("Vendor signer mismatch.");
      const mint = await client.simulateContract({ address: receipt, abi: receiptAbi, functionName: "mintReceipt",
        account: vendor.wallet, args: [paymentId, proof] });
      mintHash = await seller.writeContract({ ...mint.request, account: seller.account });
    } catch {
      delivery = "failed";
    }
    await updateDelivery(store, id, delivery, mintHash);
    if (mintHash) {
      const minted = await client.waitForTransactionReceipt({ hash: mintHash, timeout: 20_000 }).catch(() => undefined);
      if (minted) {
        delivery = minted.status === "success" ? "minted" : "failed";
        await updateDelivery(store, id, delivery, mintHash);
      }
    }
    const note = { pending: "Delivery NFT pending.", minted: "Delivery NFT minted.", failed: "Delivery NFT failed." }[delivery];
    return { title: "Payment confirmed", status: "paid" as const, hash, summary: `${confirmed}\n\n${note}${mintHash ? " " + explorer + mintHash : ""}` };
  } catch {
    if (confirmed) return { title: "Payment confirmed", status: "paid" as const, hash,
      summary: confirmed + "\n\nReceipt details are temporarily unavailable. Check BaseScan." };
    return unavailable(hash ? `Check payment and delivery for ${usdc(quote.amount)}. Do not resend. ${explorer}${hash}`
      : attempted ? "Broadcast uncertain. Check the agent wallet before taking any action. Do not resend." : "Payment preflight failed. Check the mandate, signer and RPC.");
  }
}

/** Read a payment back from the chain, without relying on what the paying step reported. */
export async function readPayment(hash: Hex) {
  const receipt = await (await chainClient()).getTransactionReceipt({ hash });
  const mandate = contractAddress("MANDATE").toLowerCase();
  return { succeeded: receipt.status === "success", payments: parseEventLogs({ abi: mandateAbi, eventName: "Paid", logs: receipt.logs })
    .filter(log => log.address.toLowerCase() === mandate).map(({ args }) => ({ paidTo: args.vendor.toLowerCase(), amount: String(args.amount) })) };
}

/**
 * Send a payment that the contract refuses, so the refusal is a public failed transaction instead of a read-only answer.
 * Anything the contract would accept is returned unsent. Only gas is at stake: a reverted transaction moves no USDC.
 */
export async function sendRefusedPayment(store: Store, key: string, mandateId: string, quote: PaymentQuote) {
  const wallet = signer(key);
  const agent = wallet.account.address;
  const verdict = await simulatePayment(quote, mandateId, agent);
  if (verdict.status !== "rejected" || !verdict.code || verdict.code === "NotAgent") return { verdict };
  const client = await chainClient();
  let lock = await store.acquireLock("sentinel:pay-signer:" + agent, 30_000);
  for (let tries = 0; !lock && tries < 10; tries++) {
    await new Promise(resolve => setTimeout(resolve, 300));
    lock = await store.acquireLock("sentinel:pay-signer:" + agent, 30_000);
  }
  if (!lock) return { verdict };
  let hash: Hex;
  try {
    // A fixed gas limit skips the estimate, which would reject a failing transaction before it is sent.
    hash = await wallet.writeContract({ address: contractAddress("MANDATE"), abi: mandateAbi, functionName: "pay",
      args: [BigInt(mandateId), quote.payee, BigInt(quote.amount), keccak256(toHex("Sentinel refusal proof"))], gas: BigInt(250_000) });
  } finally {
    await store.releaseLock(lock).catch(console.error);
  }
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 30_000 }).catch(() => undefined);
  return { verdict, hash, outcome: receipt?.status ?? "pending" as const };
}
