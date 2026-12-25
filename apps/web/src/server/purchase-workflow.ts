import { createHook, sleep } from "workflow";
import { assessRisk, planPurchase, reviewQuote, scoutVendors, verifyOutcome } from "@sentinel/engine/agents";
import { escalate, judge, priceConcern, probe as probePayment } from "@sentinel/engine/guardian";
import { leftToSpend, simulatePayment } from "@sentinel/engine/mandate";
import { threadRefusal, type PaymentQuote, type Task } from "@sentinel/engine/purchases";
import { hostedSeller, productName, sellerIdOf, sellerName, type Exchange, type Offer } from "@sentinel/engine/sellers";
import { usdc } from "@sentinel/engine/purchases";
import type { AgentNote, RunStatus } from "@sentinel/engine/slack";

type Run = {
  request: string;
  task: Task;
  threadId: string;
  messageId: string;
  owner?: string;
  quote?: PaymentQuote;
  token: string;
  purchase?: boolean;
  /** Set when this run takes over from a refused vendor: the confirmed backup offer and those ranked after it. */
  fallback?: { offer: Offer; backups: Offer[]; refused: string; conversation?: Exchange[] };
};

async function plan(task: Task, request: string) {
  "use step";
  return planPurchase({ task, request });
}
plan.maxRetries = 0;

async function scout(task: Task, request: string) {
  "use step";
  const { registryVendors } = await import("@sentinel/engine/registry");
  return scoutVendors({ task: { ...task, vendors: await registryVendors() }, request });
}
scout.maxRetries = 0;

async function negotiate(task: Task, request: string, quote: PaymentQuote) {
  "use step";
  return reviewQuote({ task, request, quote });
}
negotiate.maxRetries = 0;

async function guard(task: Task, request: string, quote: PaymentQuote) {
  "use step";
  return assessRisk({ task, request, quote, concern: threadRefusal(task, quote, Date.now()) });
}
guard.maxRetries = 0;

async function postApproval(run: Run, quote: PaymentQuote, risk: string, offer?: Offer) {
  "use step";
  if (!run.owner || run.threadId.startsWith("slack:web:")) return;
  const { requestSlackApproval, slackThreadLink } = await import("@sentinel/engine/slack");
  const warning = threadRefusal(run.task, quote, Date.now());
  return requestSlackApproval(run.owner, run.token, run.task, quote,
    [warning, risk].filter(Boolean).join("\n"), slackThreadLink(run.threadId), offer, run.threadId);
}

type Outcome = { title: string; status: RunStatus; summary: string; notes?: AgentNote[]; offer?: Offer; conversation?: Exchange[]; hash?: string };

