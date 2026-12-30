"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { analysisMessageLimit, validateAnalysis, type Analysis } from "../lib/analysis";
import { textLimitError } from "../lib/text-limit";
import { redirectExpiredSession } from "./session-screen";

const categoryLabels = {
  sales: "Produkt i oferta",
  support: "Konto, zamówienie lub dostawa",
  billing: "Płatność, faktura lub zwrot",
  unknown: "Nierozpoznana sprawa",
};

export default function MessageAnalysis({ leaving, message, onMessageChange, result, onResultChange, waiting, setWaiting }: {
  leaving: boolean;
  message: string;
  onMessageChange: (value: string) => void;
  result: Analysis | null;
  onResultChange: (value: Analysis | null) => void;
  waiting: boolean;
  setWaiting: (waiting: boolean) => void;
}) {
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const lengthError = textLimitError(message, analysisMessageLimit);
  const ready = !lengthError && Boolean(message.trim());

  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);
  useEffect(() => {
    if (leaving) pending.current?.abort();
  }, [leaving]);

  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || pending.current || leaving) return;
    const controller = new AbortController();
    pending.current = controller;
    setWaiting(true);
    setError("");
    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "analyze", message: message.trim() }),
        signal: controller.signal,
      });
      if (response.status === 401) {
        redirectExpiredSession("/");
        return;
      }
      const body: unknown = await response.json();
      if (!response.ok) {
        const detail = body && typeof body === "object" && "error" in body && typeof body.error === "string"
          ? body.error : "Analiza nie powiodła się. Spróbuj ponownie.";
        throw new Error(detail);
      }
      const validated = validateAnalysis(body);
      if (!validated.success || !validated.value.draft.trim()) throw new Error("Nie udało się odczytać wyniku analizy. Spróbuj ponownie.");
      if (!controller.signal.aborted) onResultChange(validated.value);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error && !(failure instanceof TypeError) && !(failure instanceof SyntaxError)
          ? failure.message
          : "Nie udało się odebrać pełnej analizy. Sprawdź połączenie i spróbuj ponownie.");
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setWaiting(false);
      }
    }
  }

  function cancel() {
    pending.current?.abort();
    setError("Analiza została anulowana.");
  }

  return (
    <section className="analysis-panel" aria-label="Analiza wiadomości klienta sklepu">
      <p className="status">Wklej wiadomość klienta sklepu, aby określić kategorię i priorytet oraz przygotować szkic odpowiedzi.</p>
      <form onSubmit={analyze}>
        <label htmlFor="analysis-message">Wiadomość klienta</label>
        <textarea
          id="analysis-message" value={message} rows={6}
          aria-invalid={Boolean(lengthError)} aria-describedby={lengthError ? "analysis-length" : undefined}
          placeholder="Wklej wiadomość klienta…" disabled={waiting || leaving}
          onChange={(event) => { onMessageChange(event.target.value); onResultChange(null); setError(""); }}
        />
        {lengthError && <p className="error" id="analysis-length" role="alert">{lengthError}</p>}
        <div className="analysis-actions">
          <button type="submit" disabled={waiting || leaving || !ready}>
            {waiting ? "Analizuję…" : "Analizuj wiadomość"}
          </button>
          {waiting && <button type="button" className="secondary" onClick={cancel} disabled={leaving}>Przerwij analizę</button>}
        </div>
      </form>
      {waiting && <p className="status" role="status">
        {result ? "Przygotowuję nowy szkic. Poniżej widzisz poprzedni." : "Sprawdzam wiadomość i przygotowuję szkic…"}
      </p>}
      {error && <p className="error" role="alert">{error}{result && " Poniżej widzisz poprzedni szkic."}</p>}
      {!leaving && result && (
        <section className="analysis-result" aria-label="Wynik analizy" aria-live="polite">
          <h2>Podsumowanie</h2>
          <dl>
            <dt>Kategoria</dt><dd>{categoryLabels[result.category]}</dd>
            <dt>Priorytet</dt><dd>{result.priority === "high" ? "Wysoki" : "Normalny"}</dd>
            <dt>Status sprawdzenia</dt>
            <dd>{result.needs_review ? "Potrzebna jest dodatkowa weryfikacja." : "Boguś nie wykrył spraw wymagających dodatkowej weryfikacji."}</dd>
          </dl>
          <h3>Szkic odpowiedzi</h3>
          <p className="draft">{result.draft}</p>
          <p className="status">Przeczytaj szkic przed wysłaniem go klientowi.</p>
        </section>
      )}
    </section>
  );
}
