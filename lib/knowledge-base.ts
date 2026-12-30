import { textLimitError } from "./text-limit.ts";

export type KnowledgeDocument = { id: string; title: string; createdAt: string; chunkCount: number };
export type KnowledgeUploadStage = "split" | "embed" | "save";
export type KnowledgeUploadEvent =
  | { type: "progress"; stage: KnowledgeUploadStage }
  | { type: "saved"; title: string; chunkCount: number }
  | { type: "error"; stage: KnowledgeUploadStage; message: string };

export const knowledgeUploadStreamType = "application/x-ndjson";

export function isKnowledgeDocumentId(value: string) {
  return /^[1-9]\d{0,18}$/.test(value) && (value.length < 19 || value <= "9223372036854775807");
}

export const knowledgeChunkingModes = ["paragraphs", "fixed"] as const;
export type KnowledgeChunkingMode = (typeof knowledgeChunkingModes)[number];
export const knowledgeContentLimit = 20_000;
const chunkLimit = 800;

export function knowledgeFieldErrors(title: string, content: string) {
  return {
    title: title.trim() ? undefined : "Wpisz tytuł dokumentu.",
    content: textLimitError(content, knowledgeContentLimit) ?? (content.trim() ? undefined : "Wklej treść dokumentu."),
  };
}

export function knowledgeInputError(title: string, content: string) {
  const errors = knowledgeFieldErrors(title, content);
  return errors.title ?? errors.content;
}

export function splitKnowledgeContent(content: string, mode: KnowledgeChunkingMode = "paragraphs"): string[] {
  if (mode === "fixed") {
    const characters = Array.from(content);
    const chunks: string[] = [];
    const size = 300;
    const overlap = 50;
    for (let start = 0; start < characters.length; start += size - overlap) {
      const end = start + size;
      chunks.push(characters.slice(start, end).join(""));
      if (end >= characters.length) break;
    }
    return chunks;
  }

  return splitKnowledgeParagraphs(content);
}

function splitKnowledgeParagraphs(content: string): string[] {
  const chunks: string[] = [];
  const sentences = new Intl.Segmenter("pl", { granularity: "sentence" });
  const paragraphs = content.replace(/\r\n?/g, "\n").split(/\n(?:[^\S\n]*\n)+/);

  for (const rawParagraph of paragraphs) {
    const paragraph = rawParagraph.trim();
    if (!paragraph) continue;
    if (paragraph.length <= chunkLimit) {
      chunks.push(paragraph);
      continue;
    }

    const sentenceEnds = Array.from(sentences.segment(paragraph),
      ({ index, segment }) => index + segment.trimEnd().length);
    let nextBoundary = 0;
    let start = 0;
    while (start + chunkLimit < paragraph.length) {
      const limit = start + chunkLimit;
      while (nextBoundary < sentenceEnds.length && sentenceEnds[nextBoundary] <= limit) nextBoundary++;

      let end = sentenceEnds[nextBoundary - 1] ?? start;
      if (end <= start) {
        // Za długie zdanie podziel między słowami, a za długie słowo bez rozrywania emoji.
        end = limit;
        while (end > start && !/\s/.test(paragraph[end])) end--;
        if (end === start) {
          const code = paragraph.charCodeAt(limit);
          end = code >= 0xDC00 && code <= 0xDFFF ? limit - 1 : limit;
        }
      }

      chunks.push(paragraph.slice(start, end).trimEnd());
      start = end;
      while (start < paragraph.length && /\s/.test(paragraph[start])) start++;
    }

    if (start < paragraph.length) chunks.push(paragraph.slice(start));
  }

  return chunks;
}