async function executeApproved(threadId: string, approvedTask: Task, quote: PaymentQuote, deadline: number, offer?: Offer, automatic = false, replacementMandate = false, messageId = ""): Promise<Outcome> {
  "use step";
  const { readStoredTask, withStore } = await import("@sentinel/engine/slack");
  const { createReceipt, refusalFor } = await import("./trust");
  const task = await readStoredTask(threadId);
  const now = Date.now();
  if (now >= deadline) return { title: "Approval expired", status: "expired", summary: "The approval window closed." };
  if (!task || (task.mandateId !== approvedTask.mandateId && !(replacementMandate && task.mandateId))) {
    return { title: "Outside task limits", status: "outside", summary: "The task or its mandate changed. Request a new quote." };
  }
  const refusal = threadRefusal(task, quote, now);
  if (refusal) return now >= task.expiresAt
    ? { title: "Task expired", status: "expired", summary: refusal }
    : { title: "Outside task limits", status: "outside", summary: refusal };
  if (offer && (task.description !== approvedTask.description ||
      sellerIdOf(quote.payee) !== offer.sellerId || !task.vendors.some(vendor => sellerIdOf(vendor.wallet) === offer.sellerId))) {
    return { title: "Outside task limits", status: "outside", summary: "The purchase request or approved seller changed. Start a new task." };
  }
  if (automatic && (!task.autoPayLimit || BigInt(quote.amount) > BigInt(task.autoPayLimit))) {
    return { title: "Outside task limits", status: "outside", summary: "The automatic limit changed. Start a new task." };
  }
  // Tiers can change while an approval waits, so check them at execution time.
  if (task.buyer && process.env.SENTINEL_LIVE_PAYMENTS !== "true") return { title: "Payment disabled", status: "unavailable", summary: "Live payments are disabled." };
  const trustRefusal = await withStore(store => refusalFor(store, threadId, task, quote.payee, quote.amount))
    .catch(() => "Could not verify the vendor registry or task state.");
  if (trustRefusal) return { title: "Blocked by vendor tier", status: "outside", summary: trustRefusal };
  if (process.env.SENTINEL_LIVE_PAYMENTS === "true") {
    const { notConfirmed, payOnce } = await import("./payments");
    const goods = task.order?.kind === "goods" ? offer : undefined;
    // An approval can wait half an hour, so an outside vendor confirms again that it still has the goods.
    if (goods && !automatic && !hostedSeller(goods.sellerId)) {
      const { aboutToPay, acceptOffer } = await import("./negotiation");
      const { appOrigin } = await import("./vendors");
      if (!await acceptOffer(appOrigin(), goods, aboutToPay).catch(() => false)) return notConfirmed(goods);
    }
    return withStore(store => payOnce(store, task, threadId, messageId, quote, deadline, goods))
      .catch(() => ({ title: "Payment unavailable", status: "unavailable" as const, summary: "Check payment state before retrying." }));
  }
  const contract = await simulatePayment(quote, task.mandateId);
  if (!task.tierCaps && offer && contract.status === "rejected" && contract.code === "OverTierCap") {
    return { title: "On-chain authorization required", status: "authorization",
      summary: "The mandate contract refused this amount (OverTierCap). Create a replacement mandate with sufficient authorization and update the task’s mandate ID before the offer expires." };
  }
  if (contract.status !== "rejected") {
    await withStore(store => createReceipt(store, { id: messageId, taskId: threadId, wallet: quote.payee, amount: quote.amount,
      description: offer ? `${offer.quantity} × ${productName(offer)}` : task.description, contract: contract.status, account: task.account }));
  }
  const titles = { passed: "Simulation passed", rejected: "Simulation rejected", unavailable: "Simulation unavailable" };
  return { title: titles[contract.status], status: contract.status, summary: contract.message };
}

executeApproved.maxRetries = 0;

async function verify(outcome: string) {
  "use step";
  return verifyOutcome({ outcome, mode: "simulation only", paymentSent: false });
}
verify.maxRetries = 0;

async function report(
  thread: string, message: string, outcome: Outcome, quote?: PaymentQuote,
  link?: { threadId: string; messageId?: string; label: string; owner?: string },
  approval?: { token: string; deadline: number },
) {
  "use step";

  const { editSlackReport, reviewCard, runText, saveTaskProgress, slackThreadLink, syncSlackActivity } = await import("@sentinel/engine/slack");
  const button = link && { ...link, url: slackThreadLink(link.threadId, link.messageId) };
  const offer = outcome.offer;
  const terms = offer && `${offer.quantity} × ${productName(offer)} · ${sellerName(offer)} · ${usdc(offer.amount)} · Delivery estimate: ${offer.deliveryHours}h · Offer expires ${new Date(offer.expiresAt).toISOString()}`;
  const guardian = outcome.title === "Unapproved recipient" ? outcome.notes?.filter(note => note.agent === "Guardian") : undefined;
  const content = runText([terms, outcome.summary].filter(Boolean).join("\n\n"), guardian);
  await saveTaskProgress(message, { ...outcome, detail: content.slice(0, 250), quote, updatedAt: Date.now() }, approval);
  if (thread.startsWith("slack:web:")) return;
  const slackMessageId = message.split(":").at(-1)!;
  await editSlackReport(thread, slackMessageId, reviewCard(outcome.title, runText(outcome.summary, guardian), quote, button, offer)).catch(error => console.error("Could not mirror task status to Slack", message, error));
  await syncSlackActivity(thread, slackMessageId, outcome).catch(error => console.error("Could not update Slack activity", message, error));

}

