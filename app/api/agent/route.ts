import { logSecurityEvent } from "../../../lib/server/security-store.ts";
import { withoutModel, reserveUsage, usageFailureResponse, usageMeter, type UsageTicket } from "../../../lib/server/rate-limit.ts";
import { getChatModelId } from "../../../lib/model.ts";
import { requestUser } from "../../../lib/server/auth.ts";
import { readBoundedJson } from "../../../lib/server/bounded-json.ts";
import { isSameOrigin } from "../../../lib/server/origin.ts";
import { auditRateLimitedChat, chatResponse } from "../../../lib/server/agent-chat.ts";
import { analysisResponse } from "../../../lib/server/agent-analyze.ts";
import { googleWriteResponse } from "../../../lib/server/google-sheets.ts";
import { chatIdPattern, conversationNotFound } from "../../../lib/chat.ts";
import { confirmMemory } from "../../../lib/server/memory-confirmation.ts";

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
  };
  const startedAt = performance.now();
  let malformedJson = false;
  let tooLarge = false;
  const body = await readBoundedJson(request, 6 * 1024 * 1024).catch(error => {
    malformedJson = true;
    tooLarge = error instanceof RangeError;
  });
  const mode = body && typeof body === "object" && "mode" in body ? body.mode : undefined;
  let ticket: UsageTicket | undefined;
  if (mode !== "sheet-write") {
    const endpoint = mode === "chat" ? "chat" : mode === "analyze" ? "analysis" : mode === "confirm-memory" ? "memory" : "agent";
    const reservation = await reserveUsage(session, endpoint, getChatModelId());
    if ("status" in reservation) {
      if (reservation.status === 429 && mode === "chat") await auditRateLimitedChat(body, session);
      return usageFailureResponse(reservation);
    }
    ticket = reservation;
  }
  if (malformedJson) {
    if (tooLarge) {
      await logSecurityEvent(session, "odrzucone wejście", "Przekroczony rozmiar żądania agenta.");
      return withoutModel(ticket, Response.json({ error: "Wiadomość z historią jest za duża. Rozpocznij nową rozmowę lub zmniejsz załącznik." }, { status: 413 }));
    }
    await logSecurityEvent(session, "odrzucone wejście", "Nieprawidłowe dane JSON w żądaniu agenta.");
    return withoutModel(ticket, Response.json({ error: "Nie udało się odczytać wiadomości. Wyślij ją ponownie." }, { status: 400 }));
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || !("mode" in body)) {
    await logSecurityEvent(session, "odrzucone wejście", "Brak trybu agenta.");
    return withoutModel(ticket, Response.json({ error: "Wybierz tryb pracy i spróbuj ponownie." }, { status: 400 }));
  }
  if (body.mode === "confirm-memory") {
    await ticket?.markUnused();
    return confirmMemory(auth, body, request.signal);
  }
  if (body.mode === "chat") {
    if (!("conversationId" in body) || typeof body.conversationId !== "string" || !chatIdPattern.test(body.conversationId)) {
      await logSecurityEvent(session, "odrzucone wejście", "Nieprawidłowy identyfikator rozmowy.");
      return withoutModel(ticket, new Response("Nie udało się otworzyć tej rozmowy. Wybierz ją ponownie z historii.", { status: 400 }));
    }
    const conversationId = body.conversationId;
    const newConversation = "newConversation" in body && body.newConversation === true;
    let conversation: Awaited<ReturnType<typeof import("../../../lib/supabase.ts").prepareChatConversation>> = null;
    return chatResponse(request, body, auth, startedAt, undefined, async (user, assistant, options) => {
      if (!conversation) return false;
      const { saveChatTurn } = await import("../../../lib/supabase.ts");
      return saveChatTurn(client, conversation, user, assistant, usageMeter(session), options);
    }, {
      ...profileStore,
      async previousAnswer(signal) {
        if (!conversation) return;
        const { data, error } = await client.from("messages").select("role, content")
          .eq("conversation_id", conversation.id).order("position", { ascending: false })
          .limit(1).abortSignal(signal).maybeSingle();
        return !error && data?.role === "assistant" ? data.content : undefined;
      },
    }, async () => {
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
    }, usageMeter(session), ticket);
  }
  if (body.mode === "analyze") return analysisResponse(request, body, profileStore.load, session, ticket);
  if (body.mode === "sheet-write") return googleWriteResponse(request, body, session);
  await logSecurityEvent(session, "odrzucone wejście", "Nieznany tryb agenta.");
  return withoutModel(ticket, Response.json({ error: "Ten tryb pracy jest niedostępny. Odśwież stronę i spróbuj ponownie." }, { status: 400 }));
}
