import { after } from "next/server";
import { Card, CardText, slackText } from "@sentinel/engine/slack";
import { api, dashboard, DashboardError, threadId } from "../../../../../server/dashboard";
import { handleRequest } from "../../../../../server/requests";
import { appendLog } from "../../../../../server/tasks";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return api(async () => {
    const { bot, owner, channel } = await dashboard();
    const id = threadId((await params).id, channel);
    const { text } = await request.json() as { text?: unknown };
    const message = typeof text === "string" ? text.trim() : "";
    if (!message) throw new DashboardError("Write a message first.", 422);
    if (message.length > 4_000) throw new DashboardError("Keep the request within 4,000 characters.", 422);
    if (!(await bot.thread(id).state)?.task) throw new DashboardError("Task not found.", 404);
    // Mirror the dashboard request into the Slack thread so both clients show the same conversation.
    await bot.thread(id).post(Card({ children: [CardText(`*Owner, from the dashboard*\n${slackText(message)}`)] }));
    const entry = await appendLog(bot, id, { kind: "user", text: message, source: "web" });
    after(() => handleRequest(bot, id, owner, message));
    return { entry };
  }, request);
}
