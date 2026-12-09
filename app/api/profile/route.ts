import { z } from "zod";
import { hasRequestSession, isSameOrigin } from "../../../lib/server/session.ts";
import { normalizeProfileEdit } from "../../../lib/server/user-profile.ts";

const value = z.string().max(256).nullable();
const editSchema = z.discriminatedUnion("field", [
  z.strictObject({ field: z.literal("name"), value }),
  z.strictObject({ field: z.literal("preference"), key: z.string().max(500), value }),
]);
const headers = { "Cache-Control": "no-store" };

function json(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function GET(request: Request) {
  if (!hasRequestSession(request)) return json({ error: "Zaloguj się ponownie." }, 401);
  try {
    const { loadUserProfile } = await import("../../../lib/supabase.ts");
    const profile = await loadUserProfile(request.signal);
    return json({ name: profile?.name ?? null }, 200);
  } catch {
    return json({ error: "Nie udało się wczytać profilu." }, 503);
  }
}

export async function PATCH(request: Request) {
  if (!hasRequestSession(request)) return json({ error: "Zaloguj się ponownie." }, 401);
  if (!isSameOrigin(request)) return json({ error: "Niedozwolone pochodzenie żądania." }, 403);

  const parsed = editSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Nieprawidłowa zmiana profilu." }, 400);
  const edit = normalizeProfileEdit(parsed.data);
  if (!edit) return json({ error: "Wpisz poprawną, krótką wartość bez poufnych danych." }, 422);

  try {
    const { editUserProfile } = await import("../../../lib/supabase.ts");
    if (!await editUserProfile(edit, request.signal)) {
      return json({ error: "Profil się zmienił. Odśwież stronę i spróbuj ponownie." }, 409);
    }
    return new Response(null, { status: 204, headers });
  } catch {
    return json({ error: "Nie udało się zmienić profilu. Spróbuj ponownie." }, 503);
  }
}

export async function DELETE(request: Request) {
  if (!hasRequestSession(request)) return json({ error: "Zaloguj się ponownie." }, 401);
  if (!isSameOrigin(request)) return json({ error: "Niedozwolone pochodzenie żądania." }, 403);
  try {
    const { clearUserProfile } = await import("../../../lib/supabase.ts");
    await clearUserProfile(request.signal);
    return new Response(null, { status: 204, headers });
  } catch {
    return json({ error: "Nie udało się wyczyścić profilu. Spróbuj ponownie." }, 503);
  }
}
