import { serializeCookieHeader } from "@supabase/ssr";
import { googleCallbackPath, googleLoginErrorPath, googleReturnCookie } from "../../../lib/auth/google-flow.ts";
import { safeReturnPath } from "../../../lib/auth/return-path.ts";
import { routeAuth } from "../../../lib/server/auth.ts";
import { isSameOrigin } from "../../../lib/server/origin.ts";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || !isSameOrigin(request)) {
    return new Response(null, { status: 303, headers: {
      Location: googleLoginErrorPath("/", "failed"), "Cache-Control": "private, no-store",
    } });
  }

  const form = await request.formData().catch(() => null);
  const destination = safeReturnPath(form?.get("next"));
  const { client, headers } = routeAuth(request);
  if (client && form) {
    try {
      const callback = new URL(googleCallbackPath, origin);
      const { data, error } = await client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callback.href, skipBrowserRedirect: true },
      });
      if (!error && data.url) {
        headers.append("Set-Cookie", serializeCookieHeader(googleReturnCookie, destination, {
          path: googleCallbackPath, maxAge: 600, sameSite: "lax", httpOnly: true,
          secure: callback.protocol === "https:",
        }));
        headers.set("Location", data.url);
        return new Response(null, { status: 303, headers });
      }
    } catch {
      // Szczegóły logowania pozostają po stronie dostawcy.
    }
  }
  headers.set("Location", googleLoginErrorPath(destination, "failed"));
  return new Response(null, { status: 303, headers });
}
