import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { z } from "zod";
import { triageBatchLength, triageMailLimit, triagePriorities, type TriageItem } from "../../../lib/email-triage.ts";
import { getChatModelId } from "../../../lib/model.ts";
import { requestUser } from "../../../lib/server/auth.ts";
import { triageEmail } from "../../../lib/server/email-triage.ts";
import { blockedMessage, containsDocumentInstructions, peselMessage } from "../../../lib/server/input-validation.ts";
import { containsPesel } from "../../../lib/server/pesel.ts";
import { withoutModel, reserveUsage, usageFailureResponse, usageMeter, UsageDenied } from "../../../lib/server/rate-limit.ts";
import { isSameOrigin } from "../../../lib/server/origin.ts";
import { createKnowledgeSearch } from "../../../lib/server/search-knowledge-tool.ts";
import { logSecurityEvent } from "../../../lib/server/security-store.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

const input = z.strictObject({ text: z.string().max(triageBatchLength) });
const mailLength = 12_000;

function json(body: { items: TriageItem[] } | { error: string }, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = await requestUser(request);
  if (!auth) return json({ error: "Zaloguj się ponownie, żeby posortować maile." }, 401);
  if (!isSameOrigin(request)) return json({ error: "Niedozwolone pochodzenie żądania." }, 403);
  const ticket = await reserveUsage(auth.session, "email-triage", getChatModelId());
  if ("status" in ticket) return usageFailureResponse(ticket);

  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return withoutModel(ticket, json({ error: "Nie udało się odczytać tekstu lub wklejony tekst jest za długi." }, 400));

  const messages = parsed.data.text.split(/^---\r?$/m).map((message) => message.trim()).filter(Boolean);
  if (!messages.length) return withoutModel(ticket, json({ error: "Wklej przynajmniej jeden mail." }, 400));
  if (messages.length > triageMailLimit) return withoutModel(ticket, json({ error: `Wklej najwyżej ${triageMailLimit} maili naraz.` }, 400));

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const modelId = getChatModelId();
  if (!apiKey || !modelId) return withoutModel(ticket, json({ error: "Sortowanie maili jest chwilowo niedostępne." }, 503));

  const model = createOpenRouter({ apiKey }).chat(modelId, {
    structuredOutputs: { strict: true },
    provider: { require_parameters: true, allow_fallbacks: false },
  });

  const meter = usageMeter(auth.session, { endpoint: "email-triage", ticket });
  // Pierwszy zapis z formularza obejmuje pierwsze wywołanie, także gdy jest nim wyszukiwanie.
  let used = false;
  const triageMeter: typeof meter = (_endpoint, model) => {
    used = true;
    return meter("email-triage", model);
  };
  const search = createKnowledgeSearch(auth.client, triageMeter);
  const items = await Promise.all(messages.map(async (message, index): Promise<TriageItem> => {
    const number = index + 1;
    if (message.length > mailLength) return { number, error: "Mail jest za długi. Skróć go do 12 000 znaków i spróbuj ponownie." };
    const invalid = containsPesel(message) ? peselMessage : containsDocumentInstructions(message) ? blockedMessage : null;
    if (invalid) {
      await logSecurityEvent(auth.session, "odrzucone wejście", "Filtr zatrzymał wiadomość podczas sortowania maili.");
      return { number, error: invalid };
    }
    try {
      return { number, email: await triageEmail(message, model, search, request.signal, triageMeter, modelId) };
    } catch (error) {
      if (error instanceof UsageDenied) return { number, error: error.message };
      return { number, error: "Nie udało się uzyskać poprawnego wyniku dla tego maila. Spróbuj posortować go ponownie." };
    }
  }));

  if (!used) await ticket.markUnused();

  function rank(item: TriageItem) {
    return "email" in item ? triagePriorities.indexOf(item.email.priority) : triagePriorities.length;
  }

  return json({ items: items.sort((left, right) => rank(left) - rank(right) || left.number - right.number) });
}
