import { requestUser } from "../../../lib/server/auth.ts";
import { isSameOrigin } from "../../../lib/server/origin.ts";
import { chatResponse } from "../../../lib/server/agent-chat.ts";
import { analysisResponse } from "../../../lib/server/agent-analyze.ts";
import { googleWriteResponse } from "../../../lib/server/google-sheets.ts";
import { chatIdPattern, conversationNotFound } from "../../../lib/chat.ts";
import type { UserProfile } from "../../../lib/server/user-profile.ts";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  // Kontrola dostępu poprzedza parsowanie body i każdą pracę z modelem.
  const auth = await requestUser(request);
  if (!auth) return Response.json({
    error: "Sesja wygasła lub nie jesteś zalogowany. Zaloguj się ponownie.",
  }, { status: 401, headers: { "Cache-Control": "no-store" } });
  if (!isSameOrigin(request)) return Response.json({ error: "Niedozwolone pochodzenie żądania." }, { status: 403 });

  const { client, session } = auth;
  const profileStore = {
    async load(signal: AbortSignal) {
      const { loadUserProfile } = await import("../../../lib/supabase.ts");
      return loadUserProfile(client, signal);
    },
    async save(profile: UserProfile, signal: AbortSignal) {
      const { saveUserProfile } = await import("../../../lib/supabase.ts");
      return saveUserProfile(client, profile, signal);
    },
  };
  const startedAt = performance.now();
  let body: unknown;
  try { body = await request.json(); }
  catch { return Response.json({ error: "Nieprawidłowe dane JSON." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body) || !("mode" in body)) {
    return Response.json({ error: "Nie wskazano trybu agenta." }, { status: 400 });
  }
  if (body.mode === "chat") {
    if (!("conversationId" in body) || typeof body.conversationId !== "string" || !chatIdPattern.test(body.conversationId)) {
      return new Response("Nieprawidłowy identyfikator rozmowy.", { status: 400 });
    }
    const conversationId = body.conversationId;
    const newConversation = "newConversation" in body && body.newConversation === true;
    let conversation: Awaited<ReturnType<typeof import("../../../lib/supabase.ts").prepareChatConversation>> = null;
    return chatResponse(request, body, auth, startedAt, undefined, async (user, assistant) => {
      if (!conversation) return false;
      const { saveChatTurn } = await import("../../../lib/supabase.ts");
      return saveChatTurn(client, conversation, user, assistant);
    }, profileStore, async () => {
      try {
        const { prepareChatConversation } = await import("../../../lib/supabase.ts");
        conversation = await prepareChatConversation(client, conversationId, newConversation);
        return conversation ? null : new Response(conversationNotFound, {
          status: 404, headers: { "Cache-Control": "no-store" },
        });
      } catch {
        return new Response("Nie udało się otworzyć rozmowy. Spróbuj ponownie.", {
          status: 503, headers: { "Cache-Control": "no-store" },
        });
      }
    });
  }
  if (body.mode === "analyze") return analysisResponse(request, body, profileStore.load);
  if (body.mode === "sheet-write") return googleWriteResponse(request, body, session);
  return Response.json({ error: "Nieznany tryb agenta." }, { status: 400 });
}
