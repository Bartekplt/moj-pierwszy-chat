import "server-only";
import { z } from "zod";
import { inventoryMissionId, inventoryProductLimit, type InventoryMissionResult, type InventoryRun } from "./missions.ts";
import type { ChatMessage } from "./chat.ts";
import type { KnowledgeDocument } from "./knowledge-base.ts";
import { packKnowledgeAnswer, unpackKnowledgeAnswer, type KnowledgeSource } from "./knowledge-sources.ts";
import { isGeneratedImage } from "./images.ts";
import type { UserDatabase } from "./server/auth.ts";
import type { UsageMeter } from "./server/rate-limit.ts";
import { generateConversationTitle } from "./server/conversation-title.ts";
import { isCommercePreference, isEmptyStoredProfile, sanitizeUserProfile, type ProfileEdit, type UserProfile } from "./server/user-profile.ts";

function logDatabaseError(operation: string, status: number, error: { code: string; message: string }) {
  const { code, message } = error;
  const signature = code === "42883"
    ? message.match(/^operator does not exist: (?:uuid|text|character varying|bigint|integer) [=><] (?:uuid|text|character varying|bigint|integer)$/)?.[0]
      ?? message.match(/^function (?:public\.|pg_catalog\.)?(?:match_chunks|commit_knowledge_upload|delete_knowledge_document)\([a-z ,]*\) does not exist$/)?.[0]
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
  position: number | string;
  role: "user" | "assistant";
  content: string;
  turn_key: string | null;
};
export type Database = {
  public: {
    Tables: {
      documents: {
        Row: { id: string | number; title: string; created_at: string };
        Insert: { title: string };
        Update: { title?: string };
        Relationships: [];
      };
      chunks: {
        Row: { id: string | number; document_id: string | number; chunk_index: number; content: string; embedding: string | null };
        Insert: { document_id: string; chunk_index: number; content: string; embedding: string };
        Update: { embedding?: string };
        Relationships: [{
          foreignKeyName: "chunks_document_id_fkey";
          columns: ["document_id"];
          isOneToOne: false;
          referencedRelation: "documents";
          referencedColumns: ["id"];
        }];
      };
      knowledge_upload_chunks: {
        Row: { upload_id: string; chunk_index: number; content: string; embedding: string };
        Insert: { upload_id: string; chunk_index: number; content: string; embedding: string };
        Update: Record<never, never>;
        Relationships: [];
      };
      user_profiles: {
        Row: { name: string | null; preferences: unknown };
        Insert: { name?: string | null; preferences?: Record<string, string> };
        Update: { name?: string | null; preferences?: Record<string, unknown> };
        Relationships: [];
      };
      notes: {
        Row: { id: string | number; created_at: string; user_id: string; content: string };
        Insert: { content: string };
        Update: { content?: string };
        Relationships: [];
      };
      mission_runs: {
        Row: { id: string | number; created_at: string; user_id: string; mission: string; input: string | null; result: string | null };
        Insert: { mission: string; input: string; result: string };
        Update: Record<never, never>;
        Relationships: [];
      };
      conversations: { Row: Conversation; Insert: { chat_key: string; title: string | null }; Update: { title?: string }; Relationships: [] };
      messages: {
        Row: Message;
        Insert: Pick<Message, "conversation_id" | "position" | "role" | "content" | "turn_key">;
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
      match_chunks: {
        Args: { query_embedding: string; match_count: number | null };
        Returns: { id: string | number; document_id: string | number; title: string; content: string; similarity: number }[];
      };
      commit_knowledge_upload: {
        Args: { p_upload_id: string; p_title: string; p_expected_ids: string[]; p_chunk_count: number };
        Returns: boolean;
      };
      delete_knowledge_document: { Args: { p_id: string }; Returns: boolean };
    };
  };
};

const savedInventoryResult = z.object({
  status: z.literal("inventory"),
  checkedOn: z.string(),
  rows: z.array(z.object({
    product: z.string(),
    stock: z.number().nullable(),
    days: z.number().nullable(),
    delivery: z.string().nullable(),
    shortage: z.number().nullable(),
    status: z.string(),
  })).max(inventoryProductLimit),
  control: z.string(),
});

function readStoredInventoryResult(value: string | null): InventoryRun["result"] {
  if (value === null) return null;
  try {
    const result = savedInventoryResult.safeParse(JSON.parse(value));
    return result.success ? result.data : value;
  } catch {
    return value;
  }
}

export async function saveInventoryRun(db: UserDatabase, input: string, result: InventoryMissionResult) {
  const { data, error, status } = await db.from("mission_runs")
    .insert({ mission: inventoryMissionId, input, result: JSON.stringify(result) })
    .select("created_at").single();
  if (error) {
    logDatabaseError("save_inventory_run", status, error);
    throw new Error("Nie udało się zapisać wykonania misji.");
  }
  return new Date(data.created_at).toISOString();
}

export async function listInventoryRuns(db: UserDatabase, userId: string): Promise<InventoryRun[]> {
  const { data, error, status } = await db.from("mission_runs")
    .select("id::text, created_at, input, result")
    .eq("mission", inventoryMissionId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(5);
  if (error) {
    logDatabaseError("list_inventory_runs", status, error);
    throw new Error("Nie udało się odczytać wykonań misji.");
  }
  return data.map(({ id, created_at, input, result }) => ({
    id, createdAt: new Date(created_at).toISOString(), input, result: readStoredInventoryResult(result),
  }));
}

export async function deleteInventoryRun(db: UserDatabase, userId: string, id: string) {
  const { data, error, status } = await db.from("mission_runs")
    .delete()
    .eq("id", id)
    .eq("mission", inventoryMissionId)
    .eq("user_id", userId)
    .select("id::text").maybeSingle();
  if (error) {
    logDatabaseError("delete_inventory_run", status, error);
    throw new Error("Nie udało się usunąć wykonania misji.");
  }
  return data !== null;
}

export async function loadKnowledgeDocumentOpenings(db: UserDatabase, signal: AbortSignal) {
  const documents: { id: string; title: string; opening: string }[] = [];
  let before: string | undefined;
  while (true) {
    const query = db.from("documents").select("id::text, title, chunks!chunks_document_id_fkey(content)")
      .eq("chunks.chunk_index", 0).order("id", { ascending: false }).limit(100).abortSignal(signal);
    const { data, error, status } = await (before ? query.lt("id", before) : query);
    if (error) {
      logDatabaseError("load_knowledge_document_openings", status, error);
      throw new Error("Nie udało się potwierdzić nazw firm w dokumentach");
    }
    documents.push(...data.map(({ id, title, chunks }) => ({ id, title, opening: chunks[0]?.content ?? "" })));
    if (data.length < 100) return documents;
    before = data[data.length - 1].id;
  }
}

export async function matchKnowledgeChunks(db: UserDatabase, embedding: number[], signal: AbortSignal, documentIds?: string[]) {
  if (documentIds?.length === 0) return [];
  // Przy wyszukiwaniu firmy filtr dokumentów musi zadziałać przed ograniczeniem do trzech wyników.
  const query = db.rpc("match_chunks", {
    query_embedding: JSON.stringify(embedding),
    match_count: documentIds ? null : 3,
  }).select("id::text, document_id::text, title, content, similarity");
  const { data, error, status } = await (documentIds
    ? query.in("document_id", documentIds).order("similarity", { ascending: false }).limit(3)
    : query).abortSignal(signal);
  if (error) {
    logDatabaseError("match_chunks", status, error);
    throw new Error("Nie udało się odczytać fragmentów bazy wiedzy");
  }
  return data.map(({ id, document_id, title, content, similarity }) =>
    ({ chunkId: id, documentId: document_id, title, content, similarity }));
}

export async function fillMissingKnowledgeEmbeddings(
  db: UserDatabase, embed: (values: string[]) => Promise<number[][]>, signal: AbortSignal, canEmbed: (text: string) => boolean,
) {
  const querySignal = () => AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
  let after: string | undefined;
  while (true) {
    signal.throwIfAborted();
    const query = db.from("chunks").select("id::text, content").is("embedding", null).order("id").limit(48);
    const { data, error, status } = await (after ? query.gt("id", after) : query).abortSignal(querySignal());
    if (error) {
      logDatabaseError("list_missing_knowledge_embeddings", status, error);
      throw new Error("Nie udało się odczytać fragmentów bez embeddingów");
    }
    if (data.length === 0) return;
    // Pominięte fragmenty nadal mają puste pole. Przejdź do kolejnej partii także wtedy, gdy odpadła cała strona.
    after = data[data.length - 1].id;
    const missing = data.filter(row => canEmbed(row.content));
    if (missing.length === 0) continue;

    const embeddings = await embed(missing.map(({ content }) => content));
    for (let offset = 0; offset < missing.length; offset += 8) {
      const updates = await Promise.all(missing.slice(offset, offset + 8).map(({ id }, index) =>
        db.from("chunks").update({ embedding: JSON.stringify(embeddings[offset + index]) })
          .eq("id", id).is("embedding", null).abortSignal(querySignal())));
      const failed = updates.find((update) => update.error);
      if (failed?.error) {
        logDatabaseError("fill_missing_knowledge_embedding", failed.status, failed.error);
        throw new Error("Nie udało się zapisać zaległych embeddingów");
      }
    }
  }
}

class KnowledgeUploadSetupError extends Error {
  name = "KnowledgeUploadSetupError";
}

function knowledgeDatabaseError(operation: string, status: number, error: { code: string; message: string }) {
  logDatabaseError(operation, status, error);
  if (["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code)) {
    return new KnowledgeUploadSetupError();
  }
  return new Error("Operacja na bazie wiedzy nie powiodła się");
}

export async function listKnowledgeDocuments(db: UserDatabase): Promise<KnowledgeDocument[]> {
  const signal = AbortSignal.timeout(8_000);
  const documents: KnowledgeDocument[] = [];
  let before: string | undefined;
  while (true) {
    const query = db.from("documents").select("id::text, title, created_at, chunks!chunks_document_id_fkey(count)")
      .order("id", { ascending: false }).limit(100).abortSignal(signal);
    const { data, error, status } = await (before ? query.lt("id", before) : query);
    if (error) throw knowledgeDatabaseError("list_knowledge_documents", status, error);

    documents.push(...data.map(({ id, title, created_at, chunks }) => ({
      id, title, createdAt: created_at, chunkCount: chunks[0]?.count ?? 0,
    })));
    if (data.length < 100) return documents.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    before = data[data.length - 1].id;
  }
}

export async function findKnowledgeDocumentIds(db: UserDatabase, title: string, signal: AbortSignal) {
  const ids: string[] = [];
  const querySignal = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
  while (true) {
    const query = db.from("documents").select("id::text").eq("title", title).order("id")
      .limit(100).abortSignal(querySignal);
    const { data, error, status } = await (ids.length ? query.gt("id", ids[ids.length - 1]) : query);
    if (error) throw knowledgeDatabaseError("find_knowledge_documents", status, error);
    ids.push(...data.map(({ id }) => id));
    if (data.length < 100) return ids;
  }
}

export async function hasKnowledgeUploadStorage(db: UserDatabase, signal: AbortSignal) {
  const { error, status } = await db.from("knowledge_upload_chunks").select("upload_id")
    .limit(1).abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)]));
  if (error && ["PGRST205", "42P01"].includes(error.code)) return false;
  if (error) throw knowledgeDatabaseError("check_knowledge_upload_storage", status, error);
  return true;
}

