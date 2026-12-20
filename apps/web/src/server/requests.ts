import { randomUUID } from "node:crypto";
import { decide } from "@sentinel/engine/agents";
import { parsePaymentQuote } from "@sentinel/engine/purchases";
import { reviewCard, type ThreadState } from "@sentinel/engine/slack";
import { start } from "workflow/api";
import { purchaseWorkflow } from "./purchase-workflow";
import { appendLog, approvalKey, progressKey, readTask, reply, type Bot } from "./tasks";

export const help = "Ask Sentinel for a purchasing plan, or send quote <wallet> <amount in USDC> for a payment proposal. Send status for the latest run.";

/**
 * Handle one owner request for a task thread. Slack mentions and dashboard messages both land here,
 * so a request from either client starts the same workflow and shows up in both places.
 */
export async function handleRequest(bot: Bot, threadId: string, owner: string, request: string) {
  if (!request) return reply(bot, threadId, help);
  if (request.length > 4_000) return reply(bot, threadId, "Keep the request within 4,000 characters.");

  const thread = bot.thread(threadId);
  const slack = bot.getAdapter("slack");
  let pending: Awaited<ReturnType<typeof thread.post>> | undefined;
  try {
    const state = await thread.state as ThreadState | null;
    if (!state?.task) return reply(bot, threadId, "Open Sentinel’s Home tab to create a task, then reply in that task’s thread.");
    if (/^status\b/i.test(request) || state.task.expiresAt <= Date.now()) {
      const status = state.task.expiresAt <= Date.now() ? "Expired" : (await readTask(bot, threadId))?.status;
      return reply(bot, threadId, `Task status: ${status ?? "unavailable"}.`);
    }

    const isQuote = /^quote\b/i.test(request);
    const quote = isQuote ? parsePaymentQuote(request) : undefined;
    if (isQuote && !quote) return reply(bot, threadId, help);
    if (!quote) {
      const decision = await decide(request);
      if (decision.intent === "help") return reply(bot, threadId, help);
      if (decision.intent === "status") {
        return reply(bot, threadId, `Task status: ${(await readTask(bot, threadId))?.status ?? "unavailable"}.`);
      }
    }

    const summary = quote ? "Sentinel is checking this vendor quote and its spending limits." : "Sentinel is preparing a purchasing plan.";
    pending = await thread.post(reviewCard("Review in progress", summary, quote));
    const messageId = pending.id;
    const store = bot.getState();
    await store.set(progressKey(messageId), { title: "Review in progress", detail: summary, status: "working", summary, quote, updatedAt: Date.now() }, 30 * 24 * 60 * 60 * 1000);
    await appendLog(bot, threadId, { kind: "run", id: messageId, quote });
    const token = `sentinel-payment-${randomUUID()}`;
    // The dashboard resumes the same approval hook as the Slack DM, so it looks the token up by run.
    if (quote) await store.set(approvalKey(messageId), token, 31 * 60 * 1000);
    const run = await start(purchaseWorkflow, [{ request, task: state.task, owner,
      threadId, messageId, quote, token }], quote ? { hook: { token } } : {});
    pending = undefined;
    await thread.setState({ runId: run.runId, messageId });
  } catch {
    if (pending) {
      const failed = "Sentinel could not queue this request. Try again.";
      await slack.editMessage(threadId, pending.id, failed);
      await bot.getState().set(progressKey(pending.id), { title: "Request not queued", detail: failed, status: "unavailable",
        summary: failed, updatedAt: Date.now() }, 30 * 24 * 60 * 60 * 1000);
    } else {
      await reply(bot, threadId, "Sentinel could not process this request. Try again.");
    }
  }
}
