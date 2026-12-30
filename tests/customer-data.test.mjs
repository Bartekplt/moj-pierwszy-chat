import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after } from "node:test";
import { POST as triage } from "../app/api/email-triage/route.ts";
import { POST as upload } from "../app/api/upload/route.ts";
import { customerMessageForModel, hasPrivateDocumentData, maskCustomerContacts } from "../lib/server/customer-data.ts";
import { createSpreadsheetTool } from "../lib/server/spreadsheet-tool.ts";
import { cookieForSession, initializeAuth, mockUsageFetch } from "./supabase-auth-fixture.mjs";

await initializeAuth();
Object.assign(process.env, {
  ADMIN_EMAILS: "example@example.test",
  SUPABASE_SECRET_KEY: "test-only-supabase-secret",
  OPENROUTER_API_KEY: "test-key",
  OPENROUTER_MODEL: "test/chat",
  OPENROUTER_EMBEDDING_MODEL: "test/embedding",
});
const hook = registerHooks({ resolve(specifier, context, next) {
  return specifier === "server-only"
    ? { shortCircuit: true, url: "data:text/javascript,export%20%7B%7D" }
    : next(specifier, context);
} });
after(() => hook.deregister());

const pesel = "PESEL: 00000000000";
const contact = "Telefon klienta: +48 555 012 345";
const store = "Kontakt do sklepu: sklep@example.test, tel. +48 (22) 555 01 10.";

function request(path, body) {
  return new Request("http://localhost/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost", Cookie: cookieForSession() },
    body: JSON.stringify(body),
  });
}

function embeddings(input) {
  const data = [input].flat().map((_, index) => ({ object: "embedding", index, embedding: Array(1536).fill(0) }));
  return Response.json({ object: "list", model: "test/embedding", data, usage: { prompt_tokens: 10, total_tokens: 10 } });
}

function answer(payload, subject = "Zwrot") {
  const result = {
    subject, category: "zwroty i reklamacje", priority: "średni", reason: "Klient pyta o zwrot.",
    draft: payload.response_format.json_schema.schema.properties.draft.enum.at(-1), knowledge: [],
  };
  return Response.json({
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(result) } }],
    usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
  });
}

test("filtr rozróżnia telefon, numer zamówienia i kontakt firmowy", () => {
  assert.equal(maskCustomerContacts("klient+test@example.test, +48 (22) 555 01 10, 555-012-345"), "[e-mail], [telefon], [telefon]");
  assert.equal(maskCustomerContacts("Zamówienie nr 123456789"), "Zamówienie nr 123456789");
  assert.equal(customerMessageForModel("Od: Test\nGdzie jest zamówienie nr ABC-123?"), "Gdzie jest zamówienie nr [numer zamówienia]?");
  assert.ok(hasPrivateDocumentData(contact));
  assert.ok(hasPrivateDocumentData("Od: Klient <klient@example.test>"));
  assert.ok(hasPrivateDocumentData("E-mail klienta:\nklient@example.test"));
  assert.equal(hasPrivateDocumentData("Biuro obsługi klienta: sklep@example.test"), false);
  assert.equal(hasPrivateDocumentData(store), false);
});

test("wynik z arkusza dla modelu ukrywa PESEL i kontakt klienta", () => {
  const tool = createSpreadsheetTool(new Request("http://localhost"), {}, undefined, new Set());
  const read = value => tool.toModelOutput({ output: { wiersze: [[value]] } }).value;
  assert.doesNotMatch(read(pesel), /00000000000/);
  assert.doesNotMatch(read("klient@example.test"), /example/);
  assert.equal(JSON.parse(read(125.5)).wiersze[0][0], 125.5);
});

test("odrzucone maile i dokumenty nie dochodzą do bazy wiedzy ani modeli, a dziennik pomija treść", async t => {
  const other = [], audit = [];
  t.mock.method(globalThis, "fetch", mockUsageFetch(async url => {
    other.push(new URL(url).pathname);
    return Response.json([]);
  }, undefined, (url, method, values) => audit.push(values)));
  const response = await triage(request("email-triage", { text: "Temat: sprawa prywatna\n" + pesel }));
  assert.match((await response.json()).items[0].error, /Usuń numer PESEL/);
  for (const [title, content] of [[pesel, "Treść"], ["Zwroty", "a".repeat(285) + " " + pesel], ["Zwroty", contact]]) {
    const result = await upload(request("upload", { title, content, chunkingMode: "fixed" }));
    assert.equal(result.status, 422);
    assert.match((await result.json()).error, /Usuń/);
  }
  assert.deepEqual(other, []);
  assert.equal(audit.filter(row => row.endpoint?.startsWith("no-model:")).length, 4);
  assert.doesNotMatch(JSON.stringify(audit), /00000000000|555 012|sprawa prywatna/);
});

