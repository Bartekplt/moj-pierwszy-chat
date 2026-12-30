import type { User } from "@supabase/supabase-js";
import { activityDates, matchingWindow, possibleGaps } from "./activity.ts";
import { measuredTokens, tokenSummary } from "../token-coverage.ts";
import { accountBlocked, canManageKnowledge, isAdminEmail } from "./admin.ts";
import type { AuthSession } from "./auth.ts";
import { modelPrices } from "./model-prices.ts";
import { attemptKinds, blockedKinds, securityDatabase } from "./security-store.ts";
import { chatSecurityEvents } from "./chat-security-events.ts";

type DB = NonNullable<ReturnType<typeof securityDatabase>>;
export type AdminDay = ReturnType<typeof summarizeUsage> & { date: string; users: number; conversations: number };
export type AdminAccount = {
  id: string; email: string | null; created: string; lastLogin: string | null;
  conversations: number; tokens: number | null; today: number | null; blockedAttempts: number;
  tokensPartial: boolean; todayPartial: boolean;
  banned: boolean; protectedAccount: boolean;
};

const dateInPoland = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" });
const dayOf = (time: string) => dateInPoland.format(new Date(time));

function context(session: AuthSession | null, period = 7) {
  if (!session || !canManageKnowledge(session)) throw new Error("Brak dostępu");
  const db = securityDatabase();
  if (!db) throw new Error("Brak konfiguracji panelu.");
  const now = new Date();
  const dates = activityDates(now).slice(-period);
  // Tak jak w statystykach osobistych pobieramy od +02 i odrzucamy nadmiarową godzinę zimą.
  return { db, now, dates, start: dates[0] + "T00:00:00+02:00", end: now.toISOString(), signal: AbortSignal.timeout(18000) };
}

async function listAccounts(db: DB, signal: AbortSignal) {
  const people = new Map<string, Pick<User, "id" | "email" | "created_at" | "last_sign_in_at" | "banned_until" | "new_email">>();
  const perPage = 500;
  for (let page = 1; ; page++) {
    signal.throwIfAborted();
    const { data, error } = await db.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error("Nie udało się odczytać kont.");
    for (const { id, email, created_at, last_sign_in_at, banned_until, new_email } of data.users) {
      if (people.has(id)) throw new Error("Lista kont zmieniła się podczas odczytu.");
      people.set(id, { id, email, created_at, last_sign_in_at, banned_until, new_email });
    }
    if (data.total > 0 ? people.size >= data.total : !data.nextPage && data.users.length < perPage) return people;
    if (!data.users.length) throw new Error("Niepełna lista kont.");
  }
}

// PostgREST może ograniczyć wynik nawet poniżej żądanego rozmiaru strony.
async function scan<T>(read: (offset: number) => PromiseLike<{
  data: T[] | null; error: unknown; count: number | null;
}>, visit: (row: T) => void) {
  let offset = 0;
  while (true) {
    const { data, error, count } = await read(offset);
    if (error || !data || count === null || (!data.length && count > offset)) throw new Error("Niepełne dane panelu.");
    for (const row of data) visit(row);
    offset += data.length;
    if (offset >= count) return;
  }
}

type UsageBucket = {
  inputTokens: number; outputTokens: number; cost: number; calls: number; missing: number; tokenGap: boolean;
};

// Liczba wywołań pochodzi tylko z api_usage. Odpowiedź bez pasującego wpisu
// sygnalizuje lukę, ale nie mówi, ile wywołań modelu mogło jej towarzyszyć.
function summarizeUsage(buckets: Iterable<UsageBucket>) {
  let inputTokens = 0, outputTokens = 0, cost = 0, calls = 0, missing = 0;
  let tokenGap = false;
  for (const bucket of buckets) {
    inputTokens += bucket.inputTokens;
    outputTokens += bucket.outputTokens;
    cost += bucket.cost;
    calls += bucket.calls;
    missing += bucket.missing;
    tokenGap ||= bucket.tokenGap;
  }
  const summary = tokenSummary(inputTokens + outputTokens, tokenGap);
  const priced = calls > missing;
  const costGap = tokenGap || missing > 0;
  return {
    inputTokens: summary.tokens === null ? null : inputTokens,
    outputTokens: summary.tokens === null ? null : outputTokens,
    ...summary,
    cost: costGap && !priced ? null : cost,
    costPartial: costGap && priced,
    calls, missing,
  };
}

