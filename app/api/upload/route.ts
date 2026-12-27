import { logSecurityEvent } from "../../../lib/server/security-store.ts";
import { canManageKnowledge } from "../../../lib/server/admin.ts";
import { blockedDocument, containsDocumentInstructions } from "../../../lib/server/input-validation.ts";
import { getEmbeddingModelId } from "../../../lib/model.ts";
import { z } from "zod";
import {
  isKnowledgeDocumentId, knowledgeChunkingModes, knowledgeInputError, knowledgeUploadStreamType, splitKnowledgeContent,
  type KnowledgeUploadEvent, type KnowledgeUploadStage,
} from "../../../lib/knowledge-base.ts";
import { requestUser } from "../../../lib/server/auth.ts";
import { reserveUsage, usageFailureResponse, usageMeter, UsageDenied } from "../../../lib/server/rate-limit.ts";
import { isSameOrigin } from "../../../lib/server/origin.ts";

export const maxDuration = 120;

const inputSchema = z.object({
  title: z.string(),
  content: z.string(),
  chunkingMode: z.enum(knowledgeChunkingModes).default("paragraphs"),
  replaceIds: z.array(z.string().refine(isKnowledgeDocumentId)).optional(),
});
const headers = { "Cache-Control": "no-store" };
const setupError = "Podmiana wymaga aktualizacji bazy wiedzy w Supabase. Skontaktuj się z administratorem.";

const stageErrors: Record<KnowledgeUploadStage, string> = {
  split: "Sprawdź, czy treść zawiera tekst, i spróbuj ponownie.",
  embed: "Nie udało się utworzyć embeddingów dla wszystkich fragmentów. Dokument nie został dodany. Spróbuj ponownie za chwilę.",
  save: "Nie udało się potwierdzić zapisu. Sprawdź listę dokumentów przed ponowieniem importu.",
};

