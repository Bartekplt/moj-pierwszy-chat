import { readNdjsonEvents } from "./ndjson.ts";
import type { TravelDashboardEvent } from "./server/travel-dashboard.ts";

export const travelStreamType = "application/x-ndjson";

export const travelCardSources = {
  weather: "Open-Meteo",
  currency: "Narodowy Bank Polski",
  holidays: "Nager.Date",
  wiki: "Wikipedia (PL)",
  time: "Zegar systemowy · strefy IANA",
  msz: "MSZ · Odyseusz",
} as const;

export async function readTravelEvents(body: ReadableStream<Uint8Array<ArrayBuffer>>, onEvent: (event: TravelDashboardEvent) => void) {
  return readNdjsonEvents(body, onEvent);
}
