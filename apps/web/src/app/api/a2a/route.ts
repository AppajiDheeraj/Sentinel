import { available, agentIds, cardPath } from "../../../server/a2a";

export async function GET() {
  const enabled = await Promise.all(agentIds.map(available));
  return Response.json(agentIds.filter((_, i) => enabled[i]).map(id => ({ id, card: cardPath(id) })));
}
