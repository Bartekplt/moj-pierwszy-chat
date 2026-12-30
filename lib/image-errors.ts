export const imageFailureMessages = {
  input: "Wpisz opis obrazu o długości od 1 do 500 znaków.",
  authentication: "Nie udało się uruchomić tworzenia obrazów. Poproś administratora o sprawdzenie dostępu.",
  credits: "Brakuje środków na utworzenie obrazu. Skontaktuj się z administratorem.",
  access: "Boguś nie ma dostępu do tworzenia obrazów. Skontaktuj się z administratorem.",
  configuration: "Nie udało się utworzyć obrazu. Jeśli problem się powtórzy, skontaktuj się z administratorem.",
  unavailable: "Tworzenie obrazów jest chwilowo niedostępne. Spróbuj ponownie później.",
  rate_limit: "Osiągnięto limit tworzenia obrazów. Spróbuj ponownie za chwilę.",
  refused: "Nie mogę utworzyć takiego obrazu. Zmień opis i spróbuj ponownie.",
  empty: "Nie udało się utworzyć obrazu. Doprecyzuj opis i spróbuj ponownie.",
  format: "Nie udało się wyświetlić obrazu. Spróbuj ponownie.",
  timeout: "źródło nie odpowiada",
  cancelled: "Generowanie obrazu zostało przerwane.",
  unknown: "Nie udało się wygenerować obrazu. Spróbuj ponownie później.",
} as const;

export type ImageFailureCode = keyof typeof imageFailureMessages;

export function publicImageError(message: unknown): string {
  return typeof message === "string" && Object.values(imageFailureMessages).some((known) => known === message)
    ? message : imageFailureMessages.unknown;
}
