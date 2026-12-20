import { api, dashboard, DashboardError, threadId } from "../../../../server/dashboard";
import { describeChange, parseDetails, parseVendors, type TaskInput } from "../../../../server/task-input";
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
    const input = await request.json() as TaskInput & { details?: boolean };
    const current = (await readTask(bot, id))?.task;
    if (!current) throw new DashboardError("Task not found.", 404);
    // Validate before taking the lock so a bad form never touches the stored task.
    const details = input.description !== undefined ? parseDetails(input, current.expiresAt) : undefined;
    const vendors = input.vendors !== undefined ? parseVendors(input.vendors) : undefined;
    const next = { ...current, ...details, ...(vendors ? { vendors } : {}) };
    const summary = describeChange(current, next);
    if (summary === "No changes.") return { task: current };
    return { task: await updateTask(bot, id, owner, task => ({ ...task, ...details, ...(vendors ? { vendors } : {}) }), summary) };
  }, request);
}
