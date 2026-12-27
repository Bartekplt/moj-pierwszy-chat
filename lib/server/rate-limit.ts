import { z } from "zod";
import { formatBriefingTime } from "../briefing.ts";
import type { AuthSession } from "./auth.ts";
import { dailyTokenLimit, securityDatabase } from "./security-store.ts";

export type UsageFailure = { error: string; status: 429 | 503; retryAfter?: number };
type TokenUsage = { inputTokens: number | undefined; outputTokens: number | undefined };
export type UsageTicket = { record: (usage: TokenUsage, model?: string | null) => Promise<void> };
export type UsageMeter = (endpoint: string, model?: string) => Promise<UsageTicket | undefined>;

const unavailable: UsageFailure = {
  error: "Nie udało się sprawdzić limitu wywołań. Spróbuj ponownie za chwilę.",
  status: 503,
};
const reservation = z.union([
  z.object({ id: z.string().regex(/^\d+$/u) }),
  z.object({
    kind: z.enum(["limit godzinowy", "limit dzienny"]), retryAfter: z.number().int().positive(),
    resetAt: z.iso.datetime({ offset: true }),
  }),
]);

export async function reserveUsage(session: AuthSession, endpoint: string, model?: string): Promise<UsageTicket | UsageFailure> {
  const limit = Number(process.env.RATE_LIMIT_PER_HOUR?.trim() || 50);
  const dailyLimit = dailyTokenLimit();
  if (dailyLimit === null || !Number.isInteger(limit) || limit < 1 || limit > 2_147_483_647) return unavailable;

  try {
    const db = securityDatabase();
    if (!db) return unavailable;
    const { data, error } = await db.rpc("reserve_metered_api_usage", {
      p_user_id: session.userId, p_user_email: session.email ?? null, p_endpoint: endpoint,
      p_model: model ?? null, p_limit: limit, p_daily_limit: dailyLimit,
    }).abortSignal(AbortSignal.timeout(8_000));
    const parsed = reservation.safeParse(data);
    if (error || !parsed.success) return unavailable;
    const result = parsed.data;
    if ("kind" in result) return {
      status: 429, retryAfter: result.retryAfter,
      error: result.kind === "limit dzienny"
        ? `Dzienny limit tokenów został wyczerpany. Odnowi się ${formatBriefingTime(result.resetAt)}.`
        : `Osiągnięto limit wywołań. Spróbuj ponownie za ${Math.ceil(result.retryAfter / 60)} min.`,
    };
    return {
      async record({ inputTokens, outputTokens }, actualModel) {
        try {
          const { error } = await db.from("api_usage").update({
            model: actualModel ?? model ?? null,
            ...(inputTokens !== undefined && { input_tokens: inputTokens }),
            ...(outputTokens !== undefined && { output_tokens: outputTokens }),
          }).eq("id", result.id).eq("user_id", session.userId).abortSignal(AbortSignal.timeout(5_000));
          if (!error) return;
        } catch {
          // Błędy dostawcy nie powinny zmieniać treści odpowiedzi użytkownika.
        }
        console.error("Nie udało się uzupełnić rejestru użycia modelu.");
      },
    };
  } catch {
    return unavailable;
  }
}

export class UsageDenied extends Error {
  readonly failure: UsageFailure;

  constructor(failure: UsageFailure) {
    super(failure.error);
    this.failure = failure;
  }
}

export function usageMeter(session: AuthSession, initial?: { endpoint: string; ticket: UsageTicket }): UsageMeter {
  return async (endpoint, model) => {
    if (initial?.endpoint === endpoint) {
      const { ticket } = initial;
      initial = undefined;
      return ticket;
    }
    const result = await reserveUsage(session, endpoint, model);
    if ("status" in result) throw new UsageDenied(result);
    return result;
  };
}

export function usageFailureResponse(failure: UsageFailure) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (failure.retryAfter) headers.set("Retry-After", String(failure.retryAfter));
  return Response.json({ error: failure.error }, { status: failure.status, headers });
}
