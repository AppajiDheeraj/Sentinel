import { api, DashboardError, requireOwner } from "../../../server/dashboard";
import { readVendor, readVendors } from "../../../server/trust";

export async function GET(request: Request) {
  return api(async () => {
    await requireOwner();
    const query = new URL(request.url).searchParams;
    const id = query.get("id");
    if (id) {
      const vendor = await readVendor(id);
      if (!vendor) throw new DashboardError("Vendor not found.", 404);
      return { vendor };
    }
    return { vendors: await readVendors(query.has("refresh")) };
  });
}
