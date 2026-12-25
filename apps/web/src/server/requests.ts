import { randomUUID } from "node:crypto";
import { decide } from "@sentinel/engine/agents";
import { parsePaymentQuote, usdc } from "@sentinel/engine/purchases";
import { sellerName, type Exchange, type Offer } from "@sentinel/engine/sellers";
import { Card, CardText, Field, Fields } from "chat";
import { reviewCard, slackText, type ThreadState } from "@sentinel/engine/slack";
import { asksAboutVendors, describeShortlist, readShortlist, recordFallback } from "./shortlist";
import { start } from "workflow/api";
import { purchaseWorkflow } from "./purchase-workflow";
import { appendLog, progressKey, readTask, reply, webThread, type Bot } from "./tasks";

export const help = "Ask Sentinel for a purchasing plan, ask \"who was the next best vendor?\", or send quote <wallet> <amount in USDC> for a payment proposal. Send status for the latest run.";

/**
 * Handle one owner request for a task thread. Slack mentions and dashboard messages both land here,
 * so a request from either client starts the same workflow and shows up in both places.
 */
export async function handleRequest(bot: Bot, threadId: string, owner: string | undefined, request: string, purchase = false) {
  if (!request) return reply(bot, threadId, help);
  if (request.length > 4_000) return reply(bot, threadId, "Keep the request within 4,000 characters.");

  const thread = bot.thread(threadId);
  const slack = bot.getAdapter("slack");
  const isQuote = /^quote\b/i.test(request);
  const quote = isQuote ? parsePaymentQuote(request) : undefined;
  let pending: Awaited<ReturnType<typeof thread.post>> | undefined;
  let queuedMessageId: string | undefined;
  try {
    const state = await thread.state as ThreadState | null;
    if (!state?.task) return reply(bot, threadId, "Open Sentinel’s Home tab to create a task, then reply in that task’s thread.");
    if (/^status\b/i.test(request) || state.task.expiresAt <= Date.now()) {
      const status = state.task.expiresAt <= Date.now() ? "Expired" : (await readTask(bot, threadId))?.status;
      return reply(bot, threadId, `Task status: ${status ?? "unavailable"}.`);
    }

    if (isQuote && !quote) return reply(bot, threadId, help);
    if (!quote && !purchase && asksAboutVendors(request)) return answerVendors(bot, threadId);
    if (!quote && !purchase) {
      const decision = await decide(request);
      if (decision.intent === "vendors") return answerVendors(bot, threadId);
      if (decision.intent === "help") return reply(bot, threadId, help);
      if (decision.intent === "status") {
        return reply(bot, threadId, `Task status: ${(await readTask(bot, threadId))?.status ?? "unavailable"}.`);
      }
    }

    const summary = purchase ? "Sentinel is negotiating with approved seller agents." : quote ? "Sentinel is checking this vendor quote and its spending limits." : "Sentinel is preparing a purchasing plan.";
    pending = webThread(threadId) ? undefined : await thread.post(reviewCard("Review in progress", summary, quote));
    const messageId = pending ? `${threadId}:${pending.id}` : randomUUID();
    queuedMessageId = messageId;
    const store = bot.getState();
    await store.set(progressKey(messageId), { title: "Review in progress", detail: summary, status: "working", summary, quote, updatedAt: Date.now() }, 30 * 24 * 60 * 60 * 1000);
    await appendLog(bot, threadId, { kind: "run", id: messageId, quote });
    const token = `sentinel-payment-${randomUUID()}`;
    const run = await start(purchaseWorkflow, [{ request, task: state.task, owner,
      threadId, messageId, quote, token, purchase }], quote || purchase ? { hook: { token } } : {});
    pending = undefined;
    await thread.setState({ runId: run.runId, messageId }).catch(error => console.error("Could not save queued run", run.runId, error));
  } catch {
    if (queuedMessageId) {
      const failed = "Sentinel could not queue this request. Try again.";
      if (pending) await slack.editMessage(threadId, pending.id, failed).catch(console.error);
      await bot.getState().set(progressKey(queuedMessageId), { title: "Request not queued", detail: failed, status: "unavailable",
        summary: failed, quote, updatedAt: Date.now() }, 30 * 24 * 60 * 60 * 1000);
    } else {
      await reply(bot, threadId, "Sentinel could not process this request. Try again.");
    }
  }
}

