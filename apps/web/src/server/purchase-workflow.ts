import { createHook, sleep } from "workflow";
import { assessRisk, planPurchase, reviewQuote, scoutVendors, verifyOutcome } from "@sentinel/engine/agents";
import { simulatePayment } from "@sentinel/engine/mandate";
import { threadRefusal, type PaymentQuote, type Task } from "@sentinel/engine/purchases";
import type { AgentNote, RunStatus } from "@sentinel/engine/slack";

type Run = {
  request: string;
  task: Task;
  threadId: string;
  messageId: string;
  owner: string;
  quote?: PaymentQuote;
  token: string;
};

async function plan(task: Task, request: string) {
  "use step";
  return planPurchase({ task, request });
}
plan.maxRetries = 0;

async function scout(task: Task, request: string) {
  "use step";
  return scoutVendors({ task, request });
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

async function postApproval(run: Run, quote: PaymentQuote, risk: string) {
  "use step";
  const { requestSlackApproval, slackThreadLink } = await import("@sentinel/engine/slack");
  const warning = threadRefusal(run.task, quote, Date.now());
  return requestSlackApproval(run.owner, run.token, run.task, quote,
    [warning, risk].filter(Boolean).join("\n"), slackThreadLink(run.threadId));
}

type Outcome = { title: string; status: RunStatus; summary: string; notes?: AgentNote[] };

async function executeApproved(threadId: string, approvedTask: Task, quote: PaymentQuote, deadline: number): Promise<Outcome> {
  "use step";
  const { readStoredTask } = await import("@sentinel/engine/slack");
  const task = await readStoredTask(threadId);
  const now = Date.now();
  if (now >= deadline) return { title: "Approval expired", status: "expired", summary: "The approval window closed." };
  if (!task || task.mandateId !== approvedTask.mandateId) {
    return { title: "Outside task limits", status: "outside", summary: "The task or its mandate changed. Request a new quote." };
  }
  const refusal = threadRefusal(task, quote, now);
  if (refusal) return now >= task.expiresAt
    ? { title: "Task expired", status: "expired", summary: refusal }
    : { title: "Outside task limits", status: "outside", summary: refusal };
  const contract = await simulatePayment(quote, task.mandateId);
  const titles = { passed: "Simulation passed", rejected: "Simulation rejected", unavailable: "Simulation unavailable" };
  return { title: titles[contract.status], status: contract.status, summary: contract.message };
}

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

  const { editSlackReport, reviewCard, runText, saveTaskProgress, slackThreadLink } = await import("@sentinel/engine/slack");
  const button = link && { ...link, url: slackThreadLink(link.threadId, link.messageId) };
  const content = runText(outcome.summary, outcome.notes);
  await editSlackReport(thread, message, reviewCard(outcome.title, content, quote, button));
  await saveTaskProgress(message, { ...outcome, detail: content.slice(0, 250), quote, updatedAt: Date.now() }, approval);
}

export async function purchaseWorkflow(run: Run) {
  "use workflow";

  const { task, request, threadId, messageId, quote } = run;
  const unavailable = "Assessment unavailable.";
  const expiredTask: Outcome = { title: "Task expired", status: "expired", summary: "Create a new task to continue." };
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

  const remaining = Math.min(task.expiresAt - Date.now(), 30 * 60 * 1000);
  if (remaining <= 0) {
    await report(threadId, messageId, expiredTask, quote);
    return;
  }

  const [negotiation, risk] = await Promise.all([
    negotiate(task, request, quote).catch(() => unavailable),
    guard(task, request, quote).catch(() => unavailable),
  ]);
  const deadline = Math.min(task.expiresAt, Date.now() + remaining);
  if (deadline <= Date.now()) {
    await report(threadId, messageId, expiredTask, quote);
    return;
  }
  const reviewNotes: AgentNote[] = [{ agent: "Guardian", text: risk }, { agent: "Negotiator", text: negotiation }];

  let decision: boolean | "expired";
  let dm: { threadId: string; messageId: string };
  {
    using approval = createHook<boolean>({ token: run.token });
    try {
      dm = await postApproval(run, quote, risk);
    } catch {
      await report(threadId, messageId, { title: "Approval unavailable", status: "unavailable",
        summary: "Sentinel could not send the private approval request." }, quote);
      return;
    }
    await report(threadId, messageId, { title: "Approval needed", status: "approval",
      summary: "This quote needs the owner's approval. Approve it in the dashboard or in the private Slack message.",
      notes: reviewNotes }, quote, { ...dm, label: "Open private approval", owner: run.owner }, { token: run.token, deadline });
    decision = await Promise.race([
      approval.then(value => value),
      sleep(new Date(deadline)).then(() => "expired" as const),
    ]);
  }

  const expired = decision === "expired" || Date.now() >= deadline;
  const result: Outcome = expired ? { title: "Approval expired", status: "expired", summary: "The approval window closed." }
    : decision ? await executeApproved(threadId, task, quote, deadline).catch((): Outcome => ({
      title: "Simulation unavailable", status: "unavailable", summary: "Sentinel could not check the current task or contract.",
    }))
      : { title: "Quote rejected", status: "declined", summary: "The owner rejected this quote." };
  const summary = !expired && decision === true ? await verify(result.summary).catch(() => unavailable) : undefined;
  const receipt: Outcome = { ...result, summary: `${result.summary}\n\nUSDC moved: 0.`,
    notes: [...reviewNotes, ...(summary ? [{ agent: "Verifier" as const, text: summary }] : [])] };
  await Promise.all([
    report(threadId, messageId, receipt, quote),
    report(dm.threadId, dm.messageId, receipt, quote, { threadId, label: "View task" }),
  ]);
}
