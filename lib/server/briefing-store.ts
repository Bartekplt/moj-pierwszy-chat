import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { briefingTimeZone, type BriefingSources, type BriefingStatus } from "../briefing.ts";
import type { WebhookEvent } from "../webhook.ts";
import { isAdminEmail } from "./admin.ts";
import type { AuthSession } from "./auth.ts";

export type BriefingTrigger = "ręcznie" | "cron" | "webhook";

const sharedTriggers: BriefingTrigger[] = ["cron", "ręcznie"];
type WebhookReceipt = Pick<WebhookEvent, "event_id" | "type">;
type WebhookSource = Pick<WebhookEvent, "type">;

const pendingWebhook = "przetwarzanie";
const webhookLeaseMs = 120_000;

type StoredStatus = BriefingStatus | typeof pendingWebhook;
type WebhookRow = { id: string; created_at: string; status: StoredStatus };
type WebhookClaim = { id: string; createdAt: string };
type WebhookReservation =
  | { state: "handled"; createdAt: string }
  | { state: "busy" }
  | { state: "claimed"; claim: WebhookClaim };

type BriefingDatabase = {
  public: {
    Tables: {
      briefings: {
        Row: {
          id: number | string;
          created_at: string;
          content: string;
          status: StoredStatus;
          trigger_type: BriefingTrigger;
          sources: unknown;
          event_id: string | null;
        };
        Insert: {
          id?: number | string;
          created_at: string;
          content: string;
          status: StoredStatus;
          trigger_type: BriefingTrigger;
          sources: BriefingSources | WebhookSource;
          event_id?: string;
        };
        Update: { created_at?: string; content?: string; status?: StoredStatus; sources?: WebhookSource; event_id?: string };
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: Record<never, never>;
  };
};

type BriefingInsert = BriefingDatabase["public"]["Tables"]["briefings"]["Insert"];

const dayMs = 86_400_000;
const warsawDate = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: briefingTimeZone });
const warsawOffset = new Intl.DateTimeFormat("en-US", { timeZoneName: "longOffset", timeZone: briefingTimeZone });

function utcDayStart(timestamp: string) {
  return Date.parse(`${warsawDate.format(new Date(timestamp))}T00:00:00Z`);
}

function warsawMidnight(utcDay: number) {
  // W Warszawie zmiana czasu następuje po północy lokalnej i po północy UTC.
  const offset = warsawOffset.formatToParts(utcDay).find((part) => part.type === "timeZoneName")?.value;
  return new Date(utcDay).toISOString().replace("Z", offset?.replace("GMT", "") || "Z");
}

