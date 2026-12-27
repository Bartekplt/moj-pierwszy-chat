import { loadEnvFile } from "node:process";

async function main() {
  try {
    loadEnvFile(".env.local");
  } catch {
    console.error("Nie udało się wczytać pliku .env.local.");
    process.exitCode = 1;
    return;
  }

  const production = process.argv[2] === "--prod";
  const baseUrl = URL.parse(production ? process.env.APP_URL?.trim() ?? "" : "http://localhost:3000");
  if (!baseUrl || (production && (baseUrl.protocol !== "https:" || baseUrl.username || baseUrl.password ||
      baseUrl.pathname !== "/" || baseUrl.search || baseUrl.hash))) {
    console.error("Ustaw APP_URL w .env.local na pełny adres HTTPS aplikacji, bez ścieżki ani parametrów.");
    process.exitCode = 1;
    return;
  }
  const endpoint = new URL("/api/cron/morning", baseUrl);

  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("Brakuje zmiennej CRON_SECRET.");
    process.exitCode = 1;
    return;
  }

  let response;
  try {
    response = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${secret}` },
      redirect: "error",
      signal: AbortSignal.timeout(65_000),
    });
  } catch {
    console.error(`Serwer na ${baseUrl.origin} nie odpowiedział na żądanie briefingu.`);
    process.exitCode = 1;
    return;
  }

  console.log(`Status HTTP: ${response.status}`);
  const result = await response.json().catch(() => null);
  if (["ok", "częściowy", "błąd"].includes(result?.status)) console.log(`Status briefingu: ${result.status}`);
  const message = response.ok ? result?.content : result?.error;
  if (typeof message === "string" && message.trim()) {
    console.log(message.replaceAll(secret, "[ukryto]"));
  } else {
    console.error("Serwer zwrócił nieczytelną odpowiedź.");
  }
  if (!response.ok || typeof message !== "string" || !message.trim()) process.exitCode = 1;
}

await main();
