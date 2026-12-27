import { z } from "zod";

export const briefingTimeZone = "Europe/Warsaw";

export type BriefingStatus = "ok" | "częściowy" | "błąd";

const sourceDates = { dataDate: z.iso.date(), fetchedAt: z.iso.datetime() };
const rateSource = z.object({
  provider: z.literal("NBP"),
  data: z.object({ ...sourceDates, ratePLN: z.number(), table: z.enum(["A", "B"]) }).nullable(),
});

const briefingSourcesSchema = z.object({
  version: z.literal(1),
  weather: z.object({
    provider: z.literal("Open-Meteo"),
    data: z.object({
      ...sourceDates,
      city: z.string(),
      conditions: z.string().nullable(),
      minC: z.number().nullable(),
      maxC: z.number().nullable(),
      precipitationChance: z.number().nullable(),
    }).nullable(),
  }),
  eur: rateSource,
  usd: rateSource,
  news: z.array(z.object({
    title: z.string(), publisher: z.string(), publishedAt: z.iso.datetime(), url: z.string(),
  })),
  missing: z.array(z.string()),
});

export type BriefingSources = z.infer<typeof briefingSourcesSchema>;

const dateFormat = new Intl.DateTimeFormat("pl-PL", { dateStyle: "long", timeZone: briefingTimeZone });
const timestampFormat = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "long", timeStyle: "short", timeZone: briefingTimeZone,
});
const hourFormat = new Intl.DateTimeFormat("pl-PL", { timeStyle: "short", timeZone: briefingTimeZone });

export function formatBriefingTime(timestamp: string, timeOnly = false) {
  const format = timeOnly ? hourFormat : timestampFormat;
  return `${format.format(new Date(timestamp))} (${briefingTimeZone})`;
}

const numbers = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 20 });

export function formatBriefing(briefing: { content: string; status: BriefingStatus; sources: unknown }) {
  // Starsze wpisy zawierają kompletny tekst, łącznie z linkami.
  const parsed = briefingSourcesSchema.safeParse(briefing.sources);
  if (!parsed.success || briefing.status === "błąd") return briefing.content;

  const sources = parsed.data;
  const lines: string[] = [];
  const { data: weather, provider } = sources.weather;
  if (weather) {
    const values = [
      weather.conditions,
      weather.minC === null ? null : `min. ${numbers.format(weather.minC)} °C`,
      weather.maxC === null ? null : `maks. ${numbers.format(weather.maxC)} °C`,
      weather.precipitationChance === null ? null : `szansa opadów ${numbers.format(weather.precipitationChance)}%`,
    ].filter((value) => value !== null);
    lines.push(`Pogoda, ${weather.city} — ${provider}, prognoza na ${dateFormat.format(new Date(weather.dataDate))}, pobrano ${formatBriefingTime(weather.fetchedAt)}.\n${values.join(", ")}`);
  }
  for (const [currency, source] of [["EUR", sources.eur], ["USD", sources.usd]] as const) {
    if (!source.data) continue;
    const { ratePLN, dataDate, fetchedAt, table } = source.data;
    lines.push(`1 ${currency} = ${numbers.format(ratePLN)} PLN — ${source.provider}, tabela ${table}, kurs z ${dateFormat.format(new Date(dataDate))}, pobrano ${formatBriefingTime(fetchedAt)}.`);
  }

  return [
    briefing.content,
    ...(lines.length ? ["Dane źródłowe", ...lines] : []),
    ...(sources.missing.length ? ["Brakujące dane", sources.missing.join("\n")] : []),
    ...(sources.news.length ? ["Prasówka", ...sources.news.map(({ title, publisher, publishedAt, url }) =>
      `${title} — ${publisher}, ${dateFormat.format(new Date(publishedAt))}\n${url}`)] : []),
  ].filter(Boolean).join("\n\n");
}
