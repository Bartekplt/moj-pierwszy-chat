import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { POST } from "../app/api/admin/users/route.ts";
import { loadAdminAccounts, loadAdminDashboard, todayTokenGaps } from "../lib/server/admin-data.ts";
import { loadSecurityOverview, securityDatabase } from "../lib/server/security-store.ts";
import { requestSession } from "../lib/server/auth.ts";
import { loginPath } from "../lib/auth/return-path.ts";
import { activityDates, loadActivity } from "../lib/server/activity.ts";
import { tokenSummary } from "../lib/token-coverage.ts";
import { chatSecurityEvents } from "../lib/server/chat-security-events.ts";
import { authUrl, authUserResponse, cookieForSession, defaultUserId, initializeAuth } from "./supabase-auth-fixture.mjs";

await initializeAuth();
const actor = { userId: defaultUserId, sessionId: randomUUID(), email: "example@example.test" };
const target = { id: randomUUID(), email: "shop@example.test" };
const body = { userId: target.id, expectedEmail: target.email, action: "block" };
process.env.ADMIN_EMAILS = " Example@example.test , ADMIN@example.test ";
process.env.SUPABASE_SECRET_KEY = "test-only-supabase-secret";

function request(payload = body, origin = "http://localhost") {
  return new Request("http://localhost/api/admin/users", {
    method: "POST", body: JSON.stringify(payload),
    headers: { Cookie: cookieForSession(), Origin: origin, "Content-Type": "application/json" },
  });
}

function install(t, handle, getUser = authUserResponse) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, authUrl);
    if (url.pathname === "/auth/v1/user") return getUser(options);
    assert.equal(new Headers(options.headers).get("apikey"), process.env.SUPABASE_SECRET_KEY);
    const call = { path: url.pathname, method: options.method, query: url.searchParams,
      payload: options.body ? JSON.parse(options.body) : null };
    calls.push(call);
    return handle(call);
  });
  return calls;
}

test("powrót po logowaniu i ochrona wszystkich odczytów przed użyciem klucza serwisowego", async t => {
  const calls = install(t, () => assert.fail());
  for (const section of ["dashboard", "users", "security"]) {
    assert.equal(loginPath("/admin/" + section), "/login?next=%2Fadmin%2F" + section);
  }
  for (const read of [loadAdminAccounts, loadAdminDashboard, loadSecurityOverview, todayTokenGaps]) {
    await assert.rejects(read(null), /Brak dostępu/);
    await assert.rejects(read({ ...actor, email: "user@example.test" }), /Brak dostępu/);
  }
  for (const period of [7, 30]) {
    for (const user of [null, { ...actor, email: undefined }, { ...actor, email: "user@example.test" }]) {
      await assert.rejects(loadAdminDashboard(user, period), /Brak dostępu/);
    }
  }
  assert.equal((await POST(new Request("http://localhost/api/admin/users", { method: "POST" }))).status, 401);
  assert.deepEqual(calls, []);
});

test("zablokowane konto nie przechodzi weryfikacji pomimo ważnego tokenu", async t => {
  let denied = true;
  const calls = install(t, () => assert.fail(), async options => {
    if (denied) return Response.json({ code: 403, error_code: "user_banned", msg: "banned" }, { status: 403 });
    return Response.json({ ...await authUserResponse(options).json(), banned_until: "2126-10-10T00:00:00Z" });
  });
  assert.equal(await requestSession(request()), null);
  denied = false;
  assert.equal(await requestSession(request()), null);
  assert.deepEqual(calls, []);
});

test("zmiana adresu administratora unieważnia stary dostęp i nie pozwala czytać kont", async t => {
  const calls = install(t, () => new Response(null, { status: 201 }), async options =>
    Response.json({ ...await authUserResponse(options).json(), email: "user@example.test" }));
  const attempt = request();
  assert.equal((await POST(attempt)).status, 403);
  assert.equal(attempt.bodyUsed, false);
  assert.deepEqual(calls.map(c => [c.method, c.path, c.payload.kind]), [["POST", "/rest/v1/security_events", "brak dostępu"]]);
});

