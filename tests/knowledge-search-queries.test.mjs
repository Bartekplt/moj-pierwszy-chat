import assert from "node:assert/strict";
import test from "node:test";
import { productPriceSearchQuery } from "../lib/server/knowledge-search-queries.ts";

test("krótkie pytanie o cenę produktu w Półce Klonu dostaje kontekst cennika i opakowania", () => {
  const question = "Ile kosztuje Psia Miseczka w Półce Klonu?";
  const expected = "Cennik produktów dla ludzi i zwierząt. Cena pojedynczego opakowania i liczba sztuk. " + question;
  assert.equal(productPriceSearchQuery(question, "Półka Klonu"), expected);
  assert.equal(productPriceSearchQuery(question + " Podaj źródło.", "Półka Klonu"), expected);
});

test("dodatkowy kontekst ceny opakowania omija dostawę, abonamenty, zestawy i złożone pytania", () => {
  for (const question of [
    "Ile kosztuje dostawa do paczkomatu w Półce Klonu?",
    "Ile kosztuje pakiet Start w firmie Kwantowy Borsuk?",
    "Ile kosztuje Zestaw Poranek?",
    "Ile kosztuje Psia Miseczka i czy jest dostępna?",
  ]) {
    assert.equal(productPriceSearchQuery(question, "Półka Klonu"), undefined, question);
  }
  assert.equal(productPriceSearchQuery("Ile kosztuje Psia Miseczka?"), undefined);
  assert.match(productPriceSearchQuery("Jaka jest cena filtra w firmie Delta?", "Delta"), /^Cennik produktów\./);
});
