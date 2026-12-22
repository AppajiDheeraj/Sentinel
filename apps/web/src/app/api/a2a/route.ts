import { agentIds, cardPath } from "../../../server/a2a";

export function GET() {
  return Response.json(agentIds.map(id => ({ id, card: cardPath(id) })));
}
