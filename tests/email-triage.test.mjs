import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { POST as triage } from "../app/api/email-triage/route.ts";
import { isTriageBatch, summarizeTriage, updateTriage } from "../lib/email-triage.ts";
import { cookieForSession, initializeAuth, mockUsageFetch } from "./supabase-auth-fixture.mjs";

await initializeAuth();
process.env.SUPABASE_SECRET_KEY = "test-only-supabase-secret";

const origin = "http://localhost";

function request(text, from = origin) {
  return new Request(origin + "/api/email-triage", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: from, Cookie: cookieForSession() },
    body: JSON.stringify({ text }),
  });
}

test("wyniki sortowania wymagają osobnego numeru i poprawnego szkicu albo błędu dla każdego maila", () => {
  const email = { sender: "Ola", subject: "Wymiana", category: "inne", priority: "wysoki",
    draft: "Jutro wyślemy szczegóły.", reason: "Pilna sprawa.", sources: [] };
  const failed = { number: 1, error: "Spróbuj ponownie." };
  assert.equal(isTriageBatch([{ number: 2, email }, failed]), true);
  assert.equal(isTriageBatch([{ number: 1, email }, failed]), false);
  assert.equal(isTriageBatch([{ number: 3, email }, failed]), false);
  assert.equal(isTriageBatch([{ number: 1, email: { ...email, draft: "  " } }]), false);
  assert.equal(isTriageBatch([null]), false);
  assert.equal(isTriageBatch([]), false);
});

test("ponowienie sortowania zachowuje szkic tylko dla maila bez nowego wyniku", () => {
  const first = { number: 1, email: { priority: "wysoki", draft: "Wymiana" } };
  const second = { number: 2, email: { priority: "średni", draft: "Zwrot" } };
  const failed = { number: 1, error: "Spróbuj ponownie." };
  const updated = { number: 2, email: { priority: "niski", draft: "Potwierdzenie zwrotu" } };
  const retry = updateTriage([first, second], [updated, failed]);
  assert.deepEqual(retry, [updated, { ...failed, previous: first.email }]);
  assert.equal(summarizeTriage(retry).completed, 1);
  assert.deepEqual(updateTriage(retry, [updated, failed]), retry);
  assert.deepEqual(updateTriage(retry, [first, second]), [first, second]);
  assert.deepEqual(updateTriage([], [failed]), [failed]);
});

test("brak wyników sortowania nie oznacza zera w każdym priorytecie", () => {
  const failed = [1, 2].map(number => ({ number, error: "Nie udało się posortować maila." }));
  assert.deepEqual(summarizeTriage(failed), { completed: 0, missing: 2, priorities: [] });
});

test("priorytety obejmują tylko przeanalizowane wiadomości", () => {
  const emails = [1, 2].map(number => ({ number, email: { priority: "średni" } }));
  const priorities = [
    { priority: "wysoki", count: 0 },
    { priority: "średni", count: 2 },
    { priority: "niski", count: 0 },
  ];
  assert.deepEqual(summarizeTriage(emails), { completed: 2, missing: 0, priorities });
  assert.deepEqual(summarizeTriage([...emails, { number: 3, error: "Za długi mail." }]),
    { completed: 2, missing: 1, priorities });
});

