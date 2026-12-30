import test from "node:test";
import assert from "node:assert/strict";
import { activityDates, dailyCounts, loadActivity, matchingWindow, possibleGaps } from "../lib/server/activity.ts";
import { securityDatabase } from "../lib/server/security-store.ts";
import { loginPath, isProtectedPage } from "../lib/auth/return-path.ts";
import { inventoryUsageEndpoint, tokenSummary } from "../lib/token-coverage.ts";

test("Statystyki są chronione i obsługują powrót z logowania", () => {
  assert.ok(isProtectedPage("/statystyki"));
  assert.equal(loginPath("/statystyki"), "/login?next=%2Fstatystyki");
});

test("Dni według czasu polskiego, również przy zmianie czasu i w pustym dniu", async () => {
  const dates = activityDates(new Date("2026-03-29T22:01:00Z"));
  assert.equal(dates.length, 30);
  assert.equal(dates.at(-1), "2026-03-30");
  const rows = ["2026-03-28T23:00:00Z", "2026-03-29T21:59:59Z", "2026-03-29T22:00:00Z"];
  const counts = await dailyCounts(dates, async offset => ({
    data: [{ created_at: rows[offset] }], count: 3, error: null,
  }));
  assert.deepEqual(Object.values(counts).slice(-3), [0,2,1]);
});

test("okno dopasowania zaczyna się przed polską północą także przy zmianie czasu", () => {
  for (const [date, beforeMidnight] of [
    ["2026-03-29", "2026-03-28T22:58:00.000Z"],
    ["2026-03-30", "2026-03-29T21:58:00.000Z"],
    ["2026-10-25", "2026-10-24T21:58:00.000Z"],
    ["2026-10-26", "2026-10-25T22:58:00.000Z"],
  ]) {
    const { repliesFrom, usageFrom } = matchingWindow(date);
    assert.equal(repliesFrom, beforeMidnight);
    assert.equal(Date.parse(repliesFrom) - Date.parse(usageFrom), 120_000);
  }
});

test("Suma tokenów wejścia i wyjścia oraz błąd odczytu", async () => {
  const dates = ["2026-10-25"];
  const counts = await dailyCounts(dates, async () => ({
    data: ["00:30","01:30"].map(t => ({ created_at: "2026-10-25T"+t+":00Z", input_tokens: 100, output_tokens: 23 })),
    error: null, count: 2,
  }));
  assert.equal(counts[dates[0]], 246);
  await assert.rejects(dailyCounts(dates, async () => ({ error: {}, count: null, data: null })));
});

test("Brak wyników nie jest błędem, a niepełny odczyt nie zaniża sumy", async () => {
  const dates = ["2026-03-04"];
  const empty = await dailyCounts(dates, async () => ({ error: null, count: 0, data: [] }));
  assert.equal(empty[dates[0]], 0);
  await assert.rejects(dailyCounts(dates, async () => ({ error: null, count: 1, data: [] })));
});

test("pomiar sprzed północy pasuje do jednej odpowiedzi, ale nie do dwóch", () => {
  const start = Date.parse("2026-03-04T22:59:50Z");
  assert.deepEqual([...possibleGaps([start + 20000], [start])], []);
  assert.deepEqual([...possibleGaps([start + 20000, start + 30000], [start])], ["2026-03-05"]);
  assert.deepEqual([...possibleGaps([start + 120001], [start])], ["2026-03-05"]);
  assert.deepEqual([...possibleGaps([start], [start + 10])], ["2026-03-04"]);
});

function mockActivity(t, rows) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SECRET_KEY = "test-only-supabase-secret";
  t.mock.method(globalThis, "fetch", async input => {
    const url = new URL(input);
    const table = url.pathname.split("/").pop();
    if (table === "api_usage") assert.equal(url.searchParams.get("user_id"), "eq.owner");
    const data = rows[table];
    if (!data) return Response.json({}, { status: 403 });
    return Response.json(data, { headers: { "Content-Range": "*/" + data.length } });
  });
  const auth = { client: securityDatabase(), session: { userId: "owner" } };
  return () => loadActivity(auth);
}

test("statystyki rozróżniają brak pomiaru, niepełną sumę i dzień bez odpowiedzi", async t => {
  const dates = activityDates(new Date()).slice(-5, -1);
  const stamp = i => dates[i] + "T12:00:00Z";
  const rows = {
    conversations: [],
    messages: [0,1,2].map(i => ({ created_at: stamp(i), role: "assistant" })),
    api_usage: ["chat","conversation-title","chat","chat"].map((endpoint,i) =>
      ({ created_at: stamp(i), endpoint, input_tokens: i === 1 || i === 2 ? 10 : 0, output_tokens: 0 })),
  };
  const load = mockActivity(t, rows);
  const days = (await load()).slice(-5, -1);
  assert.deepEqual(days.map(d => d.tokens), [null,10,10,null]);
  assert.deepEqual(days.map(d => d.possibleTokenGap), [true,true,false,true]);
  rows.api_usage = null;
  const unavailable = (await load()).slice(-5, -1);
  assert.ok(unavailable.every(day => day.tokens === null && !day.possibleTokenGap));
});

test("bez odczytu wiadomości nie potwierdzamy zera ani pełnej sumy tokenów", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T14:00:00Z") });
  const rows = { conversations: [], messages: null, api_usage: [] };
  const load = mockActivity(t, rows);
  const empty = await load();
  assert.ok(empty.every(day => day.messages === null && day.chats === 0 && day.tokens === null && day.possibleTokenGap));

  rows.api_usage.push(
    { created_at: "2026-12-22T12:00:00Z", endpoint: "chat", input_tokens: 10, output_tokens: 5 },
    { created_at: "2026-12-29T12:00:00Z", endpoint: inventoryUsageEndpoint, input_tokens: 0, output_tokens: 0 },
  );
  const days = await load();
  assert.equal(days.at(-8).tokens, 15);
  assert.equal(days.at(-1).tokens, null);
  assert.ok(days.every(day => day.possibleTokenGap));
  for (const period of [7, 14, 30]) {
    const selected = days.slice(-period);
    const sum = tokenSummary(selected.reduce((n, d) => n + (d.tokens ?? 0), 0), selected.some(d => d.possibleTokenGap));
    assert.deepEqual(sum, { tokens: period === 7 ? null : 15, tokensPartial: period !== 7 });
  }

  rows.messages = [];
  const restored = await load();
  assert.deepEqual(restored.map(d => d.tokens).slice(-8), [15, 0, 0, 0, 0, 0, 0, 0]);
  assert.ok(restored.every(day => !day.possibleTokenGap));

  rows.messages = rows.api_usage = null;
  assert.ok((await load()).every(day => day.tokens === null && !day.possibleTokenGap));
});
