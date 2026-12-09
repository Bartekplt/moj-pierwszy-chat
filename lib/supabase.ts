import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { ChatMessage } from "./chat.ts";
import { isGeneratedImage } from "./images.ts";
import { generateConversationTitle } from "./server/conversation-title.ts";
import { isCommercePreference, sanitizeUserProfile, type ProfileEdit, type UserProfile } from "./server/user-profile.ts";

function logDatabaseError(operation: string, status: number, error: { code: string; message: string }) {
  const { code, message } = error;
  const signature = code === "42883"
    ? message.match(/^operator does not exist: (?:uuid|text|character varying|bigint|integer) [=><] (?:uuid|text|character varying|bigint|integer)$/)?.[0]
      ?? message.match(/^function (?:public\.|pg_catalog\.)?(?:save_chat_turn|hashtextextended|pg_advisory_xact_lock|gen_random_uuid)\([a-z ,]*\) does not exist$/)?.[0]
    : undefined;
  console.error("Błąd Supabase", {
    operation,
    status,
    code: /^(?:PGRST\d{3}|[0-9A-Z]{5})$/.test(code) ? code : undefined,
    signature,
  });
}

type Conversation = { id: string | number; chat_key: string; created_at: string; title: string | null };
type Message = {
  id: string | number;
  created_at: string;
  conversation_id: string | number;
  position: number;
  role: "user" | "assistant";
  content: string;
  turn_key: string | null;
};
type Database = {
  public: {
    Tables: {
      user_profiles: {
        Row: { name: string | null; preferences: unknown };
        Insert: { name?: string | null; preferences?: Record<string, string> };
        Update: { name?: string | null; preferences?: Record<string, unknown> };
        Relationships: [];
      };
      conversations: { Row: Conversation; Insert: Partial<Conversation>; Update: Partial<Conversation>; Relationships: [] };
      messages: {
        Row: Message;
        Insert: Partial<Message>;
        Update: Partial<Message>;
        Relationships: [{
          foreignKeyName: "messages_conversation_id_fkey";
          columns: ["conversation_id"];
          isOneToOne: false;
          referencedRelation: "conversations";
          referencedColumns: ["id"];
        }];
      };
    };
    Views: Record<string, never>;
    Functions: {
      save_chat_turn: {
        Args: {
          p_conversation_id: string;
          p_message_id: string;
          p_title: string | null;
          p_user_content: string;
          p_assistant_content: string;
        };
        Returns: boolean;
      };
      delete_chat_conversation: { Args: { p_conversation_id: string }; Returns: boolean };
      save_user_profile: { Args: { p_name: string | null; p_preferences: Record<string, string> }; Returns: boolean };
    };
  };
};

function supabase() {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) throw new Error("Brak konfiguracji Supabase");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
}

export async function loadStoredUserProfile(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(3_000);
  const { data, error, status } = await supabase().from("user_profiles").select("name, preferences")
    .abortSignal(signal ? AbortSignal.any([signal, timeout]) : timeout).maybeSingle();
  if (error) {
    logDatabaseError("user_profiles", status, error);
    throw new Error("Nie udało się odczytać profilu");
  }
  return data;
}

export async function loadUserProfile(signal?: AbortSignal): Promise<UserProfile | null> {
  const profile = await loadStoredUserProfile(signal);
  return profile ? sanitizeUserProfile(profile.name, profile.preferences) : null;
}

export async function saveUserProfile(profile: UserProfile, signal: AbortSignal): Promise<boolean> {
  const { data, error, status } = await supabase().rpc("save_user_profile", {
    p_name: profile.name ?? null,
    p_preferences: profile.preferences,
  }).abortSignal(signal);
  if (error) {
    logDatabaseError("save_user_profile", status, error);
    throw new Error("Nie udało się zapisać profilu");
  }
  return data;
}

export async function editUserProfile(edit: ProfileEdit, requestSignal: AbortSignal): Promise<boolean> {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(8_000)]);
  const db = supabase();

  for (let attempt = 0; attempt < 3; attempt++) {
    const profile = await loadStoredUserProfile(signal);
    if (!profile) {
      if (edit.value === null) return true;
      if (edit.field === "name") return saveUserProfile({ name: edit.value, preferences: {} }, signal);
      return isCommercePreference(edit.key) && saveUserProfile({ preferences: { [edit.key]: edit.value } }, signal);
    }

    let update;
    if (edit.field === "name") {
      if (profile.name === edit.value) return true;
      const query = db.from("user_profiles").update({ name: edit.value });
      update = profile.name === null ? query.is("name", null) : query.eq("name", profile.name);
    } else {
      const previous = profile.preferences;
      if (!previous || typeof previous !== "object" || Array.isArray(previous) || !Object.hasOwn(previous, edit.key)) {
        if (edit.value === null) return true;
        return isCommercePreference(edit.key) && saveUserProfile({ preferences: { [edit.key]: edit.value } }, signal);
      }
      const preferences = { ...previous } as Record<string, unknown>;
      if (edit.value === null) delete preferences[edit.key];
      else preferences[edit.key] = edit.value;
      // Zapis dopiero po dopasowaniu poprzedniego JSON-u chroni równoległe aktualizacje.
      update = db.from("user_profiles").update({ preferences }).eq("preferences", JSON.stringify(previous));
    }

    const { data, error, status } = await update.select("name").abortSignal(signal).maybeSingle();
    if (error) {
      logDatabaseError("edit_user_profile", status, error);
      throw new Error("Nie udało się zmienić profilu");
    }
    if (data) return true;
  }
  return false;
}

