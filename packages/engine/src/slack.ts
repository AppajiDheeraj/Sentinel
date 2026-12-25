import { createSlackAdapter } from "@chat-adapter/slack";
import { createRedisState } from "@chat-adapter/state-redis";
import { Actions, Button, Card, CardText, Chat, Field, Fields, LinkButton, Section, type CardElement } from "chat";
import { usdc, type PaymentQuote, type Task } from "./purchases";

import { slackActivity, type Activity } from "./slack-activity";
import { deliveryText, products, sellers, type Exchange, type Offer } from "./sellers";

export type ThreadState = { task?: Task; runId?: string; messageId?: string };
export type AgentName = "Planner" | "Scout" | "Negotiator" | "Guardian" | "Verifier";
export type AgentNote = { agent: AgentName; text: string };
export type RunStatus = "paid" | "working" | "plan" | "approval" | "passed" | "rejected" | "outside" | "declined" | "expired" | "unavailable" | "authorization";
// One record per run, keyed by its Slack report message. Slack Home and the web dashboard both read it.
export type TaskProgress = {
  title: string;
  detail: string;
  status?: RunStatus;
  summary?: string;
  notes?: AgentNote[];
  quote?: PaymentQuote;
  offer?: Offer;
  conversation?: Exchange[];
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
    title: task.buyer ? "Purchase mandate" : "Purchasing task",
    children: [
      CardText(slackText(task.description)),
      taskLimits(task, "Active until", `<!date^${expires}^{date_short_pretty} at {time}|${fallback}>`),
      CardText(task.tierCaps ? `Per payment: Tier 2 ${usdc(task.tier2Budget!)} / Tier 1 ${usdc(task.tier1Budget!)}` : task.trustedOnly
        ? `*Buying from Tier 2 vendors only*\nTier 2 budget: ${usdc(task.tier2Budget ?? task.budget)}`
        : `*Buying from Tier 2 and Tier 1 vendors*\nTier 2 budget: ${usdc(task.tier2Budget ?? task.budget)} · Tier 1 budget: ${usdc(task.tier1Budget ?? task.budget)}`),
      CardText(task.autoPayLimit ? `Automatic limit: ${usdc(task.autoPayLimit)}.` : "Owner approval is required for eligible offers."),
      CardText("Reply in this thread with `status` or a question for Sentinel."),
      ...(!task.buyer ? [Actions([
        ...(!task.tierCaps ? [Button({ id: "sentinel_edit_task", label: "Edit task", visibleTo: [owner] })] : []),
        Button({ id: "sentinel_delete_task", label: "Delete task", style: "danger", visibleTo: [owner] }),
      ])] : []),
    ],
  });
}

/** Slack renders this in the reader's time zone; the fallback shows where dates are not supported. */
export function slackDate(at: number) {
  return `<!date^${Math.floor(at / 1000)}^{date_short_pretty} at {time}|${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC>`;
}

