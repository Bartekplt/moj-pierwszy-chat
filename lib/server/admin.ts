import type { AuthSession } from "./auth.ts";

export function isAdminEmail(address?: string | null) {
  const email = address?.trim().toLowerCase();
  return Boolean(email && process.env.ADMIN_EMAILS?.split(",").some((value) => value.trim().toLowerCase() === email));
}

export function canManageKnowledge(session: AuthSession) {
  return isAdminEmail(session.email);
}

export function accountBlocked(until?: string | null, now = Date.now()) {
  if (!until) return false;
  const end = Date.parse(until);
  if (!Number.isFinite(end)) throw new Error("Nieprawidłowa data blokady.");
  return end > now;
}
