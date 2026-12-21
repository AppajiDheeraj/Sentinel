import { createHook, sleep } from "workflow";
import { assessRisk, planPurchase, reviewQuote, scoutVendors, verifyOutcome } from "@sentinel/engine/agents";
import { simulatePayment } from "@sentinel/engine/mandate";
import { threadRefusal, usdc, type PaymentQuote, type Task } from "@sentinel/engine/purchases";
import { editSlackReport, readStoredTask, requestSlackApproval } from "@sentinel/engine/slack";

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
  const { task } = run;
  const vendor = task.vendors.find(v => v.wallet.toLowerCase() === quote.payee.toLowerCase());
  const warning = threadRefusal(task, quote, Date.now());
  return requestSlackApproval(run.owner, run.token, [
    task.description, `${usdc(quote.amount)} · ${vendor?.name ?? "Unlisted wallet"}`, quote.payee,
    warning, `Guardian: ${risk}`, "Approval calls the contract in simulation. No funds are sent.",
  ].filter(Boolean).join("\n"));
}

async function executeApproved(threadId: string, approvedTask: Task, quote: PaymentQuote) {
  "use step";
  const task = await readStoredTask(threadId);
  if (!task || task.mandateId !== approvedTask.mandateId) {
    return { title: "Payment blocked", message: "The task or its mandate changed. Request a new quote." };
  }
  const now = Date.now();
  const refusal = threadRefusal(task, quote, now);
  if (refusal) return { title: now >= task.expiresAt ? "Task expired" : "Outside task limits", message: refusal };
  const contract = await simulatePayment(quote, task.mandateId);
  const titles = { passed: "Simulation passed", rejected: "Simulation rejected", unavailable: "Simulation unavailable" };
  return { title: titles[contract.status], message: contract.message };
}

async function verify(outcome: string) {
  "use step";
  return verifyOutcome({ outcome, mode: "simulation only", paymentSent: false });
}
verify.maxRetries = 0;

async function report(thread: string, message: string, title: string, content: string) {
  "use step";
  await editSlackReport(thread, message, title, content);
}

export async function purchaseWorkflow(run: Run) {
  "use workflow";

  const { task, request, threadId, messageId, quote } = run;
  const unavailable = "Assessment unavailable.";
  if (!quote) {
    const [planResult, scoutResult] = await Promise.all([
      plan(task, request).catch(() => unavailable),
      scout(task, request).catch(() => unavailable),
    ]);
    await report(threadId, messageId, "Purchase plan", `Planner: ${planResult}\nScout: ${scoutResult}`);
    return;
  }

  const remaining = Math.min(task.expiresAt - Date.now(), 30 * 60 * 1000);
  if (remaining <= 0) {
    await report(threadId, messageId, "Task expired", "This purchasing task has expired.");
    return;
  }

  const [negotiation, risk] = await Promise.all([
    negotiate(task, request, quote).catch(() => unavailable),
    guard(task, request, quote).catch(() => unavailable),
  ]);
  const deadline = Math.min(task.expiresAt, Date.now() + remaining);
  if (deadline <= Date.now()) {
    await report(threadId, messageId, "Task expired", "This purchasing task has expired.");
    return;
  }

  let decision: boolean | "expired";
  let dm: { threadId: string; messageId: string };
  {
    using approval = createHook<boolean>({ token: run.token });
    try {
      dm = await postApproval(run, quote, risk);
    } catch {
      await report(threadId, messageId, "Approval unavailable", "Sentinel could not send the private approval request. The contract was not called.");
      return;
    }
    await report(threadId, messageId, "Approval needed", `Negotiator: ${negotiation}\nGuardian: ${risk}\nWaiting for private approval of ${usdc(quote.amount)}.`);
    decision = await Promise.race([
      approval.then(value => value),
      sleep(new Date(deadline)).then(() => "expired" as const),
    ]);
  }

  const expired = decision === "expired" || Date.now() >= deadline;
  const outcome = expired ? { title: "Approval expired", message: "The approval window closed." }
    : decision ? await executeApproved(threadId, task, quote).catch(() =>
      ({ title: "Simulation unavailable", message: "Sentinel could not check the current task or contract." }))
      : { title: "Quote rejected", message: "The owner declined." };
  const summary = !expired && decision === true ? await verify(outcome.message).catch(() => unavailable) : undefined;
  const receipt = [
    `Payment attempt · ${usdc(quote.amount)} · ${quote.payee}`,
    outcome.message, "USDC moved: 0.", summary ? `Verifier: ${summary}` : undefined,
  ].filter(Boolean).join("\n");
  await Promise.all([report(threadId, messageId, outcome.title, receipt), report(dm.threadId, dm.messageId, outcome.title, receipt)]);
}
