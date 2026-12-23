import { createHook, sleep } from "workflow";
import { assessRisk, planPurchase, reviewQuote, scoutVendors, verifyOutcome } from "@sentinel/engine/agents";
import { simulatePayment } from "@sentinel/engine/mandate";
import { threadRefusal, type PaymentQuote, type Task } from "@sentinel/engine/purchases";
import { products, sellers, type Exchange, type Offer } from "@sentinel/engine/sellers";
import { usdc } from "@sentinel/engine/purchases";
import type { AgentNote, RunStatus } from "@sentinel/engine/slack";

type Run = {
  request: string;
  task: Task;
  threadId: string;
  messageId: string;
  owner: string;
  quote?: PaymentQuote;
  token: string;
  purchase?: boolean;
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
  const { requestSlackApproval, slackThreadLink } = await import("@sentinel/engine/slack");
  const warning = threadRefusal(run.task, quote, Date.now());
  return requestSlackApproval(run.owner, run.token, run.task, quote,
    [warning, risk].filter(Boolean).join("\n"), slackThreadLink(run.threadId), offer);
}

type Outcome = { title: string; status: RunStatus; summary: string; notes?: AgentNote[]; offer?: Offer; conversation?: Exchange[] };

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
      quote.payee.toLowerCase() !== sellers.find(seller => seller.id === offer.sellerId)?.wallet ||
      !task.vendors.some(vendor => vendor.wallet.toLowerCase() === sellers.find(seller => seller.id === offer.sellerId)?.wallet))) {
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
    const { payOnce } = await import("./payments");
    return withStore(store => payOnce(store, task, threadId, messageId, quote, deadline))
      .catch(() => ({ title: "Payment unavailable", status: "unavailable" as const, summary: "Check payment state before retrying." }));
  }
  const contract = await simulatePayment(quote, task.mandateId);
  if (!task.tierCaps && offer && contract.status === "rejected" && contract.code === "OverTierCap") {
    return { title: "On-chain authorization required", status: "authorization",
      summary: "The mandate contract refused this amount (OverTierCap). Create a replacement mandate with sufficient authorization and update the task’s mandate ID before the offer expires." };
  }
  if (contract.status !== "rejected") {
    await withStore(store => createReceipt(store, { id: messageId, taskId: threadId, wallet: quote.payee, amount: quote.amount,
      description: offer ? `${offer.quantity} × ${products[offer.product]}` : task.description, contract: contract.status }));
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
  const terms = offer && `${offer.quantity} × ${products[offer.product]} · ${sellers.find(seller => seller.id === offer.sellerId)?.name} · ${usdc(offer.amount)} · Delivery estimate: ${offer.deliveryHours}h · Offer expires ${new Date(offer.expiresAt).toISOString()}`;
  const guardian = outcome.title === "Unapproved recipient" ? outcome.notes?.filter(note => note.agent === "Guardian") : undefined;
  const content = runText([terms, outcome.summary].filter(Boolean).join("\n\n"), guardian);
  await saveTaskProgress(message, { ...outcome, detail: content.slice(0, 250), quote, updatedAt: Date.now() }, approval);
  await editSlackReport(thread, message, reviewCard(outcome.title, content, quote, button));
  await syncSlackActivity(thread, message, outcome).catch(error => console.error("Could not update Slack activity", message, error));

}

async function collectOffers(task: Task, threadId: string) {
  "use step";
  const { negotiatePurchase } = await import("./negotiation");
  const origin = process.env.SENTINEL_A2A_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
  const { withStore } = await import("@sentinel/engine/slack");
  const { readTiers, tierSpent } = await import("./trust");
  const [tiers, spent] = await withStore(async store => [await readTiers(store), task.tierCaps ? {} : await tierSpent(store, threadId)] as const);
  return negotiatePurchase(task, origin, tiers, spent);
}

async function checkInvalidOffer(offer: Offer, mandateId?: string) {
  "use step";
  const result = await simulatePayment(offer, mandateId);
  return {
    guardian: `Guardian flagged the unapproved receiving wallet ${offer.payee}.`,
    contract: `Contract simulation: ${result.message}\n\nUSDC moved: 0.`,
    status: result.status === "rejected" ? "rejected" as const : "outside" as const,
  };
}

