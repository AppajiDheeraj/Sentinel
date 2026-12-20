import { createSlackAdapter } from "@chat-adapter/slack";
import { createRedisState } from "@chat-adapter/state-redis";
import { Chat } from "chat";

export async function editSlackReport(threadId: string, messageId: string, text: string) {
  // Escape Slack's link and mention delimiters in model-generated text.
  const raw = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  await createSlackAdapter().editMessage(threadId, messageId, { raw });
}

export function createSentinelSlack() {
  const { SLACK_SIGNING_SECRET: signingSecret, SLACK_BOT_TOKEN: botToken, REDIS_URL: url } = process.env;
  if (!signingSecret || !botToken || !url) return undefined;

  return new Chat<{
    slack: ReturnType<typeof createSlackAdapter>;
  }, { runId: string }>({
    userName: "Sentinel",
    state: createRedisState({ url, keyPrefix: "sentinel" }),
    adapters: { slack: createSlackAdapter({ signingSecret, botToken, unfurlWaitMs: 0 }) },
  });
}
