import { z } from "zod";
import { comparisonCriteriaHint, inventoryInputLimit, missions, parseComparisonCriteria, type CompletedMissionResult } from "../../../lib/missions.ts";
import { getChatModelId } from "../../../lib/model.ts";
import { inventoryUsageEndpoint } from "../../../lib/token-coverage.ts";
import { requestUser } from "../../../lib/server/auth.ts";
import { InventoryInputError, runInventoryMission } from "../../../lib/server/inventory-mission.ts";
import { withoutModel, reserveUsage, usageFailureResponse, usageMeter, UsageDenied } from "../../../lib/server/rate-limit.ts";
import { isSameOrigin } from "../../../lib/server/origin.ts";
import { ComparisonSearchTimeout, runComparison, runMission } from "../../../lib/server/run-mission.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

const input = z.strictObject({ missionId: z.string(), fields: z.record(z.string(), z.unknown()) });

function json(body: CompletedMissionResult | { error: string }, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = await requestUser(request);
  if (!auth) return json({ error: "Zaloguj się ponownie, żeby uruchomić misję." }, 401);
  if (!isSameOrigin(request)) return json({ error: "Niedozwolone pochodzenie żądania." }, 403);
  const parsed = input.safeParse(await request.json().catch(() => null));
  const mission = parsed.success ? missions.find(({ id }) => id === parsed.data.missionId) : undefined;
  // Rodzaj misji ustala serwer. Każda próba nadal podlega wspólnym limitom,
  // również wtedy, gdy dane okażą się nieprawidłowe.
  const ticket = mission?.kind === "inventory"
    ? await reserveUsage(auth.session, inventoryUsageEndpoint)
    : await reserveUsage(auth.session, "missions", getChatModelId());
  if ("status" in ticket) return usageFailureResponse(ticket);

  if (!parsed.success) return withoutModel(ticket, json({ error: "Nie udało się odczytać danych misji." }, 400));
  if (!mission) return withoutModel(ticket, json({ error: "Wybierz dostępną misję." }, 400));

  const fieldSchema = z.strictObject(Object.fromEntries(mission.fields.map(({ id, maxLength, optional }) => {
    const field = z.string().max(maxLength).trim();
    return [id, optional || mission.kind === "inventory" ? field.default("") : field.min(1)];
  })));
  const fields = fieldSchema.safeParse(parsed.data.fields);
  if (!fields.success) {
    return withoutModel(ticket, json({
      error: mission.kind === "inventory"
        ? `Wklej datę sprawdzenia i wiersze produktów jako tekst o długości do ${inventoryInputLimit} znaków.`
        : "Uzupełnij wymagane pola, przestrzegając limitów długości.",
    }, 400));
  }

  if (mission.kind === "inventory") {
    try {
      const result = runInventoryMission(mission, fields.data.inventory);
      const { saveInventoryRun } = await import("../../../lib/supabase.ts");
      const completedAt = await saveInventoryRun(auth.client, fields.data.inventory, result).catch(() => null);
      return completedAt
        ? json({ ...result, completedAt })
        : json({ error: "Nie udało się zapisać wyniku w historii misji. Spróbuj ponownie." }, 500);
    } catch (error) {
      return error instanceof InventoryInputError
        ? json({ error: error.message }, 400)
        : json({ error: "Nie udało się obliczyć zapasów. Spróbuj ponownie." }, 500);
    }
  }

  const criteria = mission.kind === "comparison" ? parseComparisonCriteria(fields.data.criteria) : [];
  if (!criteria) return withoutModel(ticket, json({ error: comparisonCriteriaHint }, 400));

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = getChatModelId();
  if (!apiKey || !model) return withoutModel(ticket, json({ error: "Agent jest chwilowo niedostępny." }, 503));

  const meter = usageMeter(auth.session, { endpoint: "missions", ticket });
  const deadline = AbortSignal.timeout(55_000);
  const signal = AbortSignal.any([request.signal, deadline]);
  try {
    const result = mission.kind === "comparison"
      ? await runComparison(mission, {
        companies: [fields.data.company1, fields.data.company2, fields.data.company3],
        criteria,
        audience: fields.data.audience,
      }, apiKey, model, signal, meter)
      : await runMission(mission, fields.data, apiKey, model, signal, meter);
    return json({ ...result, completedAt: new Date().toISOString() });
  } catch (error) {
    if (error instanceof UsageDenied) return usageFailureResponse(error.failure);
    return deadline.aborted || error instanceof ComparisonSearchTimeout
      ? json({ error: "Minął czas wykonania misji. Spróbuj ponownie lub zawęź temat." }, 504)
      : json({ error: "Nie udało się wykonać misji. Spróbuj ponownie." }, 502);
  }
}