function json(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function POST(request: Request) {
  const auth = await requestUser(request);
  if (!auth) {
    await logSecurityEvent(null, "brak dostępu", "Próba dodania dokumentu bez sesji.");
    return json({ error: "Sesja wygasła. Wróć do czatu i zaloguj się ponownie." }, 401);
  }
  if (!isSameOrigin(request)) return json({ error: "Niedozwolone pochodzenie żądania." }, 403);
  if (!canManageKnowledge(auth.session)) {
    await logSecurityEvent(auth.session, "brak dostępu", "Brak uprawnień do zarządzania bazą wiedzy.");
    return json({ error: "Brak dostępu" }, 403);
  }
  const ticket = await reserveUsage(auth.session, "knowledge-upload", getEmbeddingModelId());
  if ("status" in ticket) return usageFailureResponse(ticket);

  const parsed = inputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    await logSecurityEvent(auth.session, "odrzucony dokument", "Nieprawidłowy formularz dokumentu.");
    return json({ error: "Podaj tytuł i treść dokumentu." }, 400);
  }

  const { title, content, chunkingMode, replaceIds = [] } = parsed.data;
  const error = knowledgeInputError(title, content);
  if (error) {
    await logSecurityEvent(auth.session, "odrzucony dokument", "Brak wymaganej treści lub przekroczony limit długości dokumentu.");
    return json({ error }, 422);
  }
  if (containsDocumentInstructions(title) || containsDocumentInstructions(content)) {
    await logSecurityEvent(auth.session, "odrzucony dokument", "Wykryto polecenia skierowane do asystenta.");
    return json({ error: blockedDocument }, 422);
  }

  const { client } = auth;
  const trimmedTitle = title.trim();
  const canceled = new AbortController();
  const signal = AbortSignal.any([request.signal, canceled.signal, AbortSignal.timeout(90_000)]);

  let db: typeof import("../../../lib/supabase.ts");
  let hasStaging: boolean;
  try {
    db = await import("../../../lib/supabase.ts");
    const currentIds = await db.findKnowledgeDocumentIds(client, trimmedTitle, signal);
    hasStaging = await db.hasKnowledgeUploadStorage(client, signal);
    if (!hasStaging && (currentIds.length > 0 || replaceIds.length > 0)) return json({ error: setupError }, 503);
    const confirmedIds = new Set(replaceIds);
    if (currentIds.length !== confirmedIds.size || currentIds.some((id) => !confirmedIds.has(id))) {
      return json({ type: "confirm", replaceIds: currentIds }, 409);
    }
  } catch {
    return json({ error: "Nie udało się sprawdzić poprzedniej wersji dokumentu. Sprawdź połączenie i spróbuj ponownie." }, 503);
  }

  const meter = usageMeter(auth.session, { endpoint: "knowledge-upload", ticket });

  async function importDocument(progress: (stage: KnowledgeUploadStage) => void): Promise<KnowledgeUploadEvent> {
    let stage: KnowledgeUploadStage = "split";
    let failureMessage: string | undefined;
    try {
      progress(stage);
      const chunks = splitKnowledgeContent(content, chunkingMode);

      stage = "embed";
      progress(stage);
      const { createKnowledgeEmbedder } = await import("../../../lib/server/knowledge-embeddings.ts");
      const embed = createKnowledgeEmbedder(signal, meter, "knowledge-upload");
      const embeddings = await embed(chunks);
      failureMessage = "Nie udało się uzupełnić embeddingów wcześniejszych fragmentów. Dokument nie został dodany. Spróbuj ponownie.";
      await db.fillMissingKnowledgeEmbeddings(client, embed, signal);

      stage = "save";
      failureMessage = undefined;
      progress(stage);
      const rows = chunks.map((content, index) => ({ content, embedding: embeddings[index] }));
      const result = hasStaging
        ? await db.saveKnowledgeDocument(client, trimmedTitle, rows, replaceIds, signal)
        : await db.saveNewKnowledgeDocument(client, trimmedTitle, rows, signal);
      if (result === "conflict") {
        return { type: "error", stage, message: "W międzyczasie zmieniła się wersja dokumentu. Odśwież listę i ponów import, aby potwierdzić aktualną wersję." };
      }
      return { type: "saved", title: trimmedTitle, chunkCount: chunks.length };
    } catch (error) {
      if (error instanceof UsageDenied) return { type: "error", stage, message: error.message };
      const message = error instanceof Error && error.name === "KnowledgeUploadSetupError"
        ? "Zapis wymaga aktualizacji bazy wiedzy w Supabase. Skontaktuj się z administratorem."
        : failureMessage ?? stageErrors[stage];
      return { type: "error", stage, message };
    }
  }

  if (request.headers.get("accept") !== knowledgeUploadStreamType) {
    const result = await importDocument(() => {});
    if (result.type === "saved") return json({ title: result.title, chunkCount: result.chunkCount }, 201);
    if (result.type === "error") return json({ stage: result.stage, error: result.message }, 503);
    return json({ error: stageErrors.save }, 503);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      function send(event: KnowledgeUploadEvent) {
        if (!canceled.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      }

      try {
        send(await importDocument((stage) => send({ type: "progress", stage })));
      } finally {
        if (!canceled.signal.aborted) controller.close();
      }
    },
    cancel() { canceled.abort(); },
  });
  return new Response(stream, { headers: { ...headers, "Content-Type": knowledgeUploadStreamType + "; charset=utf-8" } });
}

export async function DELETE(request: Request) {
  const auth = await requestUser(request);
  if (!auth) {
    await logSecurityEvent(null, "brak dostępu", "Próba usunięcia dokumentu bez sesji.");
    return json({ error: "Sesja wygasła. Wróć do czatu i zaloguj się ponownie." }, 401);
  }
  if (!isSameOrigin(request)) return json({ error: "Niedozwolone pochodzenie żądania." }, 403);

  if (!canManageKnowledge(auth.session)) {
    await logSecurityEvent(auth.session, "brak dostępu", "Brak uprawnień do zarządzania bazą wiedzy.");
    return json({ error: "Brak dostępu" }, 403);
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id || !isKnowledgeDocumentId(id)) return json({ error: "Nieprawidłowy identyfikator dokumentu." }, 400);

  try {
    const { deleteKnowledgeDocument } = await import("../../../lib/supabase.ts");
    if (await deleteKnowledgeDocument(auth.client, id)) return new Response(null, { status: 204, headers });
    return json({ error: "Tej wersji dokumentu nie ma już w bazie. Odśwież listę." }, 404);
  } catch (error) {
    const message = error instanceof Error && error.name === "KnowledgeUploadSetupError"
      ? "Usuwanie wymaga aktualizacji bazy wiedzy w Supabase. Skontaktuj się z administratorem."
      : "Nie udało się potwierdzić usunięcia. Sprawdź listę dokumentów przed ponowieniem.";
    return json({ error: message }, 503);
  }
}
