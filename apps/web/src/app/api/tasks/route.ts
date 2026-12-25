import { after } from "next/server";
import { assignedAgent, agentAddressIfConfigured } from "../../../server/agent-wallet";
import { handleRequest } from "../../../server/requests";
import { parseEventLogs, type Hex } from "viem";
import { chainClient, contractAddress } from "@sentinel/engine/config";
import { mandateAbi } from "@sentinel/engine/sentinel-abi";
import { orderTitle } from "@sentinel/engine/purchases";
import { registryVendors } from "@sentinel/engine/registry";
import { api, dashboard, DashboardError, mandateScope } from "../../../server/dashboard";
import { checkOrder, readOrder } from "../../../server/orders";
import { parseDetails, type TaskInput } from "../../../server/task-input";
import { listTasks, ownedTask, publishTask } from "../../../server/tasks";

export async function GET() {
  return api(async () => {
    const { bot, channel, wallet } = await dashboard();
    return { tasks: await listTasks(bot, channel, wallet) };
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const { bot, owner, channel, wallet } = await dashboard();
    const input = await request.json() as TaskInput;
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new DashboardError("Send task fields as a JSON object.", 422);
    // Check the limits first. The order decides the task's name, so both clients show the same wording.
    const { description: words } = parseDetails(input);
    const order = input.order === undefined ? (await readOrder(words)).order : checkOrder(input.order);
    const description = orderTitle(order);
    const task = { ...parseDetails({ ...input, description }), order, request: words === description ? undefined : words, account: wallet, vendors: await registryVendors() };
    const startNegotiation = (id: string) => after(() => handleRequest(bot, id, owner, task.description, true));
    if (process.env.SENTINEL_LIVE_PAYMENTS === "true") {
      if (!task.tierCaps || !task.mandateId || !/^0x[0-9a-f]{64}$/i.test(input.creationHash ?? "")) throw new DashboardError("Create a mandate with your wallet.", 422);
      const client = await chainClient();
      const tx = await client.getTransactionReceipt({ hash: input.creationHash as Hex });
      const address = contractAddress("MANDATE");
      const event = parseEventLogs({ abi: mandateAbi, eventName: "MandateCreated", logs: tx.logs })
        .find(log => log.address.toLowerCase() === address.toLowerCase() && String(log.args.id) === task.mandateId)?.args;
      if (!event || tx.status !== "success" || event.owner !== wallet || (event.agent !== await assignedAgent(wallet) && event.agent !== agentAddressIfConfigured()) ||
          event.channelId !== mandateScope(wallet, channel) ||
          event.budget !== BigInt(task.budget) || event.tier1Cap !== BigInt(task.tier1Budget) || event.tier2Cap !== BigInt(task.tier2Budget) ||
          event.maxPayments !== task.count || Number(event.expiresAt) * 1000 <= Date.now()) throw new DashboardError("Mandate does not match this task.", 422);
      Object.assign(task, { buyer: event.owner, agent: event.agent, creationHash: tx.transactionHash, expiresAt: Number(event.expiresAt) * 1000 });
    } else if (input.creationHash) throw new DashboardError("Live payments disabled.", 422);
    if (!input.creationHash) {
      const id = await publishTask(bot, owner, task, "web");
      startNegotiation(id);
      return { id };
    }

    // A lost dashboard response must not start another automatic order for the same deposit.
    const store = bot.getState();
    const key = "sentinel:creation:" + input.creationHash.toLowerCase();
    const lock = await store.acquireLock(key + ":lock", 60_000);
    if (!lock) throw new DashboardError("This mandate is being saved. Check your task list.", 409);
    try {
      const existing = await store.get<string>(key);
      if (existing) {
        await ownedTask(bot, existing, wallet);
        return { id: existing };
      }
      const id = await publishTask(bot, owner, task, "web");
      await store.set(key, id, 31 * 86400000);
      startNegotiation(id);
      return { id };
    } finally {
      await store.releaseLock(lock);
    }
  }, request);
}
