import assert from "node:assert/strict";
import test from "node:test";
import { POST as logout } from "../app/api/logout/route.ts";
import { POST as chat } from "../app/api/agent/route.ts";
import { POST as triage } from "../app/api/email-triage/route.ts";
import { POST as mission } from "../app/api/misje/route.ts";
import { POST as research } from "../app/api/missions/research/route.ts";
import { POST as dashboard } from "../app/api/dashboard/route.ts";
import { DELETE as removeMission } from "../app/api/misje/[id]/route.ts";
import { DELETE as history } from "../app/api/history/[id]/route.ts";
import * as profile from "../app/api/profile/route.ts";
import * as upload from "../app/api/upload/route.ts";
import { POST as startGoogle } from "../app/auth/google/route.ts";
import { GET as googleCallback } from "../app/auth/callback/route.ts";
import { loadGoogleProfile } from "../lib/server/google-profile.ts";
import { GET as confirm } from "../app/login/confirm/route.ts";
import { requestSession } from "../lib/server/auth.ts";
import { authUserResponse, cookieForSession, defaultUserId, initializeAuth, sessionFor, mockUsageFetch } from "./supabase-auth-fixture.mjs";

await initializeAuth();

const makeRequest = (path, body = {}, headers = {}) => new Request(`http://localhost${path}`, {
  method: "POST", body: JSON.stringify(body),
  headers: { "Content-Type": "application/json", Origin: "http://localhost", ...headers },
});

test("wszystkie chronione metody zwracają 401 przed odczytem danych żądania", async () => {
  const request = makeRequest("/api/agent");
  for (const handle of [chat, dashboard, research, mission, triage, history, removeMission, profile.GET, profile.POST, profile.PATCH, profile.DELETE, upload.POST, upload.DELETE, logout]) {
    assert.equal((await handle(request, { params: Promise.resolve({ id: "unused" }) })).status, 401);
  }
  assert.equal(request.bodyUsed, false);
});

test("serwer używa zweryfikowanej tożsamości i odrzuca błędne tokeny", async (t) => {
  t.mock.method(globalThis, "fetch", mockUsageFetch(() => assert.fail("Niespodziewane wywołanie")));
  process.env.SUPABASE_SECRET_KEY = "test-only-supabase-secret";
  const valid = cookieForSession();
  const request = makeRequest("/api/agent", {}, { Cookie: valid });
  const session = await requestSession(request);
  assert.equal(session?.userId, defaultUserId);
  assert.equal(session?.email, "example@example.test");
  assert.equal((await chat(request)).status, 400);

  const prefix = valid.indexOf("base64-") + 7;
  const forged = JSON.parse(Buffer.from(valid.slice(prefix), "base64url").toString("utf8"));
  forged.access_token = forged.access_token.replace(/(?<=\.)[\w-]+$/, "bad-signature");
  for (const Cookie of [valid.slice(0, prefix) + Buffer.from(JSON.stringify(forged)).toString("base64url"),
    cookieForSession({ iat: 0 }), cookieForSession({ anonymous: true })]) {
    assert.equal((await chat(makeRequest("/api/agent", {}, { Cookie }))).status, 401);
  }
});

