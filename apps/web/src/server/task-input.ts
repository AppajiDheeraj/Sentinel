import { dollars, parseTaskDetails, usdcDecimal, type Task } from "@sentinel/engine/purchases";
import { DashboardError } from "./dashboard";

// Dashboard forms reuse the Slack setup validators, so both clients accept exactly the same limits.

export type TaskInput = {
  budget?: string; creationHash?: string; description?: string; cap?: string; count?: string; hours?: string; mandateId?: string; autoPayLimit?: string;
  /** The order the owner reviewed, as returned by /api/tasks/order. */
  order?: unknown;
  trustedOnly?: boolean; tier2Budget?: string; tier1Budget?: string;
};

export class InputError extends DashboardError {
  readonly errors: Record<string, string>;
  constructor(errors: Record<string, string>) {
    super(Object.values(errors)[0] ?? "Check the form.", 422);
    this.errors = errors;
  }
}

const text = (value: unknown) => typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);

export function parseDetails(input: TaskInput, keepExpiry?: number) {
  const hours = text(input.hours).trim();
  const tierCaps = input.budget !== undefined;
  const trustedOnly = input.trustedOnly === true || (tierCaps && (!input.tier1Budget || dollars(input.tier1Budget) === BigInt(0)));
  const tier2 = dollars(text(input.tier2Budget));
  const tier1 = trustedOnly ? BigInt(0) : dollars(text(input.tier1Budget));
  const budgetErrors: Record<string, string> = {};
  const amountMessage = "Enter a positive USDC amount with up to six decimals.";
  if (!tier2) budgetErrors.tier2Budget = amountMessage;
  if (!trustedOnly && !tier1) budgetErrors.tier1Budget = amountMessage;
  // The task total is what the tiers allow together.
  const total = tier2 && tier1 !== undefined ? usdcDecimal(String(tier2 + tier1)) : "";
  const budget = dollars(text(input.budget));
  if (tierCaps && (!budget || (tier1 ?? 0) > budget || (tier2 ?? 0) > budget)) budgetErrors.budget = "Budget must cover each tier cap.";
  const parsed = parseTaskDetails({
    description: text(input.description), budget: tierCaps ? text(input.budget) : total, cap: tierCaps && tier1 !== undefined && tier2 ? usdcDecimal(String(tier1 > tier2 ? tier1 : tier2)) : text(input.cap), count: text(input.count),
    // Editing a task may leave the duration blank to keep its current expiry.
    hours: keepExpiry !== undefined && !hours ? "1" : hours, mandateId: text(input.mandateId),
  });
  if (!parsed.details || !tier2 || Object.keys(budgetErrors).length) {
    const { budget: _total, ...errors }: Record<string, string> = parsed.errors ?? {};
    throw new InputError({ ...budgetErrors, ...errors });
  }
  const { hours: duration, ...details } = parsed.details;
  const expiresAt = keepExpiry !== undefined && !hours ? keepExpiry : Date.now() + duration * 3_600_000;
  const auto = text(input.autoPayLimit).trim();
  const limit = auto ? dollars(auto) : undefined;
  if ((auto && limit === undefined) || (limit !== undefined && (limit <= 0 || limit > BigInt(details.cap)))) {
    throw new InputError({ autoPayLimit: "Enter a positive automatic limit at or below the task payment cap." });
  }
  return { ...details, tierCaps, autoPayLimit: limit?.toString(), mandateId: details.mandateId || undefined, expiresAt,
    trustedOnly, tier2Budget: String(tier2), tier1Budget: String(tier1) };
}

export function patchTaskDetails(task: Task, input: TaskInput) {
  const fields = ["description", "cap", "count", "hours", "mandateId", "autoPayLimit", "trustedOnly", "tier2Budget", "tier1Budget"];
  if (fields.every(key => !Object.hasOwn(input, key))) return {};
  const details = parseDetails({
    description: task.description, cap: usdcDecimal(task.cap),
    count: String(task.count), mandateId: task.mandateId, autoPayLimit: task.autoPayLimit ? usdcDecimal(task.autoPayLimit) : "",
    trustedOnly: !!task.trustedOnly, tier2Budget: usdcDecimal(task.tier2Budget ?? task.budget),
    // Turning off "Tier 2 only" asks for a Tier 1 budget again.
    tier1Budget: task.trustedOnly ? "" : usdcDecimal(task.tier1Budget ?? task.budget), ...input,
  }, task.expiresAt);
  // The stored order belongs to the old text.
  return details.description === task.description ? details : { ...details, order: undefined, request: undefined };
}
