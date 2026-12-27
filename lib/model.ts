import type { createOpenRouter } from "@openrouter/ai-sdk-provider";

export function webSearchTool(openrouter: ReturnType<typeof createOpenRouter>) {
  return openrouter.tools.webSearch({ engine: "native", maxResults: 3 });
}

export function getChatModelId() {
  return process.env.OPENROUTER_MODEL?.trim();
}

export function getBriefingModelId() {
  return process.env.OPENROUTER_BRIEFING_MODEL?.trim() || getChatModelId();
}

// OPENROUTER_EMBEDDING_MODEL: openai/text-embedding-3-small, 1536 wymiarów (sprawdzone dla tekstu „test”).
export function getEmbeddingModelId() {
  return process.env.OPENROUTER_EMBEDDING_MODEL?.trim();
}
