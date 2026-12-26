import { routeAuth, verifiedSession } from "../../../lib/server/auth.ts";
import { isSameOrigin } from "../../../lib/server/origin.ts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const { client, headers } = routeAuth(request);
  if (!client || !await verifiedSession(client)) return new Response(null, { status: 401, headers });
  if (!isSameOrigin(request)) return new Response("Niedozwolone pochodzenie żądania.", { status: 403, headers });

  try {
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) return new Response("Nie udało się wylogować. Spróbuj ponownie.", { status: 503, headers });
    return new Response(null, { status: 204, headers });
  } catch {
    return new Response("Nie udało się wylogować. Spróbuj ponownie.", { status: 503, headers });
  }
}
