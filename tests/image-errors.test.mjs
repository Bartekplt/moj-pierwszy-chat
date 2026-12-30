import assert from "node:assert/strict";
import test from "node:test";
import { APICallError, NoImageGeneratedError } from "ai";
import { createImageTool, generatePicture, validateImagePrompt } from "../lib/server/image-generation.ts";
import { createChatTask } from "../lib/server/chat-task.ts";
import { classifyImageError } from "../lib/server/image-errors.ts";
import { imageFailureMessages, publicImageError } from "../lib/image-errors.ts";
import { imageFailureToShow } from "../lib/images.ts";

test("grafika w czacie może wrócić po 10 sekundach, a po 45 sekundach żądanie jest przerywane bez ponowienia", async t => {
  const timers = [];
  t.mock.method(AbortSignal, "timeout", ms => {
    const controller = new AbortController();
    timers.push({ ms, controller });
    return controller.signal;
  });
  const expire = elapsed => {
    for (const { ms, controller } of timers) {
      if (ms <= elapsed) controller.abort(new DOMException("Koniec czasu", "TimeoutError"));
    }
  };
  const logged = Promise.withResolvers();
  t.mock.method(console, "warn", (_name, info) => logged.resolve(info.code));
  const png = "data:image/png;base64,iVBORw0KGgo=";
  let calls = 0;
  let requestSignal;
  t.mock.method(globalThis, "fetch", async (_url, { signal }) => {
    calls++;
    requestSignal = signal;
    expire(44_999);
    signal.throwIfAborted();
    if (calls === 2) {
      expire(45_000);
      signal.throwIfAborted();
    }
    return Response.json({ choices: [{ message: { images: [{ image_url: { url: png } }] } }] });
  });
  function run() {
    timers.length = 0;
    const { signal } = new AbortController();
    const task = createChatTask(signal, performance.now());
    const tools = task.limitTools({ generujObraz: createImageTool("test-only-key", signal) });
    return tools.generujObraz.execute({ prompt: "Plecak" }, { toolCallId: "image", messages: [] });
  }
  assert.equal((await run()).url, png);
  await assert.rejects(run(), { message: imageFailureMessages.timeout });
  assert.equal(requestSignal.aborted, true);
  // Czat może zwrócić błąd wcześniej niż dostawca zakończy przerwane żądanie.
  assert.equal(await logged.promise, "timeout");
  assert.equal(calls, 2);
});

test("opis błędu obrazu nie wymaga znajomości ustawień usługi", () => {
  for (const message of Object.values(imageFailureMessages)) {
    assert.doesNotMatch(message, /OpenRouter|Vercel|API_KEY|\.env|serwer/i);
  }
});

test("błędy OpenRouter mają właściwe polskie komunikaty i bezpieczne logi", async () => {
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...items) => warnings.push(items);
  try {
    for (const [status, code] of [[400, "configuration"], [401, "authentication"], [402, "credits"],
      [403, "access"], [404, "unavailable"], [429, "rate_limit"], [503, "unavailable"], [504, "timeout"]]) {
      globalThis.fetch = async () => Response.json({ error: { message: "SECRET-UPSTREAM-DETAIL" } }, { status });
      await assert.rejects(generatePicture({ apiKey: "SECRET-TEST-KEY", prompt: "PRIVATE-TEST-PROMPT", signal: new AbortController().signal }),
        (error) => error.code === code && error.httpStatus === status && error.message === imageFailureMessages[code]);
    }
    assert.equal(warnings.length, 8);
    assert.deepEqual(warnings[2][1].code, "credits");
    assert.ok(!JSON.stringify(warnings).includes("SECRET"));
    assert.ok(!JSON.stringify(warnings).includes("PRIVATE-TEST-PROMPT"));
  } finally { console.warn = originalWarn; }
});

test("odmowa, błąd w HTTP 200 i brak obrazu są rozróżniane", async () => {
  for (const [payload, code] of [
    [{ error: { code: 402, message: "SECRET" } }, "credits"],
    [{ choices: [{ message: { refusal: "SECRET" } }] }, "refused"],
    [{ choices: [{ finish_reason: "content_filter", message: {} }] }, "refused"],
    [{ choices: [{ message: { content: "Tekst zamiast obrazu" } }] }, "empty"],
  ]) {
    globalThis.fetch = async () => Response.json(payload);
    await assert.rejects(generatePicture({ apiKey: "test-only-key", prompt: "Kot", signal: new AbortController().signal }),
      (error) => error.code === code && !error.message.includes("SECRET"));
  }
});

test("opakowany błąd SDK zachowuje kod, a przeglądarka nie wyświetla nieznanej treści błędu", () => {
  const failure = classifyImageError(new NoImageGeneratedError({ cause: new APICallError({
    message: "SECRET", url: "https://openrouter.ai/api/v1/chat/completions", requestBodyValues: {}, statusCode: 402,
  }) }));
  assert.equal(failure.code, "credits");
  assert.equal(publicImageError(failure.message), imageFailureMessages.credits);
  assert.equal(publicImageError("SECRET-UPSTREAM-DETAIL"), imageFailureMessages.unknown);
});

test("opis zgłoszonego wnętrza mieści się w limicie narzędzia", () => {
  assert.equal(validateImagePrompt({ prompt: "Wygeneruj wnętrze salonu z kuchnią i jadalnia o powierzchni około 50 m2 o wysokości sufitu około 2,6m w stylu trochę paryskiej kamienicy, trochę mid-century modern a trochę w stylu willi modernistycznych z lat 20" }).success, true);
});

const failedImage = { type: "tool-generujObraz", toolCallId: "failed", state: "output-error", input: { prompt: "Wnętrze" }, errorText: imageFailureMessages.input };
const successfulImage = { type: "tool-generujObraz", toolCallId: "success", state: "output-available", input: { prompt: "Wnętrze" }, output: {
  url: "data:image/png;base64,AAAA", mediaType: "image/png", modelId: "test/image-model",
} };

test("przejściowy błąd narzędzia nie jest pokazywany jako wynik w trakcie pracy agenta", () => {
  assert.equal(imageFailureToShow([failedImage], 0, true), null);
  assert.equal(imageFailureToShow([failedImage], 0, false), imageFailureMessages.input);
});

test("udana ponowna próba usuwa wcześniejszy błąd z widoku odpowiedzi", () => {
  assert.equal(imageFailureToShow([failedImage, successfulImage], 0, false), null);
  assert.equal(imageFailureToShow([failedImage, successfulImage], 0, true), null);
});

test("późniejsza nieudana operacja nadal pokazuje błąd, jeśli nie została naprawiona", () => {
  assert.equal(imageFailureToShow([successfulImage, failedImage], 1, false), imageFailureMessages.input);
});
