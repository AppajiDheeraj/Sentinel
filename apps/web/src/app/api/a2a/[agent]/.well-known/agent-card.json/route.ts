import { available, requestOrigin, agentCard } from "../../../../../../server/a2a";

export async function GET(request: Request, { params }: { params: Promise<{ agent: string }> }) {
  const { agent } = await params;
  const card = agentCard(agent, requestOrigin(request));
  return card && await available(agent) ? Response.json(card) : new Response(null, { status: 404 });
}
