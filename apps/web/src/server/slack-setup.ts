import { parseTask, usdc } from "@sentinel/engine/purchases";
import { Checkboxes, createSentinelSlack, Modal, SelectOption, slackText, TextInput } from "@sentinel/engine/slack";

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
        Checkboxes({ id: "confirm", label: "Vendor wallet verification",
          options: [SelectOption({ label: "I checked each full receiving address", value: "confirmed" })] }),
        TextInput({ id: "mandateId", label: "Testnet mandate ID (optional)", optional: true }),
      ],
    }));
  });

  bot.onModalSubmit("sentinel_task", async (event) => {
    if (event.user.userId !== owner) return { action: "close" };
    const parsed = parseTask(event.values, event.multiValues?.confirm?.includes("confirmed") === true, Date.now());
    if (!parsed.task) return { action: "errors", errors: parsed.errors };

    const channelInfo = await slack.fetchChannelInfo(`slack:${channel}`).catch(() => undefined);
    const name = event.values.channel?.trim().replace(/^#/, "");
    if (!name || (name !== channelInfo?.name?.replace(/^#/, "") && name !== channel)) {
      return { action: "errors", errors: { channel: "Use the configured Slack channel name or channel ID." } };
    }

    const task = parsed.task;
    const channelThread = slack.encodeThreadId({ channel, threadTs: "" });
    const message = await slack.postMessage(channelThread, { raw: slackText([
      "Purchasing task ready",
      task.description,
      `Budget ${usdc(task.budget)} · Per payment ${usdc(task.cap)} · Up to ${task.count} payments`,
      `Active until ${new Date(task.expiresAt).toISOString()}`,
      `Approved vendors\n${task.vendors.map(vendor => `${vendor.name} · ${vendor.wallet}`).join("\n")}`,
      "Reply in this thread with @Sentinel and your request. Use @Sentinel quote <wallet> <amount in USDC> to request private approval.",
    ].join("\n\n")) });
    const thread = bot.thread(slack.encodeThreadId({ channel, threadTs: message.id }));
    await thread.setState({ task });
    return { action: "close" };
  });
}
