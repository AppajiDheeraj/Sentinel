import { keccak256, parseEventLogs, toHex, type Hex } from "viem";
import { agentAddress, chainClient, contractAddress } from "@sentinel/engine/config";
import { mandateAbi } from "@sentinel/engine/sentinel-abi";
import { registryVendors } from "@sentinel/engine/registry";
import { api, dashboard, DashboardError } from "../../../server/dashboard";
import { parseDetails, type TaskInput } from "../../../server/task-input";
import { listTasks, publishTask } from "../../../server/tasks";

export async function GET() {
  return api(async () => {
    const { bot, channel } = await dashboard();
    return { tasks: await listTasks(bot, channel) };
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const { bot, owner, channel } = await dashboard();
    const input = await request.json() as TaskInput;
    const task = { ...parseDetails(input), vendors: await registryVendors() };
    if (process.env.SENTINEL_LIVE_PAYMENTS === "true") {
      if (!task.tierCaps || !task.mandateId || !/^0x[0-9a-f]{64}$/i.test(input.creationHash ?? "")) throw new DashboardError("Create a mandate with your wallet.", 422);
      const client = await chainClient();
      const tx = await client.getTransactionReceipt({ hash: input.creationHash as Hex });
      const address = contractAddress("MANDATE");
      const event = parseEventLogs({ abi: mandateAbi, eventName: "MandateCreated", logs: tx.logs })
        .find(log => log.address.toLowerCase() === address.toLowerCase() && String(log.args.id) === task.mandateId)?.args;
      if (!event || tx.status !== "success" || event.agent !== agentAddress() || event.channelId !== keccak256(toHex(channel)) ||
          event.budget !== BigInt(task.budget) || event.tier1Cap !== BigInt(task.tier1Budget) || event.tier2Cap !== BigInt(task.tier2Budget) ||
          event.maxPayments !== task.count || Number(event.expiresAt) * 1000 <= Date.now()) throw new DashboardError("Mandate does not match this task.", 422);
      Object.assign(task, { buyer: event.owner, creationHash: tx.transactionHash, expiresAt: Number(event.expiresAt) * 1000 });
    } else if (input.creationHash) throw new DashboardError("Live payments disabled.", 422);
    if (!input.creationHash) return { id: await publishTask(bot, channel, owner, task, "web") };

    // A lost dashboard response must not start another automatic order for the same deposit.
    const store = bot.getState();
    const key = "sentinel:creation:" + input.creationHash.toLowerCase();
    const lock = await store.acquireLock(key + ":lock", 60_000);
    if (!lock) throw new DashboardError("This mandate is being saved. Check your task list.", 409);
    try {
      const existing = await store.get<string>(key);
      if (existing) return { id: existing };
      const id = await publishTask(bot, channel, owner, task, "web");
      await store.set(key, id, 31 * 86400000);
      return { id };
    } finally {
      await store.releaseLock(lock);
    }
  }, request);
}
