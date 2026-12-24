import "server-only";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { embed, embedMany, wrapEmbeddingModel } from "ai";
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

export async function embedKnowledgeQuestion(question: string, signal: AbortSignal) {
  const { embedding } = await embed({
    model: knowledgeEmbeddingModel(),
    value: question,
    maxRetries: 0,
    abortSignal: signal,
  });
  if (!isValidEmbedding(embedding)) throw new Error("Model zwrócił embedding o niezgodnym wymiarze");
  return embedding;
}

export function createKnowledgeEmbedder(signal: AbortSignal) {
  const model = knowledgeEmbeddingModel();
  return async (values: string[]) => {
    const { embeddings } = await embedMany({
      model,
      values,
      maxRetries: 0,
      maxParallelCalls: 2,
      abortSignal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });
    if (embeddings.length !== values.length || !embeddings.every(isValidEmbedding)) {
      throw new Error("Model zwrócił niekompletne embeddingi lub niezgodny wymiar");
    }
    return embeddings;
  };
}
