// Trust tiers. Another team owns the scoring algorithm; this module only applies a vendor's current tier.
import { sellers, type SellerId } from "@sentinel/engine/sellers";
import { usdc, type Task } from "@sentinel/engine/purchases";

export type Tier = 0 | 1 | 2;
export const DEFAULT_TIER: Tier = 1;
export const TIERS: Record<Tier, { label: string; tone: "success" | "warn" | "danger"; blurb: string }> = {
  2: { label: "Tier 2 · Trusted", tone: "success", blurb: "Most credible. Uses the Tier 2 budget." },
  1: { label: "Tier 1 · Unproven", tone: "warn", blurb: "Not yet proven. Uses the Tier 1 budget, if the task allows it." },
  0: { label: "Tier 0 · Malicious", tone: "danger", blurb: "Never receives an order." },
};

export type Tiers = Record<SellerId, Tier>;
export type Spent = Partial<Record<Tier, bigint>>;

export const sellerByWallet = (wallet: string) => sellers.find(seller => seller.wallet === wallet.toLowerCase());

/** What a task may spend with one tier. Tasks saved before tiers existed share one budget. */
export function tierBudget(task: Task, tier: Tier) {
  if (tier === 0 || (tier === 1 && task.trustedOnly)) return BigInt(0);
  return BigInt((tier === 2 ? task.tier2Budget : task.tier1Budget) ?? task.budget);
}

export function tierRefusal(task: Task, wallet: string, amount: string, tiers: Tiers, spent: Spent = {}) {
  const seller = sellerByWallet(wallet);
  if (!seller) return "Vendor not eligible.";
  const tier = tiers[seller.id];
  if (tier === 0) return `${seller.name} is Tier 0 (malicious) and cannot receive an order.`;
  if (tier === 1 && task.trustedOnly) return `${seller.name} is Tier 1. This task only buys from Tier 2 vendors.`;
  const left = tierBudget(task, tier) - (task.tierCaps ? BigInt(0) : spent[tier] ?? BigInt(0));
  if (BigInt(amount) > left) {
    if (task.tierCaps) return `The amount exceeds the Tier ${tier} cap of ${usdc(String(left))}.`;
    return `The amount exceeds the ${usdc(String(left > BigInt(0) ? left : BigInt(0)))} left in this task's Tier ${tier} budget.`;
  }
}
