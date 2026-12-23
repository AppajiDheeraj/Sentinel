import { available, requestOrigin, agentCard, respondToA2A } from "../../../../server/a2a";

export async function POST(request: Request, { params }: { params: Promise<{ agent: string }> }) {
  const { agent } = await params;
  const card = agentCard(agent, requestOrigin(request));
  return card && await available(agent) ? respondToA2A(request, agent, card) : new Response(null, { status: 404 });
}