export class BriefingError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Klucz secret omija RLS. Ten moduł udostępnia wyłącznie operacje na wspólnej tabeli briefings.
export function briefingStore() {
  const url = process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url) throw new BriefingError("Brakuje zmiennej SUPABASE_URL lub NEXT_PUBLIC_SUPABASE_URL.", 503);
  if (!key) throw new BriefingError("Brakuje zmiennej SUPABASE_SECRET_KEY.", 503);

  let db: SupabaseClient<BriefingDatabase>;
  try {
    db = createClient<BriefingDatabase>(url, key, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
    });
  } catch {
    throw new BriefingError("Nie udało się skonfigurować Supabase dla briefingu. Sprawdź SUPABASE_URL lub NEXT_PUBLIC_SUPABASE_URL.", 503);
  }

  async function findWebhook(eventId: string, signal: AbortSignal) {
    const { data, error } = await db.from("briefings").select("id::text, created_at, status")
      .eq("event_id", eventId).eq("trigger_type", "webhook").abortSignal(signal).maybeSingle();
    if (error) throw new BriefingError("Nie udało się sprawdzić, czy zdarzenie już obsłużono.", 502);
    return data;
  }

  async function useExistingWebhook(
    current: WebhookRow, event: WebhookReceipt, createdAt: string, signal: AbortSignal,
  ): Promise<WebhookReservation> {
    if (current.status !== pendingWebhook) return { state: "handled", createdAt: current.created_at };
    if (Date.parse(createdAt) - Date.parse(current.created_at) < webhookLeaseMs) return { state: "busy" };

    // Po przerwaniu procesu tylko jeden ponowiony webhook może przejąć wygasły wpis roboczy.
    const { data: renewed, error } = await db.from("briefings")
      .update({ event_id: event.event_id, created_at: createdAt, sources: { type: event.type } })
      .eq("id", current.id).eq("trigger_type", "webhook").eq("status", pendingWebhook).eq("created_at", current.created_at)
      .select("id::text").abortSignal(signal).maybeSingle();
    if (error?.code === "23505") return { state: "busy" };
    if (error) throw new BriefingError("Nie udało się wznowić obsługi zdarzenia.", 502);
    return renewed ? { state: "claimed", claim: { id: renewed.id, createdAt } } : { state: "busy" };
  }

  return {
    async reserveWebhook(event: WebhookReceipt, createdAt: string, signal: AbortSignal): Promise<WebhookReservation> {
      const current = await findWebhook(event.event_id, signal);
      if (current) return useExistingWebhook(current, event, createdAt, signal);

      // Wcześniejsze wpisy mają event_id tylko w JSON, także jeśli analiza została przerwana.
      const { data: legacy, error: legacyError } = await db.from("briefings").select("id::text, created_at, status")
        .eq("trigger_type", "webhook").is("event_id", null).contains("sources", { event_id: event.event_id })
        .order("created_at", { ascending: false }).abortSignal(signal);
      if (legacyError) throw new BriefingError("Nie udało się sprawdzić starszych zdarzeń webhooka.", 502);
      const previous = legacy.find(({ status }) => status !== pendingWebhook) ?? legacy[0];
      if (previous) return useExistingWebhook(previous, event, createdAt, signal);

      const { data: inserted, error } = await db.from("briefings").insert({
        event_id: event.event_id, created_at: createdAt, content: "", status: pendingWebhook, trigger_type: "webhook",
        sources: { type: event.type },
      }).select("id::text").abortSignal(signal).single();
      if (!error) return { state: "claimed", claim: { id: inserted.id, createdAt } };
      if (error.code !== "23505") throw new BriefingError("Nie udało się zarezerwować obsługi zdarzenia.", 502);

      // Unikalny indeks rozstrzyga wyścig na event_id przed uruchomieniem modelu.
      const winner = await findWebhook(event.event_id, signal);
      if (!winner) throw new BriefingError("Zdarzenia nie udało się zarezerwować. Ponów próbę później.", 503);
      return useExistingWebhook(winner, event, createdAt, signal);
    },
    async completeWebhook(claim: WebhookClaim, content: string, signal: AbortSignal) {
      const { data, error } = await db.from("briefings").update({ content, status: "ok" })
        .eq("id", claim.id).eq("trigger_type", "webhook").eq("status", pendingWebhook).eq("created_at", claim.createdAt)
        .select("id::text").abortSignal(signal).maybeSingle();
      if (error || !data) throw new BriefingError("Nie udało się zapisać notatki webhooka.", 502);
    },
    async releaseWebhook(claim: WebhookClaim) {
      const { error } = await db.from("briefings").delete()
        .eq("id", claim.id).eq("trigger_type", "webhook").eq("status", pendingWebhook).eq("created_at", claim.createdAt)
        .abortSignal(AbortSignal.timeout(4_000));
      if (error) console.warn("Nie udało się zwolnić rezerwacji webhooka. Wygaśnie automatycznie.");
    },
    async save(briefing: Omit<BriefingInsert, "id" | "status"> & { status: BriefingStatus }, signal: AbortSignal) {
      // Ujemny klucz dnia chroni zapisy cron przed wyścigiem. Sekwencja tabeli przydziela pozostałym wpisom dodatnie klucze.
      const id = briefing.trigger_type === "cron" ? -utcDayStart(briefing.created_at) / dayMs : undefined;
      const row: BriefingInsert = id === undefined ? briefing : { ...briefing, id };
      const { error } = await db.from("briefings").insert(row).abortSignal(signal);
      if (id !== undefined && error?.code === "23505") return false;
      if (error) throw new BriefingError("Nie udało się zapisać briefingu w Supabase.", 502);
      return true;
    },
    async findCron(timestamp: string, signal: AbortSignal) {
      const day = utcDayStart(timestamp);
      const { data, error } = await db.from("briefings").select("created_at, status").eq("trigger_type", "cron")
        .gte("created_at", warsawMidnight(day)).lt("created_at", warsawMidnight(day + dayMs))
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1)
        .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(4_000)])).maybeSingle();
      if (error) throw new BriefingError("Nie udało się sprawdzić, czy dzisiejszy briefing już istnieje.", 502);
      return data && data.status !== pendingWebhook ? { ...data, status: data.status } : null;
    },
    async latest() {
      const { data, error } = await db.from("briefings").select("content, created_at, status, sources").in("trigger_type", sharedTriggers)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1)
        .abortSignal(AbortSignal.timeout(8_000)).maybeSingle();
      if (error) throw new BriefingError("Nie udało się odczytać briefingu z Supabase.", 502);
      return data && data.status !== pendingWebhook ? { ...data, status: data.status } : null;
    },
    async recent(session: AuthSession) {
      if (!session?.userId || !session.sessionId) throw new BriefingError("Brak dostępu.", 401);
      const allowed: BriefingTrigger[] = isAdminEmail(session.email) ? [...sharedTriggers, "webhook"] : sharedTriggers;
      const { data, error } = await db.from("briefings").select("id::text, content, created_at, status, trigger_type, sources")
        .in("trigger_type", allowed).neq("status", pendingWebhook)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(20)
        .abortSignal(AbortSignal.timeout(8_000));
      if (error) throw new BriefingError("Nie udało się odczytać historii briefingów z Supabase.", 502);
      return data.flatMap(({ status, ...briefing }) => {
        if (status === pendingWebhook || !allowed.includes(briefing.trigger_type)) return [];
        // Dawne zdarzenia mają w sources pełne zgłoszenie. Widok potrzebuje tylko notatki.
        return [{ ...briefing, status, sources: briefing.trigger_type === "webhook" ? null : briefing.sources }];
      });
    },
  };
}