test("wylogowanie wymaga sesji i zgodnego pochodzenia oraz usuwa ciasteczko", async (t) => {
  const Cookie = cookieForSession();
  const foreign = { Origin: "https://obca-strona.example", Cookie };
  const calls = t.mock.method(globalThis, "fetch", async (input, options) => {
    assert.equal(new URL(input).pathname, "/auth/v1/user");
    return authUserResponse(options);
  });
  assert.equal((await logout(makeRequest("/api/logout", {}, foreign))).status, 403);
  assert.equal((await chat(makeRequest("/api/agent", {}, foreign))).status, 403);

  calls.mock.mockImplementation(async (input, options) => {
    const url = new URL(input);
    if (url.pathname === "/auth/v1/user") return authUserResponse(options);
    assert.equal(url.pathname, "/auth/v1/logout");
    assert.equal(url.searchParams.get("scope"), "local");
    return new Response(null, { status: 204 });
  });
  const response = await logout(makeRequest("/api/logout", {}, { Cookie }));
  assert.equal(response.status, 204);
  assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("potwierdzenie rejestracji bez kodu wraca do logowania", async () => {
  const response = await confirm(new Request("http://localhost/login/confirm"));
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/login?confirmation=failed");
});

test("powrót po logowaniu zachowuje wewnętrzny adres i odrzuca zewnętrzne adresy", async () => {
  const { loginPath, safeReturnPath } = await import("../lib/auth/return-path.ts");
  assert.equal(loginPath("/email-triage"), "/login?next=%2Femail-triage");
  assert.equal(loginPath("/misje"), "/login?next=%2Fmisje");
  assert.equal(loginPath("/missions"), "/login?next=%2Fmissions");
  assert.equal(safeReturnPath("/?conversation=abc"), "/?conversation=abc");
  assert.equal(loginPath("/upload?view=all"), "/login?next=%2Fupload%3Fview%3Dall");
  for (const address of ["https://other.example/upload", "//other.example", "/\\other.example",
    "/%2fother.example", "/\n/other.example", "/login", "/api/agent", ["/upload", "/history"]]) {
    assert.equal(safeReturnPath(address), "/");
  }

  const response = await confirm(new Request("http://localhost/login/confirm?next=%2Fupload"));
  assert.equal(response.headers.get("location"), "/login?next=%2Fupload&confirmation=failed");
});


test("Google OAuth używa PKCE i adresu bieżącej aplikacji", async (t) => {
  const origin = "https://sklep.example";
  const request = new Request("https://internal.example/auth/google", {
    method: "POST",
    headers: { Host: "sklep.example", Origin: origin },
    body: new URLSearchParams({ next: "/upload?tab=files" }),
  });
  const start = await startGoogle(request);
  assert.equal(start.status, 303);
  const provider = new URL(start.headers.get("location"));
  assert.equal(provider.pathname, "/auth/v1/authorize");
  assert.equal(provider.searchParams.get("provider"), "google");
  assert.equal(provider.searchParams.get("redirect_to"), origin + "/auth/callback");
  assert.equal(provider.searchParams.get("code_challenge_method"), "s256");
  assert.ok(provider.searchParams.get("code_challenge"));
  const cookies = start.headers.getSetCookie().map((item) => item.split(";")[0]).join("; ");
  assert.match(cookies, /code-verifier/);
  assert.match(cookies, /laba-google-return=/);

  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    assert.equal(url.pathname, "/auth/v1/token");
    assert.equal(url.searchParams.get("grant_type"), "pkce");
    const payload = JSON.parse(options.body);
    assert.equal(payload.auth_code, "code-from-provider");
    assert.ok(payload.code_verifier);
    return Response.json(sessionFor());
  });
  const callback = await googleCallback(new Request(origin + "/auth/callback?code=code-from-provider", {
    headers: { Cookie: cookies },
  }));
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get("location"), "/upload?tab=files");
  assert.match(callback.headers.getSetCookie().join(" "), /sb-supabase-auth-token=/);
  assert.match(callback.headers.getSetCookie().join(" "), /laba-google-return=; Max-Age=0/);
});

test("Google OAuth zwraca do logowania po anulowaniu lub błędzie", async () => {
  const cancelled = await googleCallback(new Request("https://sklep.example/auth/callback?error=access_denied&next=//inna.example"));
  assert.equal(cancelled.status, 303);
  assert.equal(cancelled.headers.get("location"), "/login?google=cancelled");
  const failed = await googleCallback(new Request("https://sklep.example/auth/callback?error=server_error&next=/history"));
  assert.equal(failed.headers.get("location"), "/login?next=%2Fhistory&google=failed");
  const foreign = await startGoogle(new Request("https://sklep.example/auth/google", {
    method: "POST", headers: { Origin: "https://inna.example" }, body: new URLSearchParams(),
  }));
  assert.equal(foreign.headers.get("location"), "/login?google=failed");
  assert.equal(foreign.headers.getSetCookie().length, 0);
});

test("nagłówek korzysta z danych powiązanej tożsamości Google", async () => {
  const session = { userId: defaultUserId, sessionId: "test", hasGoogleIdentity: true };
  const identity = { provider: "google", identity_data: {
    name: "Jan Kowalski", given_name: "Jan", picture: "https://lh3.googleusercontent.com/test",
  } };
  const user = { id: defaultUserId, identities: [identity], user_metadata: { name: "Nieprawidłowe imię" } };
  const client = { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  assert.deepEqual(await loadGoogleProfile({ client, session }), {
    name: "Jan", avatar: "https://lh3.googleusercontent.com/test",
  });
  assert.equal(await loadGoogleProfile({ client, session: { ...session, hasGoogleIdentity: false } }), null);
  identity.identity_data.picture = "https://inna.example/avatar.png";
  assert.equal((await loadGoogleProfile({ client, session })).avatar, undefined);
});
