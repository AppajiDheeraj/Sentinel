import { createSlackAdapter } from "@chat-adapter/slack";
import { createRedisState } from "@chat-adapter/state-redis";
import { Actions, Button, Card, CardText, Chat, Divider, Fields, Field } from "chat";
import { usdc, type Task } from "./purchases";

export type ThreadState = { task?: Task; runId?: string };

export function slackText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function taskCard(task: Task, owner: string, taskId: string) {
  const expires = Math.floor(task.expiresAt / 1000);
  return Card({ title: "Purchasing task · Active", subtitle: "Sentinel spending guardrails", children: [
    CardText(`*${slackText(task.description)}*`),
    Fields([
      Field({ label: "Total budget", value: usdc(task.budget) }),
      Field({ label: "Per payment", value: usdc(task.cap) }),
      Field({ label: "Payments", value: String(task.count) }),
      Field({ label: "Expires", value: `<!date^${expires}^{date_short_pretty} at {time}|${new Date(task.expiresAt).toUTCString()}>` }),
    ]),
    Divider(),
    CardText(`*Approved vendors · ${task.vendors.length}*\n${task.vendors.map(v => `• ${slackText(v.name)}  ·  ${v.wallet}`).join("\n")}`),
    CardText("Mention Sentinel in this thread to plan a purchase or review a quote."),
    Actions([
      Button({ id: "sentinel_edit_task", value: taskId, label: "Edit task", visibleTo: [owner] }),
      Button({ id: "sentinel_manage_vendors", value: taskId, label: "Manage vendors", visibleTo: [owner] }),
      Button({ id: "sentinel_delete_task", value: taskId, style: "danger", label: "Delete task", visibleTo: [owner] }),
    ]),
  ] });
}

export async function editSlackReport(threadId: string, messageId: string, text: string) {
  const failed = /rejected|outside task limits|declined|expired|unavailable|could not/i.test(text);
  const passed = /simulation passed/i.test(text);
  const title = failed ? (/expired/i.test(text) ? "Approval expired" : /unavailable|could not/i.test(text) ? "Check unavailable" : "Payment blocked")
    : passed ? "Contract check passed" : /waiting for private approval/i.test(text) ? "Approval needed" : "Purchase plan";
  const subtitle = failed ? "No payment was sent · Review the reason below" : passed
    ? "Simulation only · No payment was sent" : "Sentinel activity · This task’s channel thread";
  await createSlackAdapter().editMessage(threadId, messageId, Card({ title, subtitle, children: [CardText(slackText(text))] }));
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
