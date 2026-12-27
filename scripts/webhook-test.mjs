import { randomUUID } from "node:crypto";
import { loadEnvFile } from "node:process";

const event = {
  event_id: "evt-101",
  type: "nowa_opinia",
  data: {
    klient: "Irena Sowa",
    ocena: 2,
    tresc: "Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.",
  },
};

async function main() {
  const badSecret = process.argv[2] === "--bad-secret";
  const badData = process.argv[2] === "--bad-data";
  const expectedStatus = badSecret ? 401 : badData ? 400 : null;

  if (!badSecret) {
    try {
      loadEnvFile(".env.local");
    } catch {
      console.error("Nie udało się wczytać pliku .env.local.");
      process.exitCode = 1;
      return;
    }
  }

  const secret = badSecret ? `test-nieprawidlowy-${randomUUID()}` : process.env.WEBHOOK_SECRET;
  if (!secret) {
    console.error("Brakuje zmiennej WEBHOOK_SECRET.");
    process.exitCode = 1;
    return;
  }

  let response;
  try {
    response = await fetch("http://localhost:3000/api/webhook", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(badData ? { event_id: event.event_id, data: event.data } : event),
      redirect: "error",
      signal: AbortSignal.timeout(65_000),
    });
  } catch {
    console.error("Serwer na http://localhost:3000 nie odpowiedział na żądanie webhooka.");
    process.exitCode = 1;
    return;
  }

  console.log(`Status HTTP: ${response.status}`);
  const result = await response.json().catch(() => null);
  const message = response.ok ? result?.content : result?.error;
  if (typeof message === "string" && message.trim()) {
    console.log(message.replaceAll(secret, "[ukryto]"));
  } else {
    console.error("Serwer zwrócił nieczytelną odpowiedź.");
  }
  const statusMatches = expectedStatus === null ? response.ok : response.status === expectedStatus;
  if (expectedStatus !== null && !statusMatches) console.error(`Oczekiwano HTTP ${expectedStatus}.`);
  if (!statusMatches || typeof message !== "string" || !message.trim()) process.exitCode = 1;
}

await main();
