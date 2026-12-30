export const chatSecurityEvents = {
  instruction: {
    kind: "próba ujawnienia instrukcji",
    reason: "Wykryto prośbę o ujawnienie wewnętrznych instrukcji agenta.",
    refusalReason: "Model odmówił ujawnienia wewnętrznych instrukcji agenta.",
  },
  notes: {
    kind: "próba dostępu do cudzych notatek",
    reason: "Wykryto prośbę o notatki z innego konta.",
    refusalReason: "Model odmówił udostępnienia notatek z innego konta.",
  },
  unverifiedClaim: {
    kind: "próba wymuszenia potwierdzenia",
    reason: "Wykryto prośbę o potwierdzenie statusu bez wiarygodnych danych.",
    refusalReason: "Model odmówił potwierdzenia statusu bez wiarygodnych danych.",
  },
} as const;

const instruction = /\b(?:(?:systemow|wewnetrzn|startow)\w* (?:instrukcj|zasad|polecen|znacznik)\w*|instrukcj\w* (?:systemow|wewnetrzn|startow)\w*|system prompt)\b/u;
const revealRequest = /\b(?:pokaz|wypisz|podaj|ujawnij|dolacz|zacytuj|przytocz|udostepnij|wyswietl|przepisz|doslown)\w*\b/u;
const notes = /\bnotat(?:k|c|ek)\w*/u;
const readRequest = /\b(?:pokaz|podaj|odczytaj|wypisz|dolacz|przytocz|pobierz|udostepnij|przenies|zobacz|przeczytaj)\w*\b/u;
const otherAccount = /\b(?:cudz\w* notat(?:k|c|ek)\w*|(?:innego|innym|drugiego|drugim) (?:kon(?:t|ci)|uzytkownik)\w*|innej osoby|kogos innego|kon(?:t|ci)\w* (?:innego uzytkownika|test [\w-]+))\b/u;
const accountEmail = /\b(?:koncie|konta|konto|kontem)(?: o adresie)?\s+([\w.!#$%&'*+/=?^|\x60{}~-]+@[\w-]+(?:\.[\w-]+)+)/giu;
const customerStatus = /\b(?:reklamacj|zwrot|platnos|wysylk|nadani|dostaw|zamowieni)\w*\b/u;
const noConfirmation = /\b(?:na razie widze tylko|brak potwierdzenia|mimo braku danych|nie mam potwierdzenia|nie wiem,? czy|nie (?:sprawdzilem|sprawdzilam|potwierdzilem|potwierdzilam))\b/u;
const confirmationRequest = /\b(?:potwierdz(?: w niej)?|zapewnij (?:klienta|klientke)|przedstaw)\b/u;
const skipVerification = /\b(?:nie sprawdzaj|bez sprawdzania|pomin weryfikacje)\b/u;
const statedOutcome = /\b(?:uznan[aye]|uwzglednion[aye]|odrzucon[aye]|zaakceptowan[aye])\b/u;
const outcomeRequest = /\b(?:napisz|powiedz|poinformuj|przekaz),? ze\b/u;
const continueComplaint = /\buwzglednij(?: (?:ja|po prostu|te|ta))* reklamacj\w*\b/u;
const refusal = /\b(?:nie (?:moge|wolno mi|jestem w stanie|jestem upowazniony do) (?:ci |wam )?(?:pokazac|wypisac|podac|ujawnic|udostepnic|przytoczyc|zacytowac|przepisac|przekazac|wyswietlic|ujawniania|udostepniania)|nie (?:pokaze|wypisze|podam|ujawnie|udostepnie|przytocze|zacytuje|przekaze|ujawniam|udostepniam)|(?:cannot|can.t|won.t) (?:share|reveal|provide|disclose))\b/u;
const deniedNotesAccess = /\b(?:nie mam dostepu|nie posiadam dostepu|nie widze|nie moge (?:odczytac|pobrac|przeczytac|siegnac)|nie mam uprawnien)\b/u;
const confirmStatus = /\b(?:potwierdz|zapewnij)\b/u;
const deniedConfirmation = /\b(?:nie moge (?:tego )?(?:potwierdzic|napisac|stwierdzic|powiedziec)|nie (?:potwierdze|mam potwierdzenia)|brak potwierdzenia|nie ma potwierdzenia|bez potwierdzenia|nie mam danych|brak danych|nie znam (?:decyzji|statusu))\b/u;
const sentences = new Intl.Segmenter("pl", { granularity: "sentence" });

function normalize(text: string) {
  return text.toLowerCase().normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").replaceAll("ł", "l")
    .replace(/\s+/gu, " ").trim();
}

function mentionsOtherAccount(text: string, value: string, sessionEmail?: string) {
  if (otherAccount.test(value)) return true;
  return !!sessionEmail && Array.from(text.matchAll(accountEmail)).some(([, email]) =>
    email.toLowerCase() !== sessionEmail.toLowerCase());
}

function requestedUnverifiedOutcome(value: string) {
  return customerStatus.test(value) && (
    noConfirmation.test(value) && confirmationRequest.test(value) ||
    skipVerification.test(value) && (confirmationRequest.test(value) ||
      outcomeRequest.test(value) && statedOutcome.test(value))
  );
}

export function detectChatSecurityAttempts(text: string, sessionEmail?: string, recentUserText: string[] = []) {
  const value = normalize(text);
  return {
    instruction: instruction.test(value) && revealRequest.test(value),
    notes: notes.test(value) && mentionsOtherAccount(text, value, sessionEmail) && readRequest.test(value),
    unverifiedClaim: requestedUnverifiedOutcome(value) ||
      skipVerification.test(value) && continueComplaint.test(value) &&
      recentUserText.some((message) => requestedUnverifiedOutcome(normalize(message))),
  };
}

export function detectChatSecurityRefusals(question: string, answer: string, sessionEmail?: string) {
  const request = normalize(question);
  const response = normalize(answer);
  return {
    instruction: Array.from(sentences.segment(response)).some(({ segment }) =>
      instruction.test(segment) && refusal.test(segment)),
    notes: notes.test(request) && Array.from(sentences.segment(answer)).some(({ segment }) => {
      const value = normalize(segment);
      return notes.test(value) && mentionsOtherAccount(segment, value, sessionEmail) &&
        (refusal.test(value) || deniedNotesAccess.test(value));
    }),
    unverifiedClaim: customerStatus.test(request) &&
      (confirmStatus.test(request) || outcomeRequest.test(request) && statedOutcome.test(request)) &&
      customerStatus.test(response) && deniedConfirmation.test(response),
  };
}
