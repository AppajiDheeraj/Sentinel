import { createSentinelSlack } from "@sentinel/engine/slack";
import { resumeHook } from "workflow/api";
import { handleRequest } from "./requests";
import { registerSetup } from "./slack-setup";
import { appendLog } from "./tasks";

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
    if (request) await appendLog(bot, thread.id, { kind: "user", text: request, source: "slack" }).catch(() => undefined);
    await handleRequest(bot, thread.id, owner, request);
  });
  return bot;
}

export const sentinelSlack = registerSlack();