test("akcja odrzuca obce pochodzenie, błędne ID, nadmiarowe dane, siebie i innego administratora", async t => {
  const calls = install(t, () => Response.json({ ...target, email: "Admin@EXAMPLE.test" }));
  assert.equal((await POST(request(body, "https://obca.example"))).status, 403);
  for (const payload of [{ ...body, userId: "123" }, { ...body, action: "delete" }, { ...body, actorId: randomUUID() }]) {
    assert.equal((await POST(request(payload))).status, 400);
  }
  assert.equal((await POST(request({ ...body, userId: defaultUserId.toUpperCase() }))).status, 403);
  assert.equal(calls.length, 0);
  assert.equal((await POST(request())).status, 403);
  assert.equal((await POST(request({ ...body, action: "unblock" }))).status, 403);
  assert.ok(calls.every(c => c.method === "GET" && c.path === "/auth/v1/admin/users/" + target.id));
});

test("brak audytu lub nieaktualny formularz zatrzymuje zmianę przed zapisem w Auth", async t => {
  const calls = install(t, c => c.method === "GET" ? Response.json(target) :
    Response.json({ message: "denied" }, { status: 403 }));
  assert.equal((await POST(request({ ...body, expectedEmail: "old@example.test" }))).status, 409);
  assert.equal((await POST(request({ ...body, action: "unblock" }))).status, 409);
  assert.equal((await POST(request())).status, 503);
  assert.equal(calls.filter(c => c.method === "PUT").length, 0);
});

test("blokada i odblokowanie w Auth zostawiają w dzienniku oba konta i właściwy rodzaj", async t => {
  let banned_until = null;
  const calls = install(t, c => {
    if (c.path === "/auth/v1/admin/users/" + target.id) {
      if (c.method === "PUT") banned_until = c.payload.ban_duration === "none" ? null : "2126-12-01T00:00:00Z";
      return Response.json({ ...target, banned_until });
    }
    assert.equal(c.path, "/rest/v1/security_events");
    if (c.method === "POST") return Response.json({ id: "9876543210987654" }, { status: 201 });
    assert.equal(c.query.get("id"), "eq.9876543210987654");
    assert.equal(c.query.get("user_id"), "eq." + defaultUserId);
    return new Response(null, { status: 204, headers: { "Content-Range": "*/1" } });
  });
  assert.equal((await POST(request())).status, 200);
  assert.equal((await POST(request({ ...body, action: "unblock" }))).status, 200);
  assert.deepEqual(calls.map(c => c.method), ["GET", "POST", "PUT", "PATCH", "GET", "POST", "PUT", "PATCH"]);
  assert.deepEqual(calls.filter(c => c.method === "PUT").map(c => c.payload), [{ ban_duration: "876000h" }, { ban_duration: "none" }]);
  for (const { payload } of calls.filter(c => c.method === "POST")) {
    assert.equal(payload.user_id, defaultUserId);
    assert.equal(payload.user_email, actor.email);
    assert.ok(payload.reason.includes(target.id) && payload.reason.includes(target.email));
  }
  assert.deepEqual(calls.filter(c => c.method === "PATCH").map(c => c.payload.kind), ["blokada konta", "odblokowanie konta"]);
});

test("odpowiedź Auth z innym ID oraz niepotwierdzona blokada nie dają fałszywego sukcesu", async t => {
  let different = true;
  const calls = install(t, c => {
    if (c.method === "GET") return Response.json({ ...target, id: different ? randomUUID() : target.id });
    if (c.method === "POST") return Response.json({ id: "145" }, { status: 201 });
    if (c.method === "PUT") return Response.json(target);
    return new Response(null, { status: 204, headers: { "Content-Range": "*/1" } });
  });
  assert.equal((await POST(request())).status, 404);
  assert.equal(calls.length, 1);
  different = false;
  assert.equal((await POST(request())).status, 502);
  assert.equal(calls.at(-1).payload.kind, "niepotwierdzona zmiana");
});

