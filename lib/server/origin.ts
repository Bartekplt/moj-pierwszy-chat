export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;
  try {
    const target = new URL(request.url);
    if (!["http:", "https:"].includes(target.protocol)) return false;
    const host = request.headers.get("host");
    // Next.js może użyć wewnętrznego localhost w request.url. Host zachowuje
    // adres docelowy przeglądarki; nie ufamy dowolnym X-Forwarded-Host.
    if (host !== null) {
      if (!host || /[\/\\@?#\s,]/.test(host)) return false;
      return origin === new URL(`${target.protocol}//${host}`).origin;
    }
    return origin === target.origin;
  } catch {
    return false;
  }
}
