import assert from "node:assert/strict";
import test from "node:test";
import { analysisMessageLimit } from "../lib/analysis.ts";
import { triageBatchLength } from "../lib/email-triage.ts";
import { knowledgeContentLimit } from "../lib/knowledge-base.ts";
import { inventoryInputLimit } from "../lib/missions.ts";
import { chatLengthError, countedTextLimitError, textLimitError } from "../lib/text-limit.ts";
import { profileAnswerError } from "../lib/profile-onboarding.ts";
import { researchTopicLimit } from "../lib/research-mission.ts";
import { normalizeProfileEdit } from "../lib/server/user-profile.ts";

test("temat, imię i preferencje podają limit i długość całego wklejonego tekstu", () => {
  const check = (n, validate) => {
    assert.equal(validate("ą".repeat(n)), undefined);
    assert.match(validate("ą".repeat(n + 1)), new RegExp(n + " znaków.*" + (n + 1)));
  };
  check(researchTopicLimit, text => countedTextLimitError(text, researchTopicLimit));
  check(49, profileAnswerError);
  for (const key of ["sales_channel", "business_priority", "customer_reply_tone"]) {
    check(90, text => profileAnswerError(text, key));
  }
});

test("profil podpowiada zapis procentów, który przechodzi walidację serwera", () => {
  const key = "business_priority";
  const value = "Wzrost marży o dziesięć procent";
  assert.ok(profileAnswerError("Wzrost marży o 10%", key).includes(value));
  assert.ok(profileAnswerError("Sprzedaż + marża", key).includes(value));
  assert.equal(profileAnswerError("Więcej zamówień, mniej zwrotów", key), undefined);
  assert.equal(profileAnswerError(value, key), undefined);
  assert.equal(normalizeProfileEdit({ field: "preference", key, value })?.value, value);
});

test("czat zachowuje limit 4000 znaków i liczy emoji jako jeden znak", () => {
  const text = "📦".repeat(4000);
  assert.equal(chatLengthError(text), undefined);
  assert.match(chatLengthError(text + "!"), /4000/);
  assert.match(chatLengthError("a".repeat(4001)), /4000/);
});

test("za długie materiały wymagają skrócenia, a tekst równy limitowi można wysłać", () => {
  for (const limit of [knowledgeContentLimit, analysisMessageLimit, triageBatchLength, inventoryInputLimit]) {
    const text = "ą".repeat(limit - 2) + "📦";
    assert.equal(textLimitError(text, limit), undefined);
    assert.equal(textLimitError(text + "!", limit)?.replaceAll(" ", ""), `Skróćtekstdo${limit}znaków.`);
    assert.equal(textLimitError(text.slice(1) + "!", limit), undefined);
  }
});
