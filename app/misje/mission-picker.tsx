"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { loginPath } from "../../lib/auth/return-path";
import { textLimitError } from "../../lib/text-limit";
import { formatInventoryRow, formatMissionCompletion, missionResultText } from "../../lib/mission-text";
import { inventoryColumns, inventoryProductLimit, type CompletedMissionResult, type InventoryRun, type MissionDisplay, type MissionResult, type MissionSource } from "../../lib/missions";

const failure = "Nie udało się odebrać wyniku misji. Spróbuj ponownie.";

const choiceLabels = { report: "Raport", comparison: "Porównanie", inventory: "Zapasy" };
type MissionDraft = { fields: Record<string, string>; result?: CompletedMissionResult };

function CopyMissionResult({ mission, result }: { mission: MissionDisplay; result: CompletedMissionResult }) {
  const [notice, setNotice] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(missionResultText(mission, result));
      setNotice("Skopiowano wynik jako tekst.");
    } catch {
      setNotice("Nie udało się skopiować wyniku. Możesz zaznaczyć tekst i skopiować go ręcznie.");
    }
  }

  return (
    <div className="analysis-actions">
      <button type="button" className="secondary" onClick={copy}>Kopiuj jako tekst</button>
      <span className="status" role="status">{notice}</span>
    </div>
  );
}

function MissionSources({ sources, numbered = false }: { sources: MissionSource[]; numbered?: boolean }) {
  const List = numbered ? "ol" : "ul";
  return (
    <section aria-labelledby="mission-sources">
      <h2 id="mission-sources">Źródła</h2>
      {sources.length ? <List className="mission-sources">
        {sources.map(({ url, title }, index) => (
          <li key={url} id={numbered ? `mission-source-${index + 1}` : undefined}>
            <a href={url} target="_blank" rel="noopener noreferrer">{title}</a>
          </li>
        ))}
      </List> : <p className="status">Wyszukiwanie nie zwróciło żadnych źródeł.</p>}
    </section>
  );
}