test("błędny mail nie zatrzymuje partii, dane adresowe i dawne prywatne źródła nie trafiają do modeli", async t => {
  const payloads = [], queries = [];
  t.mock.method(globalThis, "fetch", mockUsageFetch(async (url, opts) => {
    const path = new URL(url).pathname;
    if (path === "/rest/v1/documents") return Response.json([
      { id: "1", title: "Zwroty", chunks: [{ content: store }] },
      { id: "2", title: pesel, chunks: [] },
    ]);
    const data = JSON.parse(opts.body);
    if (path === "/api/v1/embeddings") {
      queries.push(...[data.input].flat());
      return embeddings(data.input);
    }
    if (path === "/rest/v1/rpc/match_chunks") return Response.json([
      { id: "4", document_id: "1", title: "Zwroty", content: contact, similarity: 0.99 },
      { id: "5", document_id: "2", title: pesel, content: "Starszy wpis", similarity: 0.98 },
      { id: "6", document_id: "1", title: "Zwroty", content: store, similarity: 0.97 },
    ]);
    assert.equal(path, "/api/v1/chat/completions");
    payloads.push(JSON.parse(data.messages.at(-1).content));
    return answer(data);
  }));
  const sender = "Osoba testowa <klient@example.test>";
  const text = [pesel, "---", "Od: " + sender, "Do: Dział obsługi", "Temat: Zwrot", "Zwrot? klient@example.test, 555 012 345."].join("\r\n");
  const { items } = await (await triage(request("email-triage", { text }))).json();
  assert.equal(items[0].number, 2);
  assert.equal(items[0].email.sender, sender);
  assert.match(items[1].error, /PESEL/);
  assert.equal(payloads.length, 1);
  assert.deepEqual(queries, [payloads[0].email]);
  assert.match(queries[0], /Zwrot.*\[e-mail\], \[telefon\]/);
  assert.doesNotMatch(JSON.stringify(payloads), /00000000000|Osoba testowa|Dział obsługi|klient@example|555 012|Starszy wpis/);
  assert.deepEqual(payloads[0].fragments.map(f => f.treśćDokumentu), [store]);
});

test("pusty katalog pomija wyszukiwanie, a odpowiedź modelu z PESEL-em jest odrzucona", async t => {
  const paths = [];
  t.mock.method(globalThis, "fetch", mockUsageFetch(async (url, opts) => {
    const path = new URL(url).pathname;
    paths.push(path);
    if (path === "/rest/v1/documents") return Response.json([]);
    return answer(JSON.parse(opts.body), pesel);
  }));
  const result = await (await triage(request("email-triage", { text: "Czy mogę zwrócić zakup?" }))).json();
  assert.deepEqual(paths, ["/rest/v1/documents", "/api/v1/chat/completions"]);
  assert.ok(result.items[0].error);
  assert.doesNotMatch(JSON.stringify(result), /00000000000/);
});

test("import zachowuje kontakt do sklepu i przy uzupełnianiu omija całą partię z danymi prywatnymi", async t => {
  const embedded = [], updated = [], staged = [];
  const pages = new Map([
    [null, [{ id: "1", content: pesel }]],
    ["gt.1", [{ id: "2", content: contact }, { id: "3", content: "Zwroty do 30 dni." }]],
    ["gt.3", []],
  ]);
  t.mock.method(globalThis, "fetch", mockUsageFetch(async (url, opts) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === "/api/v1/embeddings") {
      const { input } = JSON.parse(opts.body);
      embedded.push(...[input].flat());
      return embeddings(input);
    }
    if (pathname === "/rest/v1/chunks") {
      if (opts.method === "GET") {
        const key = searchParams.get("id");
        const rows = pages.get(key);
        pages.delete(key);
        return Response.json(rows);
      }
      updated.push(searchParams.get("id"));
    }
    if (pathname === "/rest/v1/knowledge_upload_chunks" && opts.method === "POST") {
      staged.push(...JSON.parse(opts.body).map(row => row.content));
    }
    if (pathname === "/rest/v1/rpc/commit_knowledge_upload") return Response.json(true);
    return Response.json([]);
  }));
  const result = await upload(request("upload", { title: "Zwroty", content: store }));
  assert.equal(result.status, 201);
  assert.deepEqual(embedded, [store, "Zwroty do 30 dni."]);
  assert.deepEqual(staged, [store]);
  assert.deepEqual(updated, ["eq.3"]);
  assert.equal(pages.size, 0);
});
