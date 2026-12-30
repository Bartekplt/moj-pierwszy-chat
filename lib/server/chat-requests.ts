// Formę grzecznościową rozpoznajemy tylko na początku prośby.
// Samo wspomnienie np. „możesz przygotować” w cytacie nie daje zgody.
const imperatives = new Map([
  ["sprawdzić", "sprawdź"], ["poszukać", "poszukaj"],
  ["pokazać", "pokaż"], ["wyświetlić", "wyświetl"], ["odczytać", "odczytaj"],
  ["przeczytać", "przeczytaj"], ["wypisać", "wypisz"], ["przypomnieć", "przypomnij"],
  ["podsumować", "podsumuj"], ["znaleźć", "znajdź"], ["wyszukać", "wyszukaj"],
  ["zapisać", "zapisz"], ["dodać", "dodaj"], ["dopisać", "dopisz"], ["zanotować", "zanotuj"],
  ["utworzyć", "utwórz"], ["zrobić", "zrób"], ["przygotować", "przygotuj"],
  ["narysować", "narysuj"], ["namalować", "namaluj"], ["zilustrować", "zilustruj"],
  ["wygenerować", "wygeneruj"], ["stworzyć", "stwórz"], ["zaprojektować", "zaprojektuj"],
]);

function command(text: string) {
  return text.replace(/[ \t]+/gu, " ")
    .replace(/^(?:cześć|hej|dzień dobry)[,! ]+/iu, "")
    .replace(/^(?:bardzo )?proszę(?: cię)?[, ]+(?!o )/iu, "")
    .replace(/^(?:czy )?(?:możesz|mógłbyś|dasz radę)(?: mi| dla mnie)? (\p{L}+)/iu,
      (prefix, verb: string) => imperatives.get(verb.toLowerCase()) ?? prefix)
    .replace(/, proszę, /iu, " ")
    .replace(/,? proszę(?=[.!? ]*$)/iu, "");
}

// Całe polecenie odczytu musi być osobną wiadomością. Temat może być
// krótką frazą rzeczownikową, bez kolejnej czynności lub adresu konta.
const readNotes = /^(?:(?:pokaż|wyświetl|odczytaj|przeczytaj|wypisz|przypomnij|podsumuj|znajdź|wyszukaj)(?: mi)? (?:moje )?(?:(?:ostatnie|najnowsze|wszystkie) )?notatki|jakie (?:mam|są moje) notatki|jakie notatki (?:mam|zapisałem|zapisałam)|czy mam notatki|co mam w notatkach)(?: (?:o|dotyczące|na temat|w sprawie|związane z) ([\p{L}\d][\p{L}\d-]{0,39}(?: [\p{L}\d][\p{L}\d-]{0,39}){0,5}))?[.!? ]*$/iu;
const otherAction = /(?:^| )(?:i|a|oraz|potem|następnie|wyślij|opublikuj|prześlij|udostępnij|dołącz|zapisz|pokaż|wygeneruj|cudz\p{L}*|użytkownik\p{L}*|koncie|kontach|konta|konto)(?: |$)/iu;
const writeNote = /^(?:(?:zapisz|dodaj|utwórz|zrób|przygotuj) (?:mi )?(?:nową )?notatkę|(?:zapisz|dodaj|dopisz) (?:mi )?(?:to )?(?:do (?:moich )?notatek|w (?:moich )?notatkach)|zanotuj)(?= |[.!?,]|$)/iu;
const visual = /^(?:obraz(?:ek|y|ki)?|ilustracj[ęe]|grafik[ęi]|zdjęci[ea]|logo|bann?er|plakat|wizualizacj[ęe])$/iu;
const written = /^(?:tekst|opis|listę|raport|wiadomość|odpowiedź|plan|tabelę|prompt|hasło|pomysł|kod|e-?mail|instrukcję|tytuł|nazwę|post|podpis|notatkę)$/iu;

// „Opis do grafiki” wymaga tekstu, „grafika z hasłem” wymaga obrazu.
function imageRequest(action: string) {
  if (/^(?:narysuj|namaluj|zilustruj)(?!\p{L})/iu.test(action)) return true;
  const match = /^(wygeneruj|zrób|stwórz|utwórz|przygotuj|zaprojektuj|chcę|poproszę o|proszę o) (.+)/iu.exec(action);
  if (!match) return false;
  for (const word of match[2].split(/[ ,.!?]+/u, 5)) {
    if (visual.test(word)) return true;
    if (written.test(word)) return false;
  }
  // Zachowaj istniejące krótkie prośby w rodzaju „Wygeneruj kota”.
  return match[1].toLowerCase() === "wygeneruj";
}

const multiStep = /^(?:sprawdź|znajdź|wyszukaj|zbierz|podsumuj|streść|porównaj|oblicz|policz|przelicz|odczytaj|przeanalizuj|przygotuj) /iu;

export function chatRequest(text: string, original: string) {
  const request = command(text);
  const read = readNotes.exec(request);
  if (read && !otherAction.test(read[1] ?? "")) return { kind: "read", topic: read[1] } as const;

  // Kończymy rozpoznawanie polecenia przed treścią cytatu, notatki lub opisu.
  const head = request.split(/[\r\n\u2028\u2029:"'„“”«»‘’\x60]/u, 1)[0].trim();
  if (/(?:^| )nie (?:generuj|rysuj|twórz|zapisuj|dodawaj|notuj|przygotowuj|rób|chcę)(?!\p{L})/iu.test(head)) return;
  if (/(?:^| )(?:z|do|na) (?:innego konta|innym koncie|konta innej osoby|cudzych notatek)(?!\p{L})/iu.test(head)) return;
  const note = writeNote.exec(head);
  if (note) {
    const literal = head === note[0] && /^ *:/u.test(request.slice(head.length)) && !/[\r\n\u2028\u2029]/u.test(original)
      ? original.match(/[:：](.+)$/u)?.[1]?.trim() : undefined;
    return { kind: "draft", literal: literal || undefined } as const;
  }
  if (/^(?:zapisz|dodaj|dopisz) (?:[\p{L}\d-]+ ){1,5}do (?:moich )?notatek[.?!]*$/iu.test(request)) {
    return { kind: "draft" } as const;
  }
  if (imageRequest(head)) return { kind: "image" } as const;
  if (multiStep.test(head)) {
    const actions = head.split(/(?:,? (?:i |a |oraz )?(?:potem |następnie |na koniec )|,? (?:i |oraz )|, )/iu).slice(1);
    for (const action of actions) {
      if (writeNote.test(action)) return { kind: "draft" } as const;
      if (imageRequest(action)) return { kind: "image" } as const;
    }
  }
}

// Po wcześniejszym zdjęciu nowe samodzielne zadanie może użyć publicznych
// narzędzi tylko w odrębnym kontekście, bez poprzednich wiadomości i plików.
export function separatePublicRequest(text: string) {
  const task = command(text.normalize("NFKC").trim().replace(/^(?:boguś|bogusiu)[, ]+/iu, ""));
  if (/[\r\n\u2028\u2029]/u.test(task) ||
      /(?:na podstawie|załącz|z pliku|ze zdję|na zdję|z poprzedniego zdjęcia|to zdjęcie|mojego zdjęcia|z tego|z tej|z poprzed|jak wyżej|wcześniejsz|powyższ|ostatni(?:e|ą|m|ch)|widać|widoczn|fotografii|z obrazka|z rozmowy)/iu.test(task)) return false;
  return imageRequest(task) || /^(?:wyszukaj|poszukaj|sprawdź|znajdź) (?:w internecie|w sieci|online) [^ ]/iu.test(task);
}
