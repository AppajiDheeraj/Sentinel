import { sellers } from "@sentinel/engine/sellers";
import { api, dashboard, DashboardError } from "../../../server/dashboard";
import { demoteVendor, readVendors } from "../../../server/trust";

export async function GET() {
  return api(async () => {
    const { bot } = await dashboard();
    return { vendors: await readVendors(bot.getState()) };
  });
}

/** Demote a vendor. `ref` names the run it came from, so one failed order counts once. */
export async function POST(request: Request) {
  return api(async () => {
    const { bot } = await dashboard();
    const { id, ref } = await request.json() as { id?: string; ref?: unknown };
    const seller = sellers.find(seller => seller.id === id);
    if (!seller || (ref !== undefined && (typeof ref !== "string" || ref.length > 100))) {
      throw new DashboardError("Choose a vendor to demote.", 422);
    }
    await demoteVendor(bot.getState(), seller.id, ref as string | undefined);
    return { vendors: await readVendors(bot.getState()) };
  }, request);
}
