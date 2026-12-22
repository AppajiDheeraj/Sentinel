import { requestOrigin, agentCard } from "../../../../../../server/a2a";

export async function GET(request: Request, { params }: { params: Promise<{ agent: string }> }) {
  const card = agentCard((await params).agent, requestOrigin(request));
  return card ? Response.json(card) : new Response(null, { status: 404 });
}
