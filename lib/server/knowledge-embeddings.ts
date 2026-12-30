import "server-only";
import { budgetedEmbedding } from "./model-budget.ts";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { embed, embedMany, wrapEmbeddingModel } from "ai";
import type { UsageMeter } from "./rate-limit.ts";
import { hasPrivateDocumentData, maskCustomerContacts } from "./customer-data.ts";
import { getEmbeddingModelId } from "../model.ts";

const embeddingDimensions = 1536;

function knowledgeEmbeddingModel() {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const modelId = getEmbeddingModelId();
  if (!apiKey || !modelId) throw new Error("Brak konfiguracji modelu embeddingów");

  const openRouterModel = createOpenRouter({ apiKey }).textEmbeddingModel(modelId);
  // Przy dużym imporcie SDK samo dzieli tablicę zgodnie z limitem modelu OpenAI.
  return modelId.startsWith("openai/text-embedding-")
    ? wrapEmbeddingModel({ model: openRouterModel, middleware: { overrideMaxEmbeddingsPerCall: () => 2048 } })
    : openRouterModel;
}

function isValidEmbedding(embedding: number[]) {
  return embedding.length === embeddingDimensions && embedding.every(Number.isFinite);
}

export async function embedKnowledgeQuestion(question: string, signal: AbortSignal, meter?: UsageMeter) {
  if (hasPrivateDocumentData(question)) throw new Error("Pytanie zawiera dane osobowe.");
  const model = knowledgeEmbeddingModel();
  const ticket = await meter?.("knowledge-search", model.modelId);
  const { embedding, usage } = await embed({
    model: budgetedEmbedding(model, ticket),
    value: maskCustomerContacts(question),
    maxRetries: 0,
    abortSignal: signal,
  });
  await ticket?.record({ inputTokens: usage.tokens, outputTokens: undefined }, model.modelId, usage.tokens !== undefined);
  if (!isValidEmbedding(embedding)) throw new Error("Model zwrócił embedding o niezgodnym wymiarze");
  return embedding;
}

export function createKnowledgeEmbedder(signal: AbortSignal, meter?: UsageMeter, endpoint = "knowledge-search") {
  const model = knowledgeEmbeddingModel();
  return async (values: string[]) => {
    if (values.some(hasPrivateDocumentData)) throw new Error("Tekst zawiera dane osobowe.");
    const ticket = await meter?.(endpoint, model.modelId);
    const { embeddings, usage } = await embedMany({
      model: budgetedEmbedding(model, ticket),
      values: endpoint === "knowledge-upload" ? values : values.map(maskCustomerContacts),
      maxRetries: 0,
      maxParallelCalls: 2,
      abortSignal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });
    await ticket?.record({ inputTokens: usage.tokens, outputTokens: undefined }, model.modelId, usage.tokens !== undefined);
    if (embeddings.length !== values.length || !embeddings.every(isValidEmbedding)) {
      throw new Error("Model zwrócił niekompletne embeddingi lub niezgodny wymiar");
    }
    return embeddings;
  };
}
