import { hasRequestSession, isSameOrigin } from "../../../lib/server/session.ts";
import { chatResponse } from "../../../lib/server/agent-chat.ts";
import { analysisResponse } from "../../../lib/server/agent-analyze.ts";
import { googleWriteResponse } from "../../../lib/server/google-sheets.ts";
import { chatIdPattern } from "../../../lib/chat.ts";
import type { UserProfile } from "../../../lib/server/user-profile.ts";

export const runtime = "nodejs";
export const maxDuration = 120;

const profileStore = {
  async load(signal: AbortSignal) {
    const { loadUserProfile } = await import("../../../lib/supabase.ts");
    return loadUserProfile(signal);
  },
  async save(profile: UserProfile, signal: AbortSignal) {
    const { saveUserProfile } = await import("../../../lib/supabase.ts");
    return saveUserProfile(profile, signal);
  },
};

export async function POST(request: Request) {
  // Kontrola dostępu poprzedza parsowanie body i każdą pracę z modelem.
  if (!hasRequestSession(request)) return Response.json({
    error: "Sesja wygasła lub nie jesteś zalogowany. Wpisz hasło ponownie.",
  }, { status: 401, headers: { "Cache-Control": "no-store" } });
  if (!isSameOrigin(request)) return Response.json({ error: "Niedozwolone pochodzenie żądania." }, { status: 403 });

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
    return chatResponse(request, body, startedAt, undefined, async (user, assistant) => {
      const { saveChatTurn } = await import("../../../lib/supabase.ts");
      return saveChatTurn(conversationId, user, assistant, newConversation);
    }, profileStore);
  }
  if (body.mode === "analyze") return analysisResponse(request, body, profileStore.load);
  if (body.mode === "sheet-write") return googleWriteResponse(request, body);
  return Response.json({ error: "Nieznany tryb agenta." }, { status: 400 });
}
