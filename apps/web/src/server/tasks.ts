import { activeSellers } from "@sentinel/engine/registry";
import { DashboardError } from "./dashboard";
import { InputError } from "./task-input";
import { randomInt, randomUUID } from "node:crypto";
import { usdc, type PaymentQuote, type Task } from "@sentinel/engine/purchases";
import { Card, CardText, slackText, taskCard, type createSentinelSlack, type RunStatus, type TaskProgress, type ThreadState } from "@sentinel/engine/slack";
import { getRun } from "workflow/api";

// Slack and the web dashboard are two clients of the same task records. Every task read or write goes
// through this module so both see the same thread state, limits, vendors, and run history.

export type Bot = NonNullable<ReturnType<typeof createSentinelSlack>>;

export type LogEntry =
  | { kind: "user"; id: string; text: string; at: number; source: "slack" | "web" }
  | { kind: "bot"; id: string; text: string; at: number }
  | { kind: "event"; id: string; text: string; at: number }
  | { kind: "run"; id: string; at: number; quote?: PaymentQuote };

export type TaskSummary = { id: string; task: Task; status: string; createdAt: number; updatedAt: number; preview: string };
export type TaskDetail = TaskSummary & {
  log: LogEntry[];
  runs: Record<string, TaskProgress>;
  slackUrl?: string;
};

const taskTtl = 30 * 24 * 60 * 60 * 1000;
export const taskListKey = (channel: string) => `sentinel:tasks:${channel}`;
const logKey = (threadId: string) => `sentinel:log:${threadId}`;
export const progressKey = (messageId: string) => `sentinel:progress:${messageId}`;

export const webThread = (id: string) => id.startsWith("slack:web:");

export function slackThreadUrl(threadId: string) {
  const [, channel, root] = threadId.split(":");
  return `https://app.slack.com/archives/${channel}/p${root.replace(".", "")}`;
}

type NewLogEntry<T extends LogEntry = LogEntry> = T extends LogEntry
  ? Omit<T, "id" | "at"> & { id?: string }
  : never;

export async function appendLog(bot: Bot, threadId: string, entry: NewLogEntry) {
  const full = { id: randomUUID(), at: Date.now(), ...entry } as LogEntry;
  await bot.getState().appendToList(logKey(threadId), full, { maxLength: 200, ttlMs: taskTtl });
  return full;
}

/** Post a plain reply in the Slack thread and record it for the dashboard. */
export async function reply(bot: Bot, threadId: string, text: string) {
  if (!webThread(threadId)) await bot.thread(threadId).post(text);
  await appendLog(bot, threadId, { kind: "bot", text });
}

async function runStatus(bot: Bot, state: ThreadState) {
  const { task, messageId, runId } = state;
  if (!task) return "Unavailable";
  const workflowStatus = runId ? await getRun(runId).status.catch(() => undefined) : undefined;
  const progress = messageId ? await bot.getState().get<TaskProgress>(progressKey(messageId)) : undefined;
  if (task.expiresAt <= Date.now()) return "Expired";
  if (workflowStatus === "failed") return "Needs attention";
  return progress?.title
    ?? (workflowStatus === "completed" ? "Completed" : runId ? workflowStatus ? "In progress" : "Status unavailable" : "Ready");
}

export async function taskIds(bot: Bot, channel: string) {
  return [...new Set(await bot.getState().getList<string>(taskListKey(channel)))].reverse();
}

function preview(log: LogEntry[], runs: Record<string, TaskProgress>) {
  for (let i = log.length - 1; i >= 0; i--) {
    const entry = log[i];
    if (entry.kind === "run") return runs[entry.id]?.title ?? "Review in progress";
    if (entry.kind !== "event") return entry.text;
  }
  return "Tag Sentinel to plan a purchase or review a quote.";
}

const statusByTitle: Record<string, RunStatus> = {
  "Review in progress": "working", "Plan ready": "plan", "Approval needed": "approval", "Simulation passed": "passed",
  "Simulation rejected": "rejected", "Outside task limits": "outside", "Quote rejected": "declined",
  "Approval expired": "expired", "Task expired": "expired",
};

/** Progress saved before runs carried a status keeps only its title. */
function legacyStatus(run: TaskProgress | null) {
  if (!run || run.status) return run;
  return { ...run, status: statusByTitle[run.title] ?? "unavailable", summary: run.detail };
}

export async function readTask(bot: Bot, id: string): Promise<TaskDetail | undefined> {
  const store = bot.getState();
  const state = await bot.thread(id).state as ThreadState | null;
  if (!state?.task) return;
  const log = await store.getList<LogEntry>(logKey(id));
  // Tasks from before the dashboard have no log yet; show their latest Slack run.
  if (!log.some(entry => entry.kind === "run") && state.messageId) {
    log.push({ kind: "run", id: state.messageId, at: Number(state.messageId) * 1000 || Date.now() });
  }
  const runIds = [...new Set(log.filter(entry => entry.kind === "run").map(entry => entry.id))];
  const runs = Object.fromEntries((await Promise.all(runIds.map(async runId =>
    [runId, legacyStatus(await store.get<TaskProgress>(progressKey(runId)))] as const))).filter(([, run]) => run));
  const root = id.split(":")[2];
  const updatedAt = Math.max(Number(root) * 1000, ...log.map(entry => entry.at), ...Object.values(runs).map(run => run?.updatedAt ?? 0));
  return {
    id, task: state.task, status: await runStatus(bot, state), createdAt: Number(root) * 1000, updatedAt,
    preview: preview(log, runs as Record<string, TaskProgress>), log, runs: runs as Record<string, TaskProgress>, slackUrl: webThread(id) ? undefined : slackThreadUrl(id),
  };
}