async function editApproval(dm: { threadId: string; messageId: string }, thread: string, outcome: Outcome, quote: PaymentQuote) {
  "use step";
  const { editSlackReport, reviewCard, slackThreadLink } = await import("@sentinel/engine/slack");
  await editSlackReport(dm.threadId, dm.messageId, reviewCard(outcome.title, outcome.summary, quote,
    { url: slackThreadLink(thread), label: "Open task thread" }, outcome.offer)).catch(error => console.error("Could not update Slack approval", error));
}

async function collectOffers(task: Task, threadId: string) {
  "use step";
  const { negotiatePurchase } = await import("./negotiation");
  const { appOrigin } = await import("./vendors");
  const { withStore } = await import("@sentinel/engine/slack");
  const { tierSpent } = await import("./trust");
  return negotiatePurchase(task, appOrigin(), task.tierCaps ? {} : await withStore(store => tierSpent(store, threadId)));
}

/** Verifier reads the transaction itself and compares it with what was agreed. Its report never changes the outcome. */
async function checkOutcome(offer: Offer, outcome: Outcome) {
  "use step";
  const { grounded, verifyPurchase } = await import("@sentinel/engine/buying");
  const { readPayment } = await import("./payments");
  const paid = outcome.hash ? await readPayment(outcome.hash as `0x${string}`).catch(() => undefined) : undefined;
  const matches = paid?.succeeded && paid.payments.some(payment => payment.paidTo === offer.payee && payment.amount === offer.amount);
  // Code compares wallets and amounts. The agent weighs the whole picture and explains it.
  const mismatch = outcome.status === "paid" && paid && !matches ? "The transaction does not show the agreed payment. Check it on BaseScan before relying on this order." : undefined;
  const transaction = paid ? { ...paid, payments: paid.payments.map(({ paidTo, amount }) => ({ paidTo, total: usdc(amount) })) } : outcome.hash ? "could not be read" : "none";
  const evidence = { agreed: { quantity: offer.quantity, total: usdc(offer.amount), wallet: offer.payee },
    outcome: { result: outcome.title, realPayments: process.env.SENTINEL_LIVE_PAYMENTS === "true", detail: outcome.summary }, transaction };
  const report = await verifyPurchase(evidence);
  const summary = grounded(report?.summary, evidence);
  if (mismatch) return mismatch;
  return `${report?.consistent === false ? "Something does not add up. " : ""}${summary?.slice(0, 500) ?? outcome.summary}`;
}
checkOutcome.maxRetries = 0;

/** A data order skips negotiation: the paid API names its own price in an HTTP 402 answer. */
async function quoteData(task: Task) {
  "use step";
  const { reportProduct, requestReport } = await import("./data-api");
  const product = reportProduct(task);
  if (!product) return;
  const { registryVendors } = await import("@sentinel/engine/registry");
  const { appOrigin } = await import("./vendors");
  const offer = await requestReport(appOrigin(), product, await registryVendors()).catch(() => undefined);
  return { offer };
}

/** Collect what was paid for. A failure here never repeats the payment. */
async function deliverData(task: Task, threadId: string, messageId: string, offer: Offer, hash?: string) {
  "use step";
  if (!hash) return;
  const { collectReport, paymentReason, paymentSubject, reportProduct } = await import("./data-api");
  const { appOrigin } = await import("./vendors");
  const { sentinelSlack: bot } = await import("./slack");
  const { reply } = await import("./tasks");
  const { getAddress } = await import("viem");
  const product = reportProduct(task);
  if (!bot || !product) return;
  await bot.initialize();
  const text = await collectReport(appOrigin(), product, task.order!.item, hash, paymentReason(threadId, messageId, paymentSubject(task), getAddress(offer.payee), offer.amount))
    .catch(() => "The payment went through, but the data API did not return the report. Nothing was paid twice.");
  await reply(bot, threadId, text);
}
deliverData.maxRetries = 0;

