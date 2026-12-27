const peselDigits = String.raw`\d(?:[\p{Zs}-]?\d){10}(?!\d)`;
const labelledPesel = new RegExp(String.raw`\bPESEL\b[\s:=–-]*(?:to\s+)?${peselDigits}`, "iu");
const candidates = new RegExp(String.raw`(?<!\d)(?=(${peselDigits}))`, "gu");
const centuries = [1900, 2000, 2100, 2200, 1800];
const weights = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];

function matchesPesel(digits: string) {
  const encodedMonth = Number(digits.slice(2, 4));
  const century = centuries[Math.floor(encodedMonth / 20)];
  const month = encodedMonth % 20;
  const day = Number(digits.slice(4, 6));
  if (month < 1 || month > 12) return false;

  const year = century + Number(digits.slice(0, 2));
  if (day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return false;
  const sum = weights.reduce((total, weight, index) => total + weight * Number(digits[index]), 0);
  return (sum + Number(digits[10])) % 10 === 0;
}

export function containsPesel(text: string) {
  const normalized = text.normalize("NFKC").replace(/\p{Cf}/gu, "");
  // Przy wyraźnej etykiecie odrzuć także numer z literówką.
  if (labelledPesel.test(normalized)) return true;

  for (const [, number] of normalized.matchAll(candidates)) {
    if (matchesPesel(number.replace(/\D/gu, ""))) return true;
  }
  return false;
}
