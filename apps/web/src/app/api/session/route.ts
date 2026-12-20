import { cookies } from "next/headers";
import { dashboardConfigured, newSession, passwordMatches, sessionCookie } from "../../../server/dashboard";

export async function POST(request: Request) {
  if (!dashboardConfigured()) return Response.json({ error: "Set SENTINEL_DASHBOARD_PASSWORD to enable the dashboard." }, { status: 503 });
  const { password } = await request.json().catch(() => ({})) as { password?: unknown };
  if (typeof password !== "string" || !passwordMatches(password)) {
    return Response.json({ error: "That passcode is incorrect." }, { status: 401 });
  }
  (await cookies()).set(sessionCookie, newSession(), {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 7 * 24 * 60 * 60,
  });
  return Response.json({ ok: true });
}

export async function DELETE() {
  (await cookies()).delete(sessionCookie);
  return Response.json({ ok: true });
}
