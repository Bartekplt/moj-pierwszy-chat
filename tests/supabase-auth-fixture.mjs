import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { requestSession } from "../lib/server/auth.ts";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const keyId = "test-key";
export const authUrl = "https://supabase.test";
export const authKey = "test-publishable-key";
export const cookieName = "sb-supabase-auth-token";
export const defaultUserId = "f84f9393-96d3-4f66-9aa3-dc4f045113ed";

const base64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const fakeJwk = { ...publicKey.export({ format: "jwk" }), kid: keyId, alg: "ES256", use: "sig" };

export function sessionFor({ userId = defaultUserId, sessionId = randomUUID(), anonymous = false, iat = Math.floor(Date.now() / 1000), expiresIn = 3600 } = {}) {
  const jwt = [
    base64({ alg: "ES256", typ: "JWT", kid: keyId }),
    base64({ sub: userId, session_id: sessionId, role: "authenticated", email: "example@example.test", is_anonymous: anonymous, iat, exp: iat + expiresIn }),
  ].join(".");
  return {
    access_token: jwt + "." + sign("sha256", Buffer.from(jwt), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url"),
    refresh_token: "test-refresh-token",
    token_type: "bearer",
    expires_in: expiresIn,
    expires_at: iat + expiresIn,
    user: { id: userId, aud: "authenticated", role: "authenticated", email: "example@example.test", app_metadata: {}, user_metadata: {} },
  };
}

export function cookieForSession(options) {
  const session = sessionFor(options);
  if (options?.iat === 0) session.expires_at = Math.floor(Date.now() / 1000) + 3600;
  return `${cookieName}=base64-${base64(session)}`;
}

export function authUserResponse(options) {
  const jwt = new Headers(options.headers).get("authorization").split(" ")[1];
  const { sub, email, is_anonymous } = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
  return Response.json({ id: sub, email, is_anonymous, email_confirmed_at: "2026-01-01T00:00:00Z" });
}

export async function initializeAuth() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = authUrl;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = authKey;
  const previous = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    if (String(input) === authUrl + "/auth/v1/user") return authUserResponse(options);
    assert.equal(String(input), authUrl + "/auth/v1/.well-known/jwks.json");
    return Response.json({ keys: [fakeJwk] });
  };
  try {
    assert.equal((await requestSession(new Request(authUrl, { headers: { Cookie: cookieForSession() } })))?.userId, defaultUserId);
  } finally {
    globalThis.fetch = previous;
  }
}

export function mockUsageFetch(fetch, usage = () => Response.json(0), audit = () => {}, budget = () => Response.json({ granted: true })) {
  let id = 0;
  return async (url, options) => {
    const address = new URL(url);
    if (address.origin === authUrl && address.pathname === "/auth/v1/user") return authUserResponse(options);
    if (address.origin === authUrl && address.pathname === "/rest/v1/rpc/reserve_provider_budget") {
      const request = JSON.parse(options.body);
      assert.equal(new Headers(options.headers).get("apikey"), "test-only-supabase-secret");
      assert.ok(Number.isInteger(request.p_tokens) && request.p_tokens > 0);
      assert.ok(request.p_usage_id && request.p_user_id);
      return budget(request);
    }
    if (address.origin === authUrl && address.pathname === "/rest/v1/rpc/reserve_metered_api_usage") {
      const headers = new Headers(options.headers);
      assert.equal(headers.get("apikey"), "test-only-supabase-secret");
      const response = await usage(JSON.parse(options.body), options);
      if (!response.ok) return response;
      const body = await response.json();
      if (body === 0) return Response.json({ id: String(++id) });
      if (typeof body === "number") return Response.json({
        kind: "limit godzinowy", retryAfter: body, resetAt: new Date(Date.now() + body * 1000).toISOString(),
      });
      return Response.json(body);
    }
    if (address.origin === authUrl && ["/rest/v1/api_usage", "/rest/v1/security_events"].includes(address.pathname)) {
      const headers = new Headers(options.headers);
      assert.equal(headers.get("apikey"), "test-only-supabase-secret");
      audit(address, options.method, JSON.parse(options.body));
      return new Response(null, { status: 204, headers: { "Content-Range": "*/1" } });
    }
    return fetch(url, options);
  };
}
