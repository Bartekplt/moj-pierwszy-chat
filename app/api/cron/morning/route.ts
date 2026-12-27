import { formatBriefing } from "../../../../lib/briefing.ts";
import { BriefingError } from "../../../../lib/server/briefing-store.ts";
import { createMorningBriefing } from "../../../../lib/server/morning-briefing.ts";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "Brakuje zmiennej CRON_SECRET." }, { status: 401, headers });
  if (request.headers.get("Authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Brak dostępu do porannego briefingu." }, { status: 401, headers });
  }

  try {
    const trigger = request.headers.has("x-vercel-cron-schedule") ? "cron" : "ręcznie";
    const briefing = await createMorningBriefing(trigger, request.signal);
    if (briefing.status === "błąd") {
      return Response.json({ status: briefing.status, error: briefing.content }, { status: 502, headers });
    }
    return Response.json({ status: briefing.status, content: formatBriefing(briefing) }, { headers });
  } catch (error) {
    const message = error instanceof BriefingError ? error.message : "Nie udało się przygotować porannego briefingu.";
    return Response.json({ error: message }, { status: error instanceof BriefingError ? error.status : 500, headers });
  }
}
