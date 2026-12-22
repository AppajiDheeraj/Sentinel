import type { View as SlackView } from "@slack/types";
import { approvedSellers, sellers } from "@sentinel/engine/sellers";
import { randomUUID } from "node:crypto";
import { addVendor, parseTaskDetails, usdc, usdcDecimal, type Task, type TaskDetails } from "@sentinel/engine/purchases";
import {
  CardText, Checkboxes, Modal, SelectOption, slackText, slackThreadLink, taskLimits, TextInput,
} from "@sentinel/engine/slack";
import { InputError, parseDetails, parseVendors, patchTaskDetails } from "./task-input";
import { deleteTask, publishTask, readTask, taskIds, updateTask, type Bot } from "./tasks";

type Draft = { details: TaskDetails & Pick<Task, "autoPayLimit">; vendors: Task["vendors"] };
const draftTtl = 30 * 60 * 1000;


function vendorBlocks(draft: Draft, initial: Record<string, string> = {}, error?: string): SlackView["blocks"] {
  const index = draft.vendors.length;
  const metrics = [
    ["Total budget", usdc(draft.details.budget)],
    ["Maximum per payment", usdc(draft.details.cap)],
    ["Allowed payments", String(draft.details.count)],
    ["Duration", `${draft.details.hours} hours`],
  ];
  const fields = [
    { id: "vendorName", label: "Vendor name", maxLength: 80 },
    { id: "vendorWallet", label: "Receiving wallet", maxLength: 42 },
  ];
  return [
    { type: "section", fields: metrics.map(([label, value]) => ({ type: "mrkdwn", text: `*${label}*\n${value}` })) },
    ...(draft.vendors.length ? [{
      type: "section" as const,
      text: { type: "plain_text" as const, text: `Added: ${draft.vendors.map(v => v.name).join(", ")}` },
    }] : []),
    ...(index < 20 ? fields.map(field => ({
      type: "input" as const, block_id: `${field.id}_${index}`, optional: true,
      label: { type: "plain_text" as const, text: field.label },
      element: {
        type: "plain_text_input" as const, action_id: `${field.id}_${index}`, max_length: field.maxLength,
        ...(initial[field.id] ? { initial_value: initial[field.id] } : {}),
      },
    })) : []),
    ...(error ? [{ type: "context" as const, elements: [{ type: "plain_text" as const, text: error }] }] : []),
    ...(index < 20 ? [{
      type: "actions" as const,
      elements: [{ type: "button" as const, action_id: "sentinel_add_vendor", value: String(index),
        text: { type: "plain_text" as const, text: "Add vendor" } }],
    }] : []),
  ];
}

// Chat SDK encodes modal submissions and verifies requests. The vendor view also needs a native Slack actions block.
export async function withVendorButton(response: Response, bot: Bot) {
  if (!response.headers.get("content-type")?.includes("application/json")) return response;
  const payload = await response.clone().json().catch(() => undefined);
  if (payload?.response_action !== "push" || payload.view?.callback_id !== "sentinel_vendor") return response;

  const metadata = JSON.parse(payload.view.private_metadata);
  const owner = process.env.SLACK_OWNER_USER_ID;
  const draft = await bot.getState().get<Draft>(`sentinel:draft:${owner}:${metadata.m}`);
  if (!draft) return Response.json({ response_action: "clear" });
  return Response.json({ ...payload, view: { ...payload.view, blocks: vendorBlocks(draft) } });
}

