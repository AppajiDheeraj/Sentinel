import { redisState } from "@sentinel/engine/slack";
import { randomBytes } from "node:crypto";
import type { Address } from "viem";

let connection: Promise<ReturnType<typeof redisState>> | undefined;
export function accountStore() {
  return connection ??= (async () => {
    if (!process.env.REDIS_URL) throw new Error("Configure Redis for wallet sign-in.");
    const store = redisState(process.env.REDIS_URL);
    await store.connect();
    return store;
  })().catch(error => {
    connection = undefined;
    throw error;
  });
}

/** Count one use of a public action and report whether it is still within the limit. */
export async function countWithin(key: string, limit: number, ttlMs: number) {
  const store = await accountStore();
  await store.appendToList(key, 1, { ttlMs, maxLength: limit + 1 });
  return (await store.getList(key)).length <= limit;
}

export const randomToken = () => randomBytes(32).toString("hex");
export const validToken = (token: unknown): token is string => typeof token === "string" && /^[a-f0-9]{64}$/.test(token);

type Links = { wallet: Address; member: string }[];
const linksKey = "sentinel:slack-links";
const linkKey = (token: string) => "sentinel:slack-link:" + token;

export async function slackMember(wallet: string) {
  return (await (await accountStore()).get<Links>(linksKey))?.find(link => link.wallet === wallet)?.member;
}

export async function slackWallet(member: string) {
  return (await (await accountStore()).get<Links>(linksKey))?.find(link => link.member === member)?.wallet;
}

export async function issueSlackLink(member: string) {
  const token = randomToken();
  await (await accountStore()).set(linkKey(token), member, 10 * 60_000);
  return token;
}

export async function claimSlackLink(token: string, wallet: Address) {
  const store = await accountStore();
  const lock = await store.acquireLock(linksKey, 10_000);
  if (!lock) return "A link is being saved. Try again.";
  try {
    const member = await store.get<string>(linkKey(token));
    if (!member) return "This link has expired. Get a new one from Sentinel Home in Slack.";
    const links = await store.get<Links>(linksKey) ?? [];
    const existing = links.find(link => link.wallet === wallet || link.member === member);
    if (existing && (existing.wallet !== wallet || existing.member !== member)) return "This wallet or Slack account is already linked.";
    if (!existing) await store.set(linksKey, [...links, { wallet, member }]);
    await store.delete(linkKey(token));
  } finally {
    await store.releaseLock(lock);
  }
}
