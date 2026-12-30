import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { JWT } from "google-auth-library";
import { z } from "zod";
import { cellValue, changeRange, GOOGLE_PREVIEW, sheetChange, sheetRange, spreadsheetId, type SheetChange } from "../spreadsheets.ts";
import type { AuthSession } from "./auth.ts";
import { isAdminEmail } from "./admin.ts";
import { SpreadsheetError } from "./spreadsheet-error.ts";

const confirmationLifetime = 5 * 60_000;
const api = "https://sheets.googleapis.com/v4/spreadsheets";
const authScope = "https://www.googleapis.com/auth/spreadsheets";
const confirmation = z.object({
  expiration: z.number().int(),
  change: sheetChange,
  beforeHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const valuesResult = z.object({ values: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))).default([]) });
const metadataResult = z.object({
  properties: z.object({ title: z.string() }),
  sheets: z.array(z.object({ properties: z.object({ title: z.string(), gridProperties:
    z.object({ rowCount: z.number(), columnCount: z.number() }).optional() }) })).default([]),
});

const sheetAccess = z.record(z.uuid(), z.record(spreadsheetId, z.enum(["read", "write"])));
type SheetAccess = "read" | "write";
class SheetAccessDenied extends SpreadsheetError {}

function hasSheetAccess(session: AuthSession, id: string, operation: SheetAccess) {
  const allowed = process.env.GOOGLE_SHEETS_ALLOWED_IDS?.split(/[\s,]+/);
  if (!session?.userId || !spreadsheetId.safeParse(id).success || !allowed?.includes(id)) return false;

  const config = process.env.GOOGLE_SHEETS_ACCESS_JSON;
  // Brak mapy pozwala tylko potwierdzonemu administratorowi czytać arkusze.
  // Jeśli mapa istnieje, obowiązuje każde konto. Błąd zamyka dostęp.
  if (config === undefined) return operation === "read" && isAdminEmail(session.email);
  try {
    const parsed = sheetAccess.safeParse(JSON.parse(config));
    const grant = parsed.data?.[session.userId]?.[id];
    return grant === "write" || (operation === "read" && grant === "read");
  } catch {
    return false;
  }
}

function connection() {
  const email = process.env.GOOGLE_SHEETS_CLIENT_EMAIL?.trim();
  const key = process.env.GOOGLE_SHEETS_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  if (!email || !key) {
    throw new SpreadsheetError("Boguś nie ma jeszcze połączenia z Google Sheets. Poproś administratora o dostęp.");
  }
  return new JWT({ email, key, scopes: [authScope] });
}

function rangeUrl(id: string, karta: string, zakres: string) {
  const a1 = `'${karta.replaceAll("'", "''")}'!${zakres}`;
  return new URL(`${api}/${id}/values/${encodeURIComponent(a1)}`);
}

function openGoogleSheet(session: AuthSession, id: string, operation: SheetAccess, signal?: AbortSignal) {
  let token: Promise<string> | undefined;

  async function call(url: URL, options?: { method: "PUT"; body: string }): Promise<unknown> {
    signal?.throwIfAborted();
    // Podgląd i sprawdzenie poprzednich wartości także wymagają prawa zapisu.
    if (!hasSheetAccess(session, id, options?.method === "PUT" ? "write" : operation)) {
      throw new SheetAccessDenied("Nie masz uprawnień do tej operacji w arkuszu. Poproś administratora o dostęp.");
    }
    token ??= connection().getAccessToken().then(({ token }) => {
      if (!token) throw new SpreadsheetError("Brak tokenu Google");
      return token;
    }).catch(() => { throw new SpreadsheetError("Nie udało się połączyć z Google Sheets. Poproś administratora o sprawdzenie dostępu."); });
    const response = await fetch(url, {
      ...options,
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
      cache: "no-store",
      redirect: "error",
      headers: { Authorization: `Bearer ${await token}`, "Content-Type": "application/json" },
    }).catch(() => { throw new SpreadsheetError("Nie udało się połączyć z Google Sheets. Spróbuj ponownie."); });
    if (response.status === 403 || response.status === 404) {
      throw new SpreadsheetError("Boguś nie ma dostępu do tego arkusza. Poproś administratora o jego udostępnienie.");
    }
    if (!response.ok) throw new SpreadsheetError("Sprawdź nazwę karty, zakres komórek i dostęp do arkusza.");
    return response.json().catch(() => { throw new SpreadsheetError("Nie udało się odczytać odpowiedzi z Google Sheets. Sprawdź arkusz przed kolejną próbą."); });
  }

  return {
    async list() {
      const url = new URL(`${api}/${id}`);
      url.searchParams.set("fields", "properties(title),sheets(properties(title,gridProperties(rowCount,columnCount)))");
      const result = metadataResult.safeParse(await call(url));
      if (!result.success) throw new SpreadsheetError("Nie udało się odczytać listy kart.");
      return { nazwa: result.data.properties.title.slice(0, 200),
        karty: result.data.sheets.slice(0, 50).map(({ properties }) => ({
          nazwa: properties.title, wiersze: properties.gridProperties?.rowCount, kolumny: properties.gridProperties?.columnCount,
        })),
      };
    },
    async values(karta: string, zakres: string, formulas = false) {
      const bounds = sheetRange(zakres, formulas ? 50 : 150);
      if (!bounds) throw new SpreadsheetError("Zakres musi być zapisany w formacie A1, np. A1:F20, i mieścić się w limicie komórek.");
      const url = rangeUrl(id, karta, zakres);
      url.searchParams.set("valueRenderOption", formulas ? "FORMULA" : "UNFORMATTED_VALUE");
      const result = valuesResult.safeParse(await call(url));
      if (!result.success) throw new SpreadsheetError("Nie udało się odczytać komórek.");
      return Array.from({ length: bounds.height }, (_, row) => Array.from({ length: bounds.width }, (_, column) => {
        const value = result.data.values[row]?.[column];
        if (formulas && !cellValue.nullable().safeParse(value ?? null).success) {
          throw new SpreadsheetError("Komórki zawierają dane za długie do bezpiecznego podglądu zapisu.");
        }
        return typeof value === "string" ? value.slice(0, 500) : value ?? null;
      }));
    },
    async update({ karta, zakres, wartosci }: SheetChange) {
      const url = rangeUrl(id, karta, zakres);
      url.searchParams.set("valueInputOption", "RAW");
      const result = z.object({ updatedCells: z.number().int().positive() }).safeParse(
        await call(url, { method: "PUT", body: JSON.stringify({ majorDimension: "ROWS", values: wartosci }) }),
      );
      if (!result.success) throw new SpreadsheetError("Nie udało się potwierdzić zapisu. Sprawdź komórki w Google Sheets przed ponowieniem.");
      return result.data.updatedCells;
    },
  };
}

