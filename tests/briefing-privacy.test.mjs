import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hook = registerHooks({ resolve(specifier, context, next) {
  return specifier === "server-only"
    ? { shortCircuit: true, url: "data:text/javascript,export%20%7B%7D" }
    : next(specifier, context);
} });
const { briefingStore } = await import("../lib/server/briefing-store.ts");
const { POST } = await import("../app/api/webhook/route.ts");
hook.deregister();

Object.assign(process.env, {
  SUPABASE_URL: "https://supabase.test", SUPABASE_SECRET_KEY: "test-only-supabase-secret",
  NEXT_PUBLIC_SUPABASE_URL: "https://supabase.test",
  ADMIN_EMAILS: " Admin@example.test ", WEBHOOK_SECRET: "test-webhook",
  OPENROUTER_BRIEFING_MODEL: "test-model", OPENROUTER_API_KEY: "test-key",
});

test("archiwum pyta wyłącznie o dozwolone wpisy, administrator dostaje notatkę bez surowych danych", async t => {
  const rows = [
    { trigger_type: "cron", status: "ok", sources: { version: 1 } },
    { trigger_type: "ręcznie", status: "częściowy" },
    { trigger_type: "webhook", status: "ok", content: "Notatka", sources: { klient: "Test" } },
    { trigger_type: "webhook", status: "przetwarzanie" },
    { trigger_type: "inny", status: "ok" },
  ];
  const queries = [];
  t.mock.method(globalThis, "fetch", async url => {
    const query = new URL(url).searchParams;
    queries.push(query.get("trigger_type"));
    // Nawet nadmiarowe rekordy z atrapy nie mogą trafić do widoku.
    return Response.json(query.get("limit") === "1" ? rows.slice(0, 1) : rows);
  });
  const db = briefingStore();
  const actor = { userId: "test", sessionId: "session" };
  await assert.rejects(db.recent(null), /Brak dostępu/);
  assert.deepEqual(queries, []);
  await db.latest();
  for (const email of [undefined, "user@example.test"]) {
    const result = await db.recent({ ...actor, email });
    assert.deepEqual(result.map(item => item.trigger_type), ["cron", "ręcznie"]);
    assert.deepEqual(result[0].sources, { version: 1 });
  }
  const admin = await db.recent({ ...actor, email: "ADMIN@example.test" });
  assert.deepEqual(admin.map(item => item.trigger_type), ["cron", "ręcznie", "webhook"]);
  assert.equal(admin.at(-1).content, "Notatka");
  assert.equal(admin.at(-1).sources, null);
  assert.deepEqual(queries, [...Array(3).fill("in.(cron,ręcznie)"), "in.(cron,ręcznie,webhook)"]);
});

const complaint = {
  event_id: "evt-reklamacja-101", type: "nowa_reklamacja", extra: "Prywatne",
  data: {
    numer_zamowienia: "LABA-1234", opis: "W zamówieniu LABA-1234 brakuje produktu. Kontakt test@example.test.",
    oczekiwane_rozwiazanie: "Dosłanie brakującego produktu.", adres: "Prywatne",
  },
};
const review = {
  event_id: "evt-101", type: "nowa_opinia",
  data: { klient: "Klient Testowy", ocena: 2, tresc: "Klient Testowy, +48 500 123 456. Kubek pękł. evt-101" },
};

function request(data, secret = "test-webhook") {
  return new Request("http://localhost/api/webhook", { method: "POST",
    headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
    body: typeof data === "string" ? data : JSON.stringify(data) });
}

function mockServices(t, text = "Sprawdź zgłoszenie.", existing = [], grant = true) {
  const prompts = [], writes = [], reads = [];
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    const body = options.body && JSON.parse(options.body);
    if (url.hostname === "openrouter.ai") {
      prompts.push(JSON.parse(body.messages.find(message => message.role === "user").content));
      return Response.json({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: text } }] });
    }
    if (url.pathname === "/rest/v1/rpc/reserve_provider_budget") {
      assert.equal(options.method, "POST");
      assert.equal(body.p_kind, "webhook");
      assert.equal(body.p_user_id, null);
      assert.equal(body.p_usage_id, null);
      assert.ok(body.p_tokens > 0);
      return Response.json(grant ? { granted: true } : { granted: false, reason: "project", retryAfter: 30 });
    }
    assert.equal(url.pathname, "/rest/v1/briefings");
    if (options.method === "GET") {
      reads.push(url.searchParams);
      return Response.json(existing);
    }
    writes.push({ method: options.method, body });
    if (options.method === "DELETE") return new Response(null, { status: 204 });
    return Response.json(options.method === "POST" ? { id: "1" } : [{ id: "1" }]);
  });
  return { prompts, writes, reads };
}