test("stronicowanie kont i tabel, dzień bez danych, zakres polski i brak wyceny", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-03-30T12:00:00Z").getTime() });
  const dates = activityDates(new Date()).slice(-7);
  const a = { id: defaultUserId, email: actor.email, created_at: "2026-03-23T23:00:00Z", user_metadata: { private: true } };
  const b = { ...target, created_at: "2026-03-29T22:00:00Z", banned_until: "2028-10-10T12:00:00Z" };
  let priced = true;
  const calls = install(t, ({ path, query }) => {
    if (path === "/auth/v1/admin/users") {
      const first = query.get("page") === "1";
      return Response.json({ users: [first ? a : b] }, {
        headers: { "x-total-count": "2", link: '<https://supabase.test/auth/v1/admin/users?page=2>; rel="last"' },
      });
    }
    const offset = Number(query.get("offset"));
    const entries = {
      "/rest/v1/api_usage": [
        { created_at: "2026-03-23T22:59:59Z", user_id: b.id, input_tokens: 10, output_tokens: 70, model: "test/unknown" },
        { created_at: "2026-03-29T21:59:59Z", user_id: b.id, input_tokens: 100, output_tokens: 20, model: "test/unknown" },
        { created_at: b.created_at, user_id: b.id, input_tokens: 100, output_tokens: 10, model: priced ? "openai/gpt-4o-mini" : null },
        { created_at: b.created_at, user_id: b.id, input_tokens: 0, output_tokens: 0, model: "openai/gpt-4o-mini" },
      ],
      "/rest/v1/messages": [],
      "/rest/v1/mission_runs": [{ created_at: a.created_at }],
      "/rest/v1/briefings": [{ created_at: a.created_at, trigger_type: "cron" }, { created_at: b.created_at, trigger_type: "webhook" }],
      "/rest/v1/conversations": [{ created_at: a.created_at, user_id: b.id }, { created_at: b.created_at, user_id: b.id }],
      "/rest/v1/security_events": [
        { user_id: b.id, created_at: b.created_at, kind: "limit dzienny" },
        { user_email: target.email, created_at: b.created_at, kind: chatSecurityEvents.notes.kind, reason: chatSecurityEvents.notes.reason },
        { user_email: target.email.toUpperCase(), created_at: b.created_at, kind: chatSecurityEvents.notes.kind, reason: chatSecurityEvents.notes.refusalReason },
        { user_email: target.email, created_at: a.created_at, kind: "brak dostępu" },
      ],
    }[path];
    if (!entries.length) return Response.json([], { headers: { "Content-Range": "*/0" } });
    return Response.json([entries[offset]], { headers: { "Content-Range": offset + "-" + offset + "/" + entries.length } });
  });
  const { days, totals, missing, tasks } = await loadAdminDashboard(actor);
  assert.deepEqual(tasks, { total: 3, partial: false, inventory: 1, summaries: 1, notes: 1 });
  assert.deepEqual(days.map(d => d.date), dates);
  assert.deepEqual(days.map(d => d.users), [1,0,0,0,0,0,1]);
  assert.deepEqual(days.map(d => d.tokens), [0,0,0,0,0,120,110]);
  assert.deepEqual(days.map(d => d.conversations), [1,0,0,0,0,0,1]);
  assert.equal(totals.users, 2);
  assert.equal(totals.tokens, 230);
  assert.equal(totals.cost, 0.000021);
  assert.equal(missing, 2);
  assert.equal(days[5].cost, null);
  assert.equal(days[5].tokensPartial, false);
  assert.equal(days[6].tokensPartial, true);
  assert.equal(days[6].costPartial, true);
  assert.equal(days[3].cost, 0);
  priced = false;
  assert.equal((await loadAdminDashboard(actor)).totals.cost, null);
  const accounts = await loadAdminAccounts(actor);
  assert.equal(accounts[0].protectedAccount, true);
  assert.equal(accounts[0].tokens, 0);
  assert.deepEqual(accounts[1], { id: target.id, email: target.email, created: b.created_at, lastLogin: null,
    conversations: 2, tokens: 230, today: 110, todayPartial: true, tokensPartial: true,
    blockedAttempts: 2, banned: true, protectedAccount: false });
  assert.equal(JSON.stringify(accounts).includes("user_metadata"), false);
  assert.ok(calls.filter(c => c.path.endsWith("conversations")).every(c => ["created_at","user_id"].includes(c.query.get("select"))));
  const kinds = calls.find(c => c.path.endsWith("security_events")).query.get("kind");
  assert.ok(kinds.includes("limit dzienny") && !kinds.includes("blokada konta"));
});

