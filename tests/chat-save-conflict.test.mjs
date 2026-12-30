import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import test from "node:test";
import { POST } from "../app/api/agent/route.ts";
import { chatSaveError } from "../lib/chat.ts";
import { authUrl, cookieForSession, initializeAuth, mockUsageFetch } from "./supabase-auth-fixture.mjs";

const hook = registerHooks({ resolve(specifier, context, next) {
  return specifier === "server-only"
    ? { shortCircuit: true, url: "data:text/javascript,export%20%7B%7D" }
    : next(specifier, context);
} });
const { saveChatTurn } = await import("../lib/supabase.ts");
hook.deregister();

await initializeAuth();
Object.assign(process.env, {
  SUPABASE_SECRET_KEY: "test-only-supabase-secret",
  OPENROUTER_API_KEY: "test-only-key", OPENROUTER_MODEL: "test/chat",
});

const question = { id: randomUUID(), role: "user", parts: [{ type: "text", text: "Opisz plecak." }] };
const answer = "Plecak na wycieczkę.";
function reply() {
  const part = (delta, finish_reason, usage) => `data: ${JSON.stringify({
    id: "reply", model: "test/chat", created: 0,
    choices: [{ index: 0, delta, finish_reason }], usage,
  })}\n\n`;
  return new Response(part({ content: answer }, null) +
    part({}, "stop", { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 }) +
    "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
}

for (const conflicts of [3, 4]) {
  const name = conflicts === 4 ? "czwarty konflikt zapisu zachowuje odpowiedź z ostrzeżeniem"
    : "udana czwarta próba potwierdza zapis bez ostrzeżenia";
  test(name + " i bez ponownego generowania", async t => {
    const attempts = [];
    let generations = 0;
    const log = t.mock.method(console, "error", () => {});
    t.mock.method(globalThis, "fetch", mockUsageFetch(async (url, options) => {
      const address = new URL(url);
      if (address.hostname === "openrouter.ai") {
        generations++;
        return reply();
      }
      assert.equal(address.origin, authUrl);
      if (address.pathname === "/rest/v1/user_profiles") return Response.json([]);
      if (address.pathname === "/rest/v1/conversations") return Response.json([{ id: "42", title: "Test" }]);
      assert.equal(address.pathname, "/rest/v1/messages");
      if (options.method === "GET") {
        return Response.json(address.searchParams.get("select") === "position::text"
          ? [{ position: String(2 + attempts.length * 2) }] : []);
      }
      attempts.push(JSON.parse(options.body));
      return attempts.length <= conflicts
        ? Response.json({ code: "23505", message: "test-conflict-details" }, { status: 409 })
        : new Response(null, { status: 201 });
    }));
    const response = await POST(new Request("http://localhost/api/agent", {
      method: "POST",
      headers: { Cookie: cookieForSession(), Origin: "http://localhost", "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "chat", conversationId: randomUUID(), messages: [question] }),
    }));
    const stream = await response.text();
    assert.equal(response.status, 200);
    assert.equal(generations, 1);
    assert.deepEqual(attempts.map(([user]) => user.position), ["3", "5", "7", "9"]);
    assert.ok(attempts.every(([user, assistant]) => user.turn_key === question.id && assistant.content === answer));
    assert.ok(stream.includes(answer));
    assert.equal(stream.includes(chatSaveError), conflicts === 4);
    assert.equal(stream.includes('"persisted":true'), conflicts === 3);
    assert.doesNotMatch(stream + JSON.stringify(log.mock.calls), /test-conflict-details/);
  });
}

test("pusta odpowiedź nadal pomija zapis bez zgłaszania awarii", async () => {
  const empty = { role: "assistant", parts: [{ type: "text", text: "  " }] };
  assert.equal(await saveChatTurn({ from: assert.fail }, { id: "42", title: null }, question, empty, assert.fail), false);
});
