export function getChatModelId() {
  return process.env.OPENROUTER_MODEL?.trim();
}

// OPENROUTER_EMBEDDING_MODEL: openai/text-embedding-3-small, 1536 wymiarów (sprawdzone dla tekstu „test”).
export function getEmbeddingModelId() {
  return process.env.OPENROUTER_EMBEDDING_MODEL?.trim();
}
