import "server-only";
import { reserveProviderBudget } from "./provider-budget.ts";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateText } from "ai";
import type { BriefingSources, BriefingStatus } from "../briefing.ts";
import { getBriefingModelId } from "../model.ts";
import { briefingStore, BriefingError, type BriefingTrigger } from "./briefing-store.ts";
import { toolTimeoutMs } from "./chat-task.ts";
import { getCurrencyRate } from "./nbp-rates.ts";
import { findCity, getCityForecast, getGoogleNews } from "./public-data.ts";

const newsTopics = ["sztuczna inteligencja w małych firmach", "nowości w AI", "wiadomości literackie"];
const city = "Piekary Śląskie";
const sentences = new Intl.Segmenter("pl", { granularity: "sentence" });

export async function createMorningBriefing(trigger: BriefingTrigger, signal: AbortSignal, startedAt = new Date()) {
  const store = briefingStore();
  const createdAt = startedAt.toISOString();
  if (trigger === "cron") {
    const existing = await store.findCron(createdAt, signal);
    if (existing) return { status: existing.status, createdAt: existing.created_at, alreadyExists: true as const };
  }
  const sourceSignal = AbortSignal.any([signal, AbortSignal.timeout(toolTimeoutMs)]);
  const weatherPromise = findCity(city, "PL", sourceSignal)
    .then((location) => "blad" in location ? location : getCityForecast(location.place, undefined, sourceSignal));
  const [forecast, eurRate, usdRate, feeds] = await Promise.all([
    weatherPromise,
    getCurrencyRate({ waluta: "EUR" }, sourceSignal),
    getCurrencyRate({ waluta: "USD" }, sourceSignal),
    Promise.all(newsTopics.map(async (topic) => ({ topic, result: await getGoogleNews(topic, sourceSignal) }))),
  ]);

  const missing: string[] = [];
  let weather: BriefingSources["weather"]["data"] = null;
  if ("blad" in forecast) {
    missing.push(`Pogoda (Open-Meteo, ${city}): ${forecast.blad}`);
  } else {
    const { warunki, temperaturaMinC, temperaturaMaxC, prawdopodobienstwoOpadowProc } = forecast;
    if (warunki === null && temperaturaMinC === null && temperaturaMaxC === null && prawdopodobienstwoOpadowProc === null) {
      missing.push(`Pogoda (Open-Meteo, ${city}): brak wartości w prognozie.`);
    } else {
      weather = {
        city: forecast.miasto, dataDate: forecast.data, fetchedAt: forecast.pobrano, conditions: warunki,
        minC: temperaturaMinC, maxC: temperaturaMaxC, precipitationChance: prawdopodobienstwoOpadowProc,
      };
      if (temperaturaMinC === null) missing.push("Pogoda (Open-Meteo): brak temperatury minimalnej.");
      if (temperaturaMaxC === null) missing.push("Pogoda (Open-Meteo): brak temperatury maksymalnej.");
      if (prawdopodobienstwoOpadowProc === null) missing.push("Pogoda (Open-Meteo): brak prawdopodobieństwa opadów.");
    }
  }

  function currencySource(currency: "EUR" | "USD", result: typeof eurRate): BriefingSources["eur"] {
    if ("blad" in result || !result.dataKursu || !result.tabela) {
      const reason = "blad" in result ? result.blad : "Brak daty lub tabeli kursu.";
      missing.push(`Kurs ${currency} (NBP): ${reason}`);
      return { provider: "NBP", data: null };
    }
    return { provider: "NBP", data: {
      dataDate: result.dataKursu, fetchedAt: result.pobrano, ratePLN: result.kursPLN, table: result.tabela,
    } };
  }
  const eur = currencySource("EUR", eurRate);
  const usd = currencySource("USD", usdRate);

  const articles = feeds.flatMap(({ topic, result }) => {
    if ("blad" in result) {
      missing.push(`Prasówka (${topic}): ${result.blad}`);
      return [];
    }
    if (!result.articles.length) missing.push(`Prasówka (${topic}): brak wiadomości z ostatnich 7 dni.`);
    return result.articles;
  }).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const seen = new Set<string>();
  const news = articles.filter(({ url }) => {
    if (seen.has(url)) return false;
    seen.add(url);
    return true;
  }).slice(0, 3);

  const sources: BriefingSources = { version: 1, weather: { provider: "Open-Meteo", data: weather }, eur, usd, news, missing };
  let status: BriefingStatus = missing.length ? "częściowy" : "ok";
  let content = "Brak danych liczbowych do podsumowania pogody i kursów.";
  if (!weather && !eur.data && !usd.data && !news.length) {
    status = "błąd";
    content = ["Nie udało się przygotować briefingu. Żadne źródło nie dostarczyło danych.", ...missing].join("\n");
  } else {
    const facts = {
      temperaturaMinimalnaC: weather?.minC ?? null,
      temperaturaMaksymalnaC: weather?.maxC ?? null,
      prawdopodobienstwoOpadowProc: weather?.precipitationChance ?? null,
      kursEURwPLN: eur.data?.ratePLN ?? null,
      kursUSDwPLN: usd.data?.ratePLN ?? null,
    };
    const values = Object.values(facts).filter((value) => value !== null);
    if (values.length) {
      try {
        content = await summarizeNumbers(facts, values, signal);
      } catch (error) {
        if (status !== "częściowy" || signal.aborted || !(error instanceof BriefingError) || error.status !== 502) throw error;
        content = "Nie udało się wygenerować podsumowania. Dostępne dane podajemy poniżej.";
      }
    }
  }

  const saved = await store.save(
    { created_at: createdAt, status, content, trigger_type: trigger, sources },
    AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
  );
  if (!saved) {
    const existing = await store.findCron(createdAt, signal);
    if (!existing) throw new BriefingError("Nie udało się potwierdzić zapisu dzisiejszego briefingu.", 502);
    return { status: existing.status, createdAt: existing.created_at, alreadyExists: true as const };
  }
  return { status, content, sources, createdAt, alreadyExists: false as const };
}

