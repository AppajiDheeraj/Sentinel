import { assessPurchase } from "@sentinel/engine/agents";
import { checkMandate, parseQuote } from "@sentinel/engine/mandate";
import { editSlackReport } from "@sentinel/engine/slack";

async function assess(request: string) {
  "use step";

  const result = await assessPurchase(request);
  return [
    `Planner: ${result.plan.slice(0, 500)}`,
    `Scout: ${result.scouting.slice(0, 500)}`,
    `Negotiator: ${result.negotiation.slice(0, 500)}`,
    `Guardian: ${result.guardian.slice(0, 500)}`,
  ].join("\n");
}

async function preflight(request: string) {
  "use step";

  const quote = parseQuote(request);
  if (quote.kind !== "quote") return "Provide an explicit quote to check it against the mandate.";
  const verdict = await checkMandate(quote);
  return `${verdict}\nPayee: ${quote.payee}\nAmount: ${quote.amount} token base units`;
}

async function postReport(threadId: string, messageId: string, text: string) {
  "use step";

  await editSlackReport(threadId, messageId, text);
}

export async function purchaseWorkflow(request: string, threadId: string, messageId: string) {
  "use workflow";

  const [assessment, mandate] = await Promise.all([
    assess(request).catch(() => "Gemini could not complete the assessment."),
    preflight(request),
  ]);
  const report = `${mandate}\n\n${assessment}\n\nNo payment was sent.`;
  await postReport(threadId, messageId, report);
  return report;
}
