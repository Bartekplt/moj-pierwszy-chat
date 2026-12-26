import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { loginPath } from "../auth/return-path.ts";
import { authClient, verifiedSession } from "./auth.ts";

export async function pageAuth() {
  const store = await cookies();
  // Proxy zapisuje odświeżone ciasteczka przed renderowaniem strony.
  const client = authClient({ getAll: () => store.getAll(), setAll: () => {} });
  return { configured: client !== null, client, session: await verifiedSession(client) };
}

export async function requirePageSession(destination: string) {
  const { client, session } = await pageAuth();
  if (!client || !session) redirect(loginPath(destination));
  return { client, session };
}
