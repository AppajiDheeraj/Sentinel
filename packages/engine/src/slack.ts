import { createSlackAdapter } from "@chat-adapter/slack";
import { createRedisState } from "@chat-adapter/state-redis";
import { Actions, Button, Card, CardText, Chat } from "chat";
import type { Task } from "./purchases";

export type ThreadState = { task?: Task; runId?: string };

export function slackText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export async function editSlackReport(threadId: string, messageId: string, text: string) {
  await createSlackAdapter().editMessage(threadId, messageId, { raw: slackText(text) });
}

export async function requestSlackApproval(owner: string, token: string, details: string) {
  const slack = createSlackAdapter();
  const threadId = await slack.openDM(owner);
  const message = await slack.postMessage(threadId, Card({
    title: "Approve a payment simulation?",
    children: [
      CardText(slackText(details)),
      Actions([
        Button({ id: "sentinel_approve", value: token, style: "primary", label: "Approve" }),
        Button({ id: "sentinel_decline", value: token, style: "danger", label: "Decline" }),
      ]),
    ],
  }));
  return { threadId, messageId: message.id };
}

export function createSentinelSlack() {
  const { SLACK_SIGNING_SECRET: signingSecret, SLACK_BOT_TOKEN: botToken, REDIS_URL: url } = process.env;
  if (!signingSecret || !botToken || !url) return undefined;

  return new Chat<{ slack: ReturnType<typeof createSlackAdapter> }, ThreadState>({
    userName: "Sentinel",
    state: createRedisState({ url, keyPrefix: "sentinel" }),
    adapters: { slack: createSlackAdapter({ signingSecret, botToken, unfurlWaitMs: 0 }) },
  });
}

export { Checkboxes, Modal, SelectOption, TextInput } from "chat";
