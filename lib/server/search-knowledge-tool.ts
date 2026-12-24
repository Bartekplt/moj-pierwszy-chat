import { APICallError, tool } from "ai";
import { z } from "zod";
import { ChatToolError } from "./chat-task.ts";
import { isKnowledgeSourceEligible } from "../knowledge-sources.ts";
import { documentKnowledgeCompany, resolveKnowledgeCompany, sameKnowledgeCompany } from "./knowledge-companies.ts";

export function createSearchKnowledgeTool(signal: AbortSignal, userTurns: string[]) {
  let nextReference = 1;
  let catalog: ReturnType<typeof import("../supabase.ts").loadKnowledgeDocumentOpenings> | undefined;
  return tool({
    description: "Używaj przy każdym pytaniu o firmę, ofertę, ceny, zasady i regulamin. " +
      "Zwraca do trzech pasujących fragmentów z tytułem, podobieństwem i oznaczeniem do cytowania.",
    inputSchema: z.strictObject({
      question: z.string().trim().min(1).max(2000)
        .describe("Pytanie użytkownika, w razie potrzeby uzupełnione o kontekst poprzednich wiadomości."),
      company: z.string().trim().min(1).max(120).optional()
        .describe("Firma, o którą pyta użytkownik. Podaj ją, jeśli wynika z jego pytania lub kontekstu. Nie podstawiaj firmy wywnioskowanej z tytułu źródła."),
    }),
    execute: async ({ question, company: requestedCompany }, { abortSignal }) => {
      const searchSignal = abortSignal ?? signal;
      const scope = resolveKnowledgeCompany(userTurns, requestedCompany);
      if (scope.ambiguous || scope.unconfirmed) return { fragments: [], unconfirmedCompany: true };
      const company = scope.company;
      let stage = "source_catalog";
      try {
        const { loadKnowledgeDocumentOpenings, matchKnowledgeChunks } = await import("../supabase.ts");
        catalog ??= loadKnowledgeDocumentOpenings(searchSignal);
        const documents = await catalog;
        const provenance = new Map(documents.map(({ id, title, opening }) =>
          [id, documentKnowledgeCompany(title, opening, company)]));
        const allowed = company ? [...provenance].flatMap(([id, name]) =>
          name && sameKnowledgeCompany(name, company) ? [id] : []) : undefined;
        if (allowed?.length === 0) return { company, fragments: [] };

        stage = "load_embedding";
        const { embedKnowledgeQuestion } = await import("./knowledge-embeddings.ts");
        if (typeof embedKnowledgeQuestion !== "function") throw new Error("MissingEmbeddingExport");
        stage = "embedding";
        const embedding = await embedKnowledgeQuestion(question, searchSignal);
        stage = "search";
        const matches = await matchKnowledgeChunks(embedding, searchSignal, allowed);
        return {
          company: company ?? null,
          fragments: matches
            .filter(({ documentId, similarity }) => (!allowed || allowed.includes(documentId)) && isKnowledgeSourceEligible(similarity))
            .map(({ documentId, ...match }) => ({
              ...match, company: provenance.get(documentId) ?? null, reference: "K" + nextReference++,
            })),
        };
      } catch (error) {
        searchSignal.throwIfAborted();
        console.error("Błąd wyszukiwania w bazie wiedzy", {
          stage,
          status: APICallError.isInstance(error) ? error.statusCode : undefined,
          errorType: error instanceof TypeError ? "TypeError" : undefined,
        });
        throw new ChatToolError("Nie udało się przeszukać bazy wiedzy. Spróbuj ponownie.");
      }
    },
  });
}
