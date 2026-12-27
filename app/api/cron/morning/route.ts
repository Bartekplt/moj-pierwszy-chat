import { formatBriefing, formatBriefingTime, type BriefingStatus } from "../../../../lib/briefing.ts";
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

  const trigger = request.headers.has("x-vercel-cron-schedule") ? "cron" : "ręcznie";
  const startedAt = new Date();

  function respond(
    status: BriefingStatus,
    createdAt: string,
    body: { content?: string; error?: string; alreadyExists?: boolean },
    httpStatus = 200,
  ) {
    const details = { trigger, status, time: formatBriefingTime(createdAt, true) };
    console.info("Poranny briefing", { ...details, alreadyExists: body.alreadyExists ?? false });
    return Response.json({ ...details, ...body }, { status: httpStatus, headers });
  }

  try {
    const briefing = await createMorningBriefing(trigger, request.signal, startedAt);
    const timestamp = formatBriefingTime(briefing.createdAt);
    if (briefing.alreadyExists) {
      return respond(briefing.status, briefing.createdAt, {
        alreadyExists: true,
        content: `Dzisiejszy briefing z harmonogramu już istnieje. Czas briefingu: ${timestamp}.`,
      });
    }
    if (briefing.status === "błąd") {
      return respond(briefing.status, briefing.createdAt, { error: `${timestamp}\n\n${briefing.content}` }, 502);
    }
    return respond(briefing.status, briefing.createdAt, { content: `${timestamp}\n\n${formatBriefing(briefing)}` });
  } catch (error) {
    const message = error instanceof BriefingError ? error.message : "Nie udało się przygotować porannego briefingu.";
    return respond("błąd", startedAt.toISOString(), { error: message }, error instanceof BriefingError ? error.status : 500);
  }
}