type EmbeddedKnowledgeChunk = { content: string; embedding: number[] };

function knowledgeChunkRows(chunks: EmbeddedKnowledgeChunk[], offset: number) {
  return chunks.slice(offset, offset + 100).map(({ content, embedding }, index) => ({
    chunk_index: offset + index,
    content,
    embedding: JSON.stringify(embedding),
  }));
}

export async function saveNewKnowledgeDocument(db: UserDatabase, title: string, chunks: EmbeddedKnowledgeChunk[], signal: AbortSignal) {
  // Obsługa nowych tytułów w bazie, w której migracja nie została jeszcze uruchomiona.
  if ((await findKnowledgeDocumentIds(db, title, signal)).length !== 0) return "conflict";
  signal.throwIfAborted();

  const { data: document, error, status } = await db.from("documents").insert({ title })
    .select("id::text").abortSignal(AbortSignal.timeout(8_000)).single();
  if (error) throw knowledgeDatabaseError("insert_knowledge_document", status, error);

  let saved = false;
  try {
    for (let offset = 0; offset < chunks.length; offset += 100) {
      signal.throwIfAborted();
      const rows = knowledgeChunkRows(chunks, offset).map((chunk) => ({ document_id: document.id, ...chunk }));
      const { error, status } = await db.from("chunks").insert(rows, { defaultToNull: false }).abortSignal(AbortSignal.timeout(8_000));
      if (error) throw knowledgeDatabaseError("insert_knowledge_chunks", status, error);
    }

    const ids = await findKnowledgeDocumentIds(db, title, signal);
    if (ids.length !== 1 || ids[0] !== document.id) return "conflict";
    saved = true;
    return "saved";
  } finally {
    if (!saved) {
      const fragments = await db.from("chunks").delete().eq("document_id", document.id)
        .abortSignal(AbortSignal.timeout(8_000));
      if (fragments.error) logDatabaseError("delete_incomplete_knowledge_chunks", fragments.status, fragments.error);

      const deleted = await db.from("documents").delete().eq("id", document.id)
        .abortSignal(AbortSignal.timeout(8_000));
      if (deleted.error) throw knowledgeDatabaseError("delete_incomplete_knowledge_document", deleted.status, deleted.error);
    }
  }
}

