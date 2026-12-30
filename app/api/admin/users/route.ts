import { z } from "zod";
import { accountBlocked, canManageKnowledge } from "../../../../lib/server/admin.ts";
import { protectedAccount } from "../../../../lib/server/admin-data.ts";
import { requestSession } from "../../../../lib/server/auth.ts";
import { isSameOrigin } from "../../../../lib/server/origin.ts";
import { logSecurityEvent, securityDatabase } from "../../../../lib/server/security-store.ts";

export const runtime = "nodejs";

const change = z.strictObject({
  userId: z.uuid().transform(id => id.toLowerCase()),
  action: z.enum(["block", "unblock"]),
  expectedEmail: z.string().max(320).nullable(),
});

function reply(status: number, message: string) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const actor = await requestSession(request);
  if (!actor) return reply(401, "Zaloguj się ponownie.");
  if (!isSameOrigin(request)) return reply(403, "Brak dostępu");
  if (!canManageKnowledge(actor)) {
    await logSecurityEvent(actor, "brak dostępu", "Próba zmiany blokady konta bez uprawnień.");
    return reply(403, "Brak dostępu");
  }
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return reply(415, "Nieprawidłowy format danych.");
  }
  const input = change.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, "Nieprawidłowe dane konta.");
  const { userId, action, expectedEmail } = input.data;
  if (actor.userId.toLowerCase() === userId) return reply(403, "Konto administratora jest chronione.");
  const db = securityDatabase();
  if (!db) return reply(503, "Nie udało się połączyć z panelem.");
  const block = action === "block";
  const kind = block ? "blokada konta" : "odblokowanie konta";
  const conflict = "Stan konta się zmienił. Odśwież listę i sprawdź je ponownie.";

  try {
    const current = await db.auth.admin.getUserById(userId);
    const target = current.data.user;
    if (current.error || !target || target.id !== userId || target.deleted_at) {
      return reply(404, "Nie udało się potwierdzić konta.");
    }
    if (protectedAccount(actor, target)) return reply(403, "Konto administratora jest chronione.");
    if ((target.email ?? null) !== expectedEmail || accountBlocked(target.banned_until) === block) {
      return reply(409, conflict);
    }

    // Auth i PostgREST nie współdzielą transakcji. Najpierw utrwalamy kto, kogo i kiedy.
    // Nawet przerwanie żądania po zmianie w Auth zostawia ślad do weryfikacji.
    const reason = (block ? "Blokada" : "Odblokowanie") + " konta " + userId +
      (target.email ? " (" + target.email + ")" : "") + ".";
    const pending = await db.from("security_events").insert({
      user_id: actor.userId, user_email: actor.email, kind: "zmiana w toku", reason,
    }).select("id::text").abortSignal(AbortSignal.timeout(5000)).single();
    if (pending.error || !pending.data?.id) {
      return reply(503, "Brak wpisu w dzienniku. Nie zmieniono stanu konta.");
    }

    let confirmed = false;
    try {
      const updated = await db.auth.admin.updateUserById(userId, { ban_duration: block ? "876000h" : "none" });
      confirmed = !updated.error && updated.data.user?.id === userId &&
        accountBlocked(updated.data.user.banned_until) === block;
    } catch {
      // Utrata połączenia nie oznacza, że Supabase odrzuciło operację.
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const saved = await db.from("security_events")
        .update({ kind: confirmed ? kind : "niepotwierdzona zmiana" }, { count: "exact" })
        .eq("id", pending.data.id).eq("user_id", actor.userId).abortSignal(AbortSignal.timeout(4000));
      if (!saved.error && saved.count === 1) {
        if (!confirmed) return reply(502, "Nie udało się potwierdzić zmiany. Sprawdź stan konta na liście.");
        return reply(200, block ? "Konto zostało zablokowane." : "Konto zostało odblokowane.");
      }
    }
    return reply(503, "Wpis w dzienniku czeka na potwierdzenie. Sprawdź stan konta na liście.");
  } catch {
    return reply(503, "Nie udało się potwierdzić wyniku. Sprawdź stan konta na liście.");
  }
}
