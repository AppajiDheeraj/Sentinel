import { formatUnits, isAddress, maxUint256, parseUnits } from "viem";

export type Task = {
  description: string;
  budget: string;
  cap: string;
  count: number;
  expiresAt: number;
  vendors: { name: string; wallet: `0x${string}` }[];
  mandateId?: string;
  autoPayLimit?: string;
};

export function dollars(raw: string | undefined) {
  if (!raw || !/^\d{1,18}(?:\.\d{1,6})?$/.test(raw.trim())) return undefined;
  return parseUnits(raw.trim(), 6);
}

export function usdcDecimal(units: string) {
  return formatUnits(BigInt(units), 6);
}

export function usdc(units: string) {
  return `${usdcDecimal(units)} USDC`;
}

export function parseTaskDetails(values: Record<string, string>) {
  const errors: Record<string, string> = {};
  const description = values.description?.trim();
  const budget = dollars(values.budget);
  const cap = dollars(values.cap);
  const count = Number(values.count);
  const hours = Number(values.hours);
  const mandateId = values.mandateId?.trim();

  if (!description || /[\r\n]/.test(description) || description.length > 150) {
    errors.description = "Enter a one-line task description of up to 150 characters.";
  }
  if (!budget || budget <= 0) errors.budget = "Enter a positive USDC amount with up to six decimals.";
  if (!cap || cap <= 0 || (budget !== undefined && cap > budget)) errors.cap = "Enter a positive amount at or below the budget.";
  if (!Number.isInteger(count) || count < 1 || count > 65535) errors.count = "Enter a whole number between 1 and 65,535.";
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) errors.hours = "Enter a whole number of hours between 1 and 720.";
  if (mandateId && (!/^\d{1,78}$/.test(mandateId) || BigInt(mandateId) === BigInt(0) || BigInt(mandateId) > maxUint256)) {
    errors.mandateId = "Enter a positive contract mandate ID.";
  }

  if (Object.keys(errors).length || !description || !budget || !cap) return { errors };
  return { details: { description, budget: String(budget), cap: String(cap), count, hours, mandateId } };
}

export type TaskDetails = NonNullable<ReturnType<typeof parseTaskDetails>["details"]>;

export function addVendor(vendors: Task["vendors"], values: Record<string, string>) {
  const name = values.vendorName?.trim();
  const wallet = values.vendorWallet?.trim();
  const errors: Record<string, string> = {};
  if (!name || /[\r\n]/.test(name) || name.length > 80) errors.vendorName = "Enter a vendor name up to 80 characters.";
  if (!wallet || !isAddress(wallet) || /^0x0{40}$/i.test(wallet)) {
    errors.vendorWallet = "Enter the vendor’s full Ethereum wallet address.";
  } else if (vendors.some(vendor => vendor.wallet.toLowerCase() === wallet.toLowerCase())) {
    errors.vendorWallet = "This wallet is already on the list.";
  }
  if (vendors.length >= 20) errors.vendorWallet = "Each task supports up to 20 vendors.";
  if (Object.keys(errors).length || !name || !wallet || !isAddress(wallet)) return { errors };
  return { vendors: [...vendors, { name, wallet }] };
}

export type PaymentQuote = { payee: `0x${string}`; amount: string };

export function parsePaymentQuote(request: string): PaymentQuote | undefined {
  const [, payee, amount, extra] = request.split("\n")[0].trim().split(/\s+/);
  const units = dollars(amount);
  if (!payee || !isAddress(payee) || !units || units <= 0 || extra) return;
  return { payee, amount: String(units) };
}

export function threadRefusal(task: Task, quote: PaymentQuote, now: number) {
  if (now >= task.expiresAt) return "The thread has expired.";
  if (!task.vendors.some(vendor => vendor.wallet.toLowerCase() === quote.payee.toLowerCase())) {
    return "The requested wallet is outside this thread's approved vendor list.";
  }
  if (BigInt(quote.amount) > BigInt(task.cap) || BigInt(quote.amount) > BigInt(task.budget)) {
    return "The amount exceeds this thread's spending limits.";
  }
}
