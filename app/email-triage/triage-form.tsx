"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { loginPath } from "../../lib/auth/return-path";
import { triageBatchLength, triageMailLimit, triagePriorities, type TriageItem } from "../../lib/email-triage";

const failure = "Nie udało się odebrać wyniku. Spróbuj ponownie.";

function TriageCard({ item }: { item: TriageItem }) {
  const { number } = item;
  const [copyStatus, setCopyStatus] = useState("");

  if ("error" in item) return <article className="analysis-result">
    <h2>Mail {number}</h2>
    <p className="error">{item.error}</p>
  </article>;

  const { sender, subject, category, priority, reason, draft, sources } = item.email;
  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(draft);
      setCopyStatus("Szkic skopiowany.");
    } catch {
      setCopyStatus("Nie udało się skopiować szkicu. Możesz zaznaczyć tekst i skopiować go ręcznie.");
    }
  }

  return (
    <article className="analysis-result">
      <h2>{subject === "Nie podano" ? "Bez tematu" : subject}</h2>
      <p className="status">Mail {number} · Od: {sender}</p>
      <dl>
        <dt>Kategoria</dt><dd>{category}</dd>
        <dt>Priorytet</dt><dd>{priority}</dd>
        <dt>Uzasadnienie</dt><dd>{reason}</dd>
      </dl>
      <h3>Szkic odpowiedzi</h3>
      <p className="draft">{draft}</p>
      {sources.length > 0 && <ul className="triage-sources">
        {sources.map((title) => <li key={title}>📎 Źródło: {title}</li>)}
      </ul>}
      <div className="analysis-actions">
        <button type="button" className="secondary" onClick={copyDraft}>Kopiuj szkic</button>
        <span className="status" role="status">{copyStatus}</span>
      </div>
    </article>
  );
}

export default function EmailTriageForm() {
  const [text, setText] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState<TriageItem[]>([]);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => { pending.current?.abort(); }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !text.trim()) return;

    const controller = new AbortController();
    pending.current = controller;
    setWaiting(true);
    setError("");
    setItems([]);
    try {
      const response = await fetch("/api/email-triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });
      if (response.status === 401) {
        window.location.replace(loginPath("/email-triage"));
        return;
      }

      const body = await response.json();
      if (controller.signal.aborted) return;
      if (response.ok && Array.isArray(body?.items)) setItems(body.items);
      else setError(typeof body?.error === "string" ? body.error : failure);
    } catch {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        if (!controller.signal.aborted) setWaiting(false);
      }
    }
  }

  return (
    <>
      <form className="analysis-panel triage-form" onSubmit={submit}>
        <label htmlFor="triage-text">Wklej maile</label>
        <p id="triage-help" className="status">Wklej najwyżej {triageMailLimit} maili. Oddziel je linią zawierającą tylko <code>---</code>.</p>
        <textarea id="triage-text" aria-describedby="triage-help" value={text} rows={13} maxLength={triageBatchLength}
          disabled={waiting} required onChange={(event) => setText(event.target.value)} />
        <div className="analysis-actions">
          <button type="submit" disabled={waiting || !text.trim()}>Posortuj</button>
          <span className="status" role="status">{waiting && "Agent sortuje…"}</span>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      <div aria-live="polite" aria-busy={waiting}>
        {items.length > 0 && <dl className="triage-summary" aria-label="Podsumowanie priorytetów">
          {triagePriorities.map((priority) => (
            <div key={priority}>
              <dt>{priority}</dt>
              <dd>{items.filter((item) => "email" in item && item.email.priority === priority).length}</dd>
            </div>
          ))}
        </dl>}
        {items.map((item) => <TriageCard key={item.number} item={item} />)}
      </div>
    </>
  );
}
