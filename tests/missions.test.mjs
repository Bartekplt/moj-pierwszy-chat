import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { missionResultText } from "../lib/mission-text.ts";
import { requestUser } from "../lib/server/auth.ts";
import { inventoryMissionId, missions } from "../lib/missions.ts";
import { DELETE as deleteMissionRun } from "../app/api/misje/[id]/route.ts";
import { POST as runMission } from "../app/api/misje/route.ts";
import { authUrl, cookieForSession, defaultUserId, initializeAuth, mockUsageFetch } from "./supabase-auth-fixture.mjs";

await initializeAuth();
process.env.SUPABASE_SECRET_KEY = "test-only-supabase-secret";

const origin = "http://localhost";

function request(fields, missionId = "raport") {
  return new Request(origin + "/api/misje", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, Cookie: cookieForSession() },
    body: JSON.stringify({ missionId, fields }),
  });
}

function completion(content, annotations) {
  return Response.json({
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content, annotations } }],
  });
}

function citation(url, title) {
  return { type: "url_citation", url_citation: { url, title } };
}

function configureMockModel(t) {
  const config = { OPENROUTER_API_KEY: "test-key", OPENROUTER_MODEL: "test-model" };
  const oldConfig = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
  Object.assign(process.env, config);
  t.after(() => {
    for (const [key, value] of Object.entries(oldConfig)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

async function completedResult(response) {
  const { completedAt, ...result } = await response.json();
  assert.equal(new Date(completedAt).toISOString(), completedAt);
  return result;
}

test("Raport sprawdza numery źródeł i oddziela fakty od wniosków oraz luk w danych", async (t) => {
  configureMockModel(t);
  const sections = {
    summary: ["Perseidy to coroczny rój meteorów.", "Maksimum wypada zwykle w sierpniu.", "Widoczność zależy od warunków."],
    facts: [
      { text: "Rój ma coroczne maksimum.", source: 1 },
      { text: "Ciemne niebo pomaga w obserwacji.", source: 2 },
      { text: "Chmury pogarszają widoczność.", source: 2 },
      { text: "W czasie maksimum można obserwować meteory.", source: 1 },
    ],
    conclusions: ["Miejsce z dala od świateł będzie lepszym wyborem.", "Warto mieć zapasowy wieczór na wypadek chmur."],
    gaps: ["Dokładna godzina maksimum obserwowanego z Polski."],
  };
  const calls = [];
  let noSources = false;
  let invalidReport = false;
  let invalidCitation = false;
  t.mock.method(globalThis, "fetch", mockUsageFetch(async (input, options) => {
    assert.equal(new URL(input).pathname, "/api/v1/chat/completions");
    const payload = JSON.parse(options.body);
    calls.push(payload);
    if (payload.tools) {
      return completion("Ustalenia z wyszukiwania. W tekście może być także https://wymyslony.example/.", noSources ? [] : [
        citation("https://science.nasa.gov/perseids/", "NASA"),
        citation("https://science.nasa.gov/perseids/", "Ten sam adres"),
        citation("https://astro.example/obserwacje", "Poradnik obserwacji"),
        citation("javascript:alert(1)", "Nieprawidłowy adres"),
        citation("https://user@unsafe.example/", "Adres z nazwą użytkownika"),
      ]);
    }
    const output = invalidReport
      ? { ...sections, summary: ["Pierwsze zdanie. Drugie zdanie.", ...sections.summary.slice(1)] }
      : { ...sections };
    if (invalidCitation) output.facts = [{ ...sections.facts[0], source: 3 }, ...sections.facts.slice(1)];
    return completion(JSON.stringify(output), [citation("https://wymyslony.example/", "Link dopisany w raporcie")]);
  }));

  assert.equal((await runMission(request({ topic: "a".repeat(201) }))).status, 400);
  assert.equal((await runMission(request({ topic: " " }))).status, 400);
  assert.equal((await runMission(request({ topic: "Perseidy", other: "extra" }))).status, 400);
  assert.equal((await runMission(request({ topic: "Perseidy" }, "brak"))).status, 400);
  assert.deepEqual(calls, []);

  const result = await runMission(request({ topic: " Perseidy " }));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  const reportText = missionResultText(missions.find(({ id }) => id === "raport"), await result.clone().json());
  assert.match(reportText, /Fakty\n- Rój ma coroczne maksimum\. \[1\]/u);
  assert.match(reportText, /Czego nie udało się ustalić\n- Dokładna godzina/u);
  assert.match(reportText, /\[2\] Poradnik obserwacji — https:\/\/astro\.example\/obserwacje/u);
  assert.match(reportText, /Wykonano .* \(czas polski\)$/u);
  assert.deepEqual(await completedResult(result), {
    status: "done",
    sections,
    sources: [
      { url: "https://science.nasa.gov/perseids/", title: "NASA" },
      { url: "https://astro.example/obserwacje", title: "Poradnik obserwacji" },
    ],
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].tools, [{ type: "openrouter:web_search", engine: "native", max_results: 3 }]);
  assert.equal(calls[0].max_tool_calls, 1);
  assert.deepEqual(JSON.parse(calls[0].messages.at(-1).content), { topic: "Perseidy" });
  assert.equal(calls[1].tools, undefined);
  assert.equal(calls[1].response_format.json_schema.strict, true);
  assert.deepEqual(JSON.parse(calls[1].messages.at(-1).content).sources.map(({ number }) => number), [1, 2]);

  noSources = true;
  const empty = await runMission(request({ topic: "Niszowy temat" }));
  assert.equal(empty.status, 200);
  assert.deepEqual(await completedResult(empty), {
    status: "no-sources",
    message: "Wyszukiwanie nie zwróciło żadnych źródeł dla tego tematu.",
  });
  assert.equal(calls.length, 3);

  noSources = false;
  invalidReport = true;
  assert.equal((await runMission(request({ topic: "Perseidy" }))).status, 502);
  invalidReport = false;
  invalidCitation = true;
  assert.equal((await runMission(request({ topic: "Perseidy" }))).status, 502);
});

test("Porównanie wyszukuje każdą firmę osobno i tworzy wiersze z zatwierdzonych pól", async (t) => {
  configureMockModel(t);

  const companies = ["Alpha", "Beta", "Gamma"];
  const criteria = ["cena", "wsparcie"];
  const emailAudience = "dla trzyosobowego biura korzystającego ze wsparcia przez e-mail";
  const chatAudience = "dla zespołu potrzebującego wsparcia przez czat";
  let expectedAudience = emailAudience;
  const input = {
    company1: companies[0],
    company2: companies[1],
    company3: companies[2],
    criteria: " cena, wsparcie ",
    audience: emailAudience,
  };
  const submit = (fields = input) => runMission(request(fields, "porownanie-trzech-firm"));
  const documents = {
    Alpha: { text: "100 zł miesięcznie. Wsparcie przez e-mail.", url: "https://alpha.example/oferta" },
    Beta: { text: "210 zł miesięcznie. Wsparcie przez czat.", url: "https://beta.example/oferta" },
    Gamma: { text: "Wsparcie przez formularz.", url: "https://gamma.example/oferta" },
  };
  const searches = [];
  let structures = 0;
  let noSources = false;
  let incompleteRows = false;
  let sparseRows = false;
  let slowSearches = [];
  const originalTimeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, "timeout", (ms) => {
    if (ms !== 35_000 || slowSearches.length === 0) return originalTimeout(ms);
    const deadline = new AbortController();
    setTimeout(() => deadline.abort(new DOMException("Testowy limit wyszukiwania", "TimeoutError")), 40);
    return deadline.signal;
  });
  t.mock.method(globalThis, "fetch", mockUsageFetch(async (url, options) => {
    assert.equal(new URL(url).pathname, "/api/v1/chat/completions");
    const payload = JSON.parse(options.body);
    const prompt = JSON.parse(payload.messages.at(-1).content);
    assert.deepEqual(payload.reasoning, { effort: "low" });
    if (payload.tools) {
      assert.deepEqual(payload.tools, [{ type: "openrouter:web_search", engine: "native", max_results: 3 }]);
      assert.deepEqual(prompt, { company: prompt.company, criteria });
      searches.push(prompt.company);
      if (slowSearches.includes(prompt.company)) {
        return new Promise((_, reject) => {
          options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
        });
      }
      const { text, url } = documents[prompt.company];
      return completion(text, url && !noSources ? [citation(url, prompt.company)] : []);
    }

    structures++;
    assert.equal(prompt.audience, expectedAudience);
    assert.deepEqual(prompt.companies.map(({ name }) => name), companies);
    assert.deepEqual(prompt.criteria.map(({ criterion }) => criterion), criteria);
    assert.equal(prompt.companies[2].findings, slowSearches.includes("Gamma") ? "" : "Wsparcie przez formularz.");
    assert.equal(payload.response_format.json_schema.strict, true);
    assert.deepEqual(Object.keys(payload.response_format.json_schema.schema.properties.rows.properties), ["criterion1", "criterion2"]);

    const rows = {
      criterion1: {
        company1: { value: "100 zł miesięcznie", source: 1 },
        company2: { value: "0", source: 1 },
        company3: { value: "0 zł", source: 1 },
      },
      criterion2: {
        company1: { value: "Wsparcie przez e-mail", source: 1 },
        company2: { value: "Wsparcie przez czat", source: 1 },
        company3: sparseRows ? { value: null, source: null } : { value: "Wsparcie przez formularz", source: 1 },
      },
    };
    if (incompleteRows) delete rows.criterion2;
    return completion(JSON.stringify({
      rows,
      recommendedCompany: prompt.audience === chatAudience ? "company2" : "company1",
      decidingCriterion: "criterion2",
    }), [citation("https://wymyslony.example/", "Link dopisany w opracowaniu")]);
  }));

  for (const invalid of ["cena", "cena,,wsparcie", "a,b,c,d,e,f"]) {
    const response = await submit({ ...input, criteria: invalid });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /od 2 do 5 kryteriów/u);
  }
  assert.equal((await submit({ ...input, company2: " " })).status, 400);
  assert.equal((await submit({ ...input, audience: "a".repeat(301) })).status, 400);
  assert.deepEqual(searches, []);

  const result = await submit();
  assert.equal(result.status, 200);
  assert.deepEqual(searches.toSorted(), companies);
  assert.equal(structures, 1);
  const comparisonText = missionResultText(missions.find(({ id }) => id === "porownanie-trzech-firm"), await result.clone().json());
  assert.match(comparisonText, /Kryterium \| Alpha \| Beta \| Gamma/u);
  assert.match(comparisonText, /cena \| 100 zł miesięcznie \| brak danych \| brak danych/u);
  assert.ok(comparisonText.includes(emailAudience));
  assert.ok(comparisonText.includes("https://alpha.example/oferta"));
  assert.deepEqual(await completedResult(result), {
    status: "comparison",
    companies,
    rows: [
      { criterion: "cena", cells: ["100 zł miesięcznie", null, null] },
      { criterion: "wsparcie", cells: ["Wsparcie przez e-mail", "Wsparcie przez czat", "Wsparcie przez formularz"] },
    ],
    sources: [
      { url: "https://alpha.example/oferta", title: "Alpha" },
      { url: "https://beta.example/oferta", title: "Beta" },
      { url: "https://gamma.example/oferta", title: "Gamma" },
    ],
    recommendation: {
      company: "Alpha",
      reason: `Najlepszy wybór, jeśli zależy Ci na opcji „Wsparcie przez e-mail” w kryterium „wsparcie”, biorąc pod uwagę opis „${emailAudience}”.`,
    },
  });

  expectedAudience = chatAudience;
  const chat = await submit({ ...input, audience: chatAudience });
  assert.equal(chat.status, 200);
  const chatRecommendation = (await completedResult(chat)).recommendation;
  assert.equal(chatRecommendation.company, "Beta");
  assert.ok(chatRecommendation.reason.includes(chatAudience));

  expectedAudience = "";
  const { audience, ...withoutAudience } = input;
  const generic = await submit(withoutAudience);
  assert.equal(generic.status, 200);
  assert.doesNotMatch((await completedResult(generic)).recommendation.reason, /biorąc pod uwagę opis/u);

  expectedAudience = emailAudience;
  sparseRows = true;
  const sparse = await submit();
  assert.equal(sparse.status, 200);
  assert.deepEqual((await completedResult(sparse)).recommendation, {
    company: null,
    reason: `Dostępne dane nie dają podstaw do rekomendacji uwzględniającej opis „${emailAudience}”.`,
  });
  sparseRows = false;

  noSources = true;
  const empty = await submit();
  assert.equal(empty.status, 200);
  assert.deepEqual(await completedResult(empty), {
    status: "comparison",
    companies,
    rows: criteria.map((criterion) => ({ criterion, cells: [null, null, null] })),
    recommendation: { company: null, reason: `Dostępne dane nie dają podstaw do rekomendacji uwzględniającej opis „${emailAudience}”.` },
    sources: [],
  });
  assert.equal(structures, 4);

  noSources = false;
  slowSearches = ["Gamma"];
  const partial = await submit();
  assert.equal(partial.status, 200);
  const partialResult = await completedResult(partial);
  assert.match(partialResult.warning, /Część wyszukiwań nie zmieściła się/u);
  assert.deepEqual(partialResult.rows[1].cells, ["Wsparcie przez e-mail", "Wsparcie przez czat", null]);
  assert.equal(partialResult.sources.length, 2);
  assert.equal(partialResult.recommendation.company, null);
  slowSearches = companies;
  assert.equal((await submit()).status, 504);

  slowSearches = [];
  incompleteRows = true;
  assert.equal((await submit()).status, 502);
});

test("zapasy nadal wymagają rezerwacji limitu, także przy pustych danych", async t => {
  const reservations = [];
  t.mock.method(globalThis, "fetch", mockUsageFetch(() => assert.fail("Nie oczekiwano wywołania modelu ani zapisu"), args => {
    reservations.push(args);
    return Response.json(reservations.length === 1 ? 0 : 90);
  }));
  assert.equal((await runMission(request({ inventory: "" }, inventoryMissionId))).status, 400);
  const limited = await runMission(request({ inventory: "28.12.2026\nPlecak | 8 | 28 | 30.12.2026" }, inventoryMissionId));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "90");
  assert.equal(reservations.length, 2);
  for (const row of reservations) {
    assert.equal(row.p_user_id, defaultUserId);
    assert.equal(row.p_endpoint, "missions-inventory");
    assert.equal(row.p_model, null);
    assert.ok(row.p_limit > 0 && row.p_daily_limit > 0);
  }
});

test("Uzupełnienie zapasów zapisuje wyniki i wczytuje pięć najnowszych wykonań klientem użytkownika", async (t) => {
  const hook = registerHooks({ resolve(specifier, context, next) {
    return specifier === "server-only"
      ? { shortCircuit: true, url: "data:text/javascript,export%20%7B%7D" }
      : next(specifier, context);
  } });
  t.after(() => hook.deregister());

  const post = (inventory) => runMission(request({ inventory }, inventoryMissionId));
  const inventory = [
    "Data sprawdzenia: 28.12.2026",
    "Produkt | Dostępne sztuki | Sprzedane sztuki w ostatnich 14 dniach | Przewidywana data dostawy",
    "Magnez, 60 kapsułek | 6 | 28 | 04.01.2027",
    "Witamina D3, 120 kapsułek | 24 | 14 | 05.01.2027",
    "Omega-3, 90 kapsułek | 10 | 35 | 04.01.2027",
    "Probiotyk dla psów, 30 saszetek | 0 | 21 | 31.12.2026",
    "Olej z łososia dla psów, 250 ml | 12 | 28 | 03.01.2027",
    "Pasta odkłaczająca dla kotów, 100 g | 18 | 0 | 08.01.2027",
    "Elektrolity, 20 saszetek | 8 | 14 | brak danych",
    "Suplement na stawy dla psów, 60 tabletek | 15 | brak danych | 07.01.2027",
  ].join("\n");
  const inserts = [];
  let reads = 0;
  let failInsert = false;
  const outbound = t.mock.method(globalThis, "fetch", mockUsageFetch(async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, authUrl);
    assert.equal(url.pathname, "/rest/v1/mission_runs");
    assert.match(new Headers(options.headers).get("authorization") ?? "", /^Bearer [^ ]+\.[^ ]+\.[^ ]+$/u);
    if (options.method === "POST") {
      const row = JSON.parse(options.body);
      assert.deepEqual(Object.keys(row).sort(), ["input", "mission", "result"]);
      assert.equal(row.mission, inventoryMissionId);
      assert.equal(url.searchParams.get("select"), "created_at");
      if (failInsert) return Response.json({ code: "42501", message: "insert denied" }, { status: 403 });
      const stored = { ...row, id: inserts.length === 0 ? "1" : "9007199254740993", created_at: `2026-12-27T13:00:0${inserts.length}.000Z` };
      inserts.push(stored);
      return Response.json({ created_at: stored.created_at }, { status: 201 });
    }
    if (options.method === "DELETE") {
      assert.equal(url.searchParams.get("select"), "id::text");
      assert.equal(url.searchParams.get("user_id"), "eq." + defaultUserId);
      assert.equal(url.searchParams.get("mission"), "eq." + inventoryMissionId);
      const index = inserts.findIndex(({ id }) => url.searchParams.get("id") === "eq." + id);
      return Response.json(index < 0 ? [] : [{ id: inserts.splice(index, 1)[0].id }]);
    }
    reads++;
    assert.equal(url.searchParams.get("select"), "id::text,created_at,input,result");
    assert.equal(url.searchParams.get("user_id"), "eq." + defaultUserId);
    assert.equal(url.searchParams.get("mission"), "eq." + inventoryMissionId);
    assert.equal(url.searchParams.get("order"), "created_at.desc,id.desc");
    assert.equal(url.searchParams.get("limit"), "5");
    return Response.json([
      ...inserts.toReversed().map(({ id, created_at, input, result }) => ({ id, created_at, input, result })),
      { id: "99", created_at: "2026-12-26T14:00:00.000Z", input: null, result: "Starszy zapis tekstowy" },
    ]);
  }));

  const invalidCases = [
    ["  ", /Wklej datę sprawdzenia i co najmniej jeden wiersz/u],
    ["28.12.2026", /Pod datą dopisz co najmniej jeden wiersz/u],
    ["Napisz opis sklepu", /W pierwszym wierszu wpisz poprawną datę sprawdzenia/u],
    ["28.12.2026\nNapisz opis sklepu", /Wiersz produktu 1 musi mieć cztery kolumny/u],
    ["28.12.2026\nMagnez | kilka | 12 | 04.01.2027", /podaj dostępny zapas jako nieujemną liczbę całkowitą/u],
    ["28.12.2026\nMagnez | 3 | 12 | jutro", /wpisz datę dostawy w formacie DD.MM.RRRR/u],
    ["28.12.2026\nMagnez | brak danych | | —", /Uzupełnij zapas, sprzedaż lub termin dostawy/u],
  ];
  for (const [value, expected] of invalidCases) {
    const invalid = await post(value);
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error, expected);
  }
  const omitted = await runMission(request({}, "uzupelnienie-zapasow"));
  assert.equal(omitted.status, 400);
  assert.match((await omitted.json()).error, /Wklej datę sprawdzenia/u);

  assert.equal((await post(inventory.replace("28.12.2026", "31.02.2026"))).status, 400);
  assert.equal((await post(inventory + "\nNiepełny wiersz | 4")).status, 400);
  assert.equal((await post("28.12.2026\n" + Array(11).fill("Produkt A | 2 | 4 | 05.01.2027").join("\n"))).status, 400);

  const response = await post(inventory);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const completed = await response.clone().json();
  const result = await completedResult(response);
  assert.equal(completed.completedAt, inserts[0].created_at);
  assert.equal(inserts[0].input, inventory);
  assert.deepEqual(JSON.parse(inserts[0].result), result);
  assert.equal(result.status, "inventory");
  assert.equal(result.checkedOn, "28.12.2026");
  assert.deepEqual(result.rows.map(({ product, days, status }) => [product, days, status]), [
    ["Probiotyk dla psów, 30 saszetek", 0, "brak zapasu przed dostawą"],
    ["Magnez, 60 kapsułek", 3, "może zabraknąć przed dostawą"],
    ["Omega-3, 90 kapsułek", 4, "może zabraknąć przed dostawą"],
    ["Olej z łososia dla psów, 250 ml", 6, "może zabraknąć w dniu dostawy"],
    ["Witamina D3, 120 kapsułek", 24, "zapas powinien wystarczyć do dostawy"],
    ["Pasta odkłaczająca dla kotów, 100 g", null, "brak sprzedaży w ostatnich 14 dniach"],
    ["Elektrolity, 20 saszetek", 8, "brak danych"],
    ["Suplement na stawy dla psów, 60 tabletek", null, "brak danych"],
  ]);
  assert.equal(result.rows[6].delivery, null);
  assert.deepEqual(result.rows.map(({ shortage }) => shortage), [5, 8, 8, 0, 0, 0, null, null]);
  const rounding = await post([
    "Data sprawdzenia: 28.12.2026",
    "Prognoza całkowita | 0 | 29 | 11.01.2027",
    "Miniona dostawa | 3 | 14 | 27.12.2026",
  ].join("\n"));
  assert.deepEqual((await completedResult(rounding)).rows.map(({ shortage }) => shortage), [29, null]);
  const text = missionResultText(missions.find(({ id }) => id === "uzupelnienie-zapasow"), completed);
  assert.match(text, /Probiotyk dla psów.*\| 0 \| 0 \| 31\.12\.2026/u);
  assert.match(text, /Pasta odkłaczająca.*\| — \| 08\.01\.2027 \| 0 \| brak sprzedaży/u);
  assert.match(text, /Ile sztuk zabraknie do dostawy/u);
  assert.match(text, /Magnez.*\| 04\.01\.2027 \| 8 \|/u);
  assert.match(text, /Elektrolity.*\| 8 \| brak danych \| brak danych \| brak danych/u);
  assert.match(text, /Suplement na stawy.*\| brak danych \| 07\.01\.2027 \| brak danych \| brak danych/u);
  assert.match(text, /rezerwacje magazynowe/u);
  const auth = await requestUser(request({}, inventoryMissionId));
  assert.ok(auth);
  const { listInventoryRuns } = await import("../lib/supabase.ts");
  const history = await listInventoryRuns(auth.client, auth.session.userId);
  assert.deepEqual(history.map(({ id }) => id), ["9007199254740993", "1", "99"]);
  assert.deepEqual(history[1], { id: "1", createdAt: completed.completedAt, input: inventory, result });
  assert.equal(history[2].input, null);
  assert.equal(history[2].result, "Starszy zapis tekstowy");
  assert.equal(reads, 1);
  assert.equal(outbound.mock.calls.filter(({ arguments: [url] }) => String(url).includes("/rest/v1/mission_runs")).length, 3);

  failInsert = true;
  const rejected = await post(inventory);
  assert.equal(rejected.status, 500);
  assert.match((await rejected.json()).error, /Nie udało się zapisać wyniku/u);
  assert.equal(inserts.length, 2);

  const remove = (id, from = origin) => deleteMissionRun(new Request(origin + "/api/misje/" + encodeURIComponent(id), {
    method: "DELETE", headers: { Origin: from, Cookie: cookieForSession() },
  }), { params: Promise.resolve({ id }) });
  assert.equal((await remove("9007199254740993", "https://obca.example")).status, 403);
  assert.equal((await remove("9223372036854775808")).status, 400);
  assert.equal((await remove("1,2")).status, 400);
  assert.equal(inserts.length, 2);
  const removed = await remove("9007199254740993");
  assert.equal(removed.status, 204);
  assert.equal(removed.headers.get("cache-control"), "no-store");
  assert.equal((await remove("9007199254740993")).status, 404);
  assert.deepEqual((await listInventoryRuns(auth.client, auth.session.userId)).map(({ id }) => id), ["1", "99"]);
});
