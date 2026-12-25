import { api, clientIp, DashboardError } from "../../../../server/dashboard";
import { registerVendor } from "../../../../server/vendor-registration";

export const maxDuration = 30;

/** Public: a vendor has no Sentinel account yet. */
export async function POST(request: Request) {
  return api(async () => {
    const body = await request.text();
    if (body.length > 16_384) throw new DashboardError("This registration is too large.", 413);
    let input: unknown;
    try { input = JSON.parse(body); } catch { throw new DashboardError("Send JSON.", 400); }
    return registerVendor(input, clientIp(request));
  }, request);
}