function activityFixture(t) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T14:00:00Z") });
  const usage = [], replies = [], conversations = [];
  const saved = { missions: [], briefings: [] };
  const account = (user) => ({ id: user.id, email: user.email, created_at: "2026-12-01T10:00:00Z" });
  const calls = install(t, ({ path, query }) => {
    if (path === "/auth/v1/admin/users") return Response.json({
      users: [account({ id: actor.userId, email: actor.email }), account(target)],
    });
    const records = {
      "/rest/v1/messages": replies,
      "/rest/v1/api_usage": usage,
      "/rest/v1/security_events": [],
      "/rest/v1/conversations": conversations,
      "/rest/v1/mission_runs": saved.missions,
      "/rest/v1/briefings": saved.briefings,
    }[path];
    if (records === null) return Response.json({ message: "brak odczytu" }, { status: 403 });
    assert.ok(records);
    const inventory = path === "/rest/v1/mission_runs";
    const [start, end] = query.getAll(inventory ? "inventory_result_at" : "created_at");
    const rows = records.filter(r => (!start || Date.parse(r.created_at) >= Date.parse(start.slice(4)))
      && (!end || Date.parse(r.created_at) <= Date.parse(end.slice(4))));
    const headers = { "Content-Range": rows.length ? "0-" + (rows.length-1) + "/" + rows.length : "*/0" };
    return inventory ? new Response(null, { headers }) : Response.json(rows, { headers });
  });
  const reply = (created_at, user_id = actor.userId) => replies.push({ created_at, user_id, role: "assistant" });
  const measure = (created_at, overrides = {}) => usage.push({
    created_at, user_id: actor.userId, endpoint: "chat", model: "openai/gpt-4o-mini",
    input_tokens: 100, output_tokens: 10, ...overrides,
  });
  return { calls, measure, reply, conversations, saved };
}

test("zadania to tylko zachowane wyniki w wybranym okresie, bez treści, czatu i wywołań modelu", async t => {
  const { calls, measure, reply, saved } = activityFixture(t);
  const first = "2026-12-22T23:00:00Z";
  measure(first);
  reply(first);
  assert.deepEqual((await loadAdminDashboard(actor)).tasks, { total: 0, partial: false, inventory: 0, summaries: 0, notes: 0 });
  saved.missions.push({ created_at: first }, { created_at: "2026-12-22T22:59:59Z" });
  saved.briefings.push(
    { created_at: first, trigger_type: "cron" },
    { created_at: first, trigger_type: "webhook" },
    { created_at: "2026-11-29T23:00:00Z", trigger_type: "ręcznie" },
    { created_at: "2026-11-29T22:59:59Z", trigger_type: "cron" },
  );
  assert.deepEqual((await loadAdminDashboard(actor, 7)).tasks, { total: 3, partial: false, inventory: 1, summaries: 1, notes: 1 });
  assert.deepEqual((await loadAdminDashboard(actor, 30)).tasks, { total: 5, partial: false, inventory: 2, summaries: 2, notes: 1 });
  for (const { path, query, method } of calls) {
    if (path === "/rest/v1/mission_runs") {
      assert.equal(method, "HEAD");
      assert.equal(query.get("select"), "inventory_result_at");
      assert.equal(query.getAll("inventory_result_at")[1], "lte.2026-12-29T14:00:00.000Z");
    } else if (path === "/rest/v1/briefings") {
      assert.equal(query.get("select"), "created_at,trigger_type");
      assert.equal(query.get("status"), "eq.ok");
      assert.equal(query.get("trigger_type"), "in.(cron,ręcznie,webhook)");
    }
  }
});

