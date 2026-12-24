import { isKnowledgeDocumentId } from "./knowledge-base.ts";

export const knowledgeMinSimilarity = 0.58;
export const knowledgeNoAnswer = "Nie mam tej informacji w bazie wiedzy";

export type KnowledgeSourceRef = { chunkId: string; title: string; similarity: number };
export type KnowledgeSource = KnowledgeSourceRef & { content: string | null };
export type KnowledgeCandidate = KnowledgeSourceRef & { reference: string; content: string };

export function isKnowledgeSourceEligible(similarity: number) {
  return Number.isFinite(similarity) && similarity >= knowledgeMinSimilarity && similarity <= 1;
}

export function readKnowledgeAnswer(answer: string, candidates: ReadonlyMap<string, KnowledgeCandidate>) {
  const sources = new Map<string, KnowledgeSource>();
  const text = answer.replace(/\[\[(K\d+)\]\]/g, (_, reference: string) => {
    const source = candidates.get(reference);
    if (source && isKnowledgeSourceEligible(source.similarity)) {
      const { chunkId, title, similarity, content } = source;
      sources.set(chunkId, { chunkId, title, similarity, content });
    }
    return "";
  }).trimEnd();

  return { text, sources: [...sources.values()] };
}

// W historii zachowujemy odnośniki do fragmentów i wynik podobieństwa, bez kopii treści.
const savedKnowledgePrefix = "\u001eLABA_KNOWLEDGE_1\n";

export function packKnowledgeAnswer(text: string, sources: KnowledgeSource[]) {
  const refs = sources.map(({ chunkId, title, similarity }) => ({ chunkId, title, similarity }));
  return savedKnowledgePrefix + JSON.stringify({ text, refs });
}

export function unpackKnowledgeAnswer(content: string): { text: string; refs: KnowledgeSourceRef[] } | null {
  if (!content.startsWith(savedKnowledgePrefix)) return null;
  try {
    const value = JSON.parse(content.slice(savedKnowledgePrefix.length)) as { text?: unknown; refs?: unknown };
    if (typeof value?.text !== "string" || !Array.isArray(value.refs)) return null;
    const refs = value.refs.filter((ref): ref is KnowledgeSourceRef =>
      typeof ref?.chunkId === "string" && isKnowledgeDocumentId(ref.chunkId) &&
      typeof ref.title === "string" && typeof ref.similarity === "number" && isKnowledgeSourceEligible(ref.similarity));
    return { text: value.text, refs };
  } catch {
    return null;
  }
}