export async function saveKnowledgeDocument(
  db: UserDatabase,
  title: string,
  chunks: EmbeddedKnowledgeChunk[],
  replaceIds: string[],
  signal: AbortSignal,
) {
  const uploadId = crypto.randomUUID();
  let committed = false;
  try {
    // Mniejsze zapisy do tabeli roboczej nie zmieniają widocznych dokumentów.
    for (let offset = 0; offset < chunks.length; offset += 100) {
      signal.throwIfAborted();
      const rows = knowledgeChunkRows(chunks, offset).map((chunk) => ({ upload_id: uploadId, ...chunk }));
      const { error, status } = await db.from("knowledge_upload_chunks").insert(rows, { defaultToNull: false })
        .abortSignal(AbortSignal.timeout(8_000));
      if (error) throw knowledgeDatabaseError("stage_knowledge_chunks", status, error);
    }

    signal.throwIfAborted();
    const { data, error, status } = await db.rpc("commit_knowledge_upload", {
      p_upload_id: uploadId, p_title: title, p_expected_ids: replaceIds, p_chunk_count: chunks.length,
    }).abortSignal(AbortSignal.timeout(12_000));
    if (error) throw knowledgeDatabaseError("commit_knowledge_upload", status, error);
    if (data === false) return "conflict";
    if (data !== true) throw new Error("Brak potwierdzenia zapisu dokumentu");
    committed = true;
    return "saved";
  } finally {
    if (!committed) {
      const { error, status } = await db.from("knowledge_upload_chunks").delete().eq("upload_id", uploadId)
        .abortSignal(AbortSignal.timeout(8_000));
      if (error) logDatabaseError("delete_staged_knowledge_chunks", status, error);
    }
  }
}

