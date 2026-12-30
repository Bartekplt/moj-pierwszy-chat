const protectedPages = new Set(["/", "/history", "/statystyki", "/profile", "/dashboard", "/upload", "/missions", "/misje", "/email-triage", "/briefing", "/briefings"]);
const internalOrigin = "https://app.invalid";
const adminPages = new Set(["/admin/dashboard", "/admin/users", "/admin/security"]);

export function isProtectedPage(pathname: string) {
  return protectedPages.has(pathname) || adminPages.has(pathname);
}

export function safeReturnPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") ||
      /[\\\u0000-\u0020\u007f]/.test(value)) return "/";

  const url = new URL(value, internalOrigin);
  if (url.origin !== internalOrigin || !isProtectedPage(url.pathname)) return "/";
  return url.pathname + url.search;
}

export function loginPath(destination: unknown, confirmationFailed = false) {
  const params = new URLSearchParams();
  const next = safeReturnPath(destination);
  if (next !== "/") params.set("next", next);
  if (confirmationFailed) params.set("confirmation", "failed");
  return params.size ? `/login?${params}` : "/login";
}
