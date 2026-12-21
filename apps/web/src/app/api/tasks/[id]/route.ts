import { api, dashboard, DashboardError, threadId } from "../../../../server/dashboard";
import { patchTaskDetails, parseVendors, type TaskInput } from "../../../../server/task-input";
import { readTask, updateTask } from "../../../../server/tasks";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  return api(async () => {
    const { bot, channel } = await dashboard();
    const task = await readTask(bot, threadId((await params).id, channel));
    if (!task) throw new DashboardError("Task not found.", 404);
    return { task };
  });
}

export async function PATCH(request: Request, { params }: Context) {
  return api(async () => {
    const { bot, owner, channel } = await dashboard();
    const id = threadId((await params).id, channel);
    const input = await request.json() as TaskInput;
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new DashboardError("Send task fields as a JSON object.", 422);
    const vendors = input.vendors !== undefined ? parseVendors(input.vendors) : undefined;
    const result = await updateTask(bot, id, owner, task => ({ ...task, ...patchTaskDetails(task, input), ...(vendors ? { vendors } : {}) }));
    if (!result) throw new DashboardError("Task not found.", 404);
    return result;
  }, request);
}
