"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { loginPath } from "../../lib/auth/return-path";
import { textLimitError } from "../../lib/text-limit";
import { isTriageBatch, summarizeTriage, triageBatchLength, triageMailLimit, updateTriage, type TriageResult } from "../../lib/email-triage";

const failure = "Nie udało się odebrać wyniku. Spróbuj ponownie.";

function TriageCard({ item }: { item: TriageResult }) {
  const { number } = item;
  const [copyStatus, setCopyStatus] = useState<{ draft: string; message: string }>();

  const email = "email" in item ? item.email : item.previous;
  if (!email) return <article className="analysis-result">
    <h2>Mail {number}</h2>
    <p className="error">{"error" in item ? item.error : failure}</p>
  </article>;

  const { sender, subject, category, priority, reason, draft, sources } = email;
  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(draft);
      setCopyStatus({ draft, message: "Szkic skopiowany." });
    } catch {
      setCopyStatus({ draft, message: "Nie udało się skopiować szkicu. Możesz zaznaczyć tekst i skopiować go ręcznie." });
    }
  }

  return (
    <article className="analysis-result">
      <h2>{subject === "Nie podano" ? "Bez tematu" : subject}</h2>
      <p className="status">Mail {number} · Od: {sender}</p>
      {"error" in item && <p className="error">{item.error} Poniżej widzisz poprzedni wynik dla tego maila.</p>}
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
        <span className="status" role="status">{copyStatus?.draft === draft && copyStatus.message}</span>
      </div>
    </article>
  );
}

export default function EmailTriageForm() {
  const [text, setText] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState<TriageResult[]>([]);
  const { completed, missing, priorities } = summarizeTriage(items);
  const pending = useRef<AbortController | null>(null);
  const lengthError = textLimitError(text, triageBatchLength);
  const ready = !lengthError && Boolean(text.trim());

  useEffect(() => () => { pending.current?.abort(); }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !ready) return;

    const controller = new AbortController();
    pending.current = controller;
    setWaiting(true);
    setError("");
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
      if (response.ok && isTriageBatch(body?.items) && (!items.length || body.items.length === items.length)) {
        setItems(updateTriage(items, body.items));
      } else setError(typeof body?.error === "string" ? body.error : failure);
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
        <textarea id="triage-text" placeholder={"Kiedy otrzymam zamówienie?\n---\nCzy mogę wymienić produkt?"} value={text} rows={13}
          aria-invalid={Boolean(lengthError)} aria-describedby={lengthError ? "triage-length triage-help" : "triage-help"}
          disabled={waiting} required onChange={(event) => {
            setText(event.target.value);
            setItems([]);
            setError("");
          }} />
        {lengthError && <p className="error" id="triage-length" role="alert">{lengthError}</p>}
        <div className="analysis-actions">
          <button type="submit" disabled={waiting || !ready}>Posortuj</button>
          <span className="status" role="status">{waiting && (items.length
            ? "Sortuję maile ponownie. Poniżej widzisz poprzednie wyniki."
            : "Boguś porządkuje wiadomości…")}</span>
        </div>
        {error && <p className="error" role="alert">{error}{items.length > 0 && " Poniżej widzisz poprzednie wyniki."}</p>}
      </form>
      <div aria-busy={waiting}>
        <div role="status" aria-atomic="true">
          {items.length > 0 && <p className="triage-coverage">
            <span>Przeanalizowano <strong>{completed} z {items.length}</strong></span>
            {missing > 0 && <span className="error">
              {items.some(item => item.previous) ? "Bez nowego wyniku" : "Bez wyniku"} <strong>{missing}</strong>
            </span>}
          </p>}
          {priorities.length > 0 && <dl className="triage-summary" aria-label="Podsumowanie priorytetów">
            {priorities.map(({ priority, count }) => (
              <div key={priority}>
                <dt>{priority}</dt>
                <dd>{count}</dd>
              </div>
            ))}
          </dl>}
        </div>
        {items.map((item) => <TriageCard key={item.number} item={item} />)}
      </div>
    </>
  );
}