/** The money has moved, so tell the vendor which order it was for and show its new stock. */
async function finishOrder(offer: Offer, hash: string) {
  "use step";
  const { tellPaid } = await import("./negotiation");
  const { appOrigin, forgetCatalog } = await import("./vendors");
  await tellPaid(appOrigin(), offer, hash);
  await forgetCatalog(offer.payee);
}
/** The payment event on-chain says the same thing, so a vendor that cannot be reached does not change the outcome. */
const settle = async (task: Task, offer: Offer | undefined, outcome: Outcome) => {
  if (offer && outcome.hash && outcome.status === "paid" && task.order?.kind === "goods") await finishOrder(offer, outcome.hash).catch(() => undefined);
};

async function keepShortlist(threadId: string, candidates: import("./shortlist").Candidate[]) {
  "use step";
  const { withStore } = await import("@sentinel/engine/slack");
  const { saveShortlist } = await import("./shortlist");
  await withStore(store => saveShortlist(store, threadId, candidates)).catch(error => console.error("Could not save vendor ranking", threadId, error));
}

/** A refusal is the contract, a tier change or an empty shelf saying no to this vendor, not the owner saying no. */
const refusedByChecks = (outcome: Outcome) => outcome.status === "rejected" || outcome.title === "Blocked by vendor tier" || outcome.title === "Order not confirmed";

async function fallBack(run: Run, refused: Offer, outcome: Outcome, backups: Offer[], conversation?: Exchange[]) {
  "use step";
  const { acceptOffer, nowBest } = await import("./negotiation");
  const { startFallback } = await import("./requests");
  const { appOrigin } = await import("./vendors");
  const origin = appOrigin();
  for (const [index, next] of backups.entries()) {
    if (next.expiresAt <= Date.now() + 60_000 || !await acceptOffer(origin, next, nowBest).catch(() => false)) continue;
    await startFallback(run, refused, outcome, next, backups.slice(index + 1), conversation);
    return;
  }
  await startFallback(run, refused, outcome);
}
fallBack.maxRetries = 0;

const sellerMessages = (offer: Offer, conversation: Exchange[] = []) => {
  const seller = sellerName(offer);
  return conversation.filter(turn => turn.from === seller).map(turn => turn.reason);
};

/** Guardian's check of an eligible offer. An alarm sends the offer to the owner, even below the automatic limit. */
async function guardOffer(task: Task, offer: Offer, backups: Offer[], listed?: string, conversation?: Exchange[]) {
  "use step";
  // Earlier orders may have used part of the budget. If the contract cannot be read, the caller asks the owner.
  const code = probePayment({ ...task, budget: task.mandateId ? await leftToSpend(task.mandateId) : task.budget }, offer);
  const price = priceConcern(offer.amount, listed, backups.map(backup => backup.amount));
  const model = await judge({ task: task.description, messages: sellerMessages(offer, conversation), quote: { payee: offer.payee, amount: offer.amount } });
  return {
    alarm: !!price || escalate(code, model),
    text: `Wallet and limit check: ${code.reason} ${price ? `Price check: ${price} ` : ""}Message check: ${model ? model.reason : "Unavailable, so the owner decides."}`,
  };
}

/**
 * The offer with the swapped wallet is already out of the running. Ask the contract anyway, as if Guardian had missed it.
 * With live payments on, the agent sends the payment for real and the contract reverts it.
 */
