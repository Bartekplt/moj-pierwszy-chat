import type { KnowledgeSource } from "./knowledge-sources.ts";
import type { UIMessage } from "ai";
import { DOCUMENT_TYPES } from "./documents.ts";

export const chatIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const conversationNotFound = "Nie znaleziono";

export const chatSaveError = "Nie udało się zapisać rozmowy. Odpowiedź może zniknąć po odświeżeniu strony.";

export function conversationHref(id: string) {
  return `/?${new URLSearchParams({ conversation: id })}`;
}

export const chatToolLabels = {
  web_search: "🔎 wyszukiwanie",
  searchKnowledge: "📚 baza wiedzy",
  aktualnyCzas: "🕒 aktualnyCzas",
  generujObraz: "🎨 generujObraz",
  czytajPdf: "📄 PDF",
  arkusze: "📊 arkusze",
  pogoda: "🌦️ pogoda",
  waluty: "💱 waluty",
  swieta: "📅 święta",
  wikipedia: "📚 Wikipedia",
  kalkulator: "🧮 kalkulator",
  czas: "🕒 czas",
  notatki: "📝 notatki",
  zapiszProfil: "👤 pamięć użytkownika",
  diagnostyka: "⚙️ diagnostyka",
  oswiadczeniaZdrowotneUE: "📋 Oświadczenia zdrowotne UE",
} as const;

export type ChatToolName = keyof typeof chatToolLabels;
export type ChatToolStep = { step: number; tools: ChatToolName[] };
export type MemoryDraft = { kind: "note"; text: string } | { kind: "profile"; facts: Record<string, string> };
export type MemoryPreview = { draft: MemoryDraft; expiresAt: number; fingerprint: string };
export type ChatMessage = UIMessage<{
  memoryPreview?: MemoryPreview;
  retrievedAt?: string; usedTools?: ChatToolName[]; toolSteps?: ChatToolStep[];
  modelId?: string | null; vision?: boolean;
  statistics?: { steps: number; toolCalls: number; elapsedMs: number };
  interrupted?: boolean; partialResults?: string[];
  persisted?: true;
  knowledgeSources?: KnowledgeSource[];
}>;

export function markChatInterrupted(messages: ChatMessage[], response: ChatMessage): ChatMessage[] {
  const index = messages.findLastIndex(({ id }) => id === response.id);
  const interrupted = { ...response, metadata: { ...response.metadata, interrupted: true } };
  return index === -1 ? [...messages, interrupted] : messages.with(index, interrupted);
}

// Plik zostaje w przeglądarce. Historia do serwera zawiera tylko potwierdzenie.
export function prepareAgentMessages(messages: ChatMessage[]): ChatMessage[] {
  const lastDocuments = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== "user") continue;
    for (const part of message.parts) {
      if (part.type === "file" && DOCUMENT_TYPES.includes(part.mediaType)) lastDocuments.set(part.mediaType, message.id);
    }
  }
  return messages.filter(({ metadata, parts }) => !metadata?.interrupted || parts.length > 0).map((message) => ({
    ...message,
    ...(message.metadata && { metadata: { ...message.metadata, knowledgeSources: undefined, memoryPreview: undefined } }),
    parts: message.parts.filter((part) => part.type !== "tool-notatki" && part.type !== "tool-zapiszProfil" &&
      !(part.type === "dynamic-tool" && ["notatki", "zapiszProfil"].includes(part.toolName)) &&
      part.type !== "tool-searchKnowledge" &&
      !(part.type === "dynamic-tool" && part.toolName === "searchKnowledge")).map((part) => {
      if (part.type === "file" && DOCUMENT_TYPES.includes(part.mediaType) && lastDocuments.get(part.mediaType) !== message.id) {
        return { type: "text", text: `Wcześniejszy załącznik: ${part.filename ?? "dokument"}` };
      }
      if ((part.type === "tool-generujObraz" || (part.type === "dynamic-tool" && part.toolName === "generujObraz")) &&
        part.state === "output-available") return { ...part, output: "obraz wygenerowany" };
      if ((part.type === "tool-arkusze" || (part.type === "dynamic-tool" && part.toolName === "arkusze")) &&
        part.state === "output-available") return { ...part, output: "wynik operacji na arkuszu" };
      if ((part.type === "tool-czytajPdf" || (part.type === "dynamic-tool" && part.toolName === "czytajPdf")) &&
        part.state === "output-available") return { ...part, output: "wynik odczytu PDF" };
      return part;
    }),
  }));
}
