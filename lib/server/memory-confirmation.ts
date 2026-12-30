import { createHash } from "node:crypto";
import { z } from "zod";
import type { MemoryDraft, MemoryPreview } from "../chat.ts";
import { assistantInstructions } from "./assistant-persona.ts";
import type { AuthenticatedUser, AuthSession } from "./auth.ts";
import { hasPrivateDocumentData } from "./customer-data.ts";
import { containsDocumentInstructions } from "./input-validation.ts";
import { protectedOutput } from "./output-validation.ts";
import { profileFromFacts } from "./user-profile.ts";

const lifetime = 10 * 60_000;
const protectedText = protectedOutput(assistantInstructions);
const confirmation = z.strictObject({
  mode: z.literal("confirm-memory"),
  preview: z.strictObject({
    draft: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("note"), text: z.string().min(1).max(500) }),
      z.strictObject({ kind: z.literal("profile"), facts: z.record(z.string().max(48), z.string().min(1).max(200)) }),
    ]),
    expiresAt: z.number().int().positive(),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  }),
});

export function safeMemoryText(value: string) {
  return Boolean(value.trim()) && !/[\p{Cf}\u0000-\u0008\u000b-\u001f]/u.test(value) &&
    !containsDocumentInstructions(value) && !hasPrivateDocumentData(value) && !protectedText(value);
}

// Odcisk wykrywa nieaktualny podgląd lub zmianę konta. Uprawnienia daje wyłącznie
// sprawdzona sesja i RLS. Każde pole formularza jest ponownie sprawdzane na serwerze.
function fingerprint(session: AuthSession, draft: MemoryDraft, expiresAt: number) {
  return createHash("sha256").update(JSON.stringify([session.userId, session.sessionId, expiresAt, draft])).digest("hex");
}

export function createMemoryPreview(session: AuthSession, draft: MemoryDraft): MemoryPreview {
  const expiresAt = Date.now() + lifetime;
  return { draft, expiresAt, fingerprint: fingerprint(session, draft, expiresAt) };
}

export async function confirmMemory({ client, session }: AuthenticatedUser, body: unknown, signal: AbortSignal) {
  const headers = { "Cache-Control": "no-store" };
  const error = (status: number, error: string) => Response.json({ error }, { status, headers });
  const result = confirmation.safeParse(body);
  if (!result.success) return error(400, "Nie udało się odczytać propozycji. Poproś o nową.");
  const { draft, expiresAt, fingerprint: expected } = result.data.preview;
  const now = Date.now();
  if (expiresAt <= now || expiresAt > now + lifetime || expected !== fingerprint(session, draft, expiresAt)) {
    return error(409, "Ta propozycja jest już nieaktualna. Poproś o nową.");
  }
  const rejected = "Nie mogę zapisać tej treści. Zmień ją i spróbuj ponownie.";
  const failure = "Nie udało się potwierdzić zapisu. Sprawdź, czy zmiana jest już widoczna.";
  try {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
    deadline.throwIfAborted();
    if (draft.kind === "note") {
      if (!safeMemoryText(draft.text)) return error(422, rejected);
      const { error: failed } = await client.from("notes").insert({ content: draft.text }).abortSignal(deadline);
      if (failed) return error(503, failure);
    } else {
      const profile = profileFromFacts(draft.facts);
      if (!profile || !Object.values(draft.facts).every(safeMemoryText)) return error(422, rejected);
      const { saveUserProfile } = await import("../supabase.ts");
      if (!await saveUserProfile(client, profile, deadline)) return error(503, failure);
    }
    return new Response(null, { status: 204, headers });
  } catch {
    return error(503, failure);
  }
}