export function readGoogleSheet(session: AuthSession, id: string, signal?: AbortSignal) {
  const { list, values } = openGoogleSheet(session, id, "read", signal);
  return { list, values };
}

function valuesHash(values: unknown) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

function confirmationKey() {
  const secret = process.env.SHEET_CONFIRMATION_SECRET;
  return secret && Buffer.byteLength(secret) >= 32 ? secret : null;
}

function signSheetConfirmation(secret: string, session: AuthSession, payload: string) {
  return createHmac("sha256", secret).update("sheet-confirmation-v2\0")
    .update(session.userId).update("\0").update(session.sessionId).update("\0").update(payload).digest();
}

export async function prepareGoogleWrite(session: AuthSession, change: SheetChange, signal?: AbortSignal) {
  const secret = confirmationKey();
  if (!session || !secret) throw new SpreadsheetError("Zapisywanie zmian w Google Sheets jest niedostępne. Skontaktuj się z administratorem.");
  if (!changeRange(change.zakres, change.wartosci)) throw new SpreadsheetError("Wartości muszą odpowiadać zakresowi, maksymalnie 50 komórek.");
  const sheet = openGoogleSheet(session, change.id, "write", signal);
  const [{ nazwa }, przed] = await Promise.all([sheet.list(), sheet.values(change.karta, change.zakres, true)]);
  const payload = Buffer.from(JSON.stringify({
    expiration: Date.now() + confirmationLifetime, change, beforeHash: valuesHash(przed),
  })).toString("base64url");
  return { typ: GOOGLE_PREVIEW, ...change, nazwa, przed,
    potwierdzenie: `${payload}.${signSheetConfirmation(secret, session, payload).toString("base64url")}` };
}

export async function googleWriteResponse(request: Request, body: object, session: AuthSession) {
  const input = z.object({ mode: z.literal("sheet-write"), confirmation: z.string().max(150_000) }).strict().safeParse(body);
  function error(message: string, status: number) {
    return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
  }
  const expired = "Podgląd jest nieważny lub wygasł. Poproś agenta o nowy podgląd zmiany.";
  if (!input.success) return error(expired, 400);
  const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(input.data.confirmation);
  if (!match) return error(expired, 400);
  const signature = Buffer.from(match[2], "base64url");
  const secret = confirmationKey();
  if (!secret) return error("Zapisywanie zmian w Google Sheets jest niedostępne. Skontaktuj się z administratorem.", 503);
  if (!timingSafeEqual(signature, signSheetConfirmation(secret, session, match[1]))) return error(expired, 400);
  let result: z.infer<typeof confirmation>;
  try {
    result = confirmation.parse(JSON.parse(Buffer.from(match[1], "base64url").toString("utf8")));
  } catch {
    return error(expired, 400);
  }
  if (result.expiration <= Date.now() || !changeRange(result.change.zakres, result.change.wartosci)) return error(expired, 400);
  try {
    const { id, karta, zakres } = result.change;
    const sheet = openGoogleSheet(session, id, "write", request.signal);
    if (valuesHash(await sheet.values(karta, zakres, true)) !== result.beforeHash) {
      return error("Komórki zmieniły się od przygotowania podglądu. Poproś agenta o nowy podgląd.", 409);
    }
    const count = await sheet.update(result.change);
    return Response.json({ updatedCells: count }, { headers: { "Cache-Control": "no-store" } });
  } catch (failure) {
    if (failure instanceof SheetAccessDenied) return error(failure.message, 403);
    return error(failure instanceof SpreadsheetError ? failure.message : "Nie udało się zapisać zmian w Google Sheets.", 502);
  }
}
