import { createServerClient, parseCookieHeader, serializeCookieHeader, type CookieMethodsServer } from "@supabase/ssr";
import type { Database } from "../supabase.ts";
import { authConfig, authCookieOptions } from "../auth/config.ts";
import { accountBlocked } from "./admin.ts";

export const authConfigurationError = "Brak konfiguracji logowania Supabase.";

export function authClient(cookies: CookieMethodsServer) {
  const config = authConfig();
  if (!config) return null;

  return createServerClient<Database>(config.url, config.key, {
    cookies,
    cookieOptions: authCookieOptions,
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
}

export type UserDatabase = NonNullable<ReturnType<typeof authClient>>;

export type AuthSession = { userId: string; sessionId: string; email?: string; hasGoogleIdentity?: boolean };

// Tylko wstępna kontrola w proxy. Sam podpis tokenu nie potwierdza stanu konta.
export async function verifiedClaims(client: ReturnType<typeof authClient>): Promise<AuthSession | null> {
  if (!client) return null;
  try {
    const { data, error } = await client.auth.getClaims();
    const claims = data?.claims;
    if (error || claims?.role !== "authenticated" || claims.is_anonymous === true ||
        typeof claims.sub !== "string" || typeof claims.session_id !== "string") return null;
    return { userId: claims.sub, sessionId: claims.session_id,
      email: typeof claims.email === "string" ? claims.email : undefined,
      hasGoogleIdentity: claims.app_metadata?.provider === "google" ||
        (Array.isArray(claims.app_metadata?.providers) && claims.app_metadata.providers.includes("google")) };
  } catch {
    return null;
  }
}

export async function verifiedSession(client: ReturnType<typeof authClient>): Promise<AuthSession | null> {
  const claims = await verifiedClaims(client);
  if (!client || !claims) return null;
  try {
    const { data: { user }, error } = await client.auth.getUser();
    if (error || !user || user.id !== claims.userId || user.is_anonymous || user.deleted_at ||
        accountBlocked(user.banned_until)) return null;
    // Po zmianie adresu sam stary token nie daje dostępu do panelu.
    const confirmed = user.email_confirmed_at && user.email &&
      user.email.toLowerCase() === claims.email?.toLowerCase();
    return { ...claims, email: confirmed ? user.email : undefined };
  } catch {
    return null;
  }
}

export function routeAuth(request: Request) {
  const cookies = new Map(parseCookieHeader(request.headers.get("cookie") ?? "")
    .flatMap(({ name, value }) => value === undefined ? [] : [[name, value] as const]));
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  const client = authClient({
    getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
    setAll(changes, cacheHeaders) {
      for (const { name, value, options } of changes) {
        cookies.set(name, value);
        headers.append("Set-Cookie", serializeCookieHeader(name, value, options));
      }
      for (const [name, value] of Object.entries(cacheHeaders)) headers.set(name, value);
    },
  });
  return { client, headers };
}

export function requestSession(request: Request) {
  return verifiedSession(routeAuth(request).client);
}

export type AuthenticatedUser = { client: UserDatabase; session: AuthSession };

export async function requestUser(request: Request): Promise<AuthenticatedUser | null> {
  const { client } = routeAuth(request);
  const session = await verifiedSession(client);
  return client && session ? { client, session } : null;
}