async function checkInvalidOffer(task: Task, messageId: string, offer: Offer, conversation: Exchange[]) {
  "use step";
  const [model, proof] = await Promise.all([
    judge({ task: task.description, messages: sellerMessages(offer, conversation), quote: { payee: offer.payee, amount: offer.amount } }),
    refuseOnChain(task, messageId, offer).catch(error => {
      console.error("Could not send the refused payment", messageId, error instanceof Error ? error.name : "unknown error");
      return undefined;
    }),
  ]);
  const verdict = proof?.verdict ?? await simulatePayment(offer, task.mandateId, task.agent);
  const contract = proof?.outcome === "reverted" ? `The agent sent this payment anyway. The contract refused it. ${verdict.message} https://sepolia.basescan.org/tx/${proof.hash}`
    : proof?.outcome === "success" ? `The contract accepted a payment Guardian flagged. https://sepolia.basescan.org/tx/${proof.hash}`
    : proof?.hash ? `The agent sent this payment anyway and is waiting for confirmation. https://sepolia.basescan.org/tx/${proof.hash}`
    : `Contract simulation: ${verdict.message}`;
  return {
    guardian: `Guardian flagged the unapproved receiving wallet ${offer.payee}.${model?.flagged ? ` Message check: ${model.reason}` : ""}`,
    contract: proof?.outcome === "success" || proof?.outcome === "pending" ? contract : `${contract}\n\nUSDC moved: 0.`,
    status: verdict.status === "rejected" ? "rejected" as const : "outside" as const,
  };
}
checkInvalidOffer.maxRetries = 0;

async function refuseOnChain(task: Task, messageId: string, offer: Offer) {
  if (process.env.SENTINEL_LIVE_PAYMENTS !== "true" || !task.buyer || !task.mandateId) return;
  const { withStore } = await import("@sentinel/engine/slack");
  const { paymentAgentKey } = await import("./agent-wallet");
  const { sendRefusedPayment } = await import("./payments");
  const key = await paymentAgentKey(task.account, task.agent);
  return withStore(async store => {
    // One proof per run, even if the workflow engine replays this step.
    if (!await store.setIfNotExists("sentinel:refusal-proof:" + messageId, true, 31 * 86_400_000)) return;
    return sendRefusedPayment(store, key, task.mandateId!, offer);
  });
}