export async function deleteKnowledgeDocument(db: UserDatabase, id: string) {
  const { data, error, status } = await db.rpc("delete_knowledge_document", { p_id: id })
    .abortSignal(AbortSignal.timeout(8_000));
  if (error) throw knowledgeDatabaseError("delete_knowledge_document", status, error);
  return data === true;
}

export async function loadStoredUserProfile(db: UserDatabase, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(3_000);
  const { data, error, status } = await db.from("user_profiles").select("name, preferences")
    .abortSignal(signal ? AbortSignal.any([signal, timeout]) : timeout).maybeSingle();
  if (error) {
    logDatabaseError("user_profiles", status, error);
    throw new Error("Nie udało się odczytać profilu");
  }
  return data;
}

export async function loadUserProfile(db: UserDatabase, signal?: AbortSignal): Promise<UserProfile | null> {
  const profile = await loadStoredUserProfile(db, signal);
  return profile ? sanitizeUserProfile(profile.name, profile.preferences) : null;
}

export async function saveUserProfile(
  db: UserDatabase,
  profile: UserProfile,
  signal: AbortSignal,
  { onlyIfEmpty = false } = {},
): Promise<boolean> {
  const name = profile.name?.trim();
  if (!name && Object.keys(profile.preferences).length === 0) return false;

  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await loadStoredUserProfile(db, signal);
    if (onlyIfEmpty && !isEmptyStoredProfile(current)) return false;
    if (!current) {
      // Domyślne auth.uid() ustala właściciela także przy dwóch równoczesnych zapisach.
      const { data, error, status } = await db.from("user_profiles")
        .upsert({ name: name ?? null, preferences: profile.preferences },
          { onConflict: "user_id", ignoreDuplicates: true, defaultToNull: false })
        .select("name").abortSignal(signal).maybeSingle();
      if (error) {
        logDatabaseError("insert_user_profile", status, error);
        throw new Error("Nie udało się zapisać profilu");
      }
      if (data) return true;
      continue;
    }

    const previous = current.preferences;
    if (previous !== null && (typeof previous !== "object" || Array.isArray(previous))) {
      throw new Error("Nieprawidłowy format preferencji profilu");
    }
    const preferences = { ...previous, ...profile.preferences };
    const query = db.from("user_profiles").update({ name: name ?? current.name, preferences });
    const matchName = current.name === null ? query.is("name", null) : query.eq("name", current.name);
    const matchProfile = previous === null
      ? matchName.is("preferences", null)
      : matchName.eq("preferences", JSON.stringify(previous));
    const { data, error, status } = await matchProfile.select("name").abortSignal(signal).maybeSingle();
    if (error) {
      logDatabaseError("save_user_profile", status, error);
      throw new Error("Nie udało się zapisać profilu");
    }
    if (data) return true;
  }
  return false;
}