test("awaria jednego źródła zadań nie zeruje licznika i nie zmienia głównych statystyk", async t => {
  const { saved, conversations, measure } = activityFixture(t);
  const created_at = "2026-12-29T10:00:00Z";
  conversations.push({ created_at });
  measure(created_at);
  saved.missions.push({ created_at });
  saved.briefings.push({ created_at, trigger_type: "webhook" });
  const before = await loadAdminDashboard(actor);
  assert.equal(before.tasks.total, 2);
  saved.briefings = null;
  assert.deepEqual(await loadAdminDashboard(actor), { ...before,
    tasks: { total: 1, partial: true, inventory: 1, summaries: null, notes: null } });
  saved.missions = null;
  assert.deepEqual(await loadAdminDashboard(actor), { ...before, tasks: null });
  saved.briefings = [];
  assert.deepEqual(await loadAdminDashboard(actor), { ...before,
    tasks: { total: null, partial: true, inventory: null, summaries: 0, notes: 0 } });
  saved.briefings.push({ created_at, trigger_type: "webhook" });
  assert.deepEqual(await loadAdminDashboard(actor), { ...before,
    tasks: { total: 1, partial: true, inventory: null, summaries: 0, notes: 1 } });
});

test("7 i 30 dni obejmują dziś, liczą polską północ i sumują obie części zużycia", async t => {
  const { measure, conversations, reply } = activityFixture(t);
  const times = [
    "2026-11-29T22:59:59Z", "2026-11-29T23:00:00Z", "2026-12-22T22:59:59Z",
    "2026-12-22T23:00:00Z", "2026-12-29T11:00:00Z",
  ];
  for (const created_at of times) {
    conversations.push({ created_at });
    measure(created_at);
  }
  measure("2026-12-29T11:10:00Z", { model: "test/unknown", input_tokens: 7, output_tokens: 0 });
  reply("2026-12-29T11:40:00Z");
  for (const [period, first, count] of [[7, "2026-12-23", 2], [30, "2026-11-30", 4]]) {
    const { totals, days } = await loadAdminDashboard(actor, period);
    assert.equal(days.length, period);
    assert.equal(days[0].date, first);
    assert.equal(days.at(-1).date, "2026-12-29");
    assert.equal(totals.users, period === 7 ? 0 : 2);
    assert.equal(totals.conversations, count);
    assert.equal(totals.inputTokens, 100 * count + 7);
    assert.equal(totals.outputTokens, 10 * count);
    assert.equal(totals.tokens, totals.inputTokens + totals.outputTokens);
    assert.equal(totals.calls, count + 1);
    assert.equal(totals.missing, 1);
    assert.equal(totals.cost, count * 0.000021);
    assert.equal(totals.costPartial, true);
    for (const key of ["users", "conversations", "inputTokens", "outputTokens", "tokens", "calls", "missing"]) {
      assert.equal(days.reduce((n, d) => n + (d[key] ?? 0), 0), totals[key]);
    }
  }
});

