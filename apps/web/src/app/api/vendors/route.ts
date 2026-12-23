import { api, requireOwner } from "../../../server/dashboard";
import { readVendors } from "../../../server/trust";

export async function GET(request: Request) {
  return api(async () => {
    await requireOwner();
    return { vendors: await readVendors(new URL(request.url).searchParams.has("refresh")) };
  });
}