async function summarizeNumbers(facts: Record<string, number | null>, values: number[], signal: AbortSignal) {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = getBriefingModelId();
  if (!apiKey) throw new BriefingError("Brakuje zmiennej OPENROUTER_API_KEY.", 503);
  if (!model) throw new BriefingError("Brakuje zmiennej OPENROUTER_BRIEFING_MODEL lub OPENROUTER_MODEL.", 503);

  const minSentences = values.length >= 4 ? 4 : 1;
  const maxSentences = values.length >= 4 ? 5 : values.length;
  const denied = await reserveProviderBudget("briefing", Buffer.byteLength(JSON.stringify(facts)) + 1536);
  if (denied) throw new BriefingError(denied.error, denied.status);
  const { text, finishReason } = await generateText({
    model: createOpenRouter({ apiKey }).chat(model),
    instructions: "Napisz poranne podsumowanie liczb po polsku jako zwykły tekst. " +
      `Liczba pełnych zdań: od ${minSentences} do ${maxSentences}. ` +
      "Podawaj wyłącznie dostarczone wartości i ich jednostki. Pomijaj pola bez wartości. " +
      "Zapisuj liczby cyframi, bez zaokrąglania ani obliczeń. Nie przewiduj skutków, nie dodawaj ocen, porad, porównań, dat ani linków. " +
      "Kurs w PLN oznacza cenę jednej jednostki danej waluty.",
    prompt: JSON.stringify(facts),
    abortSignal: signal,
    timeout: 35_000,
    maxOutputTokens: 512,
    maxRetries: 0,
  }).catch(() => {
    throw new BriefingError("Nie udało się wygenerować podsumowania briefingu.", 502);
  });

  const summary = text.trim();
  const sentenceCount = [...sentences.segment(summary)].length;
  const outputNumbers = summary.match(/[−-]?\d+(?:[.,]\d+)?/gu) ?? [];
  const allowedNumbers = new Set(values);
  if (facts.kursEURwPLN !== null || facts.kursUSDwPLN !== null) allowedNumbers.add(1);
  const unsupportedNumber = outputNumbers.some((number) => !allowedNumbers.has(Number(number.replace("−", "-").replace(",", "."))));
  if (finishReason !== "stop" || sentenceCount < minSentences || sentenceCount > maxSentences ||
      !outputNumbers.length || unsupportedNumber || /https?:\/\/|www\./i.test(summary)) {
    throw new BriefingError("Model zwrócił nieprawidłowe podsumowanie briefingu.", 502);
  }
  return summary;
}
