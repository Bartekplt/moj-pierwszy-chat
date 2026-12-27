import type { AuthSession } from "./auth.ts";

export function canManageKnowledge(session: AuthSession) {
  const email = session.email?.trim().toLowerCase();
  return Boolean(email && process.env.ADMIN_EMAILS?.split(",").some((value) => value.trim().toLowerCase() === email));
}
