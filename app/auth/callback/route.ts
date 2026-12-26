import { parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import { googleCallbackPath, googleLoginErrorPath, googleReturnCookie } from "../../../lib/auth/google-flow.ts";
import { safeReturnPath } from "../../../lib/auth/return-path.ts";
import { routeAuth } from "../../../lib/server/auth.ts";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const cookie = parseCookieHeader(request.headers.get("cookie") ?? "").find(({ name }) => name === googleReturnCookie);
  const destination = safeReturnPath(cookie?.value ?? searchParams.get("next"));
  const { client, headers } = routeAuth(request);
  headers.append("Set-Cookie", serializeCookieHeader(googleReturnCookie, "", {
    path: googleCallbackPath, maxAge: 0, sameSite: "lax", httpOnly: true,
  }));

  const code = searchParams.get("code");
  const oauthError = searchParams.get("error");
  const oauthErrorCode = searchParams.get("error_code");
  if (code && client && !oauthError && !oauthErrorCode) {
    try {
      const { data, error } = await client.auth.exchangeCodeForSession(code);
      if (!error && data.session) {
        headers.set("Location", destination);
        return new Response(null, { status: 303, headers });
      }
    } catch {
      // Nie przekazujemy komunikatów technicznych ani danych sesji w URL.
    }
  }

  const cancelled = oauthError === "access_denied" || oauthErrorCode === "access_denied";
  headers.set("Location", googleLoginErrorPath(destination, cancelled ? "cancelled" : "failed"));
  return new Response(null, { status: 303, headers });
}