export async function purchaseWorkflow(run: Run) {
  "use workflow";

  const { task, request, threadId, messageId } = run;
  let quote = run.quote;
  let offer: Offer | undefined;
  let conversation: Exchange[] | undefined;
  let contextNotes: AgentNote[] = [];
  const unavailable = "Assessment unavailable.";
  const expiredTask: Outcome = { title: "Task expired", status: "expired", summary: "Create a new task to continue." };
  if (run.purchase) {
    const result = await collectOffers(task, threadId).catch(() => undefined);
    if (!result) {
      await report(threadId, messageId, { title: "Negotiation unavailable", status: "unavailable", summary: "Could not read vendor registry or negotiation state. No payment attempted." });
      return;
    }
    ({ offer, conversation } = result);
    const probe = result.invalid[0];
    const probeVerdict = probe && await checkInvalidOffer(probe, task.mandateId);
    contextNotes = [
      { agent: "Planner", text: result.purchase
        ? `Source ${result.purchase.quantity} × ${products[result.purchase.product]}.`
        : "Use a catalog item and a quantity, for example Buy 10 wireless mice." },
      { agent: "Scout", text: `Eligible seller agents: ${result.selected.map(seller => seller.name).join(", ") || "none"}.` },
      ...(probeVerdict ? [{ agent: "Guardian" as const, text: `${probeVerdict.guardian} ${probeVerdict.contract}` }] : []),
    ];
    if (!offer) {
      await report(threadId, messageId, {
        title: probe ? "Unapproved recipient" : "No eligible offer",
        status: probeVerdict ? probeVerdict.status : "unavailable",
        summary: probeVerdict ? probeVerdict.contract : "No eligible vendor returned terms within the tier limits. Review the conversation or create a new task.",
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

  const [negotiation, risk] = offer ? ["Commercial terms agreed over A2A.", threadRefusal(task, quote, Date.now()) ?? "The receiving wallet and amount match the task limits. The contract checks the mandate independently."] : await Promise.all([
    negotiate(task, request, quote).catch(() => unavailable),
    guard(task, request, quote).catch(() => unavailable),
  ]);
  const deadline = Math.min(task.expiresAt, offer?.expiresAt ?? Infinity, Date.now() + remaining);
  if (deadline <= Date.now()) {
    await report(threadId, messageId, expiredTask, quote);
    return;
  }
  const reviewNotes: AgentNote[] = [
    ...contextNotes, ...(!contextNotes.some(note => note.agent === "Guardian") ? [{ agent: "Guardian" as const, text: risk }] : []),
    { agent: "Negotiator", text: negotiation },
  ];
  const automatic = !!(offer && task.autoPayLimit && BigInt(quote.amount) <= BigInt(task.autoPayLimit));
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
      notes: [...reviewNotes, { agent: "Verifier", text: result.summary }],
    }, quote);
    return;
  }

  let decision: boolean | "expired";
  let dm: { threadId: string; messageId: string };
  {
    using approval = createHook<boolean>({ token: run.token });
    try {
      dm = await postApproval(run, quote, risk, offer);
    } catch {
      await report(threadId, messageId, { title: "Approval unavailable", status: "unavailable",
        summary: "Sentinel could not send the private approval request." }, quote);
      return;
    }
    await report(threadId, messageId, { title: "Approval needed", status: "approval",
      summary: offer && task.autoPayLimit ? `This offer is above your automatic limit of ${usdc(task.autoPayLimit)}. Approve or reject it here or in your private Slack message.` : "Approve or reject this offer here or in your private Slack message.",
      notes: reviewNotes, offer, conversation }, quote, { ...dm, label: "Open private approval", owner: run.owner }, { token: run.token, deadline });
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
      report(dm.threadId, dm.messageId, waiting, quote, { threadId, label: "View task" }),
    ]);
    await sleep(new Date(Math.min(deadline, Date.now() + 30_000)));
    result = await executeApproved(threadId, task, quote, deadline, offer, false, true, messageId);
  }
  const summary = !expired && decision === true
    ? offer || task.buyer ? result.summary : await verify(result.summary).catch(() => unavailable)
    : undefined;
  const receipt: Outcome = { ...result, offer, conversation, summary: task.buyer ? result.summary : `${result.summary}\n\nUSDC moved: 0.${offer && result.status === "passed" ? "\n\nOrder confirmation: pending payment. Delivery: pending order confirmation." : ""}`,
    notes: [...reviewNotes, ...(summary ? [{ agent: "Verifier" as const, text: summary }] : [])] };
  await Promise.all([
    report(threadId, messageId, receipt, quote),
    report(dm.threadId, dm.messageId, receipt, quote, { threadId, label: "View task" }),
  ]);
}
