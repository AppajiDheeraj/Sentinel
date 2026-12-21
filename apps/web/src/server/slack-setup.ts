import { parseTask } from "@sentinel/engine/purchases";
import { createSentinelSlack, Modal, taskCard, TextInput } from "@sentinel/engine/slack";

export function registerSetup(bot: NonNullable<ReturnType<typeof createSentinelSlack>>, owner: string, channel: string) {
  const slack = bot.getAdapter("slack");
  const walletUrl = process.env.SENTINEL_PUBLIC_URL?.replace(/\/$/, "");

  bot.onAppHomeOpened(async (event) => {
    if (event.userId !== owner || event.tab !== "home") return;
    await slack.publishHomeView(owner, {
      type: "home",
      blocks: [
        { type: "header", text: { type: "plain_text", text: "Sentinel purchasing" } },
        { type: "section", text: { type: "mrkdwn", text: `Start a task in <#${channel}>. Every task gets its own thread, approved vendors, and spending limits.` } },
        { type: "actions", elements: [
          { type: "button", action_id: "sentinel_setup", style: "primary", text: { type: "plain_text", text: "Set up a task" } },
          ...(walletUrl ? [{
            type: "button", action_id: "sentinel_wallet", url: walletUrl,
            text: { type: "plain_text", text: "Open wallet setup" },
          }] : []),
        ] },
      ],
    });
  });

  bot.onAction("sentinel_setup", async (event) => {
    if (event.user.userId !== owner) return;
    const channelInfo = await slack.fetchChannelInfo(`slack:${channel}`).catch(() => undefined);
    await event.openModal(Modal({
      callbackId: "sentinel_task",
      title: "Set up a purchasing task",
      submitLabel: "Create task",
      children: [
        TextInput({ id: "channel", label: "Slack channel name", initialValue: channelInfo?.name || channel }),
        TextInput({ id: "description", label: "Task description", multiline: true, maxLength: 1000 }),
        TextInput({ id: "budget", label: "Total budget (USDC)", placeholder: "1000" }),
        TextInput({ id: "cap", label: "Maximum per payment (USDC)", placeholder: "300" }),
        TextInput({ id: "count", label: "Number of allowed payments", placeholder: "4" }),
        TextInput({ id: "hours", label: "Active duration (hours)", placeholder: "72" }),
        TextInput({ id: "vendors", label: "Approved vendors", multiline: true, maxLength: 2800,
          placeholder: "One Vendor name | 0xWallet per line" }),
        TextInput({ id: "mandateId", label: "Testnet mandate ID (optional)", optional: true }),
      ],
    }));
  });

  bot.onModalSubmit("sentinel_task", async (event) => {
    if (event.user.userId !== owner) return { action: "close" };
    const parsed = parseTask(event.values, true, Date.now());
    if (!parsed.task) return { action: "errors", errors: parsed.errors };

    const channelInfo = await slack.fetchChannelInfo(`slack:${channel}`).catch(() => undefined);
    const name = event.values.channel?.trim().replace(/^#/, "");
    if (!name || (name !== channelInfo?.name?.replace(/^#/, "") && name !== channel)) {
      return { action: "errors", errors: { channel: "Use the configured Slack channel name or channel ID." } };
    }

    const task = parsed.task;
    const channelThread = slack.encodeThreadId({ channel, threadTs: "" });
    const message = await slack.postMessage(channelThread, "Preparing Sentinel task…");
    const id = slack.encodeThreadId({ channel, threadTs: message.id });
    const thread = bot.thread(id);
    await thread.setState({ task });
    await slack.editMessage(id, message.id, taskCard(task, owner, id));
    return { action: "close" };
  });

  bot.onAction(["sentinel_edit_task", "sentinel_manage_vendors", "sentinel_delete_task"], async (event) => {
    if (event.user.userId !== owner || !event.value) return;
    const taskId = event.value;
    const state = await bot.thread(taskId).state;
    if (!state?.task) return;
    if (event.actionId === "sentinel_edit_task") {
      const task = state.task;
      await event.openModal(Modal({ callbackId: "sentinel_edit_task", privateMetadata: taskId,
        title: "Edit purchasing task", submitLabel: "Save changes", children: [
          TextInput({ id: "description", label: "Task description", initialValue: task.description, multiline: true, maxLength: 1000 }),
          TextInput({ id: "budget", label: "Total budget (USDC)", initialValue: String(Number(task.budget) / 1_000_000) }),
          TextInput({ id: "cap", label: "Maximum per payment (USDC)", initialValue: String(Number(task.cap) / 1_000_000) }),
          TextInput({ id: "count", label: "Allowed payments", initialValue: String(task.count) }),
          TextInput({ id: "hours", label: "Active duration remaining (hours)", initialValue: String(Math.max(1, Math.ceil((task.expiresAt - Date.now()) / 3_600_000))) }),
        ] }));
    } else if (event.actionId === "sentinel_manage_vendors") {
      await event.openModal(Modal({ callbackId: "sentinel_manage_vendors", privateMetadata: taskId,
        title: "Manage approved vendors", submitLabel: "Save vendors", children: [
          TextInput({ id: "vendors", label: "One vendor per line · add, edit, or remove lines", initialValue: state.task.vendors.map(v => `${v.name} | ${v.wallet}`).join("\n"), multiline: true, maxLength: 2800 }),
        ] }));
    } else {
      await event.openModal(Modal({ callbackId: "sentinel_confirm_delete", privateMetadata: taskId,
        title: "Delete purchasing task?", submitLabel: "Delete task" }));
    }
  });

  bot.onModalSubmit("sentinel_edit_task", async (event) => {
    if (event.user.userId !== owner || !event.privateMetadata) return { action: "close" };
    const thread = bot.thread(event.privateMetadata);
    const current = (await thread.state)?.task;
    if (!current) return { action: "close" };
    const parsed = parseTask({ ...event.values, vendors: current.vendors.map(v => `${v.name} | ${v.wallet}`).join("\n") }, true, Date.now());
    if (!parsed.task) return { action: "errors", errors: parsed.errors };
    await thread.setState({ task: { ...parsed.task, mandateId: current.mandateId } });
    await slack.editMessage(event.privateMetadata, slack.decodeThreadId(event.privateMetadata).threadTs,
      taskCard({ ...parsed.task, mandateId: current.mandateId }, owner, event.privateMetadata));
    return { action: "close" };
  });

  bot.onModalSubmit("sentinel_manage_vendors", async (event) => {
    if (event.user.userId !== owner || !event.privateMetadata) return { action: "close" };
    const thread = bot.thread(event.privateMetadata);
    const current = (await thread.state)?.task;
    if (!current) return { action: "close" };
    const parsed = parseTask({ description: current.description, budget: String(Number(current.budget) / 1_000_000),
      cap: String(Number(current.cap) / 1_000_000), count: String(current.count),
      hours: String(Math.max(1, Math.ceil((current.expiresAt - Date.now()) / 3_600_000))), vendors: event.values.vendors ?? "" }, true, Date.now());
    if (!parsed.task) return { action: "errors", errors: { vendors: parsed.errors.vendors ?? "Check the task fields and try again." } };
    const task = { ...current, vendors: parsed.task.vendors };
    await thread.setState({ task });
    await slack.editMessage(event.privateMetadata, slack.decodeThreadId(event.privateMetadata).threadTs, taskCard(task, owner, event.privateMetadata));
    return { action: "close" };
  });

  bot.onModalSubmit("sentinel_confirm_delete", async (event) => {
    if (event.user.userId !== owner || !event.privateMetadata) return { action: "close" };
    const id = event.privateMetadata;
    const root = slack.decodeThreadId(id).threadTs;
    const thread = bot.thread(id);
    await thread.setState({});
    await slack.deleteMessage(id, root);
    return { action: "close" };
  });
}
