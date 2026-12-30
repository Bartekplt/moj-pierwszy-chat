"use client";

import { useState, type FormEvent } from "react";
import { loginPath } from "../../lib/auth/return-path";
import { researchTopicLimit, type ResearchResult } from "../../lib/research-mission";
import { countedTextLimitError } from "../../lib/text-limit";

const failure = "Nie udało się wykonać misji. Spróbuj ponownie.";

export default function ResearchForm() {
  const [topic, setTopic] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ResearchResult>();
  const lengthError = countedTextLimitError(topic, researchTopicLimit);
  const canSubmit = !pending && !lengthError && Boolean(topic.trim());

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;

    setPending(true);
    setError("");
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
      if (response.ok && typeof body?.summary === "string" && body.summary.trim() &&
          Array.isArray(body.sources) && body.sources.length > 0 &&
          body.sources.every((source: ResearchResult["sources"][number]) =>
            typeof source?.title === "string" && typeof source.url === "string" && /^https?:\/\//i.test(source.url))) {
        setResult(body);
      } else setError(typeof body?.error === "string" ? body.error : failure);
    } catch {
      setError(failure);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="analysis-panel mission-panel" aria-labelledby="research-title">
      <h2 id="research-title">Raport ze źródłami</h2>
      <form className="mission-form" onSubmit={submit}>
        <label htmlFor="research-topic">Temat do sprawdzenia</label>
        <input id="research-topic" value={topic} aria-invalid={Boolean(lengthError)}
          aria-describedby={lengthError ? "research-topic-error" : undefined}
          placeholder="Np. Koszty dostawy mebli" required disabled={pending}
          onChange={(event) => {
            setTopic(event.target.value);
            setResult(undefined);
            setError("");
          }} />
        {lengthError && <small className="error" id="research-topic-error" role="alert">{lengthError}</small>}
        <button type="submit" disabled={!canSubmit}>Przeszukaj internet</button>
      </form>
      {pending && <p className="status" role="status">
        {result ? "Przygotowuję nowy raport. Poniżej widzisz poprzedni." : "Szukam źródeł i przygotowuję podsumowanie…"}
      </p>}
      {error && <p className="error" role="alert">{error}{result && " Poniżej widzisz poprzedni raport."}</p>}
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
