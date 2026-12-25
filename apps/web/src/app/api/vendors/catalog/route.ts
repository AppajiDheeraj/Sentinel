import { api, clientIp, DashboardError } from "../../../../server/dashboard";
import { previewCatalog } from "../../../../server/vendor-catalog";

export const maxDuration = 30;

export async function POST(request: Request) {
  return api(async () => {
    const body = await request.text();
    if (body.length > 4_096) throw new DashboardError("This request is too large.", 413);
    let input: unknown;
    try { input = JSON.parse(body); } catch { throw new DashboardError("Send JSON.", 400); }
    return previewCatalog(input, clientIp(request));
  }, request);
}
