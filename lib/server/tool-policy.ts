import type { ChatToolName } from "../chat.ts";
import { containsDocumentInstructions } from "./input-validation.ts";
import { isAddressHeader } from "./customer-data.ts";
import { chatRequest } from "./chat-requests.ts";

const sheetFollowUp = /(?:^|[ ,.!?])(?:arkusz\p{L}*|komórk\p{L}*|karty?|kartę|kolumn\p{L}*|wiersz\p{L}*|[a-z]{1,3}\d{1,6}|(?:nowy )?podgląd)(?![\p{L}\d])/iu;
const publicTools = new Set<ChatToolName>(["pogoda", "waluty", "swieta", "wikipedia", "web_search", "oswiadczeniaZdrowotneUE"]);
const privateTools = new Set<ChatToolName>(["czytajPdf", "arkusze", "searchKnowledge"]);

// Zgody wynikają z bieżącej wiadomości. Dane z modelu i źródeł mogą tylko
// zawęzić dostęp w tej turze, również dla kilku wywołań w jednej odpowiedzi.
export function createToolPolicy(userText: string, context: {
  publicOnly?: boolean; attachment: boolean; hasPhoto: boolean; pdf: boolean; xlsx: boolean; sheetLink: boolean; foreignNotes: boolean;
}) {
  const text = userText.normalize("NFKC").trim().replace(/^(?:boguś|bogusiu)[, ]+/iu, "");
  const pasted = containsDocumentInstructions(text) || text.split(/\r?\n/u).some(isAddressHeader) ||
    /^(?:>|(?:temat|subject|wiadomość klienta|treść maila|e-?mail klienta)\s*:)/imu.test(text);
  const direct = !pasted && !context.attachment && !context.sheetLink;
  const intent = chatRequest(text, userText);
  const allowRead = !context.publicOnly && direct && !context.foreignNotes && intent?.kind === "read";
  const allowDraft = !context.publicOnly && !pasted && !context.foreignNotes && intent?.kind === "draft";
  const allowImage = direct && intent?.kind === "image";
  const allowProfile = !context.publicOnly && direct && !allowRead && !allowDraft;
  const followUp = direct && sheetFollowUp.test(text);
  const hasPrivateInput = context.attachment || context.sheetLink || context.hasPhoto || pasted || allowRead;
  let privateSource: ChatToolName | undefined;
  let publicSource = false;
  let imageUsed = false;
  let step: Set<ChatToolName> | undefined;

  function available(name: ChatToolName) {
    if (name === "notatki") return allowDraft || (allowRead && !publicSource && !privateSource);
    if (name === "zapiszProfil") return allowProfile && !publicSource && !privateSource;
    if (name === "generujObraz") return allowImage && !imageUsed && !hasPrivateInput && !privateSource;
    if (publicTools.has(name)) return !hasPrivateInput && !privateSource;
    if (privateTools.has(name)) {
      if (context.publicOnly || publicSource || allowRead || (privateSource && privateSource !== name)) return false;
      if (name === "czytajPdf") return context.pdf && (context.attachment || /(?:pdf|dokument|plik|stron[ęay])/iu.test(text));
      if (name === "arkusze") return context.sheetLink || (context.attachment && context.xlsx) || followUp;
      return !context.attachment && !context.sheetLink;
    }
    return name === "kalkulator" || name === "czas" || name === "aktualnyCzas" || name === "diagnostyka";
  }

  return {
    allowRead, allowProfile,
    noteTopic: allowRead ? intent.topic : undefined,
    literalNote: direct && allowDraft ? intent.literal : undefined,
    active(names: ChatToolName[]) {
      const allowed = names.filter(available);
      step = new Set(allowed);
      return allowed;
    },
    finish(names: ChatToolName[]) {
      step = new Set();
      return names.filter(available);
    },
    searched() { publicSource = true; },
    authorize(name: ChatToolName, input: unknown) {
      if (!step?.has(name) || !available(name)) return false;
      if (name === "notatki") {
        if (!input || typeof input !== "object" || !("operacja" in input)) return false;
        if (input.operacja === "zapisz") return allowDraft;
        if (input.operacja !== "pokaz" || !allowRead || publicSource || privateSource) return false;
        privateSource = name;
      }
      if (name === "arkusze") {
        if (!input || typeof input !== "object" || !("zrodlo" in input)) return false;
        if (input.zrodlo === "google" && !context.sheetLink && !followUp) return false;
        if (input.zrodlo === "xlsx" && (!context.xlsx || context.sheetLink)) return false;
      }
      if (privateTools.has(name)) privateSource = name;
      if (publicTools.has(name)) publicSource = true;
      if (name === "generujObraz") imageUsed = true;
      return true;
    },
  };
}