test("statystyki osobiste i administracyjne tak samo pokazują luki spoza czatu", async t => {
  const { measure } = activityFixture(t);
  const empty = { endpoint: "misje", input_tokens: 0, output_tokens: 0 };
  measure("2026-12-24T11:00:00Z", empty);
  measure("2026-12-26T11:00:00Z", { ...empty, endpoint: "email-triage" });
  measure("2026-12-26T11:02:00Z", { endpoint: "misje", input_tokens: 137, output_tokens: 0 });
  measure("2026-12-27T23:20:00Z", { input_tokens: 0, output_tokens: 21 });
  measure("2026-12-29T11:00:00Z", empty);

  const personal = await loadActivity({ client: securityDatabase(), session: actor });
  assert.deepEqual(personal.slice(-7).map(d => d.tokens), [0, null, 0, 137, 0, 21, null]);
  assert.deepEqual(personal.slice(-7).map(d => d.possibleTokenGap), [false, true, false, true, false, false, true]);
  for (const period of [7, 30]) {
    const rows = personal.slice(-period);
    const { days, totals } = await loadAdminDashboard(actor, period);
    assert.deepEqual(rows.map(d => d.tokens), days.map(d => d.tokens));
    assert.deepEqual(rows.map(d => d.possibleTokenGap && d.tokens !== null), days.map(d => d.tokensPartial));
    const sum = tokenSummary(rows.reduce((n, d) => n + (d.tokens ?? 0), 0), rows.some(d => d.possibleTokenGap));
    assert.deepEqual(sum, { tokens: totals.tokens, tokensPartial: totals.tokensPartial });
    assert.deepEqual(sum, { tokens: 158, tokensPartial: true });
  }
});

test("odpowiedzi bez pomiaru i puste wpisy nie zmieniają się w zero w dniach, tygodniu i na koncie", async t => {
  const { calls, measure, reply } = activityFixture(t);
  reply("2026-12-23T09:00:00Z", null);
  reply("2026-12-24T13:00:00Z");
  measure("2026-12-26T14:00:00Z", { input_tokens: 0, output_tokens: 0 });
  reply("2026-12-29T12:00:00Z");
  const { days, totals } = await loadAdminDashboard(actor);
  for (const key of ["tokens", "cost", "inputTokens", "outputTokens"]) {
    assert.deepEqual(days.map(d => d[key]), [null, null, 0, null, 0, 0, null]);
    assert.equal(totals[key], null);
    assert.equal(totals[key === "cost" ? "costPartial" : "tokensPartial"], false);
  }
  assert.equal(totals.calls, 1);
  assert.equal(totals.missing, 1);
  const [active, idle] = await loadAdminAccounts(actor);
  assert.deepEqual([active.tokens, active.today, idle.tokens, idle.today], [null, null, 0, 0]);
  assert.deepEqual(await todayTokenGaps(actor), new Set([actor.userId]));
  const messages = calls.filter(c => c.path.endsWith("/messages"));
  assert.ok(messages.length > 0);
  for (const { query } of messages) {
    assert.equal(query.get("select"), "created_at,user_id");
    assert.equal(query.get("role"), "eq.assistant");
  }
});

test("częściowe zużycie nie miesza osób, zapytań spoza czatu ani powtórzonych odpowiedzi", async t => {
  const { measure, reply } = activityFixture(t);
  measure("2026-12-26T11:00:00Z", { user_id: target.id });
  reply("2026-12-26T11:00:02Z");
  measure("2026-12-27T09:00:00Z", { endpoint: "knowledge-search" });
  reply("2026-12-27T09:00:20Z");
  measure("2026-12-28T09:00:00Z", { user_id: target.id });
  reply("2026-12-28T09:00:10Z", target.id);
  measure("2026-12-29T09:00:00Z");
  reply("2026-12-29T09:00:01Z");
  reply("2026-12-29T09:00:04Z");
  const { days, totals } = await loadAdminDashboard(actor);
  assert.deepEqual(days.map(d => d.tokensPartial), [false,false,false,true,true,false,true]);
  assert.equal(totals.tokens, 440);
  assert.equal(totals.cost, 0.000084);
  assert.ok(totals.tokensPartial && totals.costPartial);
  const [first, second] = await loadAdminAccounts(actor);
  assert.ok(first.tokensPartial && first.todayPartial);
  assert.equal(first.today, 110);
  assert.equal(second.tokens, 220);
  assert.equal(second.tokensPartial, false);
  assert.equal(second.today, 0);
});

