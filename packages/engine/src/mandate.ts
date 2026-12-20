import { createPublicClient, http, isAddress, maxUint256, parseAbi } from "viem";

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
