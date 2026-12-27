import "server-only";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { briefingTimeZone, type BriefingSources, type BriefingStatus } from "../briefing.ts";
import type { WebhookEvent } from "../webhook.ts";

export type BriefingTrigger = "ręcznie" | "cron" | "webhook";

const pendingWebhook = "przetwarzanie";
const webhookLeaseMs = 120_000;

type StoredStatus = BriefingStatus | typeof pendingWebhook;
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
        };
        Insert: {
          id?: number | string;
          created_at: string;
          content: string;
          status: StoredStatus;
          trigger_type: BriefingTrigger;
          sources: BriefingSources | WebhookEvent;
        };
        Update: { created_at?: string; content?: string; status?: StoredStatus; sources?: WebhookEvent };
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: Record<never, never>;
  };
};

type BriefingInsert = BriefingDatabase["public"]["Tables"]["briefings"]["Insert"];

function webhookRowId(eventId: string) {
  // Dalsza część zakresu bigint jest oddzielona od dodatniej sekwencji i ujemnych kluczy crona.
  const hash = createHash("sha256").update(eventId).digest("hex").slice(0, 15);
  return (-(BigInt(1) << BigInt(62)) - BigInt(`0x${hash}`)).toString();
}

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

  let db;
  try {
    db = createClient<BriefingDatabase>(url, key, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
    });
  } catch {
    throw new BriefingError("Nie udało się skonfigurować Supabase dla briefingu. Sprawdź SUPABASE_URL lub NEXT_PUBLIC_SUPABASE_URL.", 503);
  }

  return {
    async reserveWebhook(event: WebhookEvent, createdAt: string, signal: AbortSignal): Promise<WebhookReservation> {
      const match = { event_id: event.event_id };
      const { data: previous, error: previousError } = await db.from("briefings").select("created_at")
        .eq("trigger_type", "webhook").neq("status", pendingWebhook).contains("sources", match)
        .order("created_at", { ascending: false }).limit(1).abortSignal(signal).maybeSingle();
      if (previousError) throw new BriefingError("Nie udało się sprawdzić, czy zdarzenie już obsłużono.", 502);
      if (previous) return { state: "handled", createdAt: previous.created_at };

      const id = webhookRowId(event.event_id);
      const claim = { id, createdAt };
      const { error } = await db.from("briefings").insert({
        id, created_at: createdAt, content: "", status: pendingWebhook, trigger_type: "webhook", sources: event,
      }).abortSignal(signal);
      if (!error) return { state: "claimed", claim };
      if (error.code !== "23505") throw new BriefingError("Nie udało się zarezerwować obsługi zdarzenia.", 502);

      const { data: current, error: currentError } = await db.from("briefings").select("created_at, status")
        .eq("id", id).eq("trigger_type", "webhook").contains("sources", match).abortSignal(signal).maybeSingle();
      if (currentError || !current) throw new BriefingError("Zdarzenia nie udało się zarezerwować. Ponów próbę później.", 503);
      if (current.status !== pendingWebhook) return { state: "handled", createdAt: current.created_at };
      if (Date.parse(createdAt) - Date.parse(current.created_at) < webhookLeaseMs) return { state: "busy" };

      // Po przerwaniu procesu tylko jeden ponowiony webhook może przejąć wygasły wpis roboczy.
      const { data: renewed, error: renewError } = await db.from("briefings").update({ created_at: createdAt, sources: event })
        .eq("id", id).eq("trigger_type", "webhook").eq("status", pendingWebhook).eq("created_at", current.created_at)
        .select("id::text").abortSignal(signal).maybeSingle();
      if (renewError) throw new BriefingError("Nie udało się wznowić obsługi zdarzenia.", 502);
      return renewed ? { state: "claimed", claim } : { state: "busy" };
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
      const { data, error } = await db.from("briefings").select("content, created_at, status, sources").neq("trigger_type", "webhook")
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1)
        .abortSignal(AbortSignal.timeout(8_000)).maybeSingle();
      if (error) throw new BriefingError("Nie udało się odczytać briefingu z Supabase.", 502);
      return data && data.status !== pendingWebhook ? { ...data, status: data.status } : null;
    },
    async recent() {
      const { data, error } = await db.from("briefings").select("id::text, content, created_at, status, trigger_type, sources")
        .neq("status", pendingWebhook).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(20)
        .abortSignal(AbortSignal.timeout(8_000));
      if (error) throw new BriefingError("Nie udało się odczytać historii briefingów z Supabase.", 502);
      return data.flatMap(({ status, ...briefing }) => status === pendingWebhook ? [] : [{ ...briefing, status }]);
    },
  };
}
