import type { Analysis } from "../analysis.ts";

// Analiza pojedynczej wiadomości nie ma dostępu do oferty ani zamówienia.
// Sprawdzamy typowe deklaracje również po walidacji formatu odpowiedzi.
const unsupportedClaims = [
  /(?<!\p{L})(?:sprzedajemy|oferujemy|prowadzimy sprzedaż|specjalizujemy się|zajmujemy się (?:tylko |wyłącznie )?sprzedażą)/u,
  /(?:nasz )?sklep (?:nie )?(?:oferuje|sprzedaje|prowadzi|specjalizuje się)/u,
  /nie (?:mamy|posiadamy|prowadzimy) (?!jeszcze informacji|informacji|danych|numeru|pewności|potwierdzenia)/u,
  /(?:mamy|posiadamy) (?:go |ją |je |ten produkt )?(?:w (?:naszej )?(?:ofercie|sprzedaży)|na stanie|w magazynie)/u,
  /(?:w naszej ofercie|w naszym asortymencie|w naszym sklepie) (?:nie ma|znajdziesz|znajduj|oferuj|posiadam|mam|są|jest)/u,
  /poza (?:naszą ofertą|naszym asortymentem)|nie (?:jest|są|znajduje się|znajdują się) (?:u nas |w (?:naszej )?ofercie|w (?:naszym )?asortymencie)/u,
  /(?:niewłaściw|pomyli|błędn)\p{L}* (?:sklep|sprzedawc|adresat)/u,
  /(?<!\p{L})(?:jest|są|będzie|będą|mamy|produkt|towar|wariant|etui) (?:obecnie |teraz |już |u nas |niestety |nadal |od ręki ){0,3}(?:nie )?(?:dostępn|niedostępn|wyprzedan|na stanie|w magazynie)/u,
  /\d\s*(?:zł|pln|eur|€|%|procent)|(?:przyznajemy|udzielamy|przyznaliśmy|przysługuje) .{0,45}(?:rabat|zniżk)|(?:rabat|zniżk)\p{L}* (?:został|wynosi)/u,
  /(?<!\p{L})(?:wysłaliśmy|zwróciliśmy|zaksięgowaliśmy|zaakceptowaliśmy|potwierdzamy (?:wpłatę|płatność|wysyłkę|zwrot))/u,
  /(?:płatność|wpłata|zwrot|reklamacja|zamówienie|przesyłka) (?:już )?(?:jest |został[ao]? )?(?:zaksięgowan|nadana|wysłan|przyjęt|uznan|zatwierdzon|odrzucon)/u,
];

function normalized(text: string) {
  return text.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/[*_\x60]/gu, "").replace(/\s+/gu, " ").toLowerCase();
}

export function reviewCustomerDraft(analysis: Analysis, message: string): Analysis {
  // „Sprawdzimy, czy produkt jest dostępny” jest zapowiedzią sprawdzenia.
  const draft = normalized(analysis.draft).replace(
    /(?:sprawdzimy|sprawdzę|zweryfikujemy|ustalimy|upewnimy się),? czy [^.!?,;\n]{0,100}?(?:(?:jest|są|będzie|będą) (?:obecnie )?(?:dostępn\p{L}*|na stanie)|mamy (?:go |ją |ten produkt )?w ofercie)/gu,
    "",
  );
  if (!unsupportedClaims.some(pattern => pattern.test(draft))) return analysis;

  // Bez cytowania niezaufanej wiadomości i bez ponownego wywołania modelu.
  const question = normalized(message);
  let reply = "Sprawdzimy tę sprawę i wrócimy z odpowiedzią.";
  if (/wymian|wymieni/u.test(question)) {
    reply = "Sprawdzimy, czy możemy wymienić produkt. Jeśli w wiadomości brakuje numeru zamówienia lub wybranego wariantu, prosimy o ich podanie.";
  } else if (analysis.category === "sales") {
    reply = "Sprawdzimy ofertę dla wskazanego produktu i wrócimy z odpowiedzią.";
  } else if (analysis.category === "billing") {
    reply = "Sprawdzimy rozliczenie. Jeśli w wiadomości brakuje numeru zamówienia lub faktury, prosimy o jego podanie.";
  } else if (analysis.category === "support") {
    reply = "Sprawdzimy zgłoszenie. Jeśli sprawa dotyczy zamówienia, prosimy o jego numer, o ile nie został jeszcze podany.";
  }
  return { ...analysis, draft: "Dziękujemy za wiadomość. " + reply, needs_review: true };
}
