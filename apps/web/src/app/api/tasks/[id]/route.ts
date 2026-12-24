import { registryVendors } from "@sentinel/engine/registry";
import { api, dashboard, DashboardError, threadId } from "../../../../server/dashboard";
import { patchTaskDetails, type TaskInput } from "../../../../server/task-input";
import { ownedTask, readTask, updateTask } from "../../../../server/tasks";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  return api(async () => {
    const { bot, wallet } = await dashboard();
    const id = threadId((await params).id);
    await ownedTask(bot, id, wallet);
    const task = await readTask(bot, id);
    if (!task) throw new DashboardError("Task not found.", 404);
    return { task };
  });
}

export async function PATCH(request: Request, { params }: Context) {
  return api(async () => {
    const { bot, owner, wallet } = await dashboard();
    const id = threadId((await params).id);
    await ownedTask(bot, id, wallet);
    const input = await request.json() as TaskInput;
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new DashboardError("Send task fields as a JSON object.", 422);
    const vendors = await registryVendors();
    const result = await updateTask(bot, id, owner, task => ({ ...task, ...patchTaskDetails(task, input), vendors }));
    if (!result) throw new DashboardError("Task not found.", 404);
    return result;
  }, request);
}
