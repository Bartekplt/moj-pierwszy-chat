import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { initializeTheme } from "../app/theme.ts";
import { isProtectedPage } from "../lib/auth/return-path.ts";
import nextConfig from "../next.config.ts";
import { authUrl, cookieForSession, cookieName, initializeAuth, sessionFor } from "./supabase-auth-fixture.mjs";

process.env.NODE_ENV = "production";
await initializeAuth();
// W samym Node nie ma inicjalizacji środowiska Next ani jego rozwiązywania importów.
globalThis.AsyncLocalStorage ??= AsyncLocalStorage;
const { NextRequest } = await import("next/server.js");
const { unstable_doesMiddlewareMatch, unstable_getResponseFromNextConfig } = await import("next/experimental/testing/server.js");
const hook = registerHooks({
  resolve(id, context, next) { return next(id === "next/server" ? "next/server.js" : id, context); },
});
const { proxy, config } = await import("../proxy.ts");
hook.deregister();

const app = "https://app.test";
const protectedPages = readdirSync(new URL("../app/", import.meta.url), { recursive: true })
  .filter(name => name.endsWith("/page.tsx"))
  .map(name => "/" + name.slice(0, -"/page.tsx".length))
  .filter(isProtectedPage);

test("wspólne nagłówki działają na stronach, rolce i w API", async () => {
  for (const url of ["/", "/login", "/rolka", "/admin/security", "/api/agent"]) {
    const { headers } = await unstable_getResponseFromNextConfig({ nextConfig, url: app + url });
    assert.equal(headers.get("X-Frame-Options"), "DENY");
    assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(headers.get("Referrer-Policy"), "same-origin");
    const policy = headers.get("Content-Security-Policy");
    for (const key of ["frame-ancestors", "object-src", "base-uri", "script-src-attr"]) {
      assert.ok(policy.split("; ").includes(key + " 'none'"));
    }
    assert.ok(policy.includes("connect-src 'self' " + authUrl));
    assert.ok(policy.includes("form-action 'self' " + authUrl + " https://accounts.google.com"));
    assert.doesNotMatch(policy, /nonce-|unsafe-|report-uri|report-to/);
  }
  assert.equal(unstable_doesMiddlewareMatch({ config, nextConfig, url: "/rolka" }), false);
});

test("wszystkie chronione strony uruchamiają proxy i kierują gościa do logowania", async () => {
  for (const path of ["/admin", ...protectedPages]) {
    assert.ok(unstable_doesMiddlewareMatch({ config, nextConfig, url: path }), path);
    const response = await proxy(new NextRequest(app + path));
    assert.equal(response.status, 307, path);
    const target = new URL(response.headers.get("location"));
    assert.equal(target.origin + target.pathname, app + "/login");
    if (path !== "/admin") assert.equal(target.searchParams.get("next"), path);
    assert.match(response.headers.get("Cache-Control"), /no-store/);
  }
});

test("każda dynamiczna odpowiedź ma własny nonce i zgodę na stały skrypt motywu", async () => {
  const values = new Set();
  const hash = createHash("sha256").update(initializeTheme).digest("base64");
  for (const path of ["/", "/", "/login", ...protectedPages]) {
    const headers = { Cookie: cookieForSession(), "Content-Security-Policy": "default-src 'none'" };
    const response = await proxy(new NextRequest(app + path, { headers }));
    assert.equal(response.status, 200, path);
    const policy = response.headers.get("Content-Security-Policy");
    assert.equal(response.headers.get("x-middleware-request-content-security-policy"), policy);
    assert.ok(policy.includes("'sha256-" + hash + "'"));
    assert.ok(policy.includes("frame-ancestors 'none'"));
    assert.doesNotMatch(policy, /unsafe-/);
    const nonce = policy.match(/^script-src 'self' 'nonce-([^']+)'/)?.[1];
    assert.ok(nonce && !values.has(nonce));
    values.add(nonce);
  }
});

test("po odświeżeniu sesji na obu stronach briefingu nowe ciasteczko działa również w czacie", async t => {
  let refreshes = 0;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    assert.equal(String(input), authUrl + "/auth/v1/token?grant_type=refresh_token");
    assert.equal(options.method, "POST");
    refreshes++;
    return Response.json(sessionFor());
  });
  for (const path of ["/briefing", "/briefings"]) {
    assert.ok(unstable_doesMiddlewareMatch({ config, nextConfig, url: path }));
    const headers = { Cookie: cookieForSession({ expiresIn: -30 }) };
    const response = await proxy(new NextRequest(app + path, { headers }));
    assert.equal(response.status, 200);
    const cookie = response.cookies.get(cookieName);
    assert.ok(cookie?.value);
    const Cookie = cookie.name + "=" + cookie.value;
    assert.notEqual(Cookie, headers.Cookie);
    assert.equal(response.headers.get("x-middleware-request-cookie"), Cookie);
    assert.equal(response.headers.get("x-middleware-request-content-security-policy"), response.headers.get("Content-Security-Policy"));
    const chat = await proxy(new NextRequest(app + "/", { headers: { Cookie } }));
    assert.equal(chat.cookies.getAll().length, 0);
  }
  assert.equal(refreshes, 2);
});
