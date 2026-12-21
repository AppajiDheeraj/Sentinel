import { formatUnits, isAddress, maxUint256, parseUnits } from "viem";

export type Task = {
  description: string;
  budget: string;
  cap: string;
  count: number;
  expiresAt: number;
  vendors: { name: string; wallet: `0x${string}` }[];
  mandateId?: string;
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

export function parseTask(values: Record<string, string>, confirmed: boolean, now: number) {
  const errors: Record<string, string> = {};
  const description = values.description?.trim();
  const budget = dollars(values.budget);
  const cap = dollars(values.cap);
  const count = Number(values.count);
  const hours = Number(values.hours);
  const mandateId = values.mandateId?.trim();

  if (!description || description.length > 1000) errors.description = "Enter a task of up to 1,000 characters.";
  if (!budget || budget <= 0) errors.budget = "Enter a positive USDC amount with up to six decimals.";
  if (!cap || cap <= 0 || (budget !== undefined && cap > budget)) errors.cap = "Enter a positive amount at or below the budget.";
  if (!Number.isInteger(count) || count < 1 || count > 65535) errors.count = "Enter a whole number between 1 and 65,535.";
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) errors.hours = "Enter a whole number of hours between 1 and 720.";
  if (mandateId && (!/^\d{1,78}$/.test(mandateId) || BigInt(mandateId) === BigInt(0) || BigInt(mandateId) > maxUint256)) {
    errors.mandateId = "Enter a positive contract mandate ID.";
  }

  const vendors: Task["vendors"] = [];
  const entries = values.vendors?.trim().split(/\r?\n/).filter(line => line.trim()) ?? [];
  if (!entries.length || entries.length > 20) errors.vendors = "Enter between 1 and 20 vendors.";
  for (const entry of entries) {
    const [name, wallet, extra] = entry.split("|").map(part => part.trim());
    if (!name || name.length > 80 || !wallet || !isAddress(wallet) || /^0x0{40}$/i.test(wallet) || extra !== undefined) {
      errors.vendors = "Use one Vendor name | 0xWallet line per vendor.";
      break;
    }
    if (vendors.some(vendor => vendor.wallet.toLowerCase() === wallet.toLowerCase())) {
      errors.vendors = "Each approved wallet must be unique.";
      break;
    }
    vendors.push({ name, wallet });
  }
  if (!confirmed) errors.confirm = "Confirm that the full wallet addresses were checked.";

  if (Object.keys(errors).length || !description || !budget || !cap) return { errors };
  const task: Task = {
    description, budget: String(budget), cap: String(cap), count,
    expiresAt: now + hours * 3_600_000, vendors, mandateId,
  };
  return { task };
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