export function reviewCard(title: string, summary: string, proposal?: PaymentQuote, link?: { url: string; label: string; owner?: string }, offer?: Offer) {
  const seller = offer && sellers.find(entry => entry.id === offer.sellerId);
  return Card({
    title,
    children: [
      ...(offer ? [Fields([
        Field({ label: "Vendor", value: slackText(seller?.name ?? "Unlisted") }),
        Field({ label: "Amount", value: usdc(offer.amount) }),
        Field({ label: "Items", value: `${offer.quantity} × ${products[offer.product]}` }),
        Field({ label: "Delivery estimate", value: deliveryText(offer) }),
        Field({ label: "Offer expires", value: slackDate(offer.expiresAt) }),
        Field({ label: "Mode", value: process.env.SENTINEL_LIVE_PAYMENTS === "true" ? "Base Sepolia" : "Simulation" }),
      ])] : proposal ? [Fields([
        Field({ label: "Quote amount", value: usdc(proposal.amount) }),
        Field({ label: "Mode", value: process.env.SENTINEL_LIVE_PAYMENTS === "true" ? "Base Sepolia" : "Simulation" }),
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

export async function syncSlackActivity(threadId: string, reportId: string, activity: Activity) {
  const slack = createSlackAdapter();
  const { channel, threadTs } = slack.decodeThreadId(threadId);
  if (!threadTs) return;
  const payload = slackActivity(activity, process.env.SENTINEL_PUBLIC_URL);
  if (!payload) return;

  const state = redisState(process.env.REDIS_URL);
  const key = `sentinel:slack-activity:${threadId}:${reportId}`;
  await state.connect();
  try {
    const previous = await state.get<{ ts: string; text: string }>(key);
    if (previous?.text === payload.text) return;
    const options = { channel, ...payload, mrkdwn: false, unfurl_links: false, unfurl_media: false };
    if (previous) {
      await slack.webClient.chat.update({ ...options, ts: previous.ts });
      await state.set(key, { ...previous, text: payload.text }, 30 * 24 * 60 * 60 * 1000);
      return;
    }
    const reply = await slack.webClient.chat.postMessage({ ...options, thread_ts: threadTs });
    if (reply.ts) await state.set(key, { ts: reply.ts, text: payload.text }, 30 * 24 * 60 * 60 * 1000);
  } finally {
    await state.disconnect();
  }
}

export function slackThreadLink(threadId: string, messageId?: string) {
  const [, channel, root] = threadId.split(":");
  const url = `https://app.slack.com/archives/${channel}/p${(messageId || root).replace(".", "")}`;
  return messageId && root ? `${url}?thread_ts=${encodeURIComponent(root)}&cid=${channel}` : url;
}

export async function requestSlackApproval(
  owner: string, token: string, task: Task, quote: PaymentQuote, reason: string, taskUrl: string, offer?: Offer, taskId?: string,
) {
  const slack = createSlackAdapter();
  const threadId = await slack.openDM(owner);
  const vendor = task.vendors.find(v => v.wallet.toLowerCase() === quote.payee.toLowerCase());
  const dashboard = taskId && dashboardTaskUrl(taskId);
  const message = await slack.postMessage(threadId, Card({
    title: `Approve ${usdc(quote.amount)}?`,
    children: [
      CardText(offer ? `*${offer.quantity} × ${products[offer.product]}* from *${slackText(sellers.find(seller => seller.id === offer.sellerId)?.name ?? "an unlisted vendor")}*\nDelivery ${offer.deliveryHours ? "in " : ""}${deliveryText(offer)} · Offer expires ${slackDate(offer.expiresAt)}` : slackText(task.description)),
      Fields([
        Field({ label: "Vendor", value: slackText(vendor?.name ?? "Unlisted wallet") }),
        Field({ label: "Quote amount", value: usdc(quote.amount) }),
        Field({ label: "Task budget", value: usdc(task.budget) }),
        Field({ label: "Automatic limit", value: task.autoPayLimit ? usdc(task.autoPayLimit) : "Manual review" }),
      ]),
      Section([CardText(`*Why Sentinel is asking*\n${slackText(reason)}\n\n*Receiving wallet*\n\`${quote.payee}\``)]),
      CardText(task.buyer ? "Approval sends test USDC on Base Sepolia." : "Approving runs a contract simulation."),
      Actions([
        Button({ id: "sentinel_approve", value: token, style: "primary", label: `Approve ${usdc(quote.amount)}` }),
        Button({ id: "sentinel_decline", value: token, style: "danger", label: "Reject" }),
        LinkButton({ url: taskUrl, label: "Open task thread" }),
        ...(dashboard ? [LinkButton({ url: dashboard, label: "Open dashboard" })] : []),
      ]),
    ],
  }));
  await withStore(store => store.set("sentinel:slack-approval:" + token, { owner, threadId, messageId: message.id }, 30 * 60_000));
  return { threadId, messageId: message.id };
}

export function redisState(url?: string) {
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

export async function withStore<T>(use: (store: ReturnType<typeof createRedisState>) => Promise<T>) {
  const state = redisState(process.env.REDIS_URL);
  await state.connect();
  try {
    return await use(state);
  } finally {
    await state.disconnect();
  }
}

export function dashboardTaskUrl(taskId: string) {
  const origin = process.env.SENTINEL_PUBLIC_URL?.replace(/\/$/, "");
  return origin ? `${origin}/dashboard?task=${encodeURIComponent(taskId)}` : undefined;
}