test("triage odczytuje bazę przed modelem, sprawdza cytaty i sortuje stabilnie mimo błędu maila", async (t) => {
  const hook = registerHooks({ resolve(specifier, context, next) {
    return specifier === "server-only"
      ? { shortCircuit: true, url: "data:text/javascript,export%20%7B%7D" }
      : next(specifier, context);
  } });
  t.after(() => hook.deregister());

  const config = {
    OPENROUTER_API_KEY: "test-key",
    OPENROUTER_MODEL: "test-model",
    OPENROUTER_EMBEDDING_MODEL: "test-embedding-model",
  };
  const oldConfig = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
  Object.assign(process.env, config);
  t.after(() => {
    for (const [key, value] of Object.entries(oldConfig)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const first = "Temat A\nW tekście jest --- i linia poniżej.\n ---";
  const messages = [first, "Temat B", "Temat C\nJaki jest koszt dostawy i termin?", "Temat D\nJakie są zasady?", "Temat E\nJaka jest cena zestawu?"];
  const quote = "Dostawa standardowa kosztuje 14 zł.";
  const upcoming = new Set();
  const calls = [];
  let catalogs = 0;
  t.mock.method(globalThis, "fetch", mockUsageFetch(async (url, options) => {
    const { pathname } = new URL(url);
    if (pathname === "/rest/v1/documents") {
      catalogs++;
      return Response.json([{ id: "1", title: "Informacje o dostawie", chunks: [{ content: quote }] }]);
    }
    const payload = JSON.parse(options.body);
    if (pathname === "/api/v1/embeddings") {
      const query = Array.isArray(payload.input) ? payload.input[0] : payload.input;
      const index = messages.findIndex((message) => message.trim() === query);
      assert.notEqual(index, -1);
      const embedding = Array(1536).fill(0);
      embedding[0] = index;
      return Response.json({ object: "list", model: "test-embedding-model", data: [{ object: "embedding", index: 0, embedding }] });
    }
    if (pathname === "/rest/v1/rpc/match_chunks") {
      const index = JSON.parse(payload.query_embedding)[0];
      upcoming.add(index);
      return Response.json(index === 3 ? [] : [
        { id: "2", document_id: "1", title: "Informacje o dostawie", content: quote, similarity: 0.9 },
      ]);
    }

    assert.equal(pathname, "/api/v1/chat/completions");
    const { email, fragments } = JSON.parse(payload.messages.at(-1).content);
    calls.push(email);
    const index = messages.indexOf(email);
    assert.ok(upcoming.delete(index), "najpierw zakończono wyszukiwanie dla tego maila");
    const schema = payload.response_format.json_schema;
    assert.equal(schema.strict, true);
    assert.equal(schema.schema.additionalProperties, false);
    assert.deepEqual(schema.schema.properties.category.enum, [
      "produkty i oferta", "zamówienia i dostawa", "płatności i faktury", "zwroty i reklamacje", "inne",
    ]);
    const instructions = payload.messages[0].content.map(({ text }) => text).join("\n");
    assert.match(instructions, /e-commerce z suplementami diety dla ludzi i zwierząt/u);
    assert.match(instructions, /priorytet wysoki.*niepokojące objawy.*24 godzin/u);
    assert.match(instructions, /priorytet niski.*ogólnym pytaniu o ofertę/u);
    assert.equal(payload.tools, undefined);

    const draft = schema.schema.properties.draft.enum.at(-1);
    const missingDeadline = { detail: "termin dostawy", reference: null, quote: null };
    const byIndex = [
      [],
      [],
      [{ detail: "koszt dostawy", reference: fragments[0]?.reference, quote }, missingDeadline],
      [{ detail: "zasady zwrotu", reference: null, quote: null }],
      [{ detail: "cena zestawu", reference: fragments[0]?.reference, quote: "Dostawa standardowa kosztuje 140 zł." }],
    ];
    const result = {
      subject: email.split("\n")[0],
      category: ["inne", "płatności i faktury", "zamówienia i dostawa", "zwroty i reklamacje", "produkty i oferta"][index],
      priority: ["niski", "niski", "wysoki", "wysoki", "średni"][index],
      reason: "Wiadomość zawiera prośbę klienta.",
      draft: index === 1 ? "Potwierdzamy zwrot pieniędzy." : draft,
      knowledge: byIndex[index],
    };
    return Response.json({
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(result) } }],
    });
  }));

  const excess = Array(11).fill("Mail").join("\n---\n");
  assert.equal((await triage(request(excess))).status, 400);
  assert.equal((await triage(request("---\n---"))).status, 400);
  assert.equal((await triage(request("Mail", "https://obca.example"))).status, 403);
  assert.deepEqual(calls, []);

  const response = await triage(request(messages.join("\r\n---\r\n")));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(calls.map((email) => email.replace(/\r\n/gu, "\n")).toSorted(), messages.toSorted());
  assert.equal(catalogs, 1);
  const { items } = await response.json();
  assert.deepEqual(items.map(({ number }) => number), [3, 4, 5, 1, 2]);
  assert.equal(items[0].email.category, "zamówienia i dostawa");
  assert.deepEqual(items[0].email.sources, ["Informacje o dostawie"]);
  assert.match(items[0].email.draft, /Dostawa standardowa kosztuje 14 zł/u);
  assert.match(items[0].email.draft, /\[DO UZUPEŁNIENIA: termin dostawy\]/u);
  assert.match(items[1].email.draft, /\[DO UZUPEŁNIENIA: zasady zwrotu\]/u);
  assert.deepEqual(items[1].email.sources, []);
  assert.match(items[2].email.draft, /\[DO UZUPEŁNIENIA: cena zestawu\]/u);
  assert.doesNotMatch(items[2].email.draft, /140 zł/u);
  assert.deepEqual(items[2].email.sources, []);
  assert.match(items[3].email.draft, /doprecyzować.*\n\nZespół obsługi$/u);
  assert.match(items[4].error, /Nie udało się uzyskać/u);
});
