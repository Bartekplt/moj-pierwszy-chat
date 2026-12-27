import "server-only";
import { createClient } from "@supabase/supabase-js";
import { briefingTimeZone, type BriefingSources, type BriefingStatus } from "../briefing.ts";
import type { WebhookEvent } from "../webhook.ts";

export type BriefingTrigger = "ręcznie" | "cron" | "webhook";

type BriefingDatabase = {
  public: {
    Tables: {
      briefings: {
        Row: {
          id: number;
          created_at: string;
          content: string;
          status: BriefingStatus;
          trigger_type: BriefingTrigger;
          sources: unknown;
        };
        Insert: {
          id?: number;
          created_at: string;
          content: string;
          status: BriefingStatus;
          trigger_type: BriefingTrigger;
          sources: BriefingSources | WebhookEvent;
        };
        Update: Record<never, never>;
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
    async save(briefing: Omit<BriefingInsert, "id">, signal: AbortSignal) {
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
      return data;
    },
    async latest() {
      const { data, error } = await db.from("briefings").select("content, created_at, status, sources").neq("trigger_type", "webhook")
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1)
        .abortSignal(AbortSignal.timeout(8_000)).maybeSingle();
      if (error) throw new BriefingError("Nie udało się odczytać briefingu z Supabase.", 502);
      return data;
    },
    async recent() {
      const { data, error } = await db.from("briefings").select("id::text, content, created_at, status, trigger_type, sources")
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(20)
        .abortSignal(AbortSignal.timeout(8_000));
      if (error) throw new BriefingError("Nie udało się odczytać historii briefingów z Supabase.", 502);
      return data;
    },
  };
}
