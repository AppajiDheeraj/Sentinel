import { taskVendors } from "@sentinel/engine/sellers";
import { api, dashboard } from "../../../server/dashboard";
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
    const task = { ...parseDetails(input), vendors: taskVendors() };
    return { id: await publishTask(bot, channel, owner, task, "web") };
  }, request);
}
