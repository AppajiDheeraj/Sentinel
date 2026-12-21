import { withVendorButton } from "../../../../server/slack-setup";
import { after } from "next/server";
import { sentinelSlack } from "../../../../server/slack";

export async function POST(request: Request) {
  if (!sentinelSlack) return new Response("Slack is unavailable.", { status: 503 });

  const response = await sentinelSlack.webhooks.slack(request, {
    waitUntil: (task) => after(() => task),
  });
  return withVendorButton(response, sentinelSlack);
}
