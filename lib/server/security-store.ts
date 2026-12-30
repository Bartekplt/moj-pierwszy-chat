import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { chatSecurityEvents } from "./chat-security-events.ts";
import { canManageKnowledge } from "./admin.ts";
import type { AuthSession } from "./auth.ts";

export const blockedKinds = [
  "odrzucone wejście", "odrzucony dokument", "zatrzymana odpowiedź",
  "limit godzinowy", "limit dzienny", "brak dostępu",
] as const;
export const attemptKinds = [
  ...blockedKinds,
  ...Object.values(chatSecurityEvents).map(({ kind }) => kind),
] as const;
const securityKinds = [
  ...attemptKinds, "blokada konta", "odblokowanie konta", "zmiana w toku", "niepotwierdzona zmiana",
] as const;
type SecurityKind = typeof securityKinds[number];
type SecurityEvent = {
  user_id: string | null; user_email: string | null; kind: SecurityKind; reason: string;
};
type UsageRow = {
  reserved_tokens: number;
  endpoint: string;
  created_at: string;
  id: string; user_id: string; model: string | null; input_tokens: number; output_tokens: number;
};

type SecurityDatabase = {
  public: {
    Tables: {
      api_usage: { Row: UsageRow; Insert: Record<never, never>;
        Update: Partial<Pick<UsageRow, "endpoint" | "model" | "input_tokens" | "output_tokens" | "reserved_tokens">>; Relationships: [] };
      security_events: {
        Row: SecurityEvent & { id: string; created_at: string };
        Insert: Pick<SecurityEvent, "kind" | "reason"> & Partial<Pick<SecurityEvent, "user_id" | "user_email">>;
        Update: Pick<SecurityEvent, "kind">;
        Relationships: [];
      };
      // Jedynie daty i właściciele do liczenia rozmów. Bez tytułów i wiadomości.
      conversations: {
        Row: { user_id: string | null; created_at: string };
        Insert: never; Update: never; Relationships: [];
      };
      messages: {
        Row: { user_id: string | null; created_at: string; role: "user" | "assistant" };
        Insert: never; Update: never; Relationships: [];
      };
      mission_runs: {
        Row: { inventory_result_at: string | null };
        Insert: never; Update: never; Relationships: [];
      };
      briefings: {
        Row: { created_at: string; trigger_type: string; status: string };
        Insert: never; Update: never; Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      reserve_provider_budget: {
        Args: {
          p_usage_id: string | null; p_user_id: string | null; p_daily_limit: number | null;
          p_tokens: number; p_kind: string; p_project_limit: number; p_kind_limit: number;
        };
        Returns: unknown;
      };
      reserve_metered_api_usage: {
        Args: {
          p_user_id: string; p_user_email: string | null; p_endpoint: string; p_model: string | null;
          p_limit: number; p_daily_limit: number;
        };
        Returns: unknown;
      };
      security_overview: { Args: { p_daily_limit: number }; Returns: unknown };
    };
  };
};

export function securityDatabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) return null;
  return createClient<SecurityDatabase>(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
}

export async function logSecurityEvent(
  actor: Partial<Pick<AuthSession, "userId" | "email">> | null,
  kind: SecurityKind,
  reason: string,
) {
  try {
    const db = securityDatabase();
    const result = await db?.from("security_events").insert({
      kind, reason,
      ...(actor?.userId && { user_id: actor.userId }),
      ...(actor?.email && { user_email: actor.email }),
    }).abortSignal(AbortSignal.timeout(3_000));
    if (result?.error) console.error("Nie udało się zapisać zdarzenia bezpieczeństwa.");
  } catch {
    console.error("Nie udało się zapisać zdarzenia bezpieczeństwa.");
  }
}

const account = { user_id: z.string().nullable(), user_email: z.string().nullable() };
const timestamp = z.iso.datetime({ offset: true });
const overviewSchema = z.object({
  period: z.object({ startsAt: timestamp, endsAt: timestamp, remainingSeconds: z.number().int().nonnegative() }),
  logs: z.array(z.object({ ...account, id: z.string(), kind: z.enum(securityKinds), reason: z.string(), created_at: z.iso.datetime({ offset: true }) })),
  alerts: z.array(z.object({ ...account, kind: z.enum(["limit godzinowy", "limit dzienny"]), created_at: z.iso.datetime({ offset: true }) })),
  warnings: z.array(z.object({ ...account, tokens: z.number(), created_at: timestamp })),
  leaders: z.array(z.object({ ...account, input_tokens: z.number(), output_tokens: z.number(), tokens: z.number() })),
});

export function dailyTokenLimit() {
  const limit = Number(process.env.DAILY_TOKEN_LIMIT?.trim() || 10_000);
  return Number.isInteger(limit) && limit >= 1 && limit <= 2_147_483_647 ? limit : null;
}

export async function loadSecurityOverview(session: AuthSession | null) {
  if (!session || !canManageKnowledge(session)) throw new Error("Brak dostępu");
  const db = securityDatabase();
  const limit = dailyTokenLimit();
  if (!db || limit === null) throw new Error("Brak konfiguracji panelu bezpieczeństwa.");
  const { data, error } = await db.rpc("security_overview", { p_daily_limit: limit }).abortSignal(AbortSignal.timeout(8_000));
  if (error) throw new Error("Nie udało się wczytać panelu bezpieczeństwa.");
  return overviewSchema.parse(data);
}
