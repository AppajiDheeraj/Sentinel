import { serveReport } from "../../../../server/data-api";

export const GET = (request: Request) => serveReport(request);
