import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { isProtectedPage, loginPath } from "./lib/auth/return-path.ts";
import { authClient, verifiedClaims } from "./lib/server/auth.ts";
import { browserPolicy } from "./lib/server/browser-policy.ts";

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const policy = process.env.NODE_ENV === "production" && (pathname === "/login" || isProtectedPage(pathname))
    ? browserPolicy(randomBytes(18).toString("base64")) : null;
  function forward() {
    // Za każdym razem uwzględnij aktualne ciasteczka po odświeżeniu sesji.
    const headers = new Headers(request.headers);
    if (policy) headers.set("Content-Security-Policy", policy);
    return NextResponse.next({ request: { headers } });
  }
  let response = forward();
  const client = authClient({
    getAll: () => request.cookies.getAll(),
    setAll(changes, headers) {
      for (const { name, value } of changes) request.cookies.set(name, value);
      const refreshed = forward();
      for (const cookie of response.cookies.getAll()) refreshed.cookies.set(cookie);
      for (const { name, value, options } of changes) refreshed.cookies.set(name, value, options);
      for (const key of ["Cache-Control", "Expires", "Pragma"]) {
        const value = response.headers.get(key);
        if (value) refreshed.headers.set(key, value);
      }
      for (const [key, value] of Object.entries(headers)) refreshed.headers.set(key, value);
      response = refreshed;
    },
  });
  const session = await verifiedClaims(client);
  if (!session && pathname !== "/" && (isProtectedPage(pathname) || pathname === "/admin" || pathname.startsWith("/admin/"))) {
    const redirect = NextResponse.redirect(new URL(loginPath(pathname + search), request.url));
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    for (const key of ["Expires", "Pragma"]) {
      const value = response.headers.get(key);
      if (value) redirect.headers.set(key, value);
    }
    response = redirect;
  }
  response.headers.set("Cache-Control", "private, no-store");
  if (policy) response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: ["/", "/login", "/history", "/statystyki", "/profile", "/dashboard", "/upload", "/missions", "/misje", "/email-triage",
    "/briefing", "/briefings", "/admin/:path*", "/api/admin/users",
    "/api/agent", "/api/dashboard", "/api/missions/research", "/api/misje", "/api/misje/:id", "/api/email-triage", "/api/history/:id", "/api/profile", "/api/upload"],
};
