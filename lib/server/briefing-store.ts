import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { BriefingSources, BriefingStatus } from "../briefing.ts";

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
        Insert: { content: string; status: BriefingStatus; trigger_type: BriefingTrigger; sources: BriefingSources };
        Update: Record<never, never>;
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: Record<never, never>;
  };
};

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
    async save(briefing: BriefingDatabase["public"]["Tables"]["briefings"]["Insert"], signal: AbortSignal) {
      const { error } = await db.from("briefings").insert(briefing).abortSignal(signal);
      if (error) throw new BriefingError("Nie udało się zapisać briefingu w Supabase.", 502);
    },
    async latest() {
      const { data, error } = await db.from("briefings").select("content, created_at, status, sources")
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1)
        .abortSignal(AbortSignal.timeout(8_000)).maybeSingle();
      if (error) throw new BriefingError("Nie udało się odczytać briefingu z Supabase.", 502);
      return data;
    },
  };
}
