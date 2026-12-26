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

export async function initializeAuth() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = authUrl;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = authKey;
  const previous = globalThis.fetch;
  globalThis.fetch = async (input) => {
    assert.equal(String(input), authUrl + "/auth/v1/.well-known/jwks.json");
    return Response.json({ keys: [fakeJwk] });
  };
  try {
    assert.equal((await requestSession(new Request(authUrl, { headers: { Cookie: cookieForSession() } })))?.userId, defaultUserId);
  } finally {
    globalThis.fetch = previous;
  }
}