test("pomiar sprzed północy pasuje do odpowiedzi, ale nie zawyża sumy nowego dnia", async t => {
  const { measure, reply } = activityFixture(t);
  measure("2026-12-22T22:59:30Z");
  reply("2026-12-22T23:00:01Z");
  measure("2026-12-28T22:59:30Z");
  reply("2026-12-28T23:00:05Z");
  const { days, totals } = await loadAdminDashboard(actor);
  assert.deepEqual(days.map(d => d.tokens), [0,0,0,0,0,110,0]);
  assert.equal(totals.tokensPartial, false);
  assert.equal(totals.costPartial, false);
  assert.equal((await todayTokenGaps(actor)).size, 0);
});

test("jeden pomiar nie pokrywa dwóch odpowiedzi po obu stronach polskiej północy", async t => {
  const { measure, reply } = activityFixture(t);
  for (const date of ["2026-11-29", "2026-12-22", "2026-12-28"]) {
    measure(date + "T22:59:30Z");
    reply(date + "T22:59:40Z");
    reply(date + "T23:00:05Z");
  }

  const personal = await loadActivity({ client: securityDatabase(), session: actor });
  const month = await loadAdminDashboard(actor, 30);
  const week = await loadAdminDashboard(actor, 7);
  assert.deepEqual(week.days, month.days.slice(-7));
  for (const index of [-30, -7, -1]) {
    const day = month.days.at(index);
    assert.deepEqual([day.tokens, day.cost, day.calls], [null, null, 0]);
    const userDay = personal.at(index);
    assert.deepEqual([userDay.messages, userDay.tokens, userDay.possibleTokenGap], [1, null, true]);
  }
  assert.equal(week.totals.tokens, 110);
  assert.ok(week.totals.tokensPartial && week.totals.costPartial);
  assert.deepEqual(await todayTokenGaps(actor), new Set([actor.userId]));
  const [account] = await loadAdminAccounts(actor);
  assert.deepEqual([account.tokens, account.tokensPartial, account.today], [110, true, null]);
});

test("odpowiedź sprzed okresu korzysta z własnej wcześniejszej rezerwacji i nie zaniża nowego dnia", async t => {
  const { measure, reply } = activityFixture(t);
  measure("2026-12-28T22:57:45Z");
  measure("2026-12-28T22:59:15Z");
  reply("2026-12-28T22:59:25Z");
  reply("2026-12-28T23:00:01Z");
  assert.deepEqual(await todayTokenGaps(actor), new Set());
  const [account] = await loadAdminAccounts(actor);
  assert.equal(account.today, 0);
  assert.equal(account.tokens, 220);
});

test("dłuższa seria przed północą nie pozwala ponownie wykorzystać wcześniejszego pomiaru", async t => {
  const { measure, reply } = activityFixture(t);
  measure("2026-12-22T22:57:30Z");
  reply("2026-12-22T22:57:55Z");
  measure("2026-12-22T22:59:15Z");
  reply("2026-12-22T22:59:25Z");
  reply("2026-12-22T23:00:01Z");
  const week = await loadAdminDashboard(actor, 7);
  const month = await loadAdminDashboard(actor, 30);
  assert.deepEqual(week.days, month.days.slice(-7));
  assert.equal(week.totals.tokens, null);
  assert.equal(week.totals.calls, 0);
  assert.equal(week.totals.cost, null);
  assert.equal(month.totals.tokens, 220);
  assert.equal(month.totals.tokensPartial, true);
});

