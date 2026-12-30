import test from "node:test";
import assert from "node:assert/strict";
import { reserveUsage } from "../lib/server/rate-limit.ts";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.test";
process.env.SUPABASE_SECRET_KEY = "test-only-supabase-secret";

async function setup(t, respond) {
  const calls = [];
  const log = t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async (input, init) => {
    calls.push({ url: new URL(input), method: init.method, content: JSON.parse(init.body),
      prefer: new Headers(init.headers).get("prefer") });
    if (init.method === "POST") return Response.json({ id: "123" });
    return respond(calls.length);
  });
  const ticket = await reserveUsage({ userId: "owner" }, "chat");
  return { calls, ticket, log };
}

test("po chwilowym błędzie zapisuje te same sumy, bez drugiej rezerwacji", async t => {
  const { calls, ticket, log } = await setup(t, n => n === 2 ? Response.json({}, { status: 503 }) :
    new Response(null, { status: 204, headers: { "Content-Range": "*/1" } }));
  await ticket.record({ inputTokens: 25, outputTokens: 8 }, "test");
  assert.deepEqual(calls.map(c => c.method), ["POST", "PATCH", "PATCH"]);
  for (const call of calls.slice(1)) {
    assert.equal(call.url.searchParams.get("id"), "eq.123");
    assert.equal(call.url.searchParams.get("user_id"), "eq.owner");
    assert.match(call.prefer, /count=exact/);
    assert.deepEqual(call.content, { input_tokens: 25, output_tokens: 8, model: "test" });
  }
  assert.equal(log.mock.callCount(), 0);
});

test("próba bez modelu zmienia wyłącznie opis własnej pustej rezerwacji i ponawia ten sam zapis", async t => {
  const { calls, ticket, log } = await setup(t, n => n === 2 ? Response.json({}, { status: 503 }) :
    new Response(null, { status: 204, headers: { "Content-Range": "*/1" } }));
  await ticket.markUnused();
  assert.deepEqual(calls.map(c => c.method), ["POST", "PATCH", "PATCH"]);
  for (const { url, content } of calls.slice(1)) {
    assert.equal(url.searchParams.get("id"), "eq.123");
    assert.equal(url.searchParams.get("user_id"), "eq.owner");
    assert.equal(url.searchParams.get("input_tokens"), "eq.0");
    assert.equal(url.searchParams.get("output_tokens"), "eq.0");
    assert.match(url.searchParams.get("endpoint"), /chat,no-model:chat/);
    assert.deepEqual(content, { endpoint: "no-model:chat", model: null });
  }
  assert.equal(log.mock.callCount(), 0);
});

test("brak zmienionego wiersza jest błędem nawet przy HTTP 204", async t => {
  const { calls, ticket, log } = await setup(t, () =>
    new Response(null, { status: 204, headers: { "Content-Range": "*/0" } }));
  await ticket.record({ inputTokens: 11, outputTokens: undefined });
  assert.equal(calls.length, 2);
  assert.equal(log.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(log.mock.calls), /owner|supabase.test/);
});

test("brak pomiaru nie nadpisuje tokenów zerami", async t => {
  const { calls, ticket, log } = await setup(t, () => assert.fail());
  await ticket.record({ inputTokens: undefined, outputTokens: undefined });
  assert.equal(calls.length, 1);
  assert.equal(log.mock.callCount(), 1);
});
