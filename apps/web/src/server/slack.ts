import { createSentinelSlack } from "@sentinel/engine/slack";
import { resumeHook } from "workflow/api";
import { slackWallet } from "./accounts";
import { handleRequest } from "./requests";
import { registerSetup } from "./slack-setup";
import { appendLog } from "./tasks";

function registerSlack() {
  const bot = createSentinelSlack();
  if (!bot) return;

  const slack = bot.getAdapter("slack");
  registerSetup(bot, process.env.SLACK_CHANNEL_ID ?? "web");

  bot.onAction(["sentinel_approve", "sentinel_decline"], async event => {
    const token = event.value;
    if (!token || !/^sentinel-payment-[a-f0-9-]{36}$/i.test(token)) return;
    const approval = await bot.getState().get<{ owner: string; threadId: string; messageId: string }>("sentinel:slack-approval:" + token);
    if (!approval || approval.owner !== event.user.userId || approval.messageId !== event.messageId
      || slack.decodeThreadId(approval.threadId).channel !== slack.decodeThreadId(event.threadId).channel) return;
    try {
      await resumeHook(token, event.actionId === "sentinel_approve");
    } catch {
      await slack.postMessage(event.threadId, "This approval has been decided or expired. Open the task to see the latest status.");
    }
  });

  const onMessage: Parameters<typeof bot.onNewMention>[0] = async (thread, message) => {
    if (message.author.isBot !== false || message.author.isSystem) return;
    const owner = message.author.userId;
    const wallet = await slackWallet(owner);
    const { channel } = slack.decodeThreadId(thread.id);
    const task = (await thread.state)?.task;
    // Old channel tasks can still be read and discussed by the original demo owner.
    const legacy = !task?.account && channel === process.env.SLACK_CHANNEL_ID && owner === process.env.SLACK_OWNER_USER_ID
      && (!task?.buyer || task.buyer === wallet);
    if (!task || !(wallet && task.account === wallet) && !legacy) return;

    const raw = message.raw as { text?: string };
    const request = (raw.text ?? message.text).replace(`<@${slack.botUserId}>`, "").trim();
    if (request) await appendLog(bot, thread.id, { kind: "user", text: request, source: "slack" });
    await handleRequest(bot, thread.id, owner, request);
  };
  bot.onNewMention(onMessage);
  bot.onDirectMessage((thread, message) => onMessage(thread, message));
  return bot;
}

export const sentinelSlack = registerSlack();