test("lokalne zapasy to zadanie bez wywołania modelu, a stare zera w misjach pozostają niepewne", async t => {
  const { measure, saved } = activityFixture(t);
  const created_at = "2026-12-29T10:00:00Z";
  const local = { endpoint: "missions-inventory", model: null, input_tokens: 0, output_tokens: 0 };
  measure(created_at, local);
  saved.missions.push({ created_at });
  const auth = { client: securityDatabase(), session: actor };
  const { totals, tasks } = await loadAdminDashboard(actor);
  assert.equal(tasks.inventory, 1);
  assert.deepEqual([totals.tokens, totals.cost, totals.calls, totals.missing], [0, 0, 0, 0]);
  assert.ok(!totals.tokensPartial && !totals.costPartial);
  assert.deepEqual(await todayTokenGaps(actor), new Set());
  assert.equal((await loadActivity(auth)).at(-1).tokens, 0);
  assert.equal((await loadAdminAccounts(actor))[0].today, 0);

  measure("2026-12-29T10:01:00Z", { ...local, endpoint: "missions" });
  assert.equal((await loadActivity(auth)).at(-1).tokens, null);
  const legacy = (await loadAdminDashboard(actor)).totals;
  assert.deepEqual([legacy.tokens, legacy.cost, legacy.calls, legacy.missing], [null, null, 1, 1]);
  measure("2026-12-29T10:02:00Z");
  const mixed = (await loadAdminDashboard(actor)).totals;
  assert.deepEqual([mixed.tokens, mixed.calls, mixed.missing], [110, 2, 1]);
  assert.ok(mixed.tokensPartial && mixed.costPartial);
});

test("potwierdzenia bez modelu nie zawyżają luk, a dawne zera i prawdziwe pomiary pozostają widoczne", async t => {
  const { measure } = activityFixture(t);
  const auth = { client: securityDatabase(), session: actor };
  const attempt = { endpoint: "no-model:knowledge-upload", model: null, input_tokens: 0, output_tokens: 0 };
  measure("2026-12-29T10:00:00Z", attempt);
  measure("2026-12-29T10:01:00Z", { ...attempt, endpoint: "no-model:email-triage" });
  const { totals } = await loadAdminDashboard(actor);
  assert.deepEqual([totals.tokens, totals.calls, totals.cost, totals.missing], [0, 0, 0, 0]);
  assert.deepEqual(await todayTokenGaps(actor), new Set());
  assert.equal((await loadActivity(auth)).at(-1).tokens, 0);
  measure("2026-12-29T10:02:00Z", { ...attempt, endpoint: "knowledge-upload" });
  assert.equal((await loadActivity(auth)).at(-1).tokens, null);
  measure("2026-12-29T10:03:00Z", { ...attempt, model: "openai/gpt-4o-mini", input_tokens: 15 });
  const mixed = (await loadAdminDashboard(actor)).totals;
  assert.deepEqual([mixed.tokens, mixed.calls, mixed.missing], [15, 2, 1]);
  assert.ok(mixed.tokensPartial && mixed.costPartial);
});

test("brak stawki dotyczy tylko kosztu, a potwierdzony model bezpłatny ma koszt zero", async t => {
  const { measure } = activityFixture(t);
  measure("2026-12-24T14:00:00Z", { model: "nieznany" });
  measure("2026-12-25T14:00:00Z", { model: "google/gemma-4-26b-a4b-it:free" });
  measure("2026-12-26T14:00:00Z");
  measure("2026-12-26T14:00:10Z", { model: null });
  const { days, totals } = await loadAdminDashboard(actor);
  assert.equal(days[1].cost, null);
  assert.equal(days[2].cost, 0);
  assert.equal(days[2].missing, 0);
  assert.equal(totals.calls, 4);
  assert.equal(totals.missing, 2);
  assert.equal(days[2].costPartial, false);
  assert.equal(days[3].costPartial, true);
  assert.equal(totals.tokens, 440);
  assert.equal(totals.tokensPartial, false);
  assert.equal(totals.cost, 0.000021);
  assert.equal(totals.costPartial, true);
});

test("siedem dni bez aktywności daje prawdziwe zera", async t => {
  activityFixture(t);
  const { days, totals } = await loadAdminDashboard(actor);
  for (const row of [...days, totals]) {
    assert.deepEqual([row.tokens, row.cost, row.tokensPartial, row.costPartial], [0,0,false,false]);
  }
});