test("odmowa budżetu automatyzacji zwalnia zgłoszenie bez wysłania danych", async t => {
  const { prompts, writes } = mockServices(t, undefined, [], false);
  assert.equal((await POST(request(complaint))).status, 429);
  assert.deepEqual(prompts, []);
  assert.deepEqual(writes.map(item => item.method), ["POST", "DELETE"]);
});

test("webhook sprawdza sekret przed odczytem i zatrzymuje nadmiar danych, błędne zgłoszenia i PESEL", async t => {
  const calls = mockServices(t);
  const denied = request({}, "invalid");
  assert.equal((await POST(denied)).status, 401);
  assert.equal(denied.bodyUsed, false);
  for (const invalid of ["{", { ...review, type: "inne" }, { ...complaint, data: {} },
    { ...review, data: { ocena: 2, tresc: "x".repeat(4001) } }]) {
    assert.equal((await POST(request(invalid))).status, 400);
  }
  assert.equal((await POST(request({ ...review, extra: "ą".repeat(8192) }))).status, 413);
  for (const item of [{ ...review, data: { ...review.data, tresc: "PESEL: 00000000000" } },
    { ...complaint, data: { ...complaint.data, oczekiwane_rozwiazanie: "PESEL: 00000000000" } }]) {
    assert.equal((await POST(request(item))).status, 422);
  }
  assert.deepEqual(calls, { prompts: [], writes: [], reads: [] });
});

test("reklamacja przekazuje tylko opis i oczekiwany wynik, numer zamówienia dołącza serwer", async t => {
  const { prompts, writes } = mockServices(t, "Sprawdź zgłoszenie. test@example.test");
  const response = await POST(request(complaint));
  assert.equal(response.status, 200);
  assert.deepEqual(prompts, [{ type: complaint.type, data: {
    opis: "W zamówieniu [ukryto] brakuje produktu. Kontakt [e-mail].",
    oczekiwane_rozwiazanie: "Dosłanie brakującego produktu.",
  } }]);
  assert.deepEqual(writes[0].body.sources, { type: complaint.type });
  assert.equal(writes[0].body.event_id, complaint.event_id);
  const saved = writes[1].body.content;
  assert.equal(saved, "Zamówienie LABA-1234\n\nSprawdź zgłoszenie. [e-mail]");
  assert.equal((await response.json()).content, saved);
});

test("wznowiona opinia nie udostępnia danych klienta i nie zachowuje ich w źródłach", async t => {
  const { prompts, writes } = mockServices(t, undefined, [
    { id: "1", status: "przetwarzanie", created_at: "2020-01-01T00:00:00Z" },
  ]);
  assert.equal((await POST(request(review))).status, 200);
  assert.deepEqual(prompts, [{ type: review.type, data: { ocena: 2, tresc: "[ukryto], [telefon]. Kubek pękł. [ukryto]" } }]);
  assert.equal(writes[0].method, "PATCH");
  assert.deepEqual(writes[0].body.sources, { type: review.type });
  assert.doesNotMatch(JSON.stringify(writes), /Klient Testowy|500 123|Kubek pękł/);
});

test("powtórka zakończonego zdarzenia nie uruchamia modelu ani nie zmienia wpisu", async t => {
  const { prompts, writes } = mockServices(t, undefined, [
    { id: "1", status: "ok", created_at: "2020-01-01T00:00:00Z" },
  ]);
  assert.equal((await (await POST(request(review))).json()).alreadyHandled, true);
  assert.deepEqual([prompts, writes], [[], []]);
});

test("PESEL w odpowiedzi modelu powoduje zwolnienie rezerwacji i nie trafia do notatki", async t => {
  const { writes } = mockServices(t, "PESEL: 00000000000");
  const response = await POST(request(review));
  assert.equal(response.status, 502);
  assert.deepEqual(writes.map(item => item.method), ["POST", "DELETE"]);
  assert.doesNotMatch(JSON.stringify(writes) + await response.text(), /00000000000/);
});
