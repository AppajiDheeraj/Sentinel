import { decide } from "@sentinel/engine/agents";
import { parseQuote } from "@sentinel/engine/mandate";
import { createSentinelSlack } from "@sentinel/engine/slack";
import { getRun, start } from "workflow/api";
import { purchaseWorkflow } from "./purchase-workflow";

const help = "Tell me what you want to buy, or send `quote <payee address> <amount in token base units>` on the first line and optional vendor context below. Reply with `@Sentinel status` in the same thread to check the latest run.";

function registerSlack() {
  const bot = createSentinelSlack();
  if (!bot) return;

  const slack = bot.getAdapter("slack");
  bot.onNewMention(async (thread, message) => {
    if (message.author.isBot !== false || message.author.isSystem
      || message.author.userId !== process.env.SLACK_OWNER_USER_ID
      || slack.decodeThreadId(thread.id).channel !== process.env.SLACK_CHANNEL_ID) return;

    const raw = message.raw as { text?: string };
    const request = (raw.text ?? message.text).replace(`<@${slack.botUserId}>`, "").trim();
    if (!request) return void await thread.post(help);
    if (request.length > 4_000) return void await thread.post("Keep the request within 4,000 characters.");

    let pending: Awaited<ReturnType<typeof thread.post>> | undefined;
    try {
      const quote = parseQuote(request);
      if (quote.kind === "invalid") return void await thread.post(help);

      const decision = quote.kind === "quote" ? { intent: "purchase" } : await decide(request);
      if (decision.intent === "help") return void await thread.post(help);
      if (decision.intent === "status") {
        const state = await thread.state;
        if (!state?.runId) return void await thread.post("There is no purchase run in this thread.");
        const status = await getRun(state.runId).status;
        return void await thread.post(`Latest purchase run: ${status}.`);
      }

      pending = await thread.post("Sentinel is reviewing this request.");
      const run = await start(purchaseWorkflow, [request, thread.id, pending.id]);
      pending = undefined;
      await thread.setState({ runId: run.runId });
    } catch {
      if (pending) {
        await slack.editMessage(thread.id, pending.id, "Sentinel could not queue this request. Try again.");
      } else {
        await thread.post("Sentinel could not process this request. Try again.");
      }
    }
  });
  return bot;
}

export const sentinelSlack = registerSlack();
