import { requestUser } from "../../../../lib/server/auth.ts";
import { isSameOrigin } from "../../../../lib/server/origin.ts";

export async function DELETE(request: Request, { params }: RouteContext<"/api/misje/[id]">) {
  const headers = { "Cache-Control": "no-store" };
  const auth = await requestUser(request);
  if (!auth) return new Response(null, { status: 401, headers });
  if (!isSameOrigin(request)) return new Response(null, { status: 403, headers });

  const { id } = await params;
  if (!/^[1-9]\d{0,18}$/u.test(id) || (id.length === 19 && id > "9223372036854775807")) {
    return new Response(null, { status: 400, headers });
  }

  try {
    const { deleteInventoryRun } = await import("../../../../lib/supabase.ts");
    const deleted = await deleteInventoryRun(auth.client, auth.session.userId, id);
    return new Response(null, { status: deleted ? 204 : 404, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
