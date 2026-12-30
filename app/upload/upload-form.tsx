"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import {
  isKnowledgeDocumentId, knowledgeContentLimit, knowledgeFieldErrors, knowledgeUploadStreamType,
  type KnowledgeChunkingMode, type KnowledgeDocument, type KnowledgeUploadEvent, type KnowledgeUploadStage,
} from "../../lib/knowledge-base";
import { readNdjsonEvents } from "../../lib/ndjson";

const progressLabels: Record<KnowledgeUploadStage, string> = {
  split: "Dzielę tekst…",
  embed: "Przygotowuję dokument do wyszukiwania…",
  save: "Zapisuję…",
};

const stageLabels: Record<KnowledgeUploadStage, string> = {
  split: "Dzielenie tekstu",
  embed: "Przygotowanie do wyszukiwania",
  save: "Zapis",
};

const formatVersion = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Warsaw",
});
const plural = new Intl.PluralRules("pl-PL");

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
  const [showErrors, setShowErrors] = useState(false);
  const errors = knowledgeFieldErrors(title, content);
  const titleError = showErrors && errors.title;
  const tooLong = content.length > knowledgeContentLimit;
  const contentError = (showErrors || tooLong) && errors.content;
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

    setError("");
    if (errors.title || errors.content) {
      setShowErrors(true);
      const invalid = document.getElementById(errors.title ? "knowledge-title" : "knowledge-content");
      invalid?.focus();
      invalid?.scrollIntoView({ block: "center" });
      return;
    }

    setShowErrors(false);
    locked.current = true;
    setProgress("Sprawdzam tytuł…");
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
            const count = result.replaceIds.length;
            const versions = count === 1 ? "1 wersję" : `${count} ${plural.select(count) === "few" ? "wersje" : "wersji"}`;
            const warning = count === 1 ? "Usuniesz z bazy wszystkie jej fragmenty."
              : "Usuniesz z bazy wszystkie fragmenty tych wersji.";
            if (!window.confirm(`Zastąpić ${versions} dokumentu „${title.trim()}”? ${warning}`)) return;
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
            setError(update.stage === "embed" ? update.message : stageLabels[update.stage] + " — " + update.message);
            refresh();
          } else if (update.type === "saved") {
            const form = plural.select(update.chunkCount);
            const unit = form === "one" ? "fragment" : form === "few" ? "fragmenty" : "fragmentów";
            setSuccess(`Zapisano dokument „${update.title}” (${update.chunkCount} ${unit}).`);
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
      <form className="analysis-panel upload-form" onSubmit={submit} onChange={() => setSuccess("")} noValidate>
        <p className="status">Dodaj informacje o sklepie, z których Boguś może korzystać w odpowiedziach.</p>
        <label htmlFor="knowledge-title">Tytuł dokumentu</label>
        <input id="knowledge-title" placeholder="Np. Zasady zwrotów" name="title" value={title} onChange={(event) => setTitle(event.target.value)}
          aria-invalid={Boolean(titleError)} aria-describedby={titleError ? "knowledge-title-error" : undefined}
          required disabled={busy} />
        {titleError && <p className="error" id="knowledge-title-error" role="alert">{titleError}</p>}
        <label htmlFor="knowledge-content">Treść</label>
        <textarea id="knowledge-content" placeholder="Wklej treść dokumentu…" name="content" value={content}
          onChange={(event) => setContent(event.target.value)} rows={14}
          aria-invalid={Boolean(contentError)}
          aria-describedby={contentError ? "knowledge-content-error knowledge-content-count" : "knowledge-content-count"}
          required disabled={busy} />
        {contentError && <p className="error" id="knowledge-content-error" role="alert">{contentError}</p>}
        <p className="status upload-count" id="knowledge-content-count">
          {content.length.toLocaleString("pl-PL")} / {knowledgeContentLimit.toLocaleString("pl-PL")} znaków
        </p>
        <label htmlFor="knowledge-chunking">Sposób dzielenia tekstu</label>
        <select id="knowledge-chunking" name="chunkingMode" value={chunkingMode} disabled={busy}
          onChange={(event) => setChunkingMode(event.target.value === "fixed" ? "fixed" : "paragraphs")}>
          <option value="paragraphs">Według akapitów</option>
          <option value="fixed">Fragmenty o stałej długości</option>
        </select>
        <div className="upload-actions">
          <button type="submit" disabled={busy || tooLong}>Dodaj do bazy wiedzy</button>
          <span className="status" role="status">{progress || success}</span>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </form>

      <section className="upload-documents" aria-labelledby="knowledge-documents-title">
        <h2 id="knowledge-documents-title">Dokumenty w bazie</h2>
        {deleteError && <p className="error" role="alert">{deleteError}</p>}
        {deleteSuccess && <p className="status" role="status">{deleteSuccess}</p>}
        {documents === null ? (
          <p className="error" role="alert">Nie udało się wczytać dokumentów. Odśwież stronę, aby spróbować ponownie.</p>
        ) : documents.length === 0 ? (
          <p className="status">Dodaj pierwszy dokument w formularzu powyżej. Tutaj zobaczysz listę zapisanych materiałów.</p>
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
