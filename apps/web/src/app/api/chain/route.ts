import { keccak256, maxUint256, toHex } from "viem";
import { readRefund } from "../../../refund";
import { agentAddress, chainClient, contractAddress } from "@sentinel/engine/config";
import { mandateAbi } from "@sentinel/engine/sentinel-abi";
import { api, dashboard, DashboardError, requireOwner } from "../../../server/dashboard";
import { parseDetails } from "../../../server/task-input";

export async function GET(request: Request) {
  return api(async () => {
    await requireOwner();
    const mandate = contractAddress("MANDATE");
    const live = process.env.SENTINEL_LIVE_PAYMENTS === "true";
    const id = new URL(request.url).searchParams.get("mandateId");
    if (id !== null) {
      if (!/^[1-9]\d{0,77}$/.test(id) || BigInt(id) > maxUint256) throw new DashboardError("Invalid mandate ID.", 422);
      try {
        return { ...await readRefund(await chainClient(), mandate, BigInt(id)), live };
      } catch {
        throw new DashboardError("Could not check the refundable balance on Base Sepolia.", 503);
      }
    }
    const { channel } = await dashboard();
    const token = contractAddress("TOKEN");
    if (live) {
      const client = await chainClient();
      const read = (functionName: "token" | "registry") => client.readContract({ address: mandate, abi: mandateAbi, functionName });
      if (await read("token") !== token || await read("registry") !== contractAddress("REGISTRY")) {
        throw new DashboardError("Token or registry does not match the mandate.", 503);
      }
    }
    return { live, agent: agentAddress(), token, mandate, receipt: contractAddress("RECEIPT"), channelId: keccak256(toHex(channel)) };
  });
}

export async function POST(request: Request) {
  return api(async () => {
    await dashboard();
    return parseDetails(await request.json());
  }, request);
}
