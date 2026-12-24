import { cookies } from "next/headers";
import { getAddress, isAddress, verifyMessage, type Address, type Hex } from "viem";
import { createSiweMessage } from "viem/siwe";
import { accountStore, randomToken, validToken } from "../../../server/accounts";
import { ensureAgentWallet } from "../../../server/agent-wallet";
import { api, challengeCookie, cookieOptions, DashboardError, sessionCookie, sessionSeconds } from "../../../server/dashboard";

const challengeSeconds = 300;
const challengeKey = (nonce: string) => "sentinel:challenge:" + nonce;
const sessionKey = (token: string) => "sentinel:session:" + token;

function requestOrigin(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  const protocol = request.headers.get("x-forwarded-proto") ?? url.protocol.slice(0, -1);
  const origin = `${protocol}://${host}`;
  if (request.headers.get("origin") !== origin) throw new DashboardError("Open Sentinel to manage your session.", 403);
  return origin;
}

export async function POST(request: Request) {
  return api(async () => {
    const body = await request.json().catch(() => ({}));
    const origin = requestOrigin(request);
    const jar = await cookies();
    const store = await accountStore();
    if (body?.action === "challenge" && typeof body.address === "string" && isAddress(body.address)) {
      const address = getAddress(body.address);
      const nonce = randomToken();
      const message = createSiweMessage({
        address, nonce, domain: new URL(origin).host, scheme: new URL(origin).protocol.slice(0, -1), uri: origin,
        statement: "Sign in to Sentinel.", version: "1", chainId: 84532,
        expirationTime: new Date(Date.now() + challengeSeconds * 1000),
      });
      await store.set(challengeKey(nonce), { address, message, origin }, challengeSeconds * 1000);
      jar.set(challengeCookie, nonce, { ...cookieOptions, maxAge: challengeSeconds });
      return { message };
    }

    const nonce = jar.get(challengeCookie)?.value;
    const signature = body?.signature;
    if (!validToken(nonce) || typeof signature !== "string" || !/^0x[0-9a-f]{128,130}$/i.test(signature)) {
      throw new DashboardError("Request a wallet signature and try again.", 401);
    }
    const key = challengeKey(nonce);
    const lock = await store.acquireLock(key, 10_000);
    if (!lock) throw new DashboardError("Sign-in is already in progress.", 409);
    try {
      const challenge = await store.get<{ address: Address; message: string; origin: string }>(key);
      if (!challenge || challenge.origin !== origin || !await verifyMessage({ ...challenge, signature: signature as Hex }).catch(() => false)) {
        throw new DashboardError("The wallet signature is invalid or expired.", 401);
      }
      await store.delete(key);
      const previous = jar.get(sessionCookie)?.value;
      if (validToken(previous)) await store.delete(sessionKey(previous));
      const token = randomToken();
      await ensureAgentWallet(challenge.address);
      await store.set(sessionKey(token), challenge.address, sessionSeconds * 1000);
      jar.delete(challengeCookie);
      jar.set(sessionCookie, token, { ...cookieOptions, maxAge: sessionSeconds });
    } finally {
      await store.releaseLock(lock);
    }
  }, request);
}

export async function DELETE(request: Request) {
  return api(async () => {
    requestOrigin(request);
    const jar = await cookies();
    const token = jar.get(sessionCookie)?.value;
    if (validToken(token)) await (await accountStore()).delete(sessionKey(token));
    jar.delete(sessionCookie);
    jar.delete(challengeCookie);
  });
}
