import { chatIdPattern } from "../../../../lib/chat.ts";
import { hasRequestSession, isSameOrigin } from "../../../../lib/server/session.ts";

export async function DELETE(request: Request, { params }: RouteContext<"/api/history/[id]">) {
  const headers = { "Cache-Control": "no-store" };
  if (!hasRequestSession(request)) return new Response(null, { status: 401, headers });
  if (!isSameOrigin(request)) return new Response(null, { status: 403, headers });
  const { id } = await params;
  if (!chatIdPattern.test(id)) return new Response(null, { status: 400, headers });

  try {
    const { deleteConversation } = await import("../../../../lib/supabase.ts");
    await deleteConversation(id);
    return new Response(null, { status: 204, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