function reviewModal(key: string, draft: Draft) {
  return Modal({
    callbackId: "sentinel_create_task",
    privateMetadata: key,
    title: "Review purchasing task",
    submitLabel: "Create task",
    children: [
      CardText(slackText(draft.details.description)),
      taskLimits(draft.details, "Duration", `${draft.details.hours} hours`),
      ...draft.vendors.map(vendor => CardText(`*${slackText(vendor.name)}*\n\`${vendor.wallet}\``)),
      ...(draft.details.autoPayLimit ? [CardText(`Automatic simulation limit: ${usdc(draft.details.autoPayLimit)}.`)] : []),
      ...(approvedSellers(draft.vendors).length ? [CardText("Creating the task starts negotiation with the selected seller agents.")] : []),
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
            type: "button", action_id: "sentinel_dashboard", url: publicUrl,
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
        TextInput({ id: "budget", label: "Total budget (USDC)", initialValue: "10" }),
        TextInput({ id: "cap", label: "Maximum per payment (USDC)", initialValue: "10" }),
        TextInput({ id: "count", label: "Number of allowed payments", initialValue: "1" }),
        TextInput({ id: "hours", label: "Active duration (hours)", initialValue: "24" }),
        TextInput({ id: "autoPayLimit", label: "Automatic simulation limit (USDC)", optional: true }),
        TextInput({ id: "mandateId", label: "Testnet mandate ID", optional: true }),
        Checkboxes({ id: "sellers", label: "Demo electronics sellers", optional: true,
          options: sellers.map(seller => SelectOption({ label: seller.name, value: seller.id })) }),

      ],
    }));
  });

  bot.onModalSubmit("sentinel_task", async (event) => {
    if (event.user.userId !== owner) return { action: "close" };
    const parsed = parseTaskDetails(event.values);
    if (!parsed.details) return { action: "errors", errors: parsed.errors };
    const id = randomUUID();
    let autoPayLimit: string | undefined;
    try {
      ({ autoPayLimit } = parseDetails(event.values));
    } catch (error) {
      if (error instanceof InputError) return { action: "errors", errors: error.errors };
      throw error;
    }
    const selected = event.multiValues?.sellers ?? [];
    const draft: Draft = { details: { ...parsed.details, autoPayLimit }, vendors: sellers
      .filter(seller => selected.includes(seller.id)).map(({ name, wallet }) => ({ name, wallet })) };
    await store.set(draftKey(id)!, draft, draftTtl);
    if (draft.vendors.length) return { action: "push", modal: reviewModal(id, draft) };
    return { action: "push", modal: Modal({
      callbackId: "sentinel_vendor", privateMetadata: id, title: "Approved vendors", submitLabel: "Next",
    }) };
  });

  bot.onAction("sentinel_add_vendor", async (event) => {
    if (event.user.userId !== owner) return;
    const view = (event.raw as { view?: {
      id: string; hash?: string; callback_id: string; private_metadata: string;
    } }).view;
    if (!view?.id || view.callback_id !== "sentinel_vendor" || !view.private_metadata) return;

    const key = draftKey(JSON.parse(view.private_metadata).m);
    if (!key) return;
    const lock = await store.acquireLock(`${key}:vendors`, 8_000);
    if (!lock) return;
    try {
      const draft = await store.get<Draft>(key);
      if (!draft || event.value !== String(draft.vendors.length)) return;
      const index = draft.vendors.length;
      const input = { vendorName: event.values?.[`vendorName_${index}`] ?? "",
        vendorWallet: event.values?.[`vendorWallet_${index}`] ?? "" };
      const result = addVendor(draft.vendors, input);
      const next = result.vendors ? { ...draft, vendors: result.vendors } : draft;
      const blocks = result.vendors ? vendorBlocks(next)
        : vendorBlocks(draft, input, Object.values(result.errors ?? {}).join(" "));
      if (result.vendors) await store.set(key, next, draftTtl);
      try {
        await slack.webClient.views.update({
          view_id: view.id, hash: view.hash,
          view: { type: "modal", callback_id: view.callback_id, private_metadata: view.private_metadata,
            title: { type: "plain_text", text: "Approved vendors" }, submit: { type: "plain_text", text: "Next" },
            close: { type: "plain_text", text: "Cancel" }, blocks },
        });
      } catch (error) {
        if (result.vendors) await store.set(key, draft, draftTtl);
        throw error;
      }
    } finally {
      await store.releaseLock(lock);
    }
  });

  bot.onModalSubmit("sentinel_vendor", async (event) => {
    if (event.user.userId !== owner) return { action: "clear" };
    const id = event.privateMetadata;
    const key = draftKey(id);
    if (!id || !key) return { action: "clear" };
    const lock = await store.acquireLock(`${key}:vendors`, 8_000);
    if (!lock) return { action: "errors", errors: { details: "Wait for the vendor to finish saving, then try again." } };
    try {
      const draft = await store.get<Draft>(key);
      if (!draft) return { action: "clear" };
      const index = draft.vendors.length;
      const vendorName = event.values[`vendorName_${index}`]?.trim();
      const vendorWallet = event.values[`vendorWallet_${index}`]?.trim();
      if (!vendorName && !vendorWallet && draft.vendors.length) {
        return { action: "update", modal: reviewModal(id, draft) };
      }
      const result = addVendor(draft.vendors, { vendorName: vendorName ?? "", vendorWallet: vendorWallet ?? "" });
      if (!result.vendors) return { action: "errors", errors: Object.fromEntries(
        Object.entries(result.errors).map(([field, error]) => [`${field}_${index}`, error]),
      ) };
      const next = { ...draft, vendors: result.vendors };
      await store.set(key, next, draftTtl);
      return { action: "update", modal: reviewModal(id, next) };
    } finally {
      await store.releaseLock(lock);
    }
  });

  bot.onModalSubmit("sentinel_create_task", async (event) => {
    if (event.user.userId !== owner) return { action: "clear" };
    const key = draftKey(event.privateMetadata);
    const draft = key ? await store.get<Draft>(key) : undefined;
    if (!key || !draft?.vendors.length) {
      return { action: "update", modal: Modal({ callbackId: "sentinel_expired", title: "Draft expired",
        closeLabel: "Close", children: [CardText("Start a new task from Sentinel Home.")] }) };
    }

    const lock = await store.acquireLock(`${key}:publish`, 15_000);
    if (!lock) return { action: "clear" };
    try {
      if (!await store.get<Draft>(key)) return { action: "clear" };
      const { hours, ...details } = draft.details;
      const task: Task = { ...details, vendors: draft.vendors, expiresAt: Date.now() + hours * 3_600_000 };
      await publishTask(bot, channel, owner, task, "slack");
      await store.delete(key);
      return { action: "clear" };
    } finally {
      await store.releaseLock(lock);
    }
  });

  function taskInChannel(id: string | undefined): id is string {
    return !!id && id.startsWith(`slack:${channel}:`) && /^slack:[^:]+:\d+\.\d+$/.test(id);
  }

  bot.onAction(["sentinel_edit_task", "sentinel_manage_vendors", "sentinel_delete_task"], async event => {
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
          TextInput({ id: "budget", label: "Total budget (USDC)", initialValue: usdcDecimal(task.budget) }),
          TextInput({ id: "cap", label: "Maximum per payment (USDC)", initialValue: usdcDecimal(task.cap) }),
          TextInput({ id: "count", label: "Allowed payments", initialValue: String(task.count) }),
          TextInput({ id: "hours", label: "Reset duration (hours)", optional: true, placeholder: "Leave blank to keep current expiry" }),
        ],
      }));
    } else if (event.actionId === "sentinel_manage_vendors") {
      await event.openModal(Modal({
        callbackId: "sentinel_manage_vendors", privateMetadata: id, title: "Manage approved vendors", submitLabel: "Save vendors",
        children: [TextInput({ id: "vendors", label: "One Vendor name | 0xWallet per line", multiline: true, maxLength: 2800,
          initialValue: task.vendors.map(vendor => `${vendor.name} | ${vendor.wallet}`).join("\n") })],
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
      await updateTask(bot, id, owner, task => ({ ...task, ...patchTaskDetails(task, event.values) }), "slack");
    } catch (error) {
      if (error instanceof InputError) return { action: "errors", errors: error.errors };
      throw error;
    }
    return { action: "close" };
  });

  bot.onModalSubmit("sentinel_manage_vendors", async event => {
    const id = event.privateMetadata;
    if (event.user.userId !== owner || !taskInChannel(id)) return { action: "close" };
    const entries = (event.values.vendors ?? "").split(/\r?\n/).filter(line => line.trim()).map(line => line.split("|"));
    if (entries.some(entry => entry.length !== 2)) {
      return { action: "errors", errors: { vendors: "Use one Vendor name | 0xWallet line per vendor." } };
    }
    try {
      const vendors = parseVendors(entries.map(([name, wallet]) => ({ name, wallet })));
      await updateTask(bot, id, owner, task => ({ ...task, vendors }), "slack");
    } catch (error) {
      if (error instanceof InputError) return { action: "errors", errors: { vendors: error.message } };
      throw error;
    }
    return { action: "close" };
  });

  bot.onModalSubmit("sentinel_confirm_delete", async event => {
    if (event.user.userId === owner && taskInChannel(event.privateMetadata)) await deleteTask(bot, event.privateMetadata);
    return { action: "close" };
  });

  bot.onAction("sentinel_task_details", async (event) => {
    if (event.user.userId !== owner || slack.decodeThreadId(event.threadId).channel !== channel) return;
    const id = slack.encodeThreadId({ channel, threadTs: event.messageId });
    const task = (await bot.thread(id).state)?.task;
    if (!task) return;
    await event.openModal(Modal({
      callbackId: "sentinel_view_task",
      title: "Approved vendors",
      closeLabel: "Done",
      children: task.vendors.map(vendor => CardText(`*${slackText(vendor.name)}*\n\`${vendor.wallet}\``)),
    }));
  });
}
