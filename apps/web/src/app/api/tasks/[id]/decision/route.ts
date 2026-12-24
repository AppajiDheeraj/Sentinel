import { resumeHook } from "workflow/api";
import { approvalKey, type TaskProgress } from "@sentinel/engine/slack";
import { api, dashboard, DashboardError, threadId } from "../../../../../server/dashboard";
import { ownedTask, progressKey, readTask } from "../../../../../server/tasks";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return api(async () => {
    const { bot, wallet } = await dashboard();
    const id = threadId((await params).id);
    const { runId, approve } = await request.json() as { runId?: unknown; approve?: unknown };
    if (typeof runId !== "string" || typeof approve !== "boolean") throw new DashboardError("Choose Approve or Reject.", 422);
    await ownedTask(bot, id, wallet);
    const task = await readTask(bot, id);
    if (!task?.log.some(entry => entry.kind === "run" && entry.id === runId)) throw new DashboardError("Run not found.", 404);
    const store = bot.getState();
    const [progress, token] = await Promise.all([store.get<TaskProgress>(progressKey(runId)), store.get<string>(approvalKey(runId))]);
    if (progress?.status !== "approval" || !token) throw new DashboardError("This approval is no longer available.", 409);
    // The owner's decision resumes the same hook as the Slack DM. The contract still decides whether the payment passes.
    try {
      await resumeHook(token, approve);
    } catch {
      throw new DashboardError("This approval is no longer available.", 409);
    }
    await store.delete(approvalKey(runId)).catch(error => console.error("Could not clear used approval", runId, error));
  }, request);
}
