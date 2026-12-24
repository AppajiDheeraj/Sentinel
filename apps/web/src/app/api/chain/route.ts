import { assignedAgent, agentAddressIfConfigured } from "../../../server/agent-wallet";
import { maxUint256 } from "viem";
import { readRefund } from "../../../refund";
import { chainClient, contractAddress } from "@sentinel/engine/config";
import { mandateAbi } from "@sentinel/engine/sentinel-abi";
import { api, dashboard, DashboardError, mandateScope, requireOwner } from "../../../server/dashboard";
import { parseDetails } from "../../../server/task-input";

export async function GET(request: Request) {
  return api(async () => {
    const wallet = await requireOwner();
    const mandate = contractAddress("MANDATE");
    const live = process.env.SENTINEL_LIVE_PAYMENTS === "true";
    const id = new URL(request.url).searchParams.get("mandateId");
    if (id !== null) {
      if (!/^[1-9]\d{0,77}$/.test(id) || BigInt(id) > maxUint256) throw new DashboardError("Invalid mandate ID.", 422);
      try {
        const refund = await readRefund(await chainClient(), mandate, BigInt(id));
        if (refund.owner !== wallet) throw new DashboardError("Mandate not found.", 404);
        return { ...refund, live };
      } catch (error) {
        if (error instanceof DashboardError) throw error;
        throw new DashboardError("Could not check the refundable balance on Base Sepolia.", 503);
      }
    }
    const channel = process.env.SLACK_CHANNEL_ID ?? "web";
    const token = contractAddress("TOKEN");
    if (live) {
      const client = await chainClient();
      const read = (functionName: "token" | "registry") => client.readContract({ address: mandate, abi: mandateAbi, functionName });
      if (await read("token") !== token || await read("registry") !== contractAddress("REGISTRY")) {
        throw new DashboardError("Token or registry does not match the mandate.", 503);
      }
    }
    const own = await assignedAgent(wallet);
    return { live, agent: own ?? agentAddressIfConfigured() ?? null, dedicated: !!own, token, mandate, receipt: contractAddress("RECEIPT"), channelId: mandateScope(wallet, channel) };
  });
}

export async function POST(request: Request) {
  return api(async () => {
    await dashboard();
    return parseDetails(await request.json());
  }, request);
}
