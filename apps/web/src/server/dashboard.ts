import { cookies } from "next/headers";
import { keccak256, toHex, type Address } from "viem";
import { accountStore, slackMember, validToken } from "./accounts";

export const sessionCookie = "sentinel_wallet";
export const challengeCookie = "sentinel_challenge";
export const sessionSeconds = 7 * 24 * 60 * 60;
export const cookieOptions = {
  httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/",
} as const;

export async function isOwner() {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!validToken(token)) return;
  return (await accountStore()).get<Address>("sentinel:session:" + token);
}

export class DashboardError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function requireOwner() {
  const wallet = await isOwner();
  if (!wallet) throw new DashboardError("Sign in to the Sentinel dashboard.", 401);
  return wallet;
}

/** Resolve the owner's Slack-backed task store for an API request, or throw a response-ready error. */
export async function dashboard() {
  const wallet = await requireOwner();
  const { sentinelSlack } = await import("./slack");
  const channel = process.env.SLACK_CHANNEL_ID ?? "web";
  if (!sentinelSlack) {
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
  return { bot: sentinelSlack, wallet, owner: await slackMember(wallet), channel };
}

export async function api(handler: () => Promise<unknown>, request?: Request) {
  try {
    // Same-site cookies plus a JSON body keep other sites from submitting dashboard writes.
    if (request && request.method !== "GET" && !request.headers.get("content-type")?.startsWith("application/json")) {
      throw new DashboardError("Send JSON.", 415);
    }
    return Response.json(await handler() ?? { ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof DashboardError) {
      const errors = "errors" in error ? error.errors : undefined;
      return Response.json({ error: error.message, errors }, { status: error.status });
    }
    console.error(error);
    return Response.json({ error: error instanceof Error ? error.message : "Something went wrong." }, { status: 500 });
  }
}

export const clientIp = (request: Request) => request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";

export function threadId(id: string) {
  if (!/^slack:[A-Za-z0-9]+:\d+\.\d+$/.test(id)) throw new DashboardError("Task not found.", 404);
  return id;
}

export const mandateScope = (wallet: Address, channel: string) => keccak256(toHex(`sentinel:${channel}:${wallet}`));
