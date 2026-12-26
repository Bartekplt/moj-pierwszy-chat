import { loginPath, safeReturnPath } from "../../../lib/auth/return-path.ts";
import { routeAuth } from "../../../lib/server/auth.ts";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const destination = safeReturnPath(searchParams.get("next"));
  const { client, headers } = routeAuth(request);
  if (code && client) {
    try {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (!error) {
        headers.set("Location", destination);
        return new Response(null, { status: 303, headers });
      }
    } catch {
      // Ten sam komunikat dla nieważnego kodu i nieudanej wymiany.
    }
  }
  headers.set("Location", loginPath(destination, true));
  return new Response(null, { status: 303, headers });
}
