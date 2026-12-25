import { issueSlackLink, slackWallet } from "./accounts";
import { handleRequest } from "./requests";
import { registryVendors } from "@sentinel/engine/registry";
import { randomUUID } from "node:crypto";
import { usdc, usdcDecimal, type Task } from "@sentinel/engine/purchases";
import {
  Card, CardText, Checkboxes, Modal, SelectOption, slackText, slackThreadLink, taskLimits, TextInput, dashboardTaskUrl,
} from "@sentinel/engine/slack";
import { readOrder } from "./orders";
import { InputError, parseDetails, patchTaskDetails, type TaskInput } from "./task-input";
import { accountTaskIds, assertBuyable, deleteTask, publishTask, readTask, updateTask, type Bot } from "./tasks";

type Draft = ReturnType<typeof parseDetails> & Pick<Task, "order" | "request">;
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
      CardText(`*${slackText(draft.description)}*${draft.request ? `\nYou wrote: ${slackText(draft.request)}` : ""}`),
      ...(draft.order ? [CardText(slackText(`Listed by ${draft.order.matches.length} ${draft.order.matches.length === 1 ? "vendor" : "vendors"} as ${[...new Set(draft.order.matches.map(match => match.name))].slice(0, 5).join(", ")}.`))] : []),
      taskLimits(draft, "Ends", new Date(draft.expiresAt).toISOString().slice(0, 16).replace("T", " ") + " UTC"),
      CardText(draft.trustedOnly ? `Tier 2 vendors only. Tier 2 budget: ${usdc(draft.tier2Budget)}.`
        : `Tier 2 budget: ${usdc(draft.tier2Budget)}. Tier 1 budget: ${usdc(draft.tier1Budget)}.`),
      ...(draft.autoPayLimit ? [CardText(`Automatic simulation limit: ${usdc(draft.autoPayLimit)}.`)] : []),
      CardText("Creating the task starts negotiation with eligible vendors."),
    ],
  });
}

