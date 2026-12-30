import { readNdjsonEvents } from "./ndjson.ts";
import type { TravelDashboardEvent, TravelDashboardView } from "./server/travel-dashboard.ts";

export const travelStreamType = "application/x-ndjson";

export const travelCardSources = {
  weather: "Open-Meteo",
  currency: "Narodowy Bank Polski",
  holidays: "Nager.Date",
  wiki: "Wikipedia (PL)",
  time: "Zegar systemowy · strefy IANA",
  msz: "MSZ · Odyseusz",
} as const;

const sourceKeys = Object.keys(travelCardSources) as (keyof typeof travelCardSources)[];

export function missingTravelSources({ cards, summary }: TravelDashboardView) {
  if (summary?.missingSources.length) return summary.missingSources;
  return sourceKeys.flatMap((key) => {
    const card = cards[key];
    if (!card || "blad" in card) return [travelCardSources[key]];
    if ("niepelne" in card && card.niepelne) return [`${travelCardSources[key]} (kolejny rok)`];
    return [];
  });
}

export function hasTravelData({ error, cards }: TravelDashboardView) {
  return !error && Object.values(cards).some((card) => card && !("blad" in card));
}

export function travelDataStatus(results: TravelDashboardView[]) {
  if (!results.length) return "";
  const available = results.filter(hasTravelData);
  if (!available.length) return results.length === 2
    ? "Nie udało się pobrać danych dla żadnego z miast. Sprawdź nazwy i spróbuj ponownie."
    : "Nie udało się pobrać danych podróży. Spróbuj ponownie.";
  if (available.length < results.length) return "Dane są dostępne tylko dla jednego miasta. Sprawdź nazwy i spróbuj ponownie.";
  if (available.some((city) => missingTravelSources(city).length)) return "Dane podróży są niepełne. Sprawdź, których informacji brakuje.";
  return "Dane podróży są gotowe.";
}

export async function readTravelEvents(body: ReadableStream<Uint8Array<ArrayBuffer>>, onEvent: (event: TravelDashboardEvent) => void) {
  return readNdjsonEvents(body, onEvent);
}
