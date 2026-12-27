import { analyzeMessage, AnalysisError } from "./analysis.ts";
import { blockedMessage, containsManipulation, peselMessage } from "./input-validation.ts";
import { containsPesel } from "./pesel.ts";
import type { AuthSession } from "./auth.ts";
import type { UsageTicket } from "./rate-limit.ts";
import { logSecurityEvent } from "./security-store.ts";
import type { UserProfile } from "./user-profile.ts";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function analysisResponse(request: Request, body: unknown, loadProfile?: (signal: AbortSignal) => Promise<UserProfile | null>, session?: AuthSession, ticket?: UsageTicket) {
  let message: string;
  try {
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).length !== 2 || !("message" in body) ||
        typeof body.message !== "string" || !body.message.trim() || body.message.length > 12000) {
      throw new Error("Nieprawidłowa wiadomość");
    }
    message = body.message.trim();
  } catch {
    if (session) await logSecurityEvent(session, "odrzucone wejście", "Nieprawidłowa lub zbyt długa wiadomość do analizy.");
    return json({ error: "Podaj niepustą wiadomość klienta (maksymalnie 12 000 znaków)." }, 400);
  }

  const inputError = containsPesel(message) ? peselMessage : containsManipulation(message) ? blockedMessage : null;
  if (inputError) {
    if (session) await logSecurityEvent(session, "odrzucone wejście", inputError);
    return json({ error: inputError }, 400);
  }

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.OPENROUTER_MODEL?.trim();
  if (!apiKey || !model) {
    return json({ error: "Brak konfiguracji: uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL na serwerze i uruchom go ponownie." }, 503);
  }
  try {
    const profile = await loadProfile?.(request.signal).catch(() => null);
    const style = profile?.preferences.customer_reply_tone;
    const analysis = await analyzeMessage({ message, model, apiKey, signal: request.signal, style, ticket });
    return json(analysis);
  } catch (error) {
    const failure = error instanceof AnalysisError ? error : new AnalysisError("provider");
    if (session && failure.code === "protected") {
      await logSecurityEvent(session, "zatrzymana odpowiedź", "Filtr zablokował odpowiedź w analizie.");
    }
    return json({ error: failure.message, code: failure.code }, failure.status);
  }
}
