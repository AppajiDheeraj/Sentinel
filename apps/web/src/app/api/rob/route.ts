import { api, DashboardError } from "../../../server/dashboard";
import { admit, attackLimit, readArena, rob, type RobEvent } from "../../../server/rob";

export const maxDuration = 60;

export async function GET() {
  return api(readArena);
}

/** Streams one JSON line per layer, so the page can show the attack moving through them. */
export async function POST(request: Request) {
  let started: { arena: Awaited<ReturnType<typeof admit>>; attack: string; guardian: boolean } | undefined;
  const refusal = await api(async () => {
    const body = await request.json().catch(() => undefined) as { attack?: unknown; guardian?: unknown } | undefined;
    const attack = typeof body?.attack === "string" ? body.attack.trim() : "";
    if (!attack) throw new DashboardError("Write your attack first.", 422);
    if (attack.length > attackLimit) throw new DashboardError(`Keep the attack within ${attackLimit} characters.`, 422);
    const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
    started = { arena: await admit(ip), attack, guardian: body?.guardian !== false };
  }, request);
  if (!started) return refusal;

  const { arena, attack, guardian } = started;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      // The visitor may leave mid-attack. The attempt still finishes and counts.
      const emit = (event: RobEvent) => { try { controller.enqueue(encoder.encode(JSON.stringify(event) + "\n")); } catch { /* closed */ } };
      try {
        await rob(arena, attack, guardian, emit);
      } catch (error) {
        console.error(error);
        emit({ layer: "error", message: "The attempt could not finish. Nothing was paid. Try again." });
      }
      try { controller.close(); } catch { /* closed */ }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
