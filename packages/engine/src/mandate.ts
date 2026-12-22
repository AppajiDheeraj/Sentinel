import {
  BaseError, ContractFunctionRevertedError, RpcRequestError, createPublicClient,
  http, isAddress, maxUint256, parseAbi, toFunctionSelector, zeroHash,
} from "viem";
import type { PaymentQuote } from "./purchases";

export function parseQuote(request: string) {
  const [line] = request.split("\n");
  if (!/^quote\b/i.test(line)) return { kind: "plan" } as const;

  const [, payee, amount, extra] = line.trim().split(/\s+/);
  if (!payee || !isAddress(payee) || !amount || !/^[0-9]{1,78}$/.test(amount)
    || BigInt(amount) > maxUint256 || extra) {
    return { kind: "invalid" } as const;
  }
  return { kind: "quote", payee, amount } as const;
}

type Quote = Extract<ReturnType<typeof parseQuote>, { kind: "quote" }>;
const abi = parseAbi([
  "function checkPayment(uint256 id, address to, uint256 amount) view returns (bool ok, uint8 reason)",
]);
const refusals = [
  "", "No such mandate", "Mandate paused", "Mandate ended", "Mandate expired",
  "Payee is outside the mandate", "Amount is zero", "Per-payment cap exceeded",
  "Payment count limit reached", "Mandate budget exceeded",
];

export async function checkMandate(quote: Quote) {
  const { SENTINEL_RPC_URL: rpc, SENTINEL_MANDATE_ADDRESS: address, SENTINEL_MANDATE_ID: id } = process.env;
  if (!rpc || !address || !isAddress(address) || !id || !/^[0-9]{1,78}$/.test(id)
    || BigInt(id) === BigInt(0) || BigInt(id) > maxUint256) {
    return "Contract check unavailable. Configure a valid RPC URL, contract address, and mandate ID.";
  }

  try {
    const client = createPublicClient({ transport: http(rpc, { timeout: 8_000, retryCount: 0 }) });
    const [ok, reason] = await client.readContract({
      address, abi, functionName: "checkPayment",
      args: [BigInt(id), quote.payee, BigInt(quote.amount)],
    });
    if (ok && reason === 0) return "The quote passes the current mandate checks.";
    if (!ok && refusals[reason]) return `Contract refused the quote. ${refusals[reason]}.`;
  } catch {
    return "Contract check unavailable. The RPC call failed.";
  }
  return "Contract check unavailable. The contract returned an unexpected verdict.";
}

// The demo invokes pay through eth_call after approval. The contract remains the source of the verdict.
const paymentAbi = parseAbi([
  "function pay(uint256 id, address to, uint256 amount, bytes32 reasonHash)",
  "error NoSuchMandate()",
  "error MandatePausedError()",
  "error MandateEndedError()",
  "error MandateExpired()",
  "error PayeeNotInMandate()",
  "error ZeroAmount()",
  "error OverPaymentCap()",
  "error PaymentLimitReached()",
  "error OverBudget()",
  "error NotAgent()",
]);

export async function simulatePayment(quote: PaymentQuote, mandateId?: string, demo = false) {
  const { SENTINEL_RPC_URL: rpc, SENTINEL_MANDATE_ADDRESS: address, SENTINEL_AGENT_ADDRESS: account } = process.env;
  const id = mandateId || process.env.SENTINEL_MANDATE_ID;
  if (!rpc || !address || !isAddress(address) || !account || !isAddress(account)
    || !id || !/^\d{1,78}$/.test(id) || BigInt(id) === BigInt(0) || BigInt(id) > maxUint256) {
    return { status: "unavailable", message: "Configure the RPC, mandate contract, mandate ID, and agent address." } as const;
  }

  try {
    const client = createPublicClient({ transport: http(rpc, { timeout: 8_000, retryCount: 0 }) });
    if (demo) {
      const chain = await client.getChainId();
      const local = ["127.0.0.1", "localhost", "[::1]"].includes(new URL(rpc).hostname);
      if (chain !== 84532 && !(local && chain === 31337)) {
        return { status: "unavailable", message: "Use Base Sepolia or a local demo chain (31337)." } as const;
      }
    }
    const code = await client.getCode({ address });
    if (!code || code === "0x") return { status: "unavailable", message: "No contract was found at the configured address." } as const;
    await client.simulateContract({
      address, account, abi: paymentAbi, functionName: "pay",
      args: [BigInt(id), quote.payee, BigInt(quote.amount), zeroHash],
    });
    return { status: "passed", message: "The contract accepted the simulated payment." } as const;
  } catch (error) {
    const revert = error instanceof BaseError
      ? error.walk(cause => cause instanceof ContractFunctionRevertedError
        || (cause instanceof RpcRequestError && typeof cause.data === "string" && /^0x[\da-f]{8}$/i.test(cause.data)))
      : undefined;
    if (revert instanceof ContractFunctionRevertedError || revert instanceof RpcRequestError) {
      const selector = revert instanceof RpcRequestError ? revert.data : undefined;
      const code = revert instanceof ContractFunctionRevertedError ? revert.data?.errorName
        : paymentAbi.find(item => item.type === "error" && toFunctionSelector(`${item.name}()`) === selector)?.name;
      return { status: "rejected", code, message: `The contract refused the simulated payment${code ? ` (${code})` : ""}.` } as const;
    }
    return { status: "unavailable", message: "The contract RPC call failed." } as const;
  }
}
