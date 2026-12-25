import { isAddress } from "viem";
import { api, DashboardError, requireOwner } from "../../../../server/dashboard";
import { curatorAccess, decide } from "../../../../server/curator";

export async function GET() {
  return api(async () => ({ curator: !!await curatorAccess(await requireOwner()) }));
}

export async function POST(request: Request) {
  return api(async () => {
    const access = await curatorAccess(await requireOwner());
    if (!access) throw new DashboardError("Only the registry curator can review applications.", 403);
    const body = await request.json().catch(() => null);
    const { wallet, id, action } = body ?? {};
    if (typeof wallet !== "string" || !isAddress(wallet) || typeof id !== "string" ||
        !["prepare", "approve", "reject"].includes(action)) throw new DashboardError("Invalid review request.", 422);
    return decide(access, { wallet, id, action });
  }, request);
}
