import { countWithin } from "../../../../server/accounts";
import { api, DashboardError, requireOwner } from "../../../../server/dashboard";
import { readOrder } from "../../../../server/orders";

export const maxDuration = 30;
const window = 10 * 60_000;

/** Show the owner what Sentinel understood before they create a task. */
export async function POST(request: Request) {
  return api(async () => {
    const wallet = await requireOwner();
    const { text } = await request.json() as { text?: unknown };
    if (!await countWithin(`sentinel:order-checks:${wallet}:${Math.floor(Date.now() / window)}`, 100, window)) throw new DashboardError("Too many order checks. Try again in ten minutes.", 429);
    return readOrder(text);
  }, request);
}
