import { agentAddressIfConfigured, assignedAgent, setAgentWallet } from "../../../../server/agent-wallet";
import { api, DashboardError, requireOwner } from "../../../../server/dashboard";

export async function GET() {
  return api(async () => ({
    address: await assignedAgent(await requireOwner()),
    demo: agentAddressIfConfigured(),
  }));
}

export async function POST(request: Request) {
  return api(async () => {
    const owner = await requireOwner();
    const { action, privateKey } = await request.json();
    if (action !== "create" && action !== "connect") throw new DashboardError("Choose Create or Connect agent wallet.", 422);
    return { address: await setAgentWallet(owner, action, privateKey) };
  }, request);
}