export async function clearUserProfile(requestSignal: AbortSignal) {
  const { error, status } = await supabase().from("user_profiles")
    .update({ name: null, preferences: {} })
    .or("name.not.is.null,preferences.not.is.null")
    .abortSignal(AbortSignal.any([requestSignal, AbortSignal.timeout(8_000)]));
  if (error) {
    logDatabaseError("clear_user_profile", status, error);
    throw new Error("Nie udało się wyczyścić profilu");
  }
}

function messageContent(message: ChatMessage) {
  return message.parts.map((part) => {
    if (part.type === "text") {
      return part.text.replace(/\0/g, "").replace(/!\[[^\]\n]*\]\([^\n)]*\)|data:image\/[a-z\d.+-]+;base64,[a-z\d+/=]+/gi, "[obraz]");
    }
    if ((part.type === "file" && part.mediaType.startsWith("image/")) ||
        ((part.type === "tool-generujObraz" || (part.type === "dynamic-tool" && part.toolName === "generujObraz")) &&
          part.state === "output-available" && isGeneratedImage(part.output))) return "\n[obraz]\n";
    return "";
  }).join("").trim();
}

export async function saveChatTurn(conversationId: string, user: ChatMessage, assistant: ChatMessage, newConversation: boolean) {
  const userContent = messageContent(user);
  const assistantContent = messageContent(assistant);
  if (!assistantContent) return false;
  const db = supabase();
  let title: string | null = null;
  if (newConversation) {
    const { data, error, status } = await db.from("conversations").select("chat_key")
      .eq("chat_key", conversationId).abortSignal(AbortSignal.timeout(8_000)).maybeSingle();
    if (error) {
      logDatabaseError("conversation_title", status, error);
      throw new Error("Nie udało się sprawdzić istnienia rozmowy w Supabase");
    }
    if (!data) title = await generateConversationTitle(userContent, assistantContent);
  }
  const { error, status } = await db.rpc("save_chat_turn", {
    p_conversation_id: conversationId,
    p_message_id: user.id,
    p_title: title,
    p_user_content: userContent,
    p_assistant_content: assistantContent,
  }).abortSignal(AbortSignal.timeout(8_000));
  if (error) {
    logDatabaseError("save_chat_turn", status, error);
    throw new Error("Nie udało się zapisać rozmowy w Supabase");
  }
  return true;
}

export async function deleteConversation(conversationId: string) {
  const { error, status } = await supabase().rpc("delete_chat_conversation", {
    p_conversation_id: conversationId,
  }).abortSignal(AbortSignal.timeout(8_000));
  if (error) {
    logDatabaseError("delete_chat_conversation", status, error);
    throw new Error("Nie udało się usunąć rozmowy z Supabase");
  }
}

export async function listConversations() {
  const db = supabase();
  const signal = AbortSignal.timeout(8_000);
  const conversations: { id: string; title: string | null; createdAt: string; messageCount: number }[] = [];
  let cursor: { id: string; created_at: string } | undefined;
  const pageSize = 100;

  while (true) {
    const query = db.from("conversations").select("id::text, chat_key, title, created_at, messages(count)")
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .limit(pageSize).abortSignal(signal);
    if (cursor) {
      const date = JSON.stringify(cursor.created_at);
      const id = JSON.stringify(cursor.id);
      query.or(`created_at.lt.${date},and(created_at.eq.${date},id.lt.${id})`);
    }
    const { data, error, status } = await query;
    if (error) {
      logDatabaseError("list_conversations", status, error);
      throw new Error("Nie udało się wczytać listy rozmów z Supabase");
    }
    conversations.push(...data.map(({ chat_key, title, created_at, messages }) => ({
      id: chat_key, title, createdAt: created_at, messageCount: messages[0]?.count ?? 0,
    })));
    if (data.length < pageSize) return conversations;
    cursor = data[data.length - 1];
  }
}

export async function loadConversation(chatKey?: string) {
  const db = supabase();
  const signal = AbortSignal.timeout(8_000);
  // Odczyt jako tekst zachowuje pełną wartość identyfikatorów bigint.
  const query = db.from("conversations").select("id::text, chat_key").abortSignal(signal);
  const { data: conversation, error, status } = await (chatKey
    ? query.eq("chat_key", chatKey)
    : query.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1)
  ).maybeSingle();
  if (error) {
    logDatabaseError("conversations", status, error);
    throw new Error("Nie udało się wczytać ostatniej rozmowy z Supabase");
  }
  if (!conversation) return null;

  const messages: ChatMessage[] = [];
  const pageSize = 100;
  let position = 0;
  while (true) {
    const { data, error: messageError, status: messageStatus } = await db.from("messages")
      .select("id::text, turn_key, role, content, position")
      .eq("conversation_id", conversation.id).gt("position", position)
      .order("position", { ascending: true }).limit(pageSize).abortSignal(signal);
    if (messageError) {
      logDatabaseError("messages", messageStatus, messageError);
      throw new Error("Nie udało się wczytać wiadomości z Supabase");
    }
    messages.push(...data.map(({ id, turn_key, role, content }): ChatMessage => ({
      id: turn_key ?? id, role, parts: [{ type: "text", text: content }],
    })));
    if (data.length < pageSize) return { id: conversation.chat_key, messages };
    position = data[data.length - 1].position;
  }
}
