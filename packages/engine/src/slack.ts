import { createSlackAdapter } from "@chat-adapter/slack";
import { createRedisState } from "@chat-adapter/state-redis";
import { Actions, Button, Card, CardText, Chat, Field, Fields, LinkButton, Section, type CardElement } from "chat";
import { usdc, type PaymentQuote, type Task } from "./purchases";

export type ThreadState = { task?: Task; runId?: string; messageId?: string };
export type AgentName = "Planner" | "Scout" | "Negotiator" | "Guardian" | "Verifier";
export type AgentNote = { agent: AgentName; text: string };
export type RunStatus = "working" | "plan" | "approval" | "passed" | "rejected" | "outside" | "declined" | "expired" | "unavailable";
// One record per run, keyed by its Slack report message. Slack Home and the web dashboard both read it.
export type TaskProgress = {
  title: string;
  detail: string;
  status?: RunStatus;
  summary?: string;
  notes?: AgentNote[];
  quote?: PaymentQuote;
  updatedAt?: number;
};

export function runText(summary: string, notes: AgentNote[] = []) {
  return [summary, ...notes.map(note => `${note.agent}: ${note.text}`)].filter(Boolean).join("\n\n");
}

export function slackText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function taskLimits(task: Pick<Task, "budget" | "cap" | "count">, endLabel: string, endValue: string) {
  return Fields([
    Field({ label: "Total budget", value: usdc(task.budget) }),
    Field({ label: "Maximum per payment", value: usdc(task.cap) }),
    Field({ label: "Allowed payments", value: String(task.count) }),
    Field({ label: endLabel, value: endValue }),
  ]);
}

export function taskCard(task: Task, owner: string) {
  const expires = Math.floor(task.expiresAt / 1000);
  const fallback = new Date(task.expiresAt).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  return Card({
    title: "Task ready",
    children: [
      CardText(slackText(task.description)),
      taskLimits(task, "Active until", `<!date^${expires}^{date_short_pretty} at {time}|${fallback}>`),
      CardText(`*Approved vendors*\n${slackText(task.vendors.map(v => v.name).join(", ")).slice(0, 2000)}`),
      CardText("Tag Sentinel in this thread to request a purchasing plan or review a vendor quote."),
      Actions([
        Button({ id: "sentinel_task_details", label: "View approved vendors", visibleTo: [owner] }),
        Button({ id: "sentinel_edit_task", label: "Edit task", visibleTo: [owner] }),
        Button({ id: "sentinel_manage_vendors", label: "Manage vendors", visibleTo: [owner] }),
        Button({ id: "sentinel_delete_task", label: "Delete task", style: "danger", visibleTo: [owner] }),
      ]),
    ],
  });
}

export function reviewCard(title: string, summary: string, proposal?: PaymentQuote, link?: { url: string; label: string; owner?: string }) {
  return Card({
    title,
    children: [
      ...(proposal ? [Fields([
        Field({ label: "Quote amount", value: usdc(proposal.amount) }),
        Field({ label: "Mode", value: "Simulation" }),
      ])] : []),
      CardText(slackText(summary).slice(0, 2600)),
      ...(link ? [Actions([LinkButton({ url: link.url, label: link.label, style: "primary",
        visibleTo: link.owner ? [link.owner] : undefined })])] : []),
    ],
  });
}

export async function readStoredTask(threadId: string) {
  const bot = createSentinelSlack();
  if (!bot) throw new Error("Sentinel Slack is unavailable.");
  const store = bot.getState();
  await store.connect();
  try {
    return (await bot.thread(threadId).state)?.task;
  } finally {
    await store.disconnect();
  }
}

export async function editSlackReport(threadId: string, messageId: string, card: CardElement) {
  await createSlackAdapter().editMessage(threadId, messageId, card);
}

export function slackThreadLink(threadId: string, messageId?: string) {
  const [, channel, root] = threadId.split(":");
  const url = `https://app.slack.com/archives/${channel}/p${(messageId || root).replace(".", "")}`;
  return messageId && root ? `${url}?thread_ts=${encodeURIComponent(root)}&cid=${channel}` : url;
}

export async function requestSlackApproval(
  owner: string, token: string, task: Task, quote: PaymentQuote, reason: string, taskUrl: string,
) {
  const slack = createSlackAdapter();
  const threadId = await slack.openDM(owner);
  const vendor = task.vendors.find(v => v.wallet.toLowerCase() === quote.payee.toLowerCase());
  const message = await slack.postMessage(threadId, Card({
    title: `Approve ${usdc(quote.amount)}?`,
    children: [
      CardText(slackText(task.description)),
      Fields([
        Field({ label: "Vendor", value: slackText(vendor?.name ?? "Unlisted wallet") }),
        Field({ label: "Quote amount", value: usdc(quote.amount) }),
      ]),
      Section([CardText(`*Receiving wallet*\n\`${quote.payee}\`\n\n*Why Sentinel is asking*\n${slackText(reason)}`)]),
      CardText("Approving runs a contract simulation."),
      Actions([
        Button({ id: "sentinel_approve", value: token, style: "primary", label: `Approve ${usdc(quote.amount)}` }),
        Button({ id: "sentinel_decline", value: token, style: "danger", label: "Reject" }),
        LinkButton({ url: taskUrl, label: "View task" }),
      ]),
    ],
  }));
  return { threadId, messageId: message.id };
}

function redisState(url?: string) {
  return createRedisState({ url, keyPrefix: "sentinel" });
}

export const approvalKey = (messageId: string) => `sentinel:approval:${messageId}`;

export async function saveTaskProgress(messageId: string, progress: TaskProgress, approval?: { token: string; deadline: number }) {
  const state = redisState(process.env.REDIS_URL);
  await state.connect();
  try {
    if (approval) {
      const ttl = approval.deadline - Date.now();
      if (ttl > 0) await state.set(approvalKey(messageId), approval.token, ttl);
    }
    await state.set(`sentinel:progress:${messageId}`, progress, 30 * 24 * 60 * 60 * 1000);
  } finally {
    await state.disconnect();
  }
}

export function createSentinelSlack() {
  const { SLACK_SIGNING_SECRET: signingSecret, SLACK_BOT_TOKEN: botToken, REDIS_URL: url } = process.env;
  if (!signingSecret || !botToken || !url) return undefined;

  return new Chat<{ slack: ReturnType<typeof createSlackAdapter> }, ThreadState>({
    userName: "Sentinel",
    state: redisState(url),
    adapters: { slack: createSlackAdapter({ signingSecret, botToken, unfurlWaitMs: 0 }) },
  });
}

export { Button, Card, CardText, Checkboxes, Image, Modal, SelectOption, TextInput } from "chat";
