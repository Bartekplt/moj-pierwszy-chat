import { securityDatabase } from "./security-store.ts";
import { z } from "zod";

export type BudgetFailure = { error: string; status: 429 | 503; retryAfter?: number };
export type ProviderKind = "model" | "image" | "webhook" | "briefing";
type Account = { id: string; userId: string; dailyLimit: number };
const result = z.discriminatedUnion("granted", [
  z.object({ granted: z.literal(true) }),
  z.object({ granted: z.literal(false), reason: z.enum(["account", "project", "day_changed"]),
    retryAfter: z.number().int().positive() }),
]);
const unavailable: BudgetFailure = {
  status: 503, error: "Nie udało się potwierdzić dostępnego limitu. Spróbuj ponownie za chwilę.",
};

// Osobny limit liczby operacji chroni też zadania bez pomiaru tokenów i automatyzacje.
// Liczba wywołań jest liczona przed wysyłką i nie podlega zwrotowi przy błędzie dostawcy.
export async function reserveProviderBudget(kind: ProviderKind, tokens: number, account?: Account): Promise<BudgetFailure | null> {
  const project = Number(process.env.PROJECT_DAILY_CALL_LIMIT?.trim() || 500);
  const limit = {
    model: project,
    image: Number(process.env.IMAGE_DAILY_CALL_LIMIT?.trim() || 20),
    briefing: Number(process.env.BRIEFING_DAILY_CALL_LIMIT?.trim() || 5),
    webhook: Number(process.env.WEBHOOK_DAILY_CALL_LIMIT?.trim() || 100),
  }[kind];
  if (![project, limit, tokens].every(n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647)) return unavailable;
  try {
    const db = securityDatabase();
    if (!db) return unavailable;
    const { data, error } = await db.rpc("reserve_provider_budget", {
      p_usage_id: account?.id ?? null, p_user_id: account?.userId ?? null,
      p_daily_limit: account?.dailyLimit ?? null, p_tokens: tokens, p_kind: kind,
      p_project_limit: project, p_kind_limit: limit,
    }).abortSignal(AbortSignal.timeout(6000));
    const parsed = result.safeParse(data);
    if (error || !parsed.success) return unavailable;
    if (parsed.data.granted) return null;
    const { reason, retryAfter } = parsed.data;
    const messages = {
      account: "Za mało dostępnych tokenów. Skróć zadanie lub poczekaj na zakończenie innych zadań. Limit odnawia się o północy.",
      project: "Dzisiejszy limit tej usługi został wykorzystany. Spróbuj ponownie jutro.",
      day_changed: "Rozpoczął się nowy dzień. Wyślij zadanie ponownie.",
    };
    return { status: 429, retryAfter, error: messages[reason] };
  } catch {
    return unavailable;
  }
}
