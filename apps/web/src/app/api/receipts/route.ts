import { api, dashboard, DashboardError } from "../../../server/dashboard";
import { readReceipts, updateReceipt, type Review } from "../../../server/trust";

export async function GET() {
  return api(async () => {
    const { bot } = await dashboard();
    return { receipts: await readReceipts(bot.getState()) };
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const { bot } = await dashboard();
    const { id, action, stars, tags, comment } = await request.json() as Record<string, unknown>;
    let change: "mint" | "demote" | Review | undefined;
    if (action === "mint" || action === "demote") change = action;
    else if (action === "review" && typeof stars === "number" && Number.isInteger(stars) && stars >= 1 && stars <= 5
      && Array.isArray(tags) && tags.every(tag => typeof tag === "string" && tag.length <= 40) && tags.length <= 6
      && typeof comment === "string" && comment.length <= 200) change = { stars, tags, comment: comment.trim() };
    if (typeof id !== "string" || !change) throw new DashboardError("Choose a receipt and give one to five stars.", 422);
    if (!await updateReceipt(bot.getState(), id, change)) throw new DashboardError("Receipt not found.", 404);
    return { receipts: await readReceipts(bot.getState()) };
  }, request);
}
