import { requestedAutoLimit } from "./negotiation";
import { addVendor, dollars, parseTaskDetails, usdcDecimal, type Task } from "@sentinel/engine/purchases";
import { DashboardError } from "./dashboard";

// Dashboard forms reuse the Slack setup validators, so both clients accept exactly the same limits.

export type TaskInput = {
  description?: string; budget?: string; cap?: string; count?: string; hours?: string; mandateId?: string; autoPayLimit?: string;
  vendors?: { name?: string; wallet?: string }[];
};

export class InputError extends DashboardError {
  constructor(readonly errors: Record<string, string>) {
    super(Object.values(errors)[0] ?? "Check the form.", 422);
  }
}

export function parseVendors(input: TaskInput["vendors"]) {
  if (!Array.isArray(input) || input.length === 0) throw new InputError({ vendors: "Add at least one approved vendor." });
  let vendors: Task["vendors"] = [];
  for (const [index, vendor] of input.entries()) {
    const result = addVendor(vendors, { vendorName: String(vendor?.name ?? ""), vendorWallet: String(vendor?.wallet ?? "") });
    if (!result.vendors) {
      throw new InputError(Object.fromEntries(Object.entries(result.errors).map(([field, error]) => [`${field}_${index}`, error])));
    }
    vendors = result.vendors;
  }
  return vendors;
}

const text = (value: unknown) => typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);

export function parseDetails(input: TaskInput, keepExpiry?: number) {
  const hours = text(input.hours).trim();
  const parsed = parseTaskDetails({
    description: text(input.description), budget: text(input.budget), cap: text(input.cap), count: text(input.count),
    // Editing a task may leave the duration blank to keep its current expiry.
    hours: keepExpiry !== undefined && !hours ? "1" : hours, mandateId: text(input.mandateId),
  });
  if (!parsed.details) throw new InputError(parsed.errors);
  const { hours: duration, ...details } = parsed.details;
  const expiresAt = keepExpiry !== undefined && !hours ? keepExpiry : Date.now() + duration * 3_600_000;
  const auto = text(input.autoPayLimit).trim();
  const limit = auto ? dollars(auto) : keepExpiry === undefined ? requestedAutoLimit(details.description) : undefined;
  if ((auto && limit === undefined) || (limit !== undefined && (limit <= 0 || limit > BigInt(details.cap)))) {
    throw new InputError({ autoPayLimit: "Enter a positive automatic limit at or below the task payment cap." });
  }
  return { ...details, autoPayLimit: limit?.toString(), mandateId: details.mandateId || undefined, expiresAt };
}

export function patchTaskDetails(task: Task, input: TaskInput) {
  if (["description", "budget", "cap", "count", "hours", "mandateId", "autoPayLimit"].every(key => !Object.hasOwn(input, key))) return {};
  return parseDetails({
    description: task.description, budget: usdcDecimal(task.budget), cap: usdcDecimal(task.cap),
    count: String(task.count), mandateId: task.mandateId, autoPayLimit: task.autoPayLimit ? usdcDecimal(task.autoPayLimit) : "", ...input,
  }, task.expiresAt);
}
