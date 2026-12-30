import assert from "node:assert/strict";
import test from "node:test";
import { knowledgeContentLimit, knowledgeFieldErrors, knowledgeInputError } from "../lib/knowledge-base.ts";

test("baza wiedzy usuwa tylko błąd poprawionego pola", () => {
  const title = "Wpisz tytuł dokumentu.";
  const content = "Wklej treść dokumentu.";
  assert.deepEqual(knowledgeFieldErrors("  ", "\n"), { title, content });
  assert.deepEqual(knowledgeFieldErrors("Zwroty", " "), { title: undefined, content });
  assert.deepEqual(knowledgeFieldErrors("", "Treść"), { title, content: undefined });
  assert.equal(knowledgeInputError("", ""), title);
  assert.equal(knowledgeInputError("Zwroty", ""), content);
});

test("formularz i serwer stosują ten sam limit długości dokumentu", () => {
  const text = "a".repeat(knowledgeContentLimit);
  assert.equal(knowledgeFieldErrors("Zwroty", text).content, undefined);
  assert.equal(knowledgeInputError("Zwroty", text), undefined);
  const tooLong = text + "a";
  const error = knowledgeFieldErrors("Zwroty", tooLong).content;
  assert.match(error, /20 000/);
  assert.equal(knowledgeInputError("Zwroty", tooLong), error);
});
