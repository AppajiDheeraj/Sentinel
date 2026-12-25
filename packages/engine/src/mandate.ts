import {
  BaseError, ContractFunctionRevertedError, RpcRequestError,
  isAddress, maxUint256, toFunctionSelector, zeroHash,
} from "viem";
import { mandateAbi as abi } from "@sentinel/engine/sentinel-abi";
import { agentAddress, chainClient, ConfigError, contractAddress } from "@sentinel/engine/config";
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
export const refusals = [
  "", "No such mandate", "Mandate paused", "Mandate ended", "Mandate expired",
  "Vendor not eligible", "Vendor tier not allowed", "Amount is zero", "Tier cap exceeded",
  "Payment count limit reached", "Mandate budget exceeded",
];

const errors = ["", "NoSuchMandate", "MandatePausedError", "MandateEndedError", "MandateExpired",
  "VendorNotEligible", "TierNotAllowed", "ZeroAmount", "OverTierCap", "PaymentLimitReached", "OverBudget"];

/** What the mandate can still pay out, read from the contract. */
export async function leftToSpend(id: string) {
  return String(await (await chainClient()).readContract({ address: contractAddress("MANDATE"), abi, functionName: "remaining", args: [BigInt(id)] }));
}

export async function checkMandate(quote: Quote) {
  const id = process.env.SENTINEL_MANDATE_ID;
  if (!id || !/^[0-9]{1,78}$/.test(id)
    || BigInt(id) === BigInt(0) || BigInt(id) > maxUint256) {
    return "Contract check unavailable. Configure a valid RPC URL, contract address, and mandate ID.";
  }

  try {
    const address = contractAddress("MANDATE");
    const client = await chainClient();
    const [ok, reason] = await client.readContract({
      address, abi, functionName: "checkPayment",
      args: [BigInt(id), quote.payee, BigInt(quote.amount)],
    });
    if (ok && reason === 0) return "The quote passes the current mandate checks.";
    if (!ok && refusals[reason]) return `Contract refused the quote. ${refusals[reason]}.`;
  } catch (error) {
    if (error instanceof ConfigError) return error.message;
    return "Contract check unavailable. The RPC call failed.";
  }
  return "Contract check unavailable. The contract returned an unexpected verdict.";
}

// The demo invokes pay through eth_call after approval. The contract remains the source of the verdict.
export async function simulatePayment(quote: PaymentQuote, mandateId?: string, agent?: string) {
  const id = mandateId || process.env.SENTINEL_MANDATE_ID;
  if (!id || !/^\d{1,78}$/.test(id) || BigInt(id) === BigInt(0) || BigInt(id) > maxUint256) {
    return { status: "unavailable", message: "Configure the RPC, mandate contract, mandate ID, and agent address." } as const;
  }

  try {
    const account = (agent as `0x${string}` | undefined) ?? agentAddress();
    const address = contractAddress("MANDATE");
    const client = await chainClient();
    const code = await client.getCode({ address });
    if (!code || code === "0x") return { status: "unavailable", message: "No contract was found at the configured address." } as const;
    await client.simulateContract({
      address, account, abi, functionName: "pay",
      args: [BigInt(id), quote.payee, BigInt(quote.amount), zeroHash],
    });
    return { status: "passed", message: "The contract accepted the simulated payment." } as const;
  } catch (error) {
    if (error instanceof ConfigError) return { status: "unavailable", message: error.message } as const;
    const revert = error instanceof BaseError
      ? error.walk(cause => cause instanceof ContractFunctionRevertedError
        || (cause instanceof RpcRequestError && typeof cause.data === "string" && /^0x[\da-f]{8}$/i.test(cause.data)))
      : undefined;
    if (revert instanceof ContractFunctionRevertedError || revert instanceof RpcRequestError) {
      const selector = revert instanceof RpcRequestError ? revert.data : undefined;
      const code = revert instanceof ContractFunctionRevertedError ? revert.data?.errorName
        : abi.filter(item => item.type === "error").find(item => toFunctionSelector(`${item.name}()`) === selector)?.name;
      const reason = code === "NotAgent" ? "Only the mandate agent can pay" : refusals[errors.indexOf(code ?? "")];
      return { status: "rejected", code, message: (reason || "The contract refused the simulated payment") + (code ? " (" + code + ")." : ".") } as const;
    }
    return { status: "unavailable", message: "The contract RPC call failed." } as const;
  }
}