export function registerSetup(bot: Bot, channel: string) {
  const slack = bot.getAdapter("slack");
  const store = bot.getState();
  const publicUrl = process.env.SENTINEL_PUBLIC_URL?.replace(/\/$/, "");
  const live = process.env.SENTINEL_LIVE_PAYMENTS === "true";
  const draftKey = (member: string, id?: string) => id && /^[0-9a-f-]{36}$/i.test(id) ? `sentinel:draft:${member}:${id}` : undefined;

  async function publishHome(member: string) {
    const wallet = await slackWallet(member);
    const threads = wallet ? (await accountTaskIds(bot, channel, wallet)).slice(0, 15) : [];
    const rows = await Promise.all(threads.map(async id => {
      const detail = await readTask(bot, id).catch(() => undefined);
      if (!detail) return [];
      const { task, status } = detail;
      const web = id.startsWith("slack:web:");
      const url = web ? dashboardTaskUrl(id) : slackThreadLink(id);
      return [{
        type: "section",
        text: { type: "mrkdwn", text: `*${slackText(task.description)}*\n${status} · ${usdc(task.budget)} budget · ${task.count} payment${task.count === 1 ? "" : "s"}` },
        ...(url ? { accessory: { type: "button", action_id: "sentinel_open_thread", url,
          text: { type: "plain_text", text: web ? "Open dashboard" : "Open thread" } } } : {}),
      }];
    }));

    await slack.publishHomeView(member, {
      type: "home",
      blocks: [
        { type: "header", text: { type: "plain_text", text: "Sentinel" } },
        { type: "section", text: { type: "mrkdwn", text: wallet
          ? live ? "Create a Base Sepolia mandate in the dashboard. Follow offers and review approvals in Slack."
            : "Set a budget, review offers, and follow your purchasing tasks."
          : "Link your wallet to see your tasks and receive approval requests in a private message." },
          ...(publicUrl ? { accessory: { type: "image", image_url: `${publicUrl}/sentinel-cloud.png`, alt_text: "Sentinel cloud" } } : {}) },
        { type: "actions", elements: [
          ...(!wallet && publicUrl ? [{ type: "button", action_id: "sentinel_link_wallet", style: "primary" as const,
            text: { type: "plain_text" as const, text: "Link wallet" } }] : []),
          ...((live ? Boolean(publicUrl) : Boolean(wallet)) ? [{
            type: "button", action_id: live ? "sentinel_new_dashboard" : "sentinel_setup", ...(wallet ? { style: "primary" as const } : {}),
            text: { type: "plain_text" as const, text: "Set up a task" },
            ...(live ? { url: `${publicUrl}/dashboard?new=1` } : {}),
          }] : []),
          ...(wallet ? [{ type: "button", action_id: "sentinel_refresh_home", text: { type: "plain_text" as const, text: "Refresh tasks" } }] : []),
          ...(publicUrl ? [{
            type: "button", action_id: "sentinel_dashboard", url: `${publicUrl}/dashboard`,
            text: { type: "plain_text" as const, text: "Open dashboard" },
          }] : []),
        ].filter(Boolean) },
        { type: "divider" },
        { type: "header", text: { type: "plain_text", text: "Your tasks" } },
        ...(rows.some(row => row.length) ? rows.flat() : [
          { type: "section", text: { type: "plain_text", text: wallet
            ? "Your first task will appear here after you create it." : "Link a wallet to see its tasks." } },
        ]),
      ].filter(block => block.type !== "actions" || "elements" in block && block.elements?.length),
    });
  }

  bot.onAppHomeOpened(async event => {
    if (event.tab === "home") await publishHome(event.userId);
  });
  bot.onAction("sentinel_refresh_home", async event => publishHome(event.user.userId));
  bot.onAction("sentinel_link_wallet", async event => {
    if (!publicUrl) return;
    const member = event.user.userId;
    const token = await issueSlackLink(member);
    const dm = await slack.openDM(member);
    await slack.postMessage(dm, Card({ title: "Link your Sentinel wallet", children: [
      CardText(`<${publicUrl}/dashboard#slack=${token}|Open Sentinel to link your wallet>\nThis link expires in 10 minutes.`),
    ] }));
  });

  bot.onAction("sentinel_setup", async (event) => {
    const wallet = await slackWallet(event.user.userId);
    if (live || !wallet) {
      await event.openModal(Modal({ callbackId: "sentinel_dashboard_setup", title: "Continue in Sentinel", closeLabel: "Close",
        children: [CardText(live && wallet && publicUrl
          ? `<${publicUrl}/dashboard?new=1|Open New task in the dashboard> to sign the Base Sepolia mandate.`
          : "Link your wallet from Sentinel Home before creating a task.")] }));
      return;
    }
    await event.openModal(Modal({
      callbackId: "sentinel_task",
      title: "Set up a purchasing task",
      submitLabel: "Next",
      children: [
        CardText("The simulated task and approvals appear in your private Sentinel conversation. The total budget is the sum of the enabled tier budgets."),
        TextInput({ id: "description", label: "Task description", maxLength: 150, placeholder: "10 wireless mice by Friday" }),
        alsoTier1(),
        TextInput({ id: "tier2Budget", label: "Tier 2 budget (USDC)", initialValue: "1.00" }),
        TextInput({ id: "tier1Budget", label: "Tier 1 budget (USDC), only if Tier 1 is allowed", initialValue: "0.80", optional: true }),
        TextInput({ id: "cap", label: "Maximum per payment (USDC)", initialValue: "1.00" }),
        TextInput({ id: "count", label: "Number of allowed payments", initialValue: "1" }),
        TextInput({ id: "hours", label: "Active duration (hours)", initialValue: "24" }),
        TextInput({ id: "autoPayLimit", label: "Automatic simulation limit (USDC)", optional: true, placeholder: "Leave blank for manual review" }),
        TextInput({ id: "mandateId", label: "Testnet mandate ID", optional: true }),
      ],
    }));
  });

  bot.onModalSubmit("sentinel_task", async (event) => {
    if (!await slackWallet(event.user.userId)) return { action: "close" };
    if (process.env.SENTINEL_LIVE_PAYMENTS === "true") return { action: "errors", errors: { description: "Create live tasks in the dashboard with your wallet." } };
    let draft: Draft;
    try {
      const input = formInput(event);
      const { description } = parseDetails(input);
      const [reading] = await Promise.all([readOrder(description, true), assertBuyable({ trustedOnly: input.trustedOnly })]);
      // A limit in the text counts when the field is blank. The review step shows it either way.
      draft = { ...parseDetails({ ...input, description: reading.title, autoPayLimit: input.autoPayLimit || reading.autoPayLimit }), order: reading.order,
        request: reading.title === description ? undefined : description };
    } catch (error) {
      if (error instanceof InputError) return { action: "errors", errors: error.errors };
      throw error;
    }
    const id = randomUUID();
    await store.set(draftKey(event.user.userId, id)!, draft, draftTtl);
    return { action: "push", modal: reviewModal(id, draft) };
  });

  bot.onModalSubmit("sentinel_create_task", async (event) => {
    const member = event.user.userId;
    const account = await slackWallet(member);
    if (!account || live) return { action: "clear" };
    const key = draftKey(member, event.privateMetadata);
    const draft = key ? await store.get<Draft>(key) : undefined;
    if (!key || !draft) {
      return { action: "update", modal: Modal({ callbackId: "sentinel_expired", title: "Draft expired",
        closeLabel: "Close", children: [CardText("Start a new task from Sentinel Home.")] }) };
    }

    const lock = await store.acquireLock(`${key}:publish`, 15_000);
    if (!lock) return { action: "clear" };
    try {
      if (!await store.get<Draft>(key)) return { action: "clear" };
      const id = await publishTask(bot, member, { ...draft, account, vendors: await registryVendors() }, "slack");
      await handleRequest(bot, id, member, draft.description, true);
      await publishHome(member);
      await store.delete(key);
      return { action: "clear" };
    } finally {
      await store.releaseLock(lock);
    }
  });

  async function accessibleTask(id: string | undefined, member: string) {
    if (!id || !/^slack:[A-Za-z0-9]+:\d+\.\d+$/.test(id)) return;
    const wallet = await slackWallet(member);
    if (!wallet) return;
    const task = (await bot.thread(id).state)?.task;
    if (task?.account === wallet) return task;
  }

  bot.onAction(["sentinel_edit_task", "sentinel_delete_task"], async event => {
    const { channel: destination } = slack.decodeThreadId(event.threadId);
    const id = slack.encodeThreadId({ channel: destination, threadTs: event.messageId });
    const task = await accessibleTask(id, event.user.userId);
    if (!task || task.buyer) return;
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
          TextInput({ id: "autoPayLimit", label: "Automatic simulation limit (USDC)", optional: true,
            ...(task.autoPayLimit ? { initialValue: usdcDecimal(task.autoPayLimit) } : { placeholder: "Leave blank for manual review" }) }),
          TextInput({ id: "mandateId", label: "Testnet mandate ID", optional: true,
            ...(task.mandateId ? { initialValue: task.mandateId } : { placeholder: "Leave blank for the server's default mandate" }) }),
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
    if (!id || !await accessibleTask(id, event.user.userId)) return { action: "close" };
    try {
      const vendors = await registryVendors();
      await updateTask(bot, id, event.user.userId, task => ({ ...task, ...patchTaskDetails(task, formInput(event)), vendors }), "slack");
    } catch (error) {
      if (error instanceof InputError) return { action: "errors", errors: error.errors };
      throw error;
    }
    return { action: "close" };
  });

  bot.onModalSubmit("sentinel_confirm_delete", async event => {
    const id = event.privateMetadata;
    const task = await accessibleTask(id, event.user.userId);
    if (id && task && !task.buyer) await deleteTask(bot, id);
    return { action: "close" };
  });
}