function ComparisonResult({ result }: { result: Extract<MissionResult, { status: "comparison" }> }) {
  return (
    <section className="analysis-result mission-report" aria-label="Wynik porównania">
      {result.warning && <p className="status">{result.warning}</p>}
      <div className="mission-table" role="region" aria-label="Tabela porównania" tabIndex={0}>
        <table aria-label="Porównanie trzech firm lub produktów">
          <thead>
            <tr>
              <th scope="col">Kryterium</th>
              {result.companies.map((name, index) => <th scope="col" key={index}>{name}</th>)}
            </tr>
          </thead>
          <tbody>
            {result.rows.map(({ criterion, cells }, index) => (
              <tr key={index}>
                <th scope="row">{criterion}</th>
                {cells.map((cell, column) => <td key={column}>{cell ?? <span className="status">brak danych</span>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="mission-recommendation" aria-labelledby="mission-recommendation">
        <h2 id="mission-recommendation">Rekomendacja</h2>
        {result.recommendation.company && <strong>{result.recommendation.company}</strong>}
        <p>{result.recommendation.reason}</p>
      </section>
      <MissionSources sources={result.sources} />
    </section>
  );
}

function InventoryResult({ result }: { result: Extract<MissionResult, { status: "inventory" }> }) {
  return (
    <section className="analysis-result mission-report" aria-label="Wynik analizy zapasów">
      <h2>Ryzyko wyczerpania zapasów</h2>
      <p className="status">Data sprawdzenia {result.checkedOn}</p>
      <div className="mission-table mission-inventory-table" role="region" aria-label="Tabela zapasów" tabIndex={0}>
        <table aria-label="Produkty zagrożone wyprzedaniem">
          <thead>
            <tr>{inventoryColumns.map((column) => <th key={column} scope="col">{column}</th>)}</tr>
          </thead>
          <tbody>
            {result.rows.map((row, index) => {
              const [product, ...cells] = formatInventoryRow(row);
              return <tr key={index}>
                <th scope="row">{product}</th>
                {cells.map((cell, column) => <td key={column}>{cell}</td>)}
              </tr>;
            })}
          </tbody>
        </table>
      </div>
      <p className="status">{result.control}</p>
    </section>
  );
}

function MissionReport({ mission, result }: { mission: MissionDisplay; result: MissionResult }) {
  if (result.status === "comparison") return <ComparisonResult result={result} />;
  if (result.status === "inventory") return <InventoryResult result={result} />;
  if (mission.kind !== "report") return null;
  if (result.status === "no-sources") return (
    <section className="analysis-result" aria-label="Wynik misji">
      <h2>Czego nie udało się ustalić</h2>
      <p>{result.message}</p>
    </section>
  );

  return (
    <section className="analysis-result mission-report" aria-label={mission.name}>
      {mission.sections.map(({ id, title, format }) => {
        const items = result.sections[id];
        return (
          <section key={id} aria-labelledby={`mission-section-${id}`}>
            <h2 id={`mission-section-${id}`}>{title}</h2>
            {format === "sentences" ? <p>{items.join(" ")}</p> : items.length ? (
              <ul>{items.map((item, index) => (
                <li key={index}>
                  {typeof item === "string" ? item : <>
                    {item.text} <a href={`#mission-source-${item.source}`} aria-label={`Źródło ${item.source}`}>[{item.source}]</a>
                  </>}
                </li>
              ))}</ul>
            ) : <p className="status">Nie odnotowano braków w zebranych danych.</p>}
          </section>
        );
      })}
      <MissionSources sources={result.sources} numbered />
    </section>
  );
}

function InventoryHistory({ mission, runs, waiting, onUseInput }: {
  mission: MissionDisplay;
  runs: InventoryRun[] | null;
  waiting: boolean;
  onUseInput: (input: string) => void;
}) {
  const router = useRouter();
  const [deletingId, setDeletingId] = useState<string>();
  const [deleted, setDeleted] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState("");
  const removal = useRef(false);
  const visible = runs?.filter(({ id }) => !deleted.has(id));

  async function remove(id: string, date: string) {
    if (waiting || removal.current) return;
    if (!window.confirm(`Trwale usunąć wykonanie z ${date}?`)) return;

    removal.current = true;
    setDeletingId(id);
    setError("");
    try {
      const response = await fetch(`/api/misje/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (response.status === 401) {
        window.location.replace(loginPath("/misje"));
        return;
      }
      if (response.status === 204 || response.status === 404) {
        setDeleted((previous) => new Set([...previous, id]));
        if (response.status === 404) setError("Tego wykonania nie ma już w historii.");
        router.refresh();
      } else {
        setError("Nie udało się usunąć wykonania. Spróbuj ponownie.");
      }
    } catch {
      setError("Nie udało się usunąć wykonania. Spróbuj ponownie.");
    } finally {
      removal.current = false;
      setDeletingId(undefined);
    }
  }

  return (
    <section className="analysis-result" aria-labelledby="inventory-history">
      <h2 id="inventory-history">Ostatnie wykonania</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {!visible ? (
        <p className="error" role="alert">Nie udało się wczytać historii misji. Odśwież stronę, aby spróbować ponownie.</p>
      ) : visible.length === 0 ? <p className="status">Uruchom analizę zapasów, a tutaj zobaczysz jej wynik.</p> : (
        <ul className="mission-history">
          {visible.map(({ id, createdAt, input, result }) => {
            const date = formatMissionCompletion(createdAt);
            return (
              <li key={id}>
                <details>
                  <summary>Wykonanie z <time dateTime={createdAt}>{date}</time></summary>
                  <div className="analysis-actions">
                    {input?.trim() && (
                      <button type="button" className="secondary" disabled={waiting} onClick={() => onUseInput(input)}>
                        Użyj tych danych
                      </button>
                    )}
                    <button type="button" className="secondary mission-history-delete" disabled={waiting || deletingId !== undefined}
                      aria-label={`Usuń wykonanie z ${date}`} onClick={() => void remove(id, date)}>
                      {deletingId === id ? "Usuwam…" : "Usuń"}
                    </button>
                  </div>
                  {typeof result === "string" ? <p className="draft">{result}</p> : result ? <>
                    <InventoryResult result={result} />
                    <CopyMissionResult mission={mission} result={{ ...result, completedAt: createdAt }} />
                  </> : <p className="status">Brak zapisanego wyniku.</p>}
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default function MissionPicker({ missions, inventoryRuns }: { missions: MissionDisplay[]; inventoryRuns: InventoryRun[] | null }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(missions[0]?.id);
  const [drafts, setDrafts] = useState<Record<string, MissionDraft>>({});
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const inventoryField = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => { pending.current?.abort(); }, []);

  const selected = missions.find(({ id }) => id === selectedId);
  if (!selected) return null;
  const mission = selected;
  const fields = drafts[mission.id]?.fields ?? {};
  const result = drafts[mission.id]?.result;
  const lengthErrors = Object.fromEntries(mission.fields.map(({ id, maxLength }) =>
    [id, textLimitError(fields[id] ?? "", maxLength)]));
  const ready = mission.fields.every(({ id, optional }) => !lengthErrors[id] && (optional || fields[id]?.trim()));

  function updateField(id: string, value: string) {
    if (pending.current || fields[id] === value) return;
    // Zmiana danych unieważnia wyłącznie wynik tej misji.
    setDrafts(previous => ({
      ...previous,
      [mission.id]: { fields: { ...previous[mission.id]?.fields, [id]: value } },
    }));
    setError("");
  }

  function useInventoryInput(input: string) {
    if (pending.current) return;
    if (fields.inventory !== input) {
      if (fields.inventory?.trim() && !window.confirm("Zastąpić wpisane dane produktów danymi z historii?")) return;
      updateField("inventory", input);
    }
    inventoryField.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !ready) return;

    const controller = new AbortController();
    pending.current = controller;
    setWaiting(true);
    setError("");
    try {
      const response = await fetch("/api/misje", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ missionId: mission.id, fields }),
        signal: controller.signal,
      });
      if (response.status === 401) {
        window.location.replace(loginPath("/misje"));
        return;
      }

      const body = await response.json();
      if (controller.signal.aborted) return;
      if (response.ok && (body?.status === "done" || body?.status === "no-sources" || body?.status === "comparison" || body?.status === "inventory")) {
        setDrafts(previous => ({ ...previous, [mission.id]: { fields, result: body } }));
        if (body.status === "inventory") router.refresh();
      } else {
        setError(typeof body?.error === "string" ? body.error : failure);
      }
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
      <form className="analysis-panel mission-panel mission-form" onSubmit={submit}>
        <fieldset className="mission-options" aria-label="Wybierz misję" disabled={waiting}>
          {missions.map((option) => (
            <label key={option.id} className="mission-option">
              <input type="radio" name="mission" value={option.id} checked={option.id === selectedId} onChange={() => {
                setSelectedId(option.id);
                setError("");
              }} />
              <span>{choiceLabels[option.kind]}</span>
            </label>
          ))}
        </fieldset>
        <p className="mission-intro" role="status">{mission.description}</p>
        {mission.kind === "inventory" && (
          <details className="mission-contract">
            <summary>Jak przygotować dane?</summary>
            <p>W pierwszym wierszu wpisz datę sprawdzenia. W kolejnych podaj nazwę produktu, zapas, sprzedaż z ostatnich 14 dni i datę dostawy.</p>
            <dl>
              <dt>Przykład</dt>
              <dd className="mission-example">12.03.2026<br />Plecak | 8 | 28 | 18.03.2026</dd>
              <dt>Jak liczę zapasy</dt><dd>{mission.tools}</dd>
              <dt>Co otrzymasz</dt><dd>{mission.resultFormat}</dd>
              <dt>Przed zamówieniem</dt><dd>{mission.control}</dd>
            </dl>
          </details>
        )}
        {mission.fields.map(({ id, label, placeholder, hint, optional, rows }) => {
          const inventory = mission.kind === "inventory";
          const lengthError = lengthErrors[id];
          const describedBy = [lengthError && `length-${id}`, hint && `hint-${id}`, inventory && error && "inventory-input-feedback"].filter(Boolean).join(" ");
          const field = {
            "aria-invalid": Boolean(lengthError),
            "aria-describedby": describedBy || undefined,
            value: fields[id] ?? "",
            placeholder, required: !optional, disabled: waiting,
            onChange(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
              updateField(id, event.target.value);
            },
          };
          const visibleRows = inventory && rows
            ? Math.max(rows, field.value.split("\n", inventoryProductLimit + 2).length) : rows;
          return <label key={id} className="mission-field">
            {label}
            {visibleRows ? <textarea {...field} rows={visibleRows} ref={inventory ? inventoryField : undefined} /> : <input {...field} />}
            {lengthError && <small id={`length-${id}`} className="error" role="alert">{lengthError}</small>}
            {hint && <small id={`hint-${id}`} className="status">{hint}</small>}
          </label>;
        })}
        <button type="submit" disabled={waiting || !ready}>Uruchom misję</button>
        {waiting && <p className="status" role="status">Boguś przygotowuje wynik…</p>}
        {error && <p id={mission.kind === "inventory" ? "inventory-input-feedback" : undefined} className="error" role="alert">
          {error}{result && " Poniżej znajdziesz poprzedni wynik."}
        </p>}
      </form>
      <div aria-live="polite" aria-busy={waiting}>
        {!waiting && result && <>
          <MissionReport mission={mission} result={result} />
          <p className="status mission-completed">
            Wykonano <time dateTime={result.completedAt}>{formatMissionCompletion(result.completedAt)}</time> (czas polski)
          </p>
          <CopyMissionResult key={mission.id} mission={mission} result={result} />
        </>}
      </div>
      {mission.kind === "inventory" && (
        <InventoryHistory mission={mission} runs={inventoryRuns} waiting={waiting} onUseInput={useInventoryInput} />
      )}
    </>
  );
}