async function readUsage(ctx: ReturnType<typeof context>, firstDay = ctx.dates[0]): Promise<Map<string | null, Map<string, UsageBucket>>> {
  const { db, dates, now, end, signal } = ctx;
  const usage = new Map<string | null, Map<string, UsageBucket>>();
  function bucket(id: string | null, date: string) {
    let account = usage.get(id);
    if (!account) usage.set(id, account = new Map());
    let day = account.get(date);
    if (!day) {
      day = { inputTokens: 0, outputTokens: 0, cost: 0, calls: 0, missing: 0, tokenGap: false };
      account.set(date, day);
    }
    return day;
  }

  // Nie pobieramy treści. Brak identyfikatora oznacza dawną odpowiedź bez właściciela.
  const replies = new Map<string | null, number[]>();
  const reservations = new Map<string, number[]>();
  function append<K>(map: Map<K, number[]>, id: K, timestamp: string) {
    const times = map.get(id);
    if (times) times.push(Date.parse(timestamp));
    else map.set(id, [Date.parse(timestamp)]);
  }
  const { midnight, repliesFrom, usageFrom } = matchingWindow(firstDay);
  await Promise.all([
    scan(offset => db.from("messages").select("created_at,user_id", { count: "exact" })
      .eq("role", "assistant").gte("created_at", repliesFrom).lte("created_at", end)
      .order("created_at").order("id").range(offset, offset + 999).abortSignal(signal), row => {
        append(replies, row.user_id, row.created_at);
      }),
    scan(offset => db.from("api_usage")
      .select("created_at,user_id,endpoint,model,input_tokens,output_tokens", { count: "exact" })
      .gte("created_at", usageFrom).lte("created_at", end).order("created_at").order("id")
      .range(offset, offset + 999).abortSignal(signal), row => {
        const total = measuredTokens(row);
        if (total === 0) return; // Lokalna rezerwacja limitu, bez wywołania modelu.
        if (row.endpoint === "chat" && total !== null) append(reservations, row.user_id, row.created_at);
        const date = dayOf(row.created_at);
        if (!dates.includes(date)) return;
        const day = bucket(row.user_id, date);
        day.inputTokens += row.input_tokens;
        day.outputTokens += row.output_tokens;
        day.calls++;
        if (!total) day.tokenGap = true;
        const rates = row.model && modelPrices.get(row.model);
        if (!total || !rates) {
          day.missing++;
          return;
        }
        day.cost += (rates[0] * row.input_tokens + rates[1] * row.output_tokens) / 1_000_000;
      }),
  ]);
  const monthStart = activityDates(now)[0];
  const earliestReply = Date.parse(repliesFrom);
  for (const [id, times] of replies) {
    const measured = id === null ? [] : reservations.get(id) ?? [];
    // Starszy pomiar mógł już zostać zużyty przez odpowiedź spoza odczytu.
    // Tylko przy takim nakładaniu się okien dopasuj od początku pełnych 30 dni.
    if (firstDay !== monthStart && times[0] < midnight && measured[0] < earliestReply) {
      return readUsage(ctx, monthStart);
    }
    for (const date of possibleGaps(times, measured)) {
      if (dates.includes(date)) bucket(id, date).tokenGap = true;
    }
  }
  return usage;
}

export async function todayTokenGaps(session: AuthSession | null) {
  const usage = await readUsage(context(session, 1));
  const gaps = new Set<string | null>();
  for (const [id, days] of usage) {
    for (const day of days.values()) if (day.tokenGap) gaps.add(id);
  }
  return gaps;
}

// Jedno wykonanie to jeden zachowany wynik. Wywołania modelu i odpowiedzi
// w rozmowie nie potwierdzają wykonania zadania.
async function readSavedTasks({ db, dates, start, end }: ReturnType<typeof context>) {
  const signal = AbortSignal.timeout(6000);
  // HEAD zwraca samą liczbę, więc przed zapytaniem ustalamy dokładną polską północ.
  const midnight = dayOf(start) === dates[0] ? start : dates[0] + "T00:00:00+01:00";
  let summaries = 0, notes = 0;
  const [runs, briefings] = await Promise.allSettled([
    db.from("mission_runs").select("inventory_result_at", { count: "exact", head: true })
      .gte("inventory_result_at", midnight).lte("inventory_result_at", end).abortSignal(signal),
    scan(offset => db.from("briefings").select("created_at,trigger_type", { count: "exact" })
      .eq("status", "ok").in("trigger_type", ["cron", "ręcznie", "webhook"])
      .gte("created_at", start).lte("created_at", end).order("created_at").order("id")
      .range(offset, offset + 999).abortSignal(signal), row => {
        if (!dates.includes(dayOf(row.created_at))) return;
        if (row.trigger_type === "webhook") notes++;
        else summaries++;
      }),
  ]);
  const inventory = runs.status === "fulfilled" && !runs.value.error ? runs.value.count : null;
  const hasBriefings = briefings.status === "fulfilled";
  if (inventory === null && !hasBriefings) return null;
  const partial = inventory === null || !hasBriefings;
  const known = (inventory ?? 0) + (hasBriefings ? summaries + notes : 0);
  return {
    total: partial && !known ? null : known, partial, inventory,
    summaries: hasBriefings ? summaries : null, notes: hasBriefings ? notes : null,
  };
}

