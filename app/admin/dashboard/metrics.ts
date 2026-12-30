import type { AdminDay } from "../../../lib/server/admin-data";

export const metrics = [
  { key: "users", title: "Nowi użytkownicy", table: "auth.users", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M19 7v6m-3-3h6" },
  { key: "conversations", title: "Rozmowy", table: "conversations", icon: "M4 3h16q2 0 2 2v10q0 2-2 2H9l-6 4v-4q-1 0-1-2V5q0-2 2-2ZM7 8h10M7 12h6" },
  { key: "tokens", title: "Tokeny", table: "api_usage", icon: "M2 7l10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5" },
  { key: "cost", title: "Koszt tokenów", table: "api_usage", icon: "M3 9h18M5 5h14q2 0 2 2v11q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 15h4" },
] as const;

type Metric = typeof metrics[number]["key"];

export const tokenSeries = [
  { key: "inputTokens", title: "Wejściowe", fill: "var(--bar)" },
  { key: "outputTokens", title: "Wyjściowe", fill: "var(--output-bar)" },
] as const;

export function isPartial(row: Pick<AdminDay, "tokensPartial" | "costPartial">, key: Metric) {
  return key === "tokens" ? row.tokensPartial : key === "cost" && row.costPartial;
}

const integer = new Intl.NumberFormat("pl-PL");
const usd = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 5 });

export function displayValue(value: number | null, cost: boolean) {
  if (value === null) return "brak danych";
  if (!cost) return integer.format(value);
  return value > 0 && value < 0.00001 ? "< 0,00001 USD" : usd.format(value) + " USD";
}

export function shortDate(date: string) {
  return date.slice(8, 10) + "." + date.slice(5, 7);
}

// Łączymy sąsiednie dni, żeby legenda nie wyliczała kilkudziesięciu dat.
export function dateRanges(days: AdminDay[]) {
  const ranges: string[] = [];
  for (let i = 0; i < days.length; i++) {
    const first = days[i].date;
    while (i + 1 < days.length && Date.parse(days[i + 1].date) - Date.parse(days[i].date) === 86_400_000) i++;
    const last = days[i].date;
    ranges.push(first === last ? shortDate(first) : shortDate(first) + "–" + shortDate(last));
  }
  return ranges.join(", ");
}