/** Answer "who was next?" from the recorded ranking: Slack gets its own formatting, the dashboard gets Markdown. */
async function answerVendors(bot: Bot, threadId: string) {
  const list = await readShortlist(bot.getState(), threadId);
  if (!webThread(threadId)) await bot.thread(threadId).post(Card({ title: "Vendors for this task", children: [CardText(slackText(describeShortlist(list, "*")))] }));
  await appendLog(bot, threadId, { kind: "bot", text: describeShortlist(list, "**") });
}

/**
 * The contract refused a vendor. Tell the owner who was refused and why, then queue the next ranked offer
 * as a new run with its own approval. Without a backup, say so.
 */
export async function startFallback(run: { task: ThreadState["task"] & object; threadId: string; owner?: string; request: string },
  refused: Offer, outcome: { title?: string; status?: string; summary: string }, next?: Offer, backups: Offer[] = [], conversation?: Exchange[]) {
  const { sentinelSlack: bot } = await import("./slack");
  if (!bot) return;
  await bot.initialize();
  const { threadId } = run;
  const refusedName = sellerName(refused);
  const reason = outcome.summary;
  // A contract revert and Sentinel's own registry check (which mirrors the contract's tier rule) read differently.
  const soldOut = outcome.title === "Order not confirmed";
  const refuser = soldOut ? "A last check" : outcome.status === "rejected" ? "The mandate contract" : "Sentinel's vendor check";
  await recordFallback(bot.getState(), threadId, refused.sellerId, reason, next?.sellerId);
  const nextName = next && sellerName(next);
  const dropped = soldOut ? "could not fill the order" : "was refused";
  const headline = next ? `${refusedName} ${dropped}. Next best: ${nextName} at ${usdc(next.amount)}.` : `${refusedName} ${dropped}, and no backup offer is left.`;
  if (!webThread(threadId)) {
    await bot.thread(threadId).post(Card({
      title: next ? `Switching to ${nextName}` : `${refusedName} refused`,
      children: [
        CardText(`*${refuser} refused ${slackText(refusedName)}.*\n>${slackText(reason).replaceAll("\n", "\n>")}`),
        Fields([
          Field({ label: "Refused", value: `${slackText(refusedName)} · ${usdc(refused.amount)}` }),
          Field({ label: "USDC moved", value: "0" }),
          ...(next ? [
            Field({ label: "Next best", value: `${slackText(nextName!)} · ${usdc(next.amount)}` }),
            Field({ label: "Delivery estimate", value: `${next.deliveryHours} hours` }),
          ] : []),
        ]),
        CardText(next ? `${slackText(nextName!)} confirmed its offer. Approve it in your private Sentinel message or the dashboard.`
          : "Create a new task or adjust the limits to try again."),
      ],
    })).catch(error => console.error("Could not post fallback to Slack", threadId, error));
  }
  await appendLog(bot, threadId, { kind: "bot", text: `**${headline}**\n${refuser} refused it: ${reason}${next ? `\nDelivery estimate: ${next.deliveryHours} hours. Approve the new offer below.` : ""}` });
  if (!next) return;

  const thread = bot.thread(threadId);
  const summary = `Checking ${nextName}'s offer after ${refusedName} ${dropped}.`;
  const pending = webThread(threadId) ? undefined : await thread.post(reviewCard("Review in progress", summary, next, undefined, next));
  const messageId = pending ? `${threadId}:${pending.id}` : randomUUID();
  await bot.getState().set(progressKey(messageId), { title: "Review in progress", detail: summary, status: "working", summary, quote: next, updatedAt: Date.now() }, 30 * 24 * 60 * 60 * 1000);
  await appendLog(bot, threadId, { kind: "run", id: messageId, quote: next });
  const token = `sentinel-payment-${randomUUID()}`;
  const started = await start(purchaseWorkflow, [{ request: run.request, task: run.task, owner: run.owner, threadId, messageId, token,
    fallback: { offer: next, backups, refused: refusedName, conversation } }], { hook: { token } });
  await thread.setState({ runId: started.runId, messageId }).catch(error => console.error("Could not save fallback run", started.runId, error));
}
