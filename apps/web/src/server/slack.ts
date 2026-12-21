import { randomUUID } from "node:crypto";
import { decide } from "@sentinel/engine/agents";
import { parsePaymentQuote } from "@sentinel/engine/purchases";
import { createSentinelSlack } from "@sentinel/engine/slack";
import { getRun, resumeHook, start } from "workflow/api";
import { purchaseWorkflow } from "./purchase-workflow";
import { registerSetup } from "./slack-setup";

const help = "Reply to a Sentinel task with @Sentinel and your purchasing request. Use @Sentinel quote <wallet> <amount in USDC> for a payment proposal, or @Sentinel status.";

function registerSlack() {
  const bot = createSentinelSlack();
  const { SLACK_OWNER_USER_ID: owner, SLACK_CHANNEL_ID: channel } = process.env;
  if (!bot || !owner || !channel) return;

  const slack = bot.getAdapter("slack");
  registerSetup(bot, owner, channel);

  bot.onAction(["sentinel_approve", "sentinel_decline"], async (event) => {
    const { channel: dmChannel } = slack.decodeThreadId(event.threadId);
    if (event.user.userId !== owner || !dmChannel.startsWith("D") || !event.value?.startsWith("sentinel-payment-")) return;
    try {
      await resumeHook(event.value, event.actionId === "sentinel_approve");
    } catch {
      await slack.postMessage(event.threadId, "This approval is no longer available. Check the original payment request.");
    }
  });

  bot.onNewMention(async (thread, message) => {
    if (message.author.isBot !== false || message.author.isSystem || message.author.userId !== owner
      || slack.decodeThreadId(thread.id).channel !== channel) return;

    const raw = message.raw as { text?: string };
    const request = (raw.text ?? message.text).replace(`<@${slack.botUserId}>`, "").trim();
    if (!request) return void await thread.post(help);
    if (request.length > 4_000) return void await thread.post("Keep the request within 4,000 characters.");

    let pending: Awaited<ReturnType<typeof thread.post>> | undefined;
    try {
      const state = await thread.state;
      if (!state?.task) return void await thread.post("Open Sentinel’s Home tab to create a task, then reply in that task’s thread.");
      if (/^status\b/i.test(request) || state.task.expiresAt <= Date.now()) {
        const status = state.task.expiresAt <= Date.now() ? "expired"
          : state.runId ? await getRun(state.runId).status : "ready";
        return void await thread.post(`Task status: ${status}.`);
      }

      const isQuote = /^quote\b/i.test(request);
      const quote = isQuote ? parsePaymentQuote(request) : undefined;
      if (isQuote && !quote) return void await thread.post(help);
      if (!quote) {
        const decision = await decide(request);
        if (decision.intent === "help") return void await thread.post(help);
        if (decision.intent === "status") {
          const status = state.runId ? await getRun(state.runId).status : "ready";
          return void await thread.post(`Task status: ${status}.`);
        }
      }

      pending = await thread.post("Sentinel is reviewing this request.");
      const token = `sentinel-payment-${randomUUID()}`;
      const run = await start(purchaseWorkflow, [{ request, task: state.task, owner,
        threadId: thread.id, messageId: pending.id, quote, token }], quote ? { hook: { token } } : {});
      pending = undefined;
      await thread.setState({ runId: run.runId }).catch(error => console.error("Could not save queued run", run.runId, error));
    } catch {
      if (pending) {
        await slack.editMessage(thread.id, pending.id, "Sentinel could not queue this request. Try again.");
      } else {
        await thread.post("Sentinel could not process this request. Try again.");
      }
    }
  });
  return bot;
}

export const sentinelSlack = registerSlack();