export async function purchaseWorkflow(run: Run) {
  "use workflow";

  const { task, request, threadId, messageId } = run;
  let quote = run.quote;
  let offer: Offer | undefined = run.fallback?.offer;
  let backups: Offer[] = run.fallback?.backups ?? [];
  let conversation: Exchange[] | undefined;
  let listed: string | undefined;
  let contextNotes: AgentNote[] = run.fallback ? [{ agent: "Negotiator", text: `${run.fallback.refused} was refused, so Sentinel confirmed the next best offer over A2A.` }] : [];
  if (offer) quote = offer;
  const unavailable = "Assessment unavailable.";
  const expiredTask: Outcome = { title: "Task expired", status: "expired", summary: "Create a new task to continue." };
  const data = run.purchase ? await quoteData(task).catch(() => undefined) : undefined;
  if (data) {
    if (!data.offer) {
      await report(threadId, messageId, { title: "Data unavailable", status: "unavailable", summary: "The data API did not quote a price from a registered vendor. No payment attempted." });
      return;
    }
    offer = quote = data.offer;
    const vendor = sellerName(data.offer);
    conversation = [
      { id: `${offer.id}-request`, from: "Negotiator", to: vendor, reason: `Requested the price report for ${task.order!.item} from the data API.` },
      { id: `${offer.id}-price`, from: vendor, to: "Negotiator", reason: "This report has a fixed price. It is delivered once the payment is confirmed. (HTTP 402)", amount: offer.amount },
    ];
  } else if (run.purchase) {
    const result = await collectOffers(task, threadId).catch(() => undefined);
    if (!result) {
      await report(threadId, messageId, { title: "Negotiation unavailable", status: "unavailable", summary: "Could not read vendor registry or negotiation state. No payment attempted." });
      return;
    }
    ({ offer, conversation, backups, listed } = result);
    await keepShortlist(threadId, result.candidates);
    const probe = result.invalid[0];
    const probeVerdict = probe && await checkInvalidOffer(task, messageId, probe, conversation);
    contextNotes = [
      { agent: "Planner", text: task.order
        ? `Read the order as ${task.order.quantity} ${task.order.item}${task.order.deliverBy ? ` by ${new Date(task.order.deliverBy).toISOString().slice(0, 10)}` : ""}.${task.order.priority === "speed" ? " Speed matters most to the owner." : task.order.priority === "price" ? " Price matters most to the owner." : ""}`
        : "This task has no order. Create a new task and say what to buy." },
      ...(result.notes.some(note => note.agent === "Scout") ? [] : [{ agent: "Scout" as const, text: "No vendor is eligible for this order." }]),
      ...result.notes,
      ...(probeVerdict ? [{ agent: "Guardian" as const, text: `${probeVerdict.guardian} ${probeVerdict.contract}` }] : []),
    ];
    if (!offer) {
      await report(threadId, messageId, {
        title: probe ? "Unapproved recipient" : "No eligible offer",
        status: probeVerdict ? probeVerdict.status : "unavailable",
        summary: probeVerdict ? probeVerdict.contract : "No vendor could fill this order within your limits. Ask \"which vendors were compared?\" to see why, or create a new task.",
        notes: contextNotes.map(note => note.agent === "Guardian" && probeVerdict ? { ...note, text: probeVerdict.guardian } : note), conversation, offer: probe,
      }, probe);
      return;
    }
    quote = offer;
  }
  if (!quote) {
    const [planResult, scoutResult] = await Promise.all([
      plan(task, request).catch(() => unavailable),
      scout(task, request).catch(() => unavailable),
    ]);
    await report(threadId, messageId, { title: "Plan ready", status: "plan",
      summary: "Here is the purchasing plan for this task.",
      notes: [{ agent: "Planner", text: planResult }, { agent: "Scout", text: scoutResult }] });
    return;
  }

  const remaining = Math.min(task.expiresAt - Date.now(), (offer?.expiresAt ?? Infinity) - Date.now(), 30 * 60 * 1000);
  if (remaining <= 0) {
    await report(threadId, messageId, expiredTask, quote);
    return;
  }

  const guarded = offer && await guardOffer(task, offer, backups, listed, conversation ?? run.fallback?.conversation).catch(() => ({ alarm: true, text: "Assessment unavailable, so the owner decides." }));
  const [negotiation, risk] = guarded ? [data ? "The data API set this price with HTTP 402." : undefined, threadRefusal(task, quote, Date.now()) ?? guarded.text] : await Promise.all([
    negotiate(task, request, quote).catch(() => unavailable),
    guard(task, request, quote).catch(() => unavailable),
  ]);
  const deadline = Math.min(task.expiresAt, offer?.expiresAt ?? Infinity, Date.now() + remaining);
  if (deadline <= Date.now()) {
    await report(threadId, messageId, expiredTask, quote);
    return;
  }
  const flagged = contextNotes.find(note => note.agent === "Guardian");
  const reviewNotes: AgentNote[] = [
    ...contextNotes.filter(note => note !== flagged), { agent: "Guardian", text: [risk, flagged && `Vendor refused: ${flagged.text}`].filter(Boolean).join("\n\n") },
    ...(negotiation ? [{ agent: "Negotiator" as const, text: negotiation }] : []),
  ];
  const automatic = !!(offer && !guarded?.alarm && task.autoPayLimit && BigInt(quote.amount) <= BigInt(task.autoPayLimit));
  if (automatic) {
    let result = await executeApproved(threadId, task, quote, deadline, offer, true, false, messageId);
    while (result.status === "authorization" && Date.now() < deadline) {
      await report(threadId, messageId, { ...result, offer, conversation, notes: reviewNotes,
        summary: `${result.summary}\n\nUSDC moved: 0.` }, quote);
      await sleep(new Date(Math.min(deadline, Date.now() + 30_000)));
      result = await executeApproved(threadId, task, quote, deadline, offer, true, true, messageId);
    }
    await report(threadId, messageId, {
      ...result, offer, conversation,
      summary: task.buyer ? result.summary : `Automatic simulation within your configured limit. ${result.summary}\n\nUSDC moved: 0.\n\nOrder confirmation: pending payment. Delivery: pending order confirmation.`,
      notes: [...reviewNotes, { agent: "Verifier", text: await checkOutcome(offer!, result).catch(() => result.summary) }],
    }, quote);
    await settle(task, offer, result);
    if (data && result.status === "paid") await deliverData(task, threadId, messageId, offer!, result.hash);
    if (offer && refusedByChecks(result)) await fallBack(run, offer, result, backups, conversation ?? run.fallback?.conversation);
    return;
  }

  let decision: boolean | "expired";
  let dm: { threadId: string; messageId: string } | undefined;
  {
    using approval = createHook<boolean>({ token: run.token });
    try {
      dm = await postApproval(run, quote, risk, offer);
    } catch {
      // The dashboard can still resume the approval if Slack is temporarily unavailable.
      dm = undefined;
    }
    await report(threadId, messageId, { title: "Approval needed", status: "approval",
      summary: [guarded?.alarm && "Guardian raised an alarm, so this offer needs your decision.", offer && task.autoPayLimit && BigInt(quote.amount) > BigInt(task.autoPayLimit) ? `This offer is above your automatic limit of ${usdc(task.autoPayLimit)}.` : "",
        dm ? "Review the offer in the dashboard or in your private Slack message." : "Review the offer in the dashboard."].filter(Boolean).join(" "),
      notes: reviewNotes, offer, conversation }, quote, dm && { ...dm, label: "Open private approval", owner: run.owner }, { token: run.token, deadline });
    decision = await Promise.race([
      approval.then(value => value),
      sleep(new Date(deadline)).then(() => "expired" as const),
    ]);
  }

  const expired = decision === "expired" || Date.now() >= deadline;
  let result: Outcome = expired ? { title: "Approval expired", status: "expired", summary: "The approval window closed." }
    : decision ? await executeApproved(threadId, task, quote, deadline, offer, false, false, messageId).catch((): Outcome => ({
      title: "Payment unavailable", status: "unavailable", summary: "Sentinel could not check the current task or contract.",
    }))
      : { title: "Quote rejected", status: "declined", summary: "The owner rejected this quote." };
  while (result.status === "authorization" && Date.now() < deadline) {
    const waiting = { ...result, offer, conversation, notes: reviewNotes, summary: `${result.summary}\n\nUSDC moved: 0.` };
    await Promise.all([
      report(threadId, messageId, waiting, quote),
      dm && editApproval(dm, threadId, waiting, quote),
    ]);
    await sleep(new Date(Math.min(deadline, Date.now() + 30_000)));
    result = await executeApproved(threadId, task, quote, deadline, offer, false, true, messageId);
  }
  const summary = !expired && decision === true
    ? offer ? await checkOutcome(offer, result).catch(() => result.summary) : task.buyer ? result.summary : await verify(result.summary).catch(() => unavailable)
    : undefined;
  const receipt: Outcome = { ...result, offer, conversation, summary: task.buyer ? result.summary : `${result.summary}\n\nUSDC moved: 0.${offer && result.status === "passed" ? "\n\nOrder confirmation: pending payment. Delivery: pending order confirmation." : ""}`,
    notes: [...reviewNotes, ...(summary ? [{ agent: "Verifier" as const, text: summary }] : [])] };
  await Promise.all([
    report(threadId, messageId, receipt, quote),
    dm && editApproval(dm, threadId, receipt, quote),
  ]);
  await settle(task, offer, result);
  if (data && offer && result.status === "paid") await deliverData(task, threadId, messageId, offer, result.hash);
  if (offer && refusedByChecks(result)) await fallBack(run, offer, result, backups, conversation ?? run.fallback?.conversation);
}
