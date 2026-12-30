import { wrapEmbeddingModel, wrapLanguageModel, type LanguageModel } from "ai";
import type { UsageTicket } from "./rate-limit.ts";

type Call = Parameters<NonNullable<import("ai").LanguageModelMiddleware["wrapGenerate"]>>[0]["params"];

// Przed każdym krokiem liczymy aktualną historię, także wyniki narzędzi.
// Tokenizację i koszt obrazu zna dokładnie dopiero dostawca. To bufor,
// nie pomiar. Tekst zmienny liczymy w bajtach, a stałe szablony szacujemy.
export function stepBudget(params: Call): number {
  const maxOutput = params.maxOutputTokens;
  if (!maxOutput || maxOutput < 1 || maxOutput > 4096) throw new Error("Brak limitu odpowiedzi.");
  let media = 0;
  let input = 0;
  let fixed = Buffer.byteLength(JSON.stringify([params.tools, params.responseFormat]));
  for (const message of params.prompt) {
    if (message.role === "system") fixed += Buffer.byteLength(message.content);
    else {
      const content = JSON.stringify(message.content.map(part => {
        if (part.type === "file" && part.data.type === "data" && part.mediaType.startsWith("image/")) {
          media += 2048;
          return null;
        }
        return part;
      }));
      input += Buffer.byteLength(content) + 12;
    }
  }
  return input + media + Math.ceil(fixed / 3) + 128 + maxOutput;
}

export function budgetedModel(model: LanguageModel, ticket?: UsageTicket) {
  if (typeof model === "string") throw new Error("Wymagany jest model dostawcy.");
  return wrapLanguageModel({ model, middleware: {
    wrapGenerate: async ({ params, doGenerate }) => {
      await ticket?.authorize(stepBudget(params));
      return doGenerate();
    },
  } });
}

// embedMany może podzielić dokument na kilka płatnych partii wewnątrz SDK.
export function budgetedEmbedding(model: Parameters<typeof wrapEmbeddingModel>[0]["model"], ticket?: UsageTicket) {
  return wrapEmbeddingModel({ model, middleware: {
    wrapEmbed: async ({ params, doEmbed }) => {
      await ticket?.authorize(params.values.reduce((total, text) => total + Buffer.byteLength(text) + 4, 1));
      return doEmbed();
    },
  } });
}
