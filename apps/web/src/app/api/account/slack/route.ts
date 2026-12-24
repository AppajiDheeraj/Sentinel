import { claimSlackLink, slackMember, validToken } from "../../../../server/accounts";
import { api, DashboardError, requireOwner } from "../../../../server/dashboard";

export async function GET() {
  return api(async () => ({ linked: Boolean(await slackMember(await requireOwner())) }));
}

export async function POST(request: Request) {
  return api(async () => {
    const wallet = await requireOwner();
    const { token } = await request.json();
    if (!validToken(token)) throw new DashboardError("Get a fresh link from Sentinel Home in Slack.", 422);
    const error = await claimSlackLink(token, wallet);
    if (error) throw new DashboardError(error, 409);
    return { linked: true };
  }, request);
}
