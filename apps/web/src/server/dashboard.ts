import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

// The dashboard can approve payments, so only the owner may use it. Slack checks the owner's member ID;
// the browser proves ownership with SENTINEL_DASHBOARD_PASSWORD, stored as an HMAC in an httpOnly cookie.
export const sessionCookie = "sentinel_session";

function sessionValue(password: string) {
  return createHmac("sha256", password).update("sentinel-dashboard-session").digest("base64url");
}

function same(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export const dashboardConfigured = () => Boolean(process.env.SENTINEL_DASHBOARD_PASSWORD);

export function passwordMatches(input: string) {
  const password = process.env.SENTINEL_DASHBOARD_PASSWORD;
  return Boolean(password) && same(sessionValue(input), sessionValue(password!));
}

export function newSession() {
  return sessionValue(process.env.SENTINEL_DASHBOARD_PASSWORD!);
}

export async function isOwner() {
  const password = process.env.SENTINEL_DASHBOARD_PASSWORD;
  const value = (await cookies()).get(sessionCookie)?.value;
  return Boolean(password && value && same(value, sessionValue(password)));
}

export class DashboardError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function requireOwner() {
  if (!await isOwner()) throw new DashboardError("Sign in to the Sentinel dashboard.", 401);
}

/** Resolve the owner's Slack-backed task store for an API request, or throw a response-ready error. */
export async function dashboard() {
  await requireOwner();
  const { sentinelSlack } = await import("./slack");
  const { SLACK_OWNER_USER_ID: owner, SLACK_CHANNEL_ID: channel } = process.env;
  if (!sentinelSlack || !owner || !channel) {
    throw new DashboardError("Connect Slack and Redis to use the dashboard. See the README setup steps.", 503);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      sentinelSlack.initialize(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DashboardError("Task storage timed out. Check Redis and Slack.", 503)), 10_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  return { bot: sentinelSlack, owner, channel };
}

export async function api(handler: () => Promise<unknown>, request?: Request) {
  try {
    // Same-site cookies plus a JSON body keep other sites from submitting dashboard writes.
    if (request && request.method !== "GET" && !request.headers.get("content-type")?.startsWith("application/json")) {
      throw new DashboardError("Send JSON.", 415);
    }
    return Response.json(await handler() ?? { ok: true });
  } catch (error) {
    if (error instanceof DashboardError) {
      const errors = "errors" in error ? error.errors : undefined;
      return Response.json({ error: error.message, errors }, { status: error.status });
    }
    console.error(error);
    return Response.json({ error: error instanceof Error ? error.message : "Something went wrong." }, { status: 500 });
  }
}

/** Slack thread IDs travel in URLs; accept only the configured channel's threads. */
export function threadId(encoded: string, channel: string) {
  const id = decodeURIComponent(encoded);
  if (!new RegExp(`^slack:${channel}:\\d+\\.\\d+$`).test(id)) throw new DashboardError("Task not found.", 404);
  return id;
}
