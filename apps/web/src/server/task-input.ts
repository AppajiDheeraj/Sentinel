import { addVendor, parseTaskDetails, usdc, type Task } from "@sentinel/engine/purchases";
import { DashboardError } from "./dashboard";

// Dashboard forms reuse the Slack setup validators, so both clients accept exactly the same limits.

export type TaskInput = {
  description?: string; budget?: string; cap?: string; count?: string; hours?: string; mandateId?: string;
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
  return { ...details, mandateId: details.mandateId || undefined, expiresAt };
}

export function describeChange(before: Task, after: Task) {
  const changes = [
    before.description !== after.description && "description",
    before.budget !== after.budget && `budget ${usdc(after.budget)}`,
    before.cap !== after.cap && `per-payment cap ${usdc(after.cap)}`,
    before.count !== after.count && `${after.count} allowed payments`,
    before.expiresAt !== after.expiresAt && "active duration",
    before.mandateId !== after.mandateId && "mandate ID",
    JSON.stringify(before.vendors) !== JSON.stringify(after.vendors) && `${after.vendors.length} approved vendors`,
  ].filter(Boolean);
  return changes.length ? `Updated ${changes.join(", ")}.` : "No changes.";
}
