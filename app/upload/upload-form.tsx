"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import {
  isKnowledgeDocumentId, knowledgeContentLimit, knowledgeInputError, knowledgeUploadStreamType,
  type KnowledgeChunkingMode, type KnowledgeDocument, type KnowledgeUploadEvent, type KnowledgeUploadStage,
} from "../../lib/knowledge-base";
import { readNdjsonEvents } from "../../lib/ndjson";

const progressLabels: Record<KnowledgeUploadStage, string> = {
  split: "Dzielę tekst…",
  embed: "Tworzę embeddingi…",
  save: "Zapisuję…",
};

const stageLabels: Record<KnowledgeUploadStage, string> = {
  split: "Dzielenie tekstu",
  embed: "Tworzenie embeddingów",
  save: "Zapis",
};

const formatVersion = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Warsaw",
});

export default function UploadForm({ documents }: { documents: KnowledgeDocument[] | null }) {
  const router = useRouter();
  const locked = useRef(false);
  const [refreshing, startTransition] = useTransition();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [chunkingMode, setChunkingMode] = useState<KnowledgeChunkingMode>("paragraphs");
  const [progress, setProgress] = useState("");
  const [removingId, setRemovingId] = useState<string>();
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleteSuccess, setDeleteSuccess] = useState("");
  const busy = Boolean(progress || removingId || refreshing);

  function refresh() {
    startTransition(() => router.refresh());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current || refreshing) return;
    setSuccess("");

    const inputError = knowledgeInputError(title, content);
    if (inputError) {
      setError(inputError);
      return;
    }

    locked.current = true;
    setProgress("Sprawdzam tytuł…");
    setError("");
    let lastStage: KnowledgeUploadStage | undefined;

    try {
      let replaceIds: string[] | undefined;
      for (;;) {
        const response = await fetch("/api/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: knowledgeUploadStreamType },
          body: JSON.stringify({ title, content, chunkingMode, replaceIds }),
        });

        if (!response.ok) {
          const result = await response.json().catch(() => null);
          if (response.status === 409 && result?.type === "confirm" && Array.isArray(result.replaceIds) &&
              result.replaceIds.every((id: unknown) => typeof id === "string" && isKnowledgeDocumentId(id))) {
            if (result.replaceIds.length === 0) {
              setError("Poprzednia wersja została usunięta. Sprawdź listę i zdecyduj, czy dodać dokument od nowa.");
              refresh();
              return;
            }
            if (!window.confirm("Zastąpić poprzednią wersję dokumentu „" + title.trim() +
              "”? Jej fragmenty zostaną usunięte z bazy wiedzy.")) return;
            replaceIds = result.replaceIds;
            continue;
          }
          setError(typeof result?.error === "string" ? result.error : "Nie udało się rozpocząć importu. Spróbuj ponownie.");
          return;
        }

        if (!response.body || !response.headers.get("content-type")?.startsWith(knowledgeUploadStreamType)) {
          throw new Error("Brak informacji o przebiegu importu");
        }

        let finished = false;
        await readNdjsonEvents<KnowledgeUploadEvent>(response.body, (update) => {
          if (finished) return;
          if (update.type === "progress") {
            lastStage = update.stage;
            setProgress(progressLabels[update.stage]);
            return;
          }
          finished = true;
          if (update.type === "error") {
            setError(stageLabels[update.stage] + " — " + update.message);
            refresh();
          } else if (update.type === "saved") {
            setSuccess("Zapisano dokument „" + update.title + "”: " + update.chunkCount + " fragmentów");
            setTitle("");
            setContent("");
            refresh();
          }
        });
        if (!finished) throw new Error("Import nie zwrócił wyniku");
        return;
      }
    } catch {
      const prefix = lastStage ? stageLabels[lastStage] + " — " : "";
      setError(prefix + "Przerwano połączenie. Odśwież listę i sprawdź, czy dokument się zapisał, zanim ponowisz import.");
      refresh();
    } finally {
      locked.current = false;
      setProgress("");
    }
  }

  async function remove(document: KnowledgeDocument) {
    if (locked.current || refreshing ||
        !window.confirm("Usunąć dokument „" + document.title + "” razem ze wszystkimi fragmentami?")) return;
    locked.current = true;
    setRemovingId(document.id);
    setDeleteError("");
    setDeleteSuccess("");
    try {
      const response = await fetch("/api/upload?id=" + encodeURIComponent(document.id), { method: "DELETE" });
      if (response.status === 204) {
        setDeleteSuccess("Usunięto dokument „" + document.title + "”.");
        refresh();
      } else {
        const result = await response.json().catch(() => null);
        setDeleteError(typeof result?.error === "string" ? result.error : "Nie udało się usunąć dokumentu. Spróbuj ponownie.");
        if (response.status === 404) refresh();
      }
    } catch {
      setDeleteError("Przerwano połączenie podczas usuwania. Odśwież listę, aby sprawdzić wynik.");
      refresh();
    } finally {
      locked.current = false;
      setRemovingId(undefined);
    }
  }

  return (
    <>
      <form className="analysis-panel upload-form" onSubmit={submit} noValidate>
        <label htmlFor="knowledge-title">Tytuł</label>
        <input id="knowledge-title" name="title" value={title} onChange={(event) => setTitle(event.target.value)}
          required disabled={busy} />
        <label htmlFor="knowledge-content">Treść</label>
        <textarea id="knowledge-content" name="content" value={content}
          onChange={(event) => setContent(event.target.value)} rows={14} maxLength={knowledgeContentLimit}
          aria-describedby="knowledge-content-count" required disabled={busy} />
        <p className="status upload-count" id="knowledge-content-count">
          {content.length.toLocaleString("pl-PL")} / {knowledgeContentLimit.toLocaleString("pl-PL")} znaków
        </p>
        <label htmlFor="knowledge-chunking">Sposób dzielenia tekstu</label>
        <select id="knowledge-chunking" name="chunkingMode" value={chunkingMode} disabled={busy}
          onChange={(event) => setChunkingMode(event.target.value === "fixed" ? "fixed" : "paragraphs")}>
          <option value="paragraphs">akapity</option>
          <option value="fixed">stałe kawałki</option>
        </select>
        <div className="upload-actions">
          <button type="submit" disabled={busy}>Dodaj do bazy wiedzy</button>
          <span className="status" role="status">{progress || success}</span>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </form>

      <section className="upload-documents" aria-labelledby="knowledge-documents-title">
        <h2 id="knowledge-documents-title">Dokumenty w bazie</h2>
        {deleteError && <p className="error" role="alert">{deleteError}</p>}
        {deleteSuccess && <p className="status" role="status">{deleteSuccess}</p>}
        {documents === null ? (
          <p className="error">Nie udało się wczytać dokumentów. Odśwież stronę, aby spróbować ponownie.</p>
        ) : documents.length === 0 ? (
          <p className="status">Baza wiedzy jest pusta.</p>
        ) : (
          <ul className="upload-document-list">
            {documents.map((document) => (
              <li key={document.id}>
                <div>
                  <strong className="upload-document-title">{document.title}</strong>
                  <div className="upload-document-details">
                    <span>Wersja <time dateTime={document.createdAt}>{formatVersion.format(new Date(document.createdAt))}</time></span>
                    <span>Fragmenty {document.chunkCount}</span>
                  </div>
                </div>
                <button className="secondary" type="button" disabled={busy}
                  aria-label={"Usuń dokument " + document.title} onClick={() => void remove(document)}>
                  {removingId === document.id ? "Usuwam…" : "Usuń"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
