"use client";

import { useState, type FormEvent } from "react";
import { loginPath } from "../../lib/auth/return-path";
import { researchTopicLimit, type ResearchResult } from "../../lib/research-mission";

const failure = "Nie udało się wykonać misji. Spróbuj ponownie.";

export default function ResearchForm() {
  const [topic, setTopic] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ResearchResult>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !topic.trim()) return;

    setPending(true);
    setError("");
    setResult(undefined);
    try {
      const response = await fetch("/api/missions/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: topic.trim() }),
      });
      if (response.status === 401) {
        window.location.replace(loginPath("/missions"));
        return;
      }

      const body = await response.json();
      if (response.ok) setResult(body);
      else setError(typeof body?.error === "string" ? body.error : failure);
    } catch {
      setError(failure);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="analysis-panel mission-panel" aria-labelledby="research-title">
      <h2 id="research-title">Rozpoznanie tematu</h2>
      <form className="mission-form" onSubmit={submit}>
        <label htmlFor="research-topic">Temat do sprawdzenia</label>
        <input id="research-topic" value={topic} onChange={(event) => setTopic(event.target.value)}
          maxLength={researchTopicLimit} placeholder="Np. Kiedy najlepiej obserwować Perseidy?" required disabled={pending} />
        <button type="submit" disabled={pending || !topic.trim()}>Przeszukaj internet</button>
      </form>
      {pending && <p className="status" role="status">Szukam źródeł i przygotowuję podsumowanie…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div aria-live="polite">
        {result && (
          <section className="analysis-result" aria-labelledby="research-result">
            <h2 id="research-result">Podsumowanie</h2>
            <p className="mission-summary">{result.summary}</p>
            <h3>Źródła</h3>
            <ul className="mission-sources">
              {result.sources.map(({ url, title }) => (
                <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{title}</a></li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}
