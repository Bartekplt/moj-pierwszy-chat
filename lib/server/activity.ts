import type { AuthenticatedUser } from "./auth.ts";
import { measuredTokens, tokenSummary } from "../token-coverage.ts";
import { securityDatabase } from "./security-store.ts";

const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" });
type Counter = Record<string, number>;
type Entry = { created_at: string; role?: string; endpoint?: string; input_tokens?: number; output_tokens?: number };

export function activityDates(now: Date) {
  const today = Date.parse(calendar.format(now));
  return Array.from({ length: 30 }, (_, i) =>
    new Date(today - (29 - i) * 86400000).toISOString().slice(0, 10));
}

export async function dailyCounts(dates: string[], read: (offset: number) => PromiseLike<{
  data: Entry[] | null; error: unknown; count: number | null;
}>, observe?: (row: Entry) => void) {
  const counts: Counter = Object.fromEntries(dates.map(date => [date, 0]));
  let offset = 0;
  while (true) {
    const { data, error, count } = await read(offset);
    if (error || !data || count === null || (!data.length && offset < count)) throw new Error("Brak danych");
    for (const row of data) {
      observe?.(row);
      const day = calendar.format(new Date(row.created_at));
      if (day in counts) {
        const usageRow = "endpoint" in row || "input_tokens" in row;
        counts[day] += usageRow ? measuredTokens(row) ?? 0 : 1;
      }
    }
    offset += data.length;
    if (offset >= count) return counts;
  }
}

// Rezerwacja poprzedza zapis odpowiedzi, czasem po drugiej stronie północy.
// Nie mamy wspólnego ID. To wskazówka dla panelu, nigdy podstawa zmiany rozliczeń.
const chatWindowMs = 120_000; // maxDuration w /api/agent

// Odpowiedzi tuż przed północą też mogą zużyć pasujący pomiar.
// Ich własne rezerwacje mogą być starsze o jeszcze jedno okno.
export function matchingWindow(firstDay: string) {
  const summer = Date.parse(firstDay + "T00:00:00+02:00");
  const midnight = calendar.format(summer) === firstDay ? summer : Date.parse(firstDay + "T00:00:00+01:00");
  return {
    midnight,
    repliesFrom: new Date(midnight - chatWindowMs).toISOString(),
    usageFrom: new Date(midnight - 2 * chatWindowMs).toISOString(),
  };
}

export function possibleGaps(replies: number[], reservations: number[]) {
  const days = new Set<string>();
  let next = 0;
  // Oba odczyty są posortowane rosnąco po created_at.
  for (const time of replies) {
    while (next < reservations.length && reservations[next] < time - chatWindowMs) next++;
    if (next < reservations.length && reservations[next] <= time) next++;
    else days.add(calendar.format(time));
  }
  return days;
}

export async function loadActivity({ client, session }: AuthenticatedUser) {
  const now = new Date();
  const dates = activityDates(now);
  // Warszawa ma przesunięcie +01 lub +02. Nadmiarową godzinę odrzuca kalendarz powyżej.
  const start = dates[0] + "T00:00:00+02:00";
  const end = now.toISOString();
  const signal = AbortSignal.timeout(12000);
  const replies: number[] = [];
  const reservations: number[] = [];
  const unmeasured = new Set<string>();
  const usage = securityDatabase();
  const { repliesFrom, usageFrom } = matchingWindow(dates[0]);
  const [chats, messages, tokens] = await Promise.all([
    dailyCounts(dates, offset => client.from("conversations").select("created_at", { count: "exact" })
      .gte("created_at", start).lte("created_at", end)
      .order("created_at").order("id").range(offset, offset + 999).abortSignal(signal)).catch(() => null),
    dailyCounts(dates, offset => client.from("messages").select("created_at,role", { count: "exact" })
      .gte("created_at", repliesFrom).lte("created_at", end)
      .order("created_at").order("id").range(offset, offset + 999).abortSignal(signal), row => {
        if (row.role === "assistant") replies.push(Date.parse(row.created_at));
      }).catch(() => null),
    usage ? dailyCounts(dates, offset => usage.from("api_usage")
      .select("created_at,endpoint,input_tokens,output_tokens", { count: "exact" })
      .eq("user_id", session.userId).gte("created_at", usageFrom).lte("created_at", end)
      .order("created_at").order("id").range(offset, offset + 999).abortSignal(signal), row => {
        if (measuredTokens(row) === null) {
          unmeasured.add(calendar.format(new Date(row.created_at)));
        } else if (row.endpoint === "chat") {
          reservations.push(Date.parse(row.created_at));
        }
      }).catch(() => null) : null,
  ]);
  const gaps = messages && tokens ? possibleGaps(replies, reservations) : new Set<string>();
  return dates.map(date => {
    // Bez wiadomości nie sprawdzimy, czy każda odpowiedź ma pomiar.
    const possibleTokenGap = tokens !== null && (messages === null || unmeasured.has(date) || gaps.has(date));
    return {
      date, possibleTokenGap, chats: chats?.[date] ?? null, messages: messages?.[date] ?? null,
      tokens: tokens === null ? null : tokenSummary(tokens[date], possibleTokenGap).tokens,
    };
  });
}

export type ActivityDay = Awaited<ReturnType<typeof loadActivity>>[number];
