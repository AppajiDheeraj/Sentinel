import { createHook, sleep } from "workflow";
import { assessRisk, planPurchase, reviewQuote, scoutVendors, verifyOutcome } from "@sentinel/engine/agents";
import { simulatePayment } from "@sentinel/engine/mandate";
import { threadRefusal, usdc, type PaymentQuote, type Task } from "@sentinel/engine/purchases";
import { editSlackReport, requestSlackApproval } from "@sentinel/engine/slack";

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

async function executeApproved(task: Task, quote: PaymentQuote) {
  "use step";
  const refusal = threadRefusal(task, quote, Date.now());
  if (Date.now() >= task.expiresAt) return refusal ?? "The thread has expired.";
  const contract = await simulatePayment(quote, task.mandateId);
  return refusal ? `${refusal}\n${contract}` : contract;
}

async function verify(outcome: string) {
  "use step";
  return verifyOutcome({ outcome, mode: "simulation only", paymentSent: false });
}
verify.maxRetries = 0;

async function report(thread: string, message: string, content: string) {
  "use step";
  await editSlackReport(thread, message, content);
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
    await report(threadId, messageId, `Planner: ${planResult}\nScout: ${scoutResult}`);
    return;
  }

  const remaining = Math.min(task.expiresAt - Date.now(), 30 * 60 * 1000);
  if (remaining <= 0) {
    await report(threadId, messageId, "This purchasing task has expired.");
    return;
  }

  const [negotiation, risk] = await Promise.all([
    negotiate(task, request, quote).catch(() => unavailable),
    guard(task, request, quote).catch(() => unavailable),
  ]);
  const deadline = Math.min(task.expiresAt, Date.now() + remaining);
  if (deadline <= Date.now()) {
    await report(threadId, messageId, "This purchasing task has expired.");
    return;
  }

  let decision: boolean | "expired";
  let dm: { threadId: string; messageId: string };
  {
    using approval = createHook<boolean>({ token: run.token });
    try {
      dm = await postApproval(run, quote, risk);
    } catch {
      await report(threadId, messageId, "Sentinel could not send the private approval request. The contract was not called.");
      return;
    }
    await report(threadId, messageId, `Negotiator: ${negotiation}\nGuardian: ${risk}\nWaiting for private approval of ${usdc(quote.amount)}.`);
    decision = await Promise.race([
      approval.then(value => value),
      sleep(new Date(deadline)).then(() => "expired" as const),
    ]);
  }

  const outcome = decision === "expired" || Date.now() >= deadline ? "Approval expired."
    : decision ? await executeApproved(task, quote) : "The owner declined.";
  const summary = decision === true ? await verify(outcome).catch(() => unavailable) : undefined;
  const receipt = [
    `Payment attempt · ${usdc(quote.amount)} · ${quote.payee}`,
    outcome, "USDC moved: 0.", summary ? `Verifier: ${summary}` : undefined,
  ].filter(Boolean).join("\n");
  await Promise.all([report(threadId, messageId, receipt), report(dm.threadId, dm.messageId, receipt)]);
}
