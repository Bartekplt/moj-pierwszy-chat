import { countedTextLimitError } from "./text-limit.ts";

export const onboardingIntro = "Dzięki temu lepiej dopasuję odpowiedzi. Możesz też uzupełnić profil później.";

export const onboardingQuestions = [
  { key: "sales_channel", question: "Jaki jest Twój główny kanał sprzedaży?", example: "Np. Allegro, Shopify albo własny sklep" },
  { key: "business_priority", question: "Jaki cel jest teraz najważniejszy w Twoim sklepie?", example: "Np. ograniczenie zwrotów" },
] as const;

export const onboardingAnswerLimit = 90;

export function profileAnswerError(value: string, preferenceKey?: string) {
  const isName = preferenceKey === undefined;
  const lengthError = countedTextLimitError(value, isName ? 49 : onboardingAnswerLimit);
  if (lengthError) return lengthError;
  if (!/[^\p{L}\p{M} ,’'-]/u.test(value)) return;
  if (isName) return "Wpisz imię literami, np. „Anna”.";
  if (preferenceKey === "business_priority") return "Zapisz cel słownie, np. „Wzrost marży o dziesięć procent”.";
  if (preferenceKey === "sales_channel") return "Wpisz nazwę kanału słownie, np. „Allegro”.";
  return "Użyj słów bez cyfr i symboli, np. „trzy”. Pomiń dane poufne.";
}