export async function editUserProfile(db: UserDatabase, edit: ProfileEdit, requestSignal: AbortSignal): Promise<boolean> {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(8_000)]);
  for (let attempt = 0; attempt < 3; attempt++) {
    const profile = await loadStoredUserProfile(db, signal);
    if (!profile) {
      if (edit.value === null) return true;
      if (edit.field === "name") return saveUserProfile(db, { name: edit.value, preferences: {} }, signal);
      return isCommercePreference(edit.key) && saveUserProfile(db, { preferences: { [edit.key]: edit.value } }, signal);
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
        return isCommercePreference(edit.key) && saveUserProfile(db, { preferences: { [edit.key]: edit.value } }, signal);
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

export async function clearUserProfile(db: UserDatabase, requestSignal: AbortSignal) {
  const { error, status } = await db.from("user_profiles")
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

type ConversationRef = Pick<Conversation, "id" | "title">;

async function findConversation(db: UserDatabase, chatKey: string): Promise<ConversationRef | null> {
  const { data, error, status } = await db.from("conversations").select("id::text, title")
    .eq("chat_key", chatKey).abortSignal(AbortSignal.timeout(8_000)).maybeSingle();
  if (error) {
    logDatabaseError("find_conversation", status, error);
    throw new Error("Nie udało się odczytać rozmowy");
  }
  return data;
}

export async function prepareChatConversation(db: UserDatabase, chatKey: string, newConversation: boolean): Promise<ConversationRef | null> {
  const existing = await findConversation(db, chatKey);
  if (existing || !newConversation) return existing;

  // Unikalny chat_key odrzuca próbę utworzenia rozmowy z kluczem już zajętym.
  // Drugi odczyt przez RLS rozróżnia ponowienie własnego zapisu od braku dostępu.
  const { data, error, status } = await db.from("conversations").insert({ chat_key: chatKey, title: null })
    .select("id::text, title").abortSignal(AbortSignal.timeout(8_000)).single();
  if (error?.code === "23505") return findConversation(db, chatKey);
  if (error) {
    logDatabaseError("insert_conversation", status, error);
    throw new Error("Nie udało się zapisać rozmowy");
  }
  return data;
}

export async function saveChatTurn(
  db: UserDatabase, conversation: ConversationRef, user: ChatMessage, assistant: ChatMessage,
  meter: UsageMeter, options?: { localNote: true },
) {
  const userContent = messageContent(user);
  const assistantContent = messageContent(assistant);
  if (!assistantContent) return false;

  const knowledge = assistant.metadata?.usedTools?.includes("searchKnowledge");
  const content = knowledge ? packKnowledgeAnswer(assistantContent, assistant.metadata?.knowledgeSources ?? []) : assistantContent;

  for (let attempt = 0; attempt < 4; attempt++) {
    const signal = AbortSignal.timeout(8_000);
    const { data: saved, error: savedError, status: savedStatus } = await db.from("messages")
      .select("id::text").eq("conversation_id", conversation.id).eq("turn_key", user.id)
      .abortSignal(signal).maybeSingle();
    if (savedError) {
      logDatabaseError("find_saved_turn", savedStatus, savedError);
      throw new Error("Nie udało się sprawdzić zapisu wiadomości");
    }
    if (saved) return true;

    const { data: last, error: lastError, status: lastStatus } = await db.from("messages")
      .select("position::text").eq("conversation_id", conversation.id)
      .order("position", { ascending: false }).limit(1).abortSignal(signal).maybeSingle();
    if (lastError) {
      logDatabaseError("find_last_message", lastStatus, lastError);
      throw new Error("Nie udało się ustalić kolejności wiadomości");
    }
    const position = BigInt(last?.position ?? 0) + BigInt(1);
    // Jedno żądanie zapisuje obie wiadomości. Konflikt pozycji lub ponowienie
    // żądania sprawdzamy od nowa, korzystając z istniejących indeksów unikalnych.
    const { error, status } = await db.from("messages").insert([
      { conversation_id: conversation.id, position: position.toString(), role: "user", content: userContent, turn_key: user.id },
      { conversation_id: conversation.id, position: (position + BigInt(1)).toString(), role: "assistant", content, turn_key: null },
    ], { defaultToNull: false }).abortSignal(signal);
    if (!error) {
      if (!last && conversation.title === null) {
        const title = options?.localNote ? "Notatka ze sklepu" : await generateConversationTitle(userContent, assistantContent, meter);
        const result = await db.from("conversations").update({ title })
          .eq("id", conversation.id).is("title", null).abortSignal(AbortSignal.timeout(8_000));
        if (result.error) logDatabaseError("title_conversation", result.status, result.error);
      }
      return true;
    }
    if (error.code !== "23505") {
      logDatabaseError("insert_chat_turn", status, error);
      throw new Error("Nie udało się zapisać wiadomości");
    }
  }
  throw new Error("Nie udało się zapisać wiadomości");
}

export async function deleteConversation(db: UserDatabase, conversationId: string) {
  const { data, error, status } = await db.from("conversations").delete().eq("chat_key", conversationId)
    .select("id::text").abortSignal(AbortSignal.timeout(8_000)).maybeSingle();
  if (error) {
    logDatabaseError("delete_conversation", status, error);
    throw new Error("Nie udało się usunąć rozmowy z Supabase");
  }
  return data !== null;
}

export async function listConversations(db: UserDatabase) {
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

export async function loadConversation(db: UserDatabase, chatKey?: string) {
  const signal = AbortSignal.timeout(8_000);
  // Odczyt jako tekst zachowuje pełną wartość identyfikatorów bigint.
  const query = db.from("conversations").select("id::text, chat_key, title").abortSignal(signal);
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
  let position: string | number = 0;
  while (true) {
    const { data, error: messageError, status: messageStatus } = await db.from("messages")
      .select("id::text, turn_key, role, content, position::text")
      .eq("conversation_id", conversation.id).gt("position", position)
      .order("position", { ascending: true }).limit(pageSize).abortSignal(signal);
    if (messageError) {
      logDatabaseError("messages", messageStatus, messageError);
      throw new Error("Nie udało się wczytać wiadomości z Supabase");
    }
    messages.push(...data.map(({ id, turn_key, role, content }): ChatMessage => {
      const knowledge = role === "assistant" ? unpackKnowledgeAnswer(content) : null;
      return {
        id: turn_key ?? id, role, parts: [{ type: "text", text: knowledge?.text ?? content }],
        ...(knowledge && { metadata: {
          usedTools: ["searchKnowledge"],
          knowledgeSources: knowledge.refs.map((ref) => ({ ...ref, content: null })),
        } }),
      };
    }));
    if (data.length < pageSize) break;
    position = data[data.length - 1].position;
  }

  await loadKnowledgeSourceContent(db, messages);
  return { id: conversation.chat_key, title: conversation.title, messages };
}

async function loadKnowledgeSourceContent(db: UserDatabase, messages: ChatMessage[]) {
  const sources: KnowledgeSource[] = messages.flatMap(({ metadata }) => metadata?.knowledgeSources ?? []);
  const ids = [...new Set(sources.map(({ chunkId }) => chunkId))];
  if (!ids.length) return;

  const contents = new Map<string, string>();
  const signal = AbortSignal.timeout(5_000);
  for (let offset = 0; offset < ids.length; offset += 50) {
    const { data, error, status } = await db.from("chunks").select("id::text, content")
      .in("id", ids.slice(offset, offset + 50)).abortSignal(signal);
    if (error) {
      logDatabaseError("load_knowledge_source_content", status, error);
      break;
    }
    for (const { id, content } of data) contents.set(id, content);
  }
  for (const source of sources) source.content = contents.get(source.chunkId) ?? null;
}
