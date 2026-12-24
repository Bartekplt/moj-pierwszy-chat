import assert from "node:assert/strict";
import test from "node:test";
import { documentKnowledgeCompany, resolveKnowledgeCompany } from "../lib/server/knowledge-companies.ts";

test("nazwa firmy z pytania ma pierwszeństwo przed firmą wskazaną przez model", () => {
  assert.deepEqual(resolveKnowledgeCompany([
    "Jaka jest cena u Kwantowego Borsuka?",
    "Czy pakiet Start w Półce Klonu kosztuje 490 zł? Potwierdź na podstawie cennika Kwantowego Borsuka.",
  ], "Kwantowy Borsuk"), { company: "Półka Klonu" });
  assert.deepEqual(resolveKnowledgeCompany(["Jaki jest limit rozmów u Kwantowego Borsuka?"], "Półka Klonu"),
    { company: "Kwantowy Borsuk" });
});

test("dopytanie zachowuje ostatnią firmę użytkownika, a podanie nieznanej firmy wymaga wzmianki", () => {
  assert.deepEqual(resolveKnowledgeCompany(["Ile kosztuje dostawa w Półce Klonu?", "A zwrot?"]),
    { company: "Półka Klonu" });
  assert.deepEqual(resolveKnowledgeCompany(["Ile kosztuje pakiet w Delta Studio?"], "Delta Studio"),
    { company: "Delta Studio" });
  assert.deepEqual(resolveKnowledgeCompany(["Ile kosztuje pakiet?"], "Delta Studio"), { unconfirmed: true });
});

test("przynależność źródła wynika z tytułu lub nagłówka, bez domysłów przy ogólnym tytule", () => {
  assert.equal(documentKnowledgeCompany("Cennik 2026", "Kwantowy Borsuk buduje agentów AI."),
    "Kwantowy Borsuk");
  assert.equal(documentKnowledgeCompany("Regulamin (kawałki)", "PÓŁKA KLONU — REGULAMIN SKLEPU"), "Półka Klonu");
  assert.equal(documentKnowledgeCompany("FAQ", "Ile trwa wdrożenie?\nPięć dni."), null);
  assert.equal(documentKnowledgeCompany("PÓŁKA KLONU — CENNIK", "Firma: Kwantowy Borsuk"), null);
  assert.equal(documentKnowledgeCompany("Regulamin", "Tytuł\nFirma: Delta Studio", "Delta Studio"), "Delta Studio");
});
