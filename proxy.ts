import { NextResponse, type NextRequest } from "next/server";
import { isProtectedPage, loginPath } from "./lib/auth/return-path.ts";
import { authClient, verifiedSession } from "./lib/server/auth.ts";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const client = authClient({
    getAll: () => request.cookies.getAll(),
    setAll(changes, headers) {
      for (const { name, value } of changes) request.cookies.set(name, value);
      const refreshed = NextResponse.next({ request });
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
  const session = await verifiedSession(client);
  const { pathname, search } = request.nextUrl;
  if (!session && isProtectedPage(pathname)) {
    const redirect = NextResponse.redirect(new URL(loginPath(pathname + search), request.url));
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    for (const key of ["Expires", "Pragma"]) {
      const value = response.headers.get(key);
      if (value) redirect.headers.set(key, value);
    }
    response = redirect;
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/", "/login", "/history", "/profile", "/dashboard", "/upload", "/missions", "/misje", "/email-triage",
    "/api/agent", "/api/dashboard", "/api/missions/research", "/api/misje", "/api/misje/:id", "/api/email-triage", "/api/history/:id", "/api/profile", "/api/upload"],
};
