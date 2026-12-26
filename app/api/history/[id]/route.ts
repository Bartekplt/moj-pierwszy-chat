import { chatIdPattern, conversationNotFound } from "../../../../lib/chat.ts";
import { requestUser } from "../../../../lib/server/auth.ts";
import { isSameOrigin } from "../../../../lib/server/origin.ts";

export async function DELETE(request: Request, { params }: RouteContext<"/api/history/[id]">) {
  const headers = { "Cache-Control": "no-store" };
  const auth = await requestUser(request);
  if (!auth) return new Response(null, { status: 401, headers });
  if (!isSameOrigin(request)) return new Response(null, { status: 403, headers });
  const { id } = await params;
  if (!chatIdPattern.test(id)) return new Response(null, { status: 400, headers });

  try {
    const { deleteConversation } = await import("../../../../lib/supabase.ts");
    if (!await deleteConversation(auth.client, id)) {
      return new Response(conversationNotFound, { status: 404, headers });
    }
    return new Response(null, { status: 204, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
