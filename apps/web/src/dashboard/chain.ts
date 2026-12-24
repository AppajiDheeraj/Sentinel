import { BaseError, ContractFunctionRevertedError, createPublicClient, createWalletClient, custom, erc20Abi,
  parseEther, parseEventLogs, type Address, type Hex, type EIP1193Provider } from "viem";
import { baseSepolia as chain } from "viem/chains";
import { mandateAbi, receiptAbi } from "@sentinel/engine/sentinel-abi";
import type { Task } from "@sentinel/engine/purchases";
import { call, type TaskInput } from "./api";
import type { Refund } from "../refund";

export const scan = "https://sepolia.basescan.org/tx/";
export const settings = () => call<{ live: boolean; agent: Address | null; dedicated: boolean; token: Address; mandate: Address; receipt: Address; channelId: Hex }>("/api/chain");

export function walletError(error: unknown) {
  if (!(error instanceof BaseError)) return error instanceof Error ? error.message : "Wallet unavailable.";
  const revert = error.walk(e => e instanceof ContractFunctionRevertedError);
  const code = revert instanceof ContractFunctionRevertedError && revert.data?.errorName;
  const messages: Record<string, string> = {
    NotOwner: "Connect the mandate owner wallet.", NotExpired: "The mandate has not expired yet.",
    WrongState: "This mandate has already ended.",
    NotBuyer: "Connect the original buyer wallet.", TooEarly: "The review delay has not elapsed.",
    ReceiptMissing: "The buyer must own the NFT.", AlreadyReviewed: "Payment already reviewed.",
    InvalidAgent: "The agent cannot be the owner or an active vendor.", BadLimits: "Check budget and tier caps.",
    BadDuration: "Choose between 1 and 720 hours.", NoSuchPayment: "Payment not found.",
  };
  return (code && messages[code]) || error.shortMessage;
}

export const refundStatus = (id: string) => call<Refund>("/api/chain?mandateId=" + encodeURIComponent(id));

export async function reclaim(id: string, shown: Refund, provider: EIP1193Provider, notify: (text: string) => void, sent: (hash: Hex) => void) {
  const { account, client, wallet, confirm } = await connect(provider, notify);
  if (account !== shown.owner) throw new Error("Connect the original mandate owner wallet.");
  const current = await refundStatus(id);
  if (!current.live) throw new Error("Live transactions are disabled.");
  if (!current.method || current.address !== shown.address || current.owner !== account || current.amount !== shown.amount) {
    throw new Error("The mandate changed. Check the updated balance before continuing.");
  }
  notify("Confirm the refund in your wallet.");
  const { request } = await client.simulateContract({
    address: current.address, abi: mandateAbi, functionName: current.method, args: [BigInt(id)], account,
  });
  const hash = await wallet.writeContract(request);
  sent(hash);
  notify("Waiting for confirmation on Base Sepolia.");
  const tx = await confirm(hash);
  const event = parseEventLogs({ abi: mandateAbi, eventName: "MandateEnded", logs: tx.logs })
    .find(log => log.address.toLowerCase() === current.address.toLowerCase() && log.args.id === BigInt(id));
  if (!event) throw new Error("Refund not verified. Check the transaction on BaseScan.");
  return String(event.args.refunded);
}

export async function connect(provider: EIP1193Provider, show: (text: string) => void) {
  const transport = custom(provider, { retryCount: 0 });
  const wallet = createWalletClient({ chain, transport });
  const client = createPublicClient({ chain, transport });
  const [account] = await wallet.requestAddresses();
  if (await wallet.getChainId() !== chain.id) {
    show("Wrong network. Switch to Base Sepolia in your wallet.");
    try { await wallet.switchChain({ id: chain.id }); }
    catch (error) {
      const cause = error instanceof BaseError ? error.walk(e => !!e && typeof e === "object" && "code" in e && e.code === 4902) : error;
      if ((cause as { code?: number }).code !== 4902) throw error;
      await wallet.addChain({ chain });
      await wallet.switchChain({ id: chain.id });
    }
  }
  if (!account || await wallet.getChainId() !== chain.id) throw new Error("Connect to Base Sepolia.");
  show(account + " / Base Sepolia (84532)");
  const confirm = async (hash: Hex) => {
    const tx = await client.waitForTransactionReceipt({ hash });
    if (tx.status !== "success") throw new Error("Transaction reverted. " + scan + hash);
    return tx;
  };
  return { account, client, wallet, confirm };
}

const PAY_GAS = BigInt(500_000);
const MIN_AGENT_GAS = parseEther("0.00001");

export async function createMandate(input: TaskInput, owner: string, provider: EIP1193Provider, show: (hash: Hex) => void) {
  const config = await settings();
  if (!config.live) throw new Error("Live payments disabled.");
  if (!config.agent) throw new Error("Create or connect an agent wallet before creating a task.");
  const task = await call<Task>("/api/chain", { method: "POST", body: input });
  const { account, client, wallet, confirm } = await connect(provider, () => {});
  if (owner !== account || account === config.agent) throw new Error("Use the connected owner wallet, distinct from the agent.");
  const token = { address: config.token, abi: erc20Abi };
  const budget = BigInt(task.budget);
  if (await client.readContract({ ...token, functionName: "balanceOf", args: [account] }) < budget) throw new Error("Not enough MockUSDC for this budget.");
  if (await client.readContract({ ...token, functionName: "allowance", args: [account, config.mandate] }) < budget) {
    const hash = await wallet.writeContract({ ...token, account, functionName: "approve", args: [config.mandate, budget] });
    show(hash);
    await confirm(hash);
  }
  // A user's own agent starts empty, and it pays the gas for each purchase. The owner tops it up here, once it runs low.
  if (config.dedicated) {
    const quoted = await client.getGasPrice() * PAY_GAS * BigInt(task.count);
    const needed = quoted > MIN_AGENT_GAS ? quoted : MIN_AGENT_GAS;
    if (await client.getBalance({ address: config.agent }) < needed) {
      const hash = await wallet.sendTransaction({ account, to: config.agent, value: needed * BigInt(4) });
      show(hash);
      await confirm(hash);
    }
  }
  const { request } = await client.simulateContract({ address: config.mandate, abi: mandateAbi, account, functionName: "createMandate",
    args: [config.channelId, config.agent, budget, BigInt(task.tier1Budget!), BigInt(task.tier2Budget!), task.count, BigInt(input.hours!) * BigInt(3600)] });
  const hash = await wallet.writeContract(request);
  show(hash);
  const tx = await confirm(hash);
  const event = parseEventLogs({ abi: mandateAbi, eventName: "MandateCreated", logs: tx.logs }).find(e =>
    e.address.toLowerCase() === config.mandate.toLowerCase() && e.args.owner === account && e.args.agent === config.agent);
  if (!event) throw new Error("Mandate event missing. Check BaseScan before retrying.");
  return { ...input, creationHash: hash, mandateId: String(event.args.id) };
}

export async function review(id: bigint, buyer: string, positive: boolean, provider: EIP1193Provider, show: (text: string) => void) {
  const config = await settings();
  if (!config.live) throw new Error("Live payments disabled.");
  const { account, client, wallet, confirm } = await connect(provider, show);
  if (account !== buyer) throw new Error("Connect the original buyer wallet.");
  const { request } = await client.simulateContract({ address: config.receipt, abi: receiptAbi, account, functionName: "review", args: [id, positive] });
  const hash = await wallet.writeContract(request);
  show(hash);
  await confirm(hash);
  return hash;
}