export async function loadAdminDashboard(session: AuthSession | null, period: 7 | 30 = 7) {
  const ctx = context(session, period);
  const { db, dates, start, end, signal, now } = ctx;
  const days = new Map(dates.map(date => [date, {
    date, users: 0, conversations: 0, buckets: [] as UsageBucket[],
  }]));
  const [accounts, usage, tasks] = await Promise.all([
    listAccounts(db, signal),
    readUsage(ctx),
    readSavedTasks(ctx).catch(() => null),
    scan(offset => db.from("conversations").select("created_at", { count: "exact" })
      .gte("created_at", start).lte("created_at", end).order("created_at").order("id")
      .range(offset, offset + 999).abortSignal(signal), row => {
        const day = days.get(dayOf(row.created_at));
        if (day) day.conversations++;
      }),
  ]);
  for (const account of accounts.values()) {
    const day = days.get(dayOf(account.created_at));
    if (day && Date.parse(account.created_at) <= now.getTime()) day.users++;
  }
  for (const account of usage.values()) {
    for (const [date, bucket] of account) days.get(date)?.buckets.push(bucket);
  }
  const rows: AdminDay[] = [...days.values()].map(({ buckets, ...row }) => ({ ...row, ...summarizeUsage(buckets) }));
  const summary = summarizeUsage([...days.values()].flatMap(day => day.buckets));
  return {
    days: rows, missing: summary.missing, tasks,
    totals: {
      users: rows.reduce((sum, day) => sum + day.users, 0),
      conversations: rows.reduce((sum, day) => sum + day.conversations, 0),
      ...summary,
    },
  };
}

export function protectedAccount(actor: AuthSession, target: Pick<User, "id" | "email" | "new_email">) {
  return target.id === actor.userId || isAdminEmail(target.email) || isAdminEmail(target.new_email);
}

export async function loadAdminAccounts(session: AuthSession) {
  const ctx = context(session);
  const { db, dates, signal, end, now } = ctx;
  const accounts = await listAccounts(db, signal);
  const byEmail = new Map(Array.from(accounts.values())
    .filter(user => user.email).map(user => [user.email!.trim().toLowerCase(), user]));
  const counts = new Map<string, { conversations: number; blockedAttempts: number }>();
  function forAccount(id: string) {
    let count = counts.get(id);
    if (!count) {
      count = { conversations: 0, blockedAttempts: 0 };
      counts.set(id, count);
    }
    return count;
  }
  const [usage] = await Promise.all([
    readUsage(ctx),
    scan(offset => db.from("conversations").select("user_id", { count: "exact" })
      .not("user_id", "is", null).lte("created_at", end).order("id")
      .range(offset, offset + 999).abortSignal(signal), row => {
        if (row.user_id) forAccount(row.user_id).conversations++;
      }),
    scan(offset => db.from("security_events").select("user_id,user_email,created_at,kind,reason", { count: "exact" })
      .in("kind", attemptKinds).lte("created_at", end).order("id")
      .range(offset, offset + 999).abortSignal(signal), row => {
        // Samo wykrycie pytania w czacie nie oznacza odmowy. Starsze wpisy czatu mają tylko adres.
        const refused = Object.values(chatSecurityEvents).some(event =>
          row.kind === event.kind && row.reason === event.refusalReason);
        if (!refused && !blockedKinds.some(kind => kind === row.kind)) return;
        const user = row.user_id ? accounts.get(row.user_id) : byEmail.get(row.user_email?.trim().toLowerCase() ?? "");
        if (user && Date.parse(row.created_at) >= Date.parse(user.created_at)) forAccount(user.id).blockedAttempts++;
      }),
  ]);
  return Array.from(accounts.values(), user => {
    const days = usage.get(user.id);
    const week = summarizeUsage(days?.values() ?? []);
    const last = days?.get(dates[6]);
    const today = summarizeUsage(last ? [last] : []);
    return {
      id: user.id, email: user.email ?? null, created: user.created_at, lastLogin: user.last_sign_in_at ?? null,
      ...forAccount(user.id), banned: accountBlocked(user.banned_until, now.getTime()),
      tokens: week.tokens, tokensPartial: week.tokensPartial, today: today.tokens, todayPartial: today.tokensPartial,
      protectedAccount: protectedAccount(session, user),
    } satisfies AdminAccount;
  });
}
