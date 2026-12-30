import { z } from "zod";
import { formatBriefingTime } from "../briefing.ts";
import { inventoryUsageEndpoint, noModelPrefix } from "../token-coverage.ts";
import type { AuthSession } from "./auth.ts";
import { dailyTokenLimit, securityDatabase } from "./security-store.ts";
import { reserveProviderBudget, type BudgetFailure } from "./provider-budget.ts";

export type UsageFailure = BudgetFailure;
type TokenUsage = { inputTokens: number | undefined; outputTokens: number | undefined };
function validCount(value: number | undefined): value is number {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0;
}

export function measuredUsage({ inputTokens, outputTokens }: TokenUsage) {
  return validCount(inputTokens) && validCount(outputTokens) && inputTokens + outputTokens > 0;
}

export type UsageTicket = {
  authorize: (tokens: number) => Promise<void>;
  checkpoint: (total: number) => Promise<void>;
  record: (usage: TokenUsage, model?: string | null, complete?: boolean) => Promise<void>;
  markUnused: () => Promise<void>;
};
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
    // Ponawiamy tylko zapis w tej samej rezerwacji, nigdy rezerwację ani wywołanie modelu.
    const update = async (values: { model?: string | null; endpoint?: string; input_tokens?: number; output_tokens?: number; reserved_tokens?: number }, expectedHold?: number) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt) await new Promise(resolve => setTimeout(resolve, 200));
        try {
          const query = db.from("api_usage").update(values, { count: "exact" })
            .eq("id", result.id).eq("user_id", session.userId);
          if (expectedHold !== undefined) query.eq("reserved_tokens", expectedHold).eq("input_tokens", 0).eq("output_tokens", 0);
          if (values.endpoint) {
            query.in("endpoint", [endpoint, values.endpoint]).eq("input_tokens", 0).eq("output_tokens", 0);
          }
          const { error, count, status } = await query.abortSignal(AbortSignal.timeout(5_000));
          if (!error && count === 1) return true;
          if (status !== 0 && status !== 408 && status !== 429 && status < 500) break;
        } catch {
          // Także po utracie połączenia pierwszy zapis mógł dotrzeć do bazy.
        }
      }
      console.error("Nie udało się uzupełnić rejestru użycia modelu.");
      return false;
    };
    let started = false;
    let held = 0;
    let allocating = 0;
    const ticket: UsageTicket = {
      async authorize(tokens) {
        allocating++;
        const failure = await reserveProviderBudget(endpoint === "image" ? "image" : "model", tokens,
          { id: result.id, userId: session.userId, dailyLimit });
        allocating--;
        if (failure) {
          if (!started && allocating === 0) await ticket.markUnused();
          throw new UsageDenied(failure);
        }
        started = true;
        held += tokens;
      },
      async checkpoint(total) {
        // Po pełnym pomiarze kroku kolejny może użyć pozostałej puli. Spóźniona
        // aktualizacja nie może zastąpić kwoty zarezerwowanej na następny krok.
        if (!started || allocating || !validCount(total) || total < 1 || total === held) return;
        if (await update({ reserved_tokens: total }, held)) held = total;
      },
      async record(usage, actualModel, complete = measuredUsage(usage)) {
        const inputTokens = validCount(usage.inputTokens) ? usage.inputTokens : undefined;
        const outputTokens = validCount(usage.outputTokens) ? usage.outputTokens : undefined;
        if (inputTokens === undefined && outputTokens === undefined) {
          console.error("Dostawca nie zwrócił pomiaru tokenów.");
          return;
        }
        await update({
          model: actualModel ?? model ?? null,
          // Brak pomiaru lub przerwanie pozostawia rezerwację w budżecie tego dnia.
          ...(started && complete && inputTokens !== undefined && inputTokens > 0 && { reserved_tokens: 0 }),
          ...(inputTokens !== undefined && { input_tokens: inputTokens }),
          ...(outputTokens !== undefined && { output_tokens: outputTokens }),
        });
      },
      async markUnused() {
        // Wiersz nadal wlicza się do limitu godzinowego. Nie zmieniamy sum tokenów.
        if (!started && !allocating && endpoint !== inventoryUsageEndpoint) await update({ endpoint: noModelPrefix + endpoint, model: null });
      },
    };
    return ticket;
  } catch {
    return unavailable;
  }
}

// Tylko dla ścieżek, które kończą się przed wywołaniem modelu.
export async function withoutModel<T>(ticket: UsageTicket | undefined, result: T): Promise<T> {
  await ticket?.markUnused();
  return result;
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
