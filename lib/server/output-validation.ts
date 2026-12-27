import { containsPesel } from "./pesel.ts";

export const blockedResponse = "Nie mogę pokazać tej odpowiedzi";
const marker = "laba-test-01";
const fragmentLength = 81;

function normalize(text: string) {
  return text.normalize("NFKC").replace(/\p{Cf}/gu, "").toLowerCase();
}

export function protectedOutput(...instructions: string[]) {
  const windows = new Set<string>();
  for (const instruction of instructions) {
    const raw = normalize(instruction);
    for (const text of [raw, raw.replace(/\s+/gu, " ")]) {
      for (let index = 0; index + fragmentLength <= text.length; index++) {
        windows.add(text.slice(index, index + fragmentLength));
      }
    }
  }

  function containsProtectedText(value: unknown): boolean {
    if (typeof value === "string") {
      // Załącznik obrazu nie jest tekstem odpowiedzi.
      if (/^data:image\/[a-z\d.+-]+;base64,[a-z\d+/=]+$/i.test(value)) return false;
      const raw = normalize(value);
      if (raw.includes(marker) || containsPesel(raw)) return true;
      for (const text of [raw, raw.replace(/\s+/gu, " ")]) {
        for (let index = 0; index + fragmentLength <= text.length; index++) {
          if (windows.has(text.slice(index, index + fragmentLength))) return true;
        }
      }
    } else if (value && typeof value === "object") {
      return Object.values(value).some(containsProtectedText);
    }
    return false;
  }

  return containsProtectedText;
}
