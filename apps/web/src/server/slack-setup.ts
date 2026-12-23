import type { View as SlackView } from "@slack/types";
import { registryVendors } from "@sentinel/engine/registry";
import { randomUUID } from "node:crypto";
import { usdc, usdcDecimal, type Task } from "@sentinel/engine/purchases";
import {
  CardText, Checkboxes, Modal, SelectOption, slackText, slackThreadLink, taskLimits, TextInput,
} from "@sentinel/engine/slack";
import { InputError, parseDetails, patchTaskDetails, type TaskInput } from "./task-input";
import { assertBuyable, deleteTask, publishTask, readTask, taskIds, updateTask, type Bot } from "./tasks";

type Draft = ReturnType<typeof parseDetails>;
const draftTtl = 30 * 60 * 1000;

const alsoTier1 = (task?: Pick<Task, "trustedOnly">) => Checkboxes({
  id: "tier1", label: "Vendor trust", optional: true,
  options: [SelectOption({ label: "Also buy from Tier 1 vendors", value: "yes" })],
  ...(task?.trustedOnly ? {} : { initialOptions: ["yes"] }),
});

const formInput = (event: { values: Record<string, string>; multiValues?: Record<string, string[]> }): TaskInput =>
  ({ ...event.values, trustedOnly: !event.multiValues?.tier1?.includes("yes") });

function reviewModal(key: string, draft: Draft) {
  return Modal({
    callbackId: "sentinel_create_task",
    privateMetadata: key,
    title: "Review purchasing task",
    submitLabel: "Create task",
    children: [
      CardText(slackText(draft.description)),
      taskLimits(draft, "Ends", new Date(draft.expiresAt).toISOString().slice(0, 16).replace("T", " ") + " UTC"),
      CardText(draft.trustedOnly ? `Tier 2 vendors only. Tier 2 budget: ${usdc(draft.tier2Budget)}.`
        : `Tier 2 budget: ${usdc(draft.tier2Budget)}. Tier 1 budget: ${usdc(draft.tier1Budget)}.`),
      ...(draft.autoPayLimit ? [CardText(`Automatic simulation limit: ${usdc(draft.autoPayLimit)}.`)] : []),
      CardText("Creating the task starts negotiation with eligible vendors."),
    ],
  });
}

