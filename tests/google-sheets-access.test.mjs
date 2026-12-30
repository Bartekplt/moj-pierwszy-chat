import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { JWT } from "google-auth-library";
import { createSpreadsheetTool } from "../lib/server/spreadsheet-tool.ts";
import { googleWriteResponse } from "../lib/server/google-sheets.ts";

const sheet = "example-sheet-one";
const second = "example-sheet-two";
const editor = { userId: randomUUID(), sessionId: randomUUID() };
const reader = { userId: randomUUID(), sessionId: randomUUID() };
const admin = { userId: randomUUID(), sessionId: randomUUID(), email: "admin@example.invalid" };
const request = new Request("http://localhost/api/agent");

function configure(t) {
  process.env.ADMIN_EMAILS = admin.email;
  process.env.GOOGLE_SHEETS_CLIENT_EMAIL = "test@example.invalid";
  process.env.GOOGLE_SHEETS_PRIVATE_KEY = "test-only";
  process.env.GOOGLE_SHEETS_ALLOWED_IDS = sheet + "," + second;
  process.env.SHEET_CONFIRMATION_SECRET = "test-only-secret-for-sheet-confirmations";
  process.env.GOOGLE_SHEETS_ACCESS_JSON = JSON.stringify({
    [editor.userId]: { [sheet]: "write" },
    [reader.userId]: { [sheet]: "read", [second]: "write" },
  });
  const calls = [];
  t.mock.method(JWT.prototype, "getAccessToken", async () => {
    calls.push("token");
    return { token: "test-only-token" };
  });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push(options.method ?? "GET");
    assert.equal(url.origin, "https://sheets.googleapis.com");
    if (options.method === "PUT") return Response.json({ updatedCells: 1 });
    if (url.pathname.includes("/values/")) return Response.json({ values: [[1]] });
    return Response.json({ properties: { title: "Test" }, sheets: [] });
  });
  return calls;
}

function useSheet(session, operacja, id = sheet) {
  const tool = createSpreadsheetTool(request, session, undefined, new Set([id]));
  return tool.execute({
    zrodlo: "google", operacja, id, karta: "Test", zakres: "A1",
    ...(operacja === "edycja" && { wartosci: [[2]] }),
  }, { toolCallId: "test", messages: [] });
}

test("Google Sheets rozdziela uprawnienia według konta, arkusza i operacji", async (t) => {
  const calls = configure(t);
  for (const action of ["karty", "odczyt", "edycja"]) {
    assert.match((await useSheet(editor, action, second)).blad, /uprawnień/);
    assert.match((await useSheet(admin, action)).blad, /uprawnień/);
  }
  assert.match((await useSheet(reader, "edycja")).blad, /uprawnień/);
  assert.deepEqual(calls, []);
  assert.deepEqual((await useSheet(reader, "odczyt")).wiersze, [[1]]);
  assert.equal((await useSheet(reader, "karty")).nazwa, "Test");
  assert.equal((await useSheet(reader, "edycja", second)).typ, "google-propozycja");
  calls.length = 0;
  process.env.GOOGLE_SHEETS_ALLOWED_IDS = second;
  assert.match((await useSheet(editor, "odczyt")).blad, /uprawnień/);
  assert.match((await useSheet(editor, "edycja")).blad, /uprawnień/);
  assert.deepEqual(calls, []);
});

test("Google Sheets bez mapy dopuszcza wyłącznie odczyt administratora, a przy błędnej mapie odmawia wszystkim", async (t) => {
  const calls = configure(t);
  delete process.env.GOOGLE_SHEETS_ACCESS_JSON;
  assert.match((await useSheet(reader, "odczyt")).blad, /uprawnień/);
  assert.match((await useSheet(admin, "edycja")).blad, /uprawnień/);
  assert.deepEqual(calls, []);
  assert.deepEqual((await useSheet(admin, "odczyt")).wiersze, [[1]]);
  calls.length = 0;
  for (const config of ["", "{}", "{", "null", JSON.stringify({
    [admin.userId]: { [sheet]: "write" }, [reader.userId]: { [sheet]: "unknown" },
  })]) {
    process.env.GOOGLE_SHEETS_ACCESS_JSON = config;
    assert.match((await useSheet(admin, "odczyt")).blad, /uprawnień/);
    assert.match((await useSheet(admin, "edycja")).blad, /uprawnień/);
  }
  assert.deepEqual(calls, []);
});

test("Google Sheets sprawdza aktualne uprawnienia także po wystawieniu podpisanego podglądu", async (t) => {
  const calls = configure(t);
  const preview = await useSheet(editor, "edycja");
  assert.equal(preview.typ, "google-propozycja");
  const save = () => googleWriteResponse(request, { mode: "sheet-write", confirmation: preview.potwierdzenie }, editor);
  calls.length = 0;
  process.env.GOOGLE_SHEETS_ALLOWED_IDS = second;
  assert.equal((await save()).status, 403);
  process.env.GOOGLE_SHEETS_ALLOWED_IDS = sheet;
  process.env.GOOGLE_SHEETS_ACCESS_JSON = JSON.stringify({ [editor.userId]: { [sheet]: "read" } });
  assert.equal((await save()).status, 403);
  assert.deepEqual(calls, []);

  process.env.GOOGLE_SHEETS_ACCESS_JSON = JSON.stringify({ [editor.userId]: { [sheet]: "write" } });
  globalThis.fetch.mock.mockImplementationOnce(async () => {
    calls.push("GET");
    process.env.GOOGLE_SHEETS_ACCESS_JSON = "{}";
    return Response.json({ values: [[1]] });
  });
  assert.equal((await save()).status, 403);
  assert.deepEqual(calls, ["token", "GET"]);
});
