"use client";

import Link from "../page-link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { conversationHref } from "../../lib/chat";

type Conversation = { id: string; title: string; createdAt: string; dateLabel: string; messageLabel: string };

export default function ConversationList({ conversations }: { conversations: Conversation[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [deleted, setDeleted] = useState<Set<string>>(() => new Set());
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const visible = conversations.filter(({ id }) => !deleted.has(id));
  const selectedIds = visible.filter(({ id }) => selected.has(id)).map(({ id }) => id);
  const allSelected = selectedIds.length === visible.length;

  function toggle(id: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function remove(ids: string[], title?: string) {
    if (pending || ids.length === 0) return;
    const question = title === undefined
      ? `Usunąć zaznaczone rozmowy (${ids.length}) wraz z ich wiadomościami?`
      : `Usunąć rozmowę „${title}” razem ze wszystkimi wiadomościami?`;
    if (!window.confirm(question)) return;

    setNotice("");
    setError("");
    setPending(true);
    const removed = new Set<string>();
    let missing = 0;
    try {
      const batchSize = 4;
      for (let offset = 0; offset < ids.length; offset += batchSize) {
        const batch = ids.slice(offset, offset + batchSize);
        const results = await Promise.all(batch.map(async (id) => {
          try {
            return (await fetch(`/api/history/${encodeURIComponent(id)}`, { method: "DELETE" })).status;
          } catch {
            return 0;
          }
        }));
        results.forEach((status, index) => {
          if (status === 204 || status === 404) removed.add(batch[index]);
          if (status === 404) missing++;
        });
        if (results.includes(401)) {
          window.location.replace("/");
          return;
        }
      }

      if (removed.size) {
        setDeleted((previous) => new Set([...previous, ...removed]));
        setSelected((previous) => new Set([...previous].filter((id) => !removed.has(id))));
        router.refresh();
      }
      if (missing) setNotice(ids.length === 1
        ? "Tej rozmowy nie ma już w historii."
        : `W historii nie było już ${missing} z ${ids.length} zaznaczonych rozmów.`);
      const failedCount = ids.length - removed.size;
      if (failedCount) setError(ids.length > 1
        ? `Nie udało się usunąć ${failedCount} z ${ids.length} zaznaczonych rozmów. Spróbuj ponownie.`
        : "Nie udało się usunąć rozmowy. Spróbuj ponownie.");
    } finally {
      setPending(false);
    }
  }

  const feedback = notice && <p className="status" role="status">{notice}</p>;
  if (visible.length === 0) {
    return (
      <>
        {feedback}
        <p className="history-empty">Wybierz „Nowa rozmowa” i napisz do Bogusia. Zapisane rozmowy znajdziesz tutaj.</p>
      </>
    );
  }

  return (
    <>
      <div className="history-selection">
        <label className="history-checkbox">
          <input type="checkbox" checked={allSelected} disabled={pending}
            ref={(input) => { if (input) input.indeterminate = !allSelected && selectedIds.length > 0; }}
            onChange={(event) => setSelected(new Set(event.target.checked ? visible.map(({ id }) => id) : []))} />
          Zaznacz wszystkie
        </label>
        <span className="history-selection-count" role="status">Zaznaczono {selectedIds.length} z {visible.length}</span>
        <button type="button" className="secondary history-bulk-delete" disabled={pending || selectedIds.length === 0}
          onClick={() => void remove(selectedIds)}>Usuń zaznaczone</button>
      </div>
      {pending && <p className="activity" role="status">Usuwam rozmowy…</p>}
      {feedback}
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="history-list">
        {visible.map(({ id, title, createdAt, dateLabel, messageLabel }) => (
          <li key={id} data-selected={selected.has(id) || undefined}>
            <label className="history-checkbox history-row-checkbox">
              <input type="checkbox" aria-label={`Zaznacz rozmowę: ${title}`} checked={selected.has(id)}
                disabled={pending} onChange={() => toggle(id)} />
            </label>
            <Link className="history-entry" href={conversationHref(id)} prefetch={false}>
              <span className="history-title">{title}</span>
              <span className="history-details">
                <time dateTime={createdAt}>{dateLabel}</time>
                <span>{messageLabel}</span>
              </span>
            </Link>
            <div className="history-delete">
              <button type="button" className="secondary" disabled={pending} aria-label={`Usuń rozmowę: ${title}`}
                onClick={() => void remove([id], title)}>Usuń</button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