export async function ownedTask(bot: Bot, id: string, wallet: string) {
  const task = (await bot.thread(id).state)?.task;
  if (!task || (task.account ?? task.buyer) !== wallet) throw new DashboardError("Task not found.", 404);
  return task;
}

export async function accountTaskIds(bot: Bot, channel: string, wallet: string) {
  const account = await taskIds(bot, wallet);
  const legacy = await Promise.all((await taskIds(bot, channel)).map(async id =>
    (await bot.thread(id).state)?.task?.buyer === wallet ? id : undefined));
  return [...new Set([...account, ...legacy.filter(id => id !== undefined)])];
}

export async function listTasks(bot: Bot, channel: string, wallet: string): Promise<TaskSummary[]> {
  const ids = await accountTaskIds(bot, channel, wallet);
  const tasks = await Promise.all(ids.map(async id => {
    const task = (await bot.thread(id).state)?.task;
    if ((task?.account ?? task?.buyer) === wallet) return readTask(bot, id);
  }));
  return tasks.filter(task => task !== undefined).map(({ log: _log, runs: _runs, slackUrl: _url, ...summary }) => summary);
}

export async function assertBuyable(task: Pick<Task, "trustedOnly">) {
  if (task.trustedOnly && !(await activeSellers()).some(vendor => vendor.tier === 2)) {
    throw new InputError({ trustedOnly: "No vendor is Tier 2 yet. Vendors earn it from good reviews, so allow Tier 1 for now." });
  }
}

/** Use a private Slack thread when linked and keep the same record for web-only tasks. */
export async function publishTask(bot: Bot, owner: string | undefined, task: Task, source: "slack" | "web") {
  if (process.env.SENTINEL_LIVE_PAYMENTS === "true" && !task.buyer) throw new Error("Create live tasks in the dashboard.");
  if (!task.account) throw new Error("A signed-in wallet is required.");
  await assertBuyable(task);
  let id = `slack:web:${Math.floor(Date.now() / 1000)}.${randomInt(1e12)}`;
  if (owner) {
    const slack = bot.getAdapter("slack");
    const dm = await slack.openDM(owner);
    const message = await slack.postMessage(dm, taskCard(task, owner));
    id = slack.encodeThreadId({ channel: slack.decodeThreadId(dm).channel, threadTs: message.id });
  }
  await bot.thread(id).setState({ task });
  await bot.getState().appendToList(taskListKey(task.account), id, { maxLength: 100, ttlMs: taskTtl });
  await appendLog(bot, id, { kind: "event", text: `Task created ${source === "web" ? "from the dashboard" : "in Slack"}${task.request ? `. You asked for “${task.request}”` : ""}` });
  return id;
}

/** Replace a task's limits or vendors, then refresh the Slack task card so both clients match. */
export async function updateTask(bot: Bot, id: string, owner: string | undefined, change: (task: Task) => Task, source: "slack" | "web" = "web") {
  const store = bot.getState();
  const lock = await store.acquireLock(`sentinel:task-lock:${id}`, 15_000);
  if (!lock) throw new Error("Another update is in progress. Try again.");
  try {
    const thread = bot.thread(id);
    const current = (await thread.state as ThreadState | null)?.task;
    if (!current) return;
    if (current.tierCaps) throw new Error("Create a new task to change mandate terms.");
    const task = change(current);
    const summary = describeChange(current, task);
    if (summary === "No changes.") return { task: current, summary };
    await assertBuyable(task);
    await thread.setState({ task });
    const slack = bot.getAdapter("slack");
    if (owner && !webThread(id)) {
      await slack.editMessage(id, slack.decodeThreadId(id).threadTs, taskCard(task, owner));
      await thread.post(Card({ children: [CardText(slackText(`${source === "slack" ? "Updated in Slack" : "Updated from the dashboard"}: ${summary}`))] }));
    }
    await appendLog(bot, id, { kind: "event", text: summary });
    return { task, summary };
  } finally {
    await store.releaseLock(lock);
  }
}

export function describeChange(before: Task, after: Task) {
  const changes = [
    before.description !== after.description && "description",
    before.budget !== after.budget && `budget ${usdc(after.budget)}`,
    before.cap !== after.cap && `per-payment cap ${usdc(after.cap)}`,
    before.count !== after.count && `${after.count} allowed payments`,
    before.expiresAt !== after.expiresAt && "active duration",
    before.mandateId !== after.mandateId && "mandate ID",
    before.autoPayLimit !== after.autoPayLimit && (after.autoPayLimit ? `automatic limit ${usdc(after.autoPayLimit)}` : "manual payment approval"),
    before.trustedOnly !== after.trustedOnly && (after.trustedOnly ? "Tier 2 vendors only" : "Tier 1 vendors allowed"),
    before.tier2Budget !== after.tier2Budget && after.tier2Budget && `Tier 2 budget ${usdc(after.tier2Budget)}`,
    before.tier1Budget !== after.tier1Budget && after.tier1Budget && `Tier 1 budget ${usdc(after.tier1Budget)}`,
  ].filter(Boolean);
  return changes.length ? `Updated ${changes.join(", ")}.` : "No changes.";
}

export async function deleteTask(bot: Bot, id: string) {
  const store = bot.getState();
  const lock = await store.acquireLock(`sentinel:task-lock:${id}`, 15_000);
  if (!lock) throw new Error("Another update is in progress. Try again.");
  try {
    await bot.thread(id).setState({}, { replace: true });
    const slack = bot.getAdapter("slack");
    await slack.deleteMessage(id, slack.decodeThreadId(id).threadTs);
  } finally {
    await store.releaseLock(lock);
  }
}