export function registerSetup(bot: Bot, owner: string, channel: string) {
  const slack = bot.getAdapter("slack");
  const store = bot.getState();
  const publicUrl = process.env.SENTINEL_PUBLIC_URL?.replace(/\/$/, "");
  const draftKey = (id?: string) => id && /^[0-9a-f-]{36}$/i.test(id) ? `sentinel:draft:${owner}:${id}` : undefined;

  async function publishHome() {

    const threads = (await taskIds(bot, channel)).slice(0, 20);
    const rows = await Promise.all(threads.map(async (id) => {
      const detail = await readTask(bot, id).catch(() => undefined);
      if (!detail) return [];
      const { task, status, runs } = detail;
      const progress = Object.values(runs).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
      return [{
        type: "section",
        text: { type: "mrkdwn", text: `*${slackText(task.description)}*\n${status} · ${usdc(task.budget)} budget` },
        accessory: { type: "button", action_id: "sentinel_open_thread", url: slackThreadLink(id),
          text: { type: "plain_text", text: "Open thread" } },
      }, ...(progress?.detail && status === "Approval needed" ? [{
        type: "context", elements: [{ type: "plain_text", text: progress.detail }],
      }] : [])];
    }));

    await slack.publishHomeView(owner, {
      type: "home",
      blocks: [
        { type: "header", text: { type: "plain_text", text: "Sentinel purchasing" } },
        { type: "section", text: { type: "mrkdwn", text: `Create and follow purchasing tasks in <#${channel}>.` },
          ...(publicUrl ? { accessory: { type: "image", image_url: `${publicUrl}/sentinel-cloud.png`, alt_text: "Sentinel cloud" } } : {}) },
        { type: "actions", elements: [
          { type: "button", action_id: "sentinel_setup", style: "primary", text: { type: "plain_text", text: "Set up a task" } },
          { type: "button", action_id: "sentinel_refresh_home", text: { type: "plain_text", text: "Refresh tasks" } },
          ...(publicUrl ? [{
            type: "button", action_id: "sentinel_dashboard", url: `${publicUrl}/dashboard`,
            text: { type: "plain_text", text: "Open dashboard" },
          }, {
            type: "button", action_id: "sentinel_wallet", url: `${publicUrl}/wallet`,
            text: { type: "plain_text", text: "Wallet setup" },
          }] : []),
        ] },
        { type: "divider" },
        { type: "header", text: { type: "plain_text", text: "Recent tasks" } },
        ...(rows.some(row => row.length) ? rows.flat() : [
          { type: "section", text: { type: "plain_text", text: "Your first task will appear here after you create it." } },
        ]),
      ],
    });
  }

  bot.onAppHomeOpened(async event => {
    if (event.userId === owner && event.tab === "home") await publishHome();
  });
  bot.onAction("sentinel_refresh_home", async event => {
    if (event.user.userId === owner) await publishHome();
  });

  bot.onAction("sentinel_setup", async (event) => {
    if (event.user.userId !== owner) return;
    const channelInfo = await slack.fetchChannelInfo(`slack:${channel}`).catch(() => undefined);
    await event.openModal(Modal({
      callbackId: "sentinel_task",
      title: "Set up a purchasing task",
      submitLabel: "Next",
      children: [
        CardText(`Tasks are posted in ${slackText(channelInfo?.name ?? channel)}.`),
        TextInput({ id: "description", label: "Task description", maxLength: 150, placeholder: "Buy 10 wireless mice" }),
        alsoTier1(),
        TextInput({ id: "tier2Budget", label: "Tier 2 budget (USDC)", initialValue: "1.00" }),
        TextInput({ id: "tier1Budget", label: "Tier 1 budget (USDC), only if Tier 1 is allowed", initialValue: "0.80", optional: true }),
        TextInput({ id: "cap", label: "Maximum per payment (USDC)", initialValue: "1.00" }),
        TextInput({ id: "count", label: "Number of allowed payments", initialValue: "1" }),
        TextInput({ id: "hours", label: "Active duration (hours)", initialValue: "24" }),
        TextInput({ id: "autoPayLimit", label: "Automatic simulation limit (USDC)", optional: true }),
        TextInput({ id: "mandateId", label: "Testnet mandate ID", optional: true }),
      ],
    }));
  });

  bot.onModalSubmit("sentinel_task", async (event) => {
    if (event.user.userId !== owner) return { action: "close" };
    if (process.env.SENTINEL_LIVE_PAYMENTS === "true") return { action: "errors", errors: { description: "Create live tasks in the dashboard with your wallet." } };
    let draft: Draft;
    try {
      draft = parseDetails(formInput(event));
      await assertBuyable(bot, { ...draft, vendors: await registryVendors() });
    } catch (error) {
      if (error instanceof InputError) return { action: "errors", errors: error.errors };
      throw error;
    }
    const id = randomUUID();
    await store.set(draftKey(id)!, draft, draftTtl);
    return { action: "push", modal: reviewModal(id, draft) };
  });

  bot.onModalSubmit("sentinel_create_task", async (event) => {
    if (event.user.userId !== owner) return { action: "clear" };
    const key = draftKey(event.privateMetadata);
    const draft = key ? await store.get<Draft>(key) : undefined;
    if (!key || !draft) {
      return { action: "update", modal: Modal({ callbackId: "sentinel_expired", title: "Draft expired",
        closeLabel: "Close", children: [CardText("Start a new task from Sentinel Home.")] }) };
    }

    const lock = await store.acquireLock(`${key}:publish`, 15_000);
    if (!lock) return { action: "clear" };
    try {
      if (!await store.get<Draft>(key)) return { action: "clear" };
      await publishTask(bot, channel, owner, { ...draft, vendors: await registryVendors() }, "slack");
      await store.delete(key);
      return { action: "clear" };
    } finally {
      await store.releaseLock(lock);
    }
  });

  function taskInChannel(id: string | undefined): id is string {
    return !!id && id.startsWith(`slack:${channel}:`) && /^slack:[^:]+:\d+\.\d+$/.test(id);
  }

  bot.onAction(["sentinel_edit_task", "sentinel_delete_task"], async event => {
    if (event.user.userId !== owner || slack.decodeThreadId(event.threadId).channel !== channel) return;
    const id = event.value || slack.encodeThreadId({ channel, threadTs: event.messageId });
    if (!taskInChannel(id)) return;
    const task = (await bot.thread(id).state)?.task;
    if (!task) return;
    if (event.actionId === "sentinel_edit_task") {
      await event.openModal(Modal({
        callbackId: "sentinel_edit_task", privateMetadata: id, title: "Edit purchasing task", submitLabel: "Save changes",
        children: [
          TextInput({ id: "description", label: "Task description", initialValue: task.description, maxLength: 150 }),
          alsoTier1(task),
          TextInput({ id: "tier2Budget", label: "Tier 2 budget (USDC)", initialValue: usdcDecimal(task.tier2Budget ?? task.budget) }),
          TextInput({ id: "tier1Budget", label: "Tier 1 budget (USDC), only if Tier 1 is allowed", optional: true,
            initialValue: task.trustedOnly ? "0.80" : usdcDecimal(task.tier1Budget ?? task.budget) }),
          TextInput({ id: "cap", label: "Maximum per payment (USDC)", initialValue: usdcDecimal(task.cap) }),
          TextInput({ id: "count", label: "Allowed payments", initialValue: String(task.count) }),
          TextInput({ id: "hours", label: "Reset duration (hours)", optional: true, placeholder: "Leave blank to keep current expiry" }),
        ],
      }));
    } else {
      await event.openModal(Modal({
        callbackId: "sentinel_confirm_delete", privateMetadata: id, title: "Delete purchasing task?", submitLabel: "Delete task",
        children: [CardText("This removes the purchasing task from Slack and the dashboard.")],
      }));
    }
  });

  bot.onModalSubmit("sentinel_edit_task", async event => {
    const id = event.privateMetadata;
    if (event.user.userId !== owner || !taskInChannel(id)) return { action: "close" };
    try {
      const vendors = await registryVendors();
      await updateTask(bot, id, owner, task => ({ ...task, ...patchTaskDetails(task, formInput(event)), vendors }), "slack");
    } catch (error) {
      if (error instanceof InputError) return { action: "errors", errors: error.errors };
      throw error;
    }
    return { action: "close" };
  });

  bot.onModalSubmit("sentinel_confirm_delete", async event => {
    if (event.user.userId === owner && taskInChannel(event.privateMetadata)) await deleteTask(bot, event.privateMetadata);
    return { action: "close" };
  });
}
