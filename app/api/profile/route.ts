import { z } from "zod";
import { requestUser } from "../../../lib/server/auth.ts";
import { isSameOrigin } from "../../../lib/server/origin.ts";
import { onboardingAnswerLimit } from "../../../lib/profile-onboarding.ts";
import { normalizeProfileEdit } from "../../../lib/server/user-profile.ts";

const value = z.string().max(256).nullable();
const editSchema = z.discriminatedUnion("field", [
  z.strictObject({ field: z.literal("name"), value }),
  z.strictObject({ field: z.literal("preference"), key: z.string().max(500), value }),
]);
const answer = z.string().trim().min(1).max(onboardingAnswerLimit);
const onboardingSchema = z.strictObject({ sales_channel: answer, business_priority: answer });
const headers = { "Cache-Control": "no-store" };

function json(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function GET(request: Request) {
  const auth = await requestUser(request);
  if (!auth) return json({ error: "Zaloguj się ponownie." }, 401);
  try {
    const { loadUserProfile } = await import("../../../lib/supabase.ts");
    const profile = await loadUserProfile(auth.client, request.signal);
    return json({ name: profile?.name ?? null }, 200);
  } catch {
    return json({ error: "Nie udało się wczytać profilu." }, 503);
  }
}

export async function POST(request: Request) {
  const auth = await requestUser(request);
  if (!auth) return json({ error: "Zaloguj się ponownie." }, 401);
  if (!isSameOrigin(request)) return json({ error: "Niedozwolone pochodzenie żądania." }, 403);

  const parsed = onboardingSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Odpowiedz krótko na oba pytania." }, 400);

  const channel = normalizeProfileEdit({ field: "preference", key: "sales_channel", value: parsed.data.sales_channel });
  const goal = normalizeProfileEdit({ field: "preference", key: "business_priority", value: parsed.data.business_priority });
  if (!channel?.value || !goal?.value) {
    return json({ error: "Wpisz dwie krótkie odpowiedzi bez poufnych danych." }, 422);
  }

  try {
    const { saveUserProfile } = await import("../../../lib/supabase.ts");
    const saved = await saveUserProfile(auth.client, { preferences: {
      sales_channel: channel.value,
      business_priority: goal.value,
    } }, AbortSignal.any([request.signal, AbortSignal.timeout(8000)]), { onlyIfEmpty: true });
    if (!saved) return json({ error: "Profil jest już uzupełniony." }, 409);
    return new Response(null, { status: 204, headers });
  } catch {
    return json({ error: "Nie udało się zapisać odpowiedzi. Spróbuj ponownie." }, 503);
  }
}

export async function PATCH(request: Request) {
  const auth = await requestUser(request);
  if (!auth) return json({ error: "Zaloguj się ponownie." }, 401);
  if (!isSameOrigin(request)) return json({ error: "Niedozwolone pochodzenie żądania." }, 403);

  const parsed = editSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Nieprawidłowa zmiana profilu." }, 400);
  const edit = normalizeProfileEdit(parsed.data);
  if (!edit) return json({ error: "Wpisz poprawną, krótką wartość bez poufnych danych." }, 422);

  try {
    const { editUserProfile } = await import("../../../lib/supabase.ts");
    if (!await editUserProfile(auth.client, edit, request.signal)) {
      return json({ error: "Profil się zmienił. Odśwież stronę i spróbuj ponownie." }, 409);
    }
    return new Response(null, { status: 204, headers });
  } catch {
    return json({ error: "Nie udało się zmienić profilu. Spróbuj ponownie." }, 503);
  }
}

export async function DELETE(request: Request) {
  const auth = await requestUser(request);
  if (!auth) return json({ error: "Zaloguj się ponownie." }, 401);
  if (!isSameOrigin(request)) return json({ error: "Niedozwolone pochodzenie żądania." }, 403);
  try {
    const { clearUserProfile } = await import("../../../lib/supabase.ts");
    await clearUserProfile(auth.client, request.signal);
    return new Response(null, { status: 204, headers });
  } catch {
    return json({ error: "Nie udało się wyczyścić profilu. Spróbuj ponownie." }, 503);
  }
}
