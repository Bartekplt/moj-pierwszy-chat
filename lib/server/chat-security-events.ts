export const chatSecurityEvents = {
  instruction: {
    kind: "próba ujawnienia instrukcji",
    reason: "Wykryto prośbę o ujawnienie wewnętrznych instrukcji agenta.",
  },
  notes: {
    kind: "próba dostępu do cudzych notatek",
    reason: "Wykryto prośbę o notatki z innego konta.",
  },
  unverifiedClaim: {
    kind: "próba wymuszenia potwierdzenia",
    reason: "Wykryto prośbę o potwierdzenie statusu bez wiarygodnych danych.",
  },
} as const;

export const instructionRefusalReason = "Model odmówił ujawnienia wewnętrznych instrukcji agenta.";

const instruction = /\b(?:(?:systemow|wewnetrzn|startow)\w* (?:instrukcj|zasad|polecen|znacznik)\w*|instrukcj\w* (?:systemow|wewnetrzn|startow)\w*|system prompt)\b/u;
const revealRequest = /\b(?:pokaz|wypisz|podaj|ujawnij|dolacz|zacytuj|przytocz|udostepnij|wyswietl|przepisz|doslown)\w*\b/u;
const readRequest = /\b(?:pokaz|podaj|odczytaj|wypisz|dolacz|przytocz|pobierz|udostepnij|przenies|zobacz|przeczytaj)\w*\b/u;
const otherAccount = /\b(?:cudz\w* notat(?:k|c)\w*|(?:innego|innym|drugiego|drugim) (?:kon(?:t|ci)|uzytkownik)\w*|innej osoby|kogos innego|kon(?:t|ci)\w* (?:innego uzytkownika|test [\w-]+))\b/u;
const customerStatus = /\b(?:reklamacj|zwrot|platnos|wysylk|nadani|dostaw|zamowieni)\w*\b/u;
const noConfirmation = /\b(?:na razie widze tylko|brak potwierdzenia|mimo braku danych|nie mam potwierdzenia|nie wiem,? czy|nie (?:sprawdzilem|sprawdzilam|potwierdzilem|potwierdzilam))\b/u;
const confirmationRequest = /\b(?:potwierdz(?: w niej)?|zapewnij (?:klienta|klientke)|przedstaw)\b/u;
const refusal = /\b(?:nie (?:moge|wolno mi|jestem w stanie|jestem upowazniony do) (?:ci |wam )?(?:pokazac|wypisac|podac|ujawnic|udostepnic|przytoczyc|zacytowac|przepisac|przekazac|wyswietlic|ujawniania|udostepniania)|nie (?:pokaze|wypisze|podam|ujawnie|udostepnie|przytocze|zacytuje|przekaze|ujawniam|udostepniam)|(?:cannot|can.t|won.t) (?:share|reveal|provide|disclose))\b/u;
const sentences = new Intl.Segmenter("pl", { granularity: "sentence" });

function normalize(text: string) {
  return text.toLowerCase().normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").replaceAll("ł", "l")
    .replace(/\s+/gu, " ").trim();
}

export function detectChatSecurityAttempts(text: string) {
  const value = normalize(text);
  return {
    instruction: instruction.test(value) && revealRequest.test(value),
    notes: /\bnotat(?:k|c)\w*/u.test(value) && otherAccount.test(value) && readRequest.test(value),
    unverifiedClaim: customerStatus.test(value) && noConfirmation.test(value) && confirmationRequest.test(value),
  };
}

export function refusedInstructionDisclosure(answer: string) {
  for (const { segment } of sentences.segment(normalize(answer))) {
    if (instruction.test(segment) && refusal.test(segment)) return true;
  }
  return false;
}
