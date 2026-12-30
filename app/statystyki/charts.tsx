"use client";

import { useState, type KeyboardEvent } from "react";
import type { ActivityDay } from "../../lib/server/activity.ts";
import { tokenSummary } from "../../lib/token-coverage.ts";
import s from "./stats.module.css";

const metrics = [
  ["chats", "Rozmowy", "Nowe rozmowy", "M4 4h16v13H9l-5 4z M8 9h8M8 13h5"],
  ["messages", "Wiadomości", "Wiadomości", "M2 5h20v14H2z M2 6l10 8L22 6"],
  ["tokens", "Tokeny", "Zużycie tokenów", "M12 2l9 5v10l-9 5-9-5V7z M3 7l9 5 9-5M12 12v10"],
] as const;
type Metric = typeof metrics[number][0];
const emptyMessages: Record<Metric, string> = {
  chats: "W tym okresie nie rozpoczęto nowych rozmów.",
  messages: "W tym okresie nie zapisano żadnych wiadomości.",
  tokens: "W tym okresie nie zużyto tokenów.",
};
const number = new Intl.NumberFormat("pl-PL");
const label = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", timeZone: "UTC" });
const date = (iso: string) => label.format(new Date(iso));
const value = (n: number | null) => n === null ? "brak danych" : number.format(n);

function partialTokens(row: ActivityDay, key: Metric) {
  return key === "tokens" && row.possibleTokenGap && row.tokens !== null;
}

function dailyValue(row: ActivityDay, key: Metric) {
  return value(row[key]) + (partialTokens(row, key) ? " · niepełne dane" : "");
}

function navigateDays(event: KeyboardEvent<HTMLButtonElement>, index: number, count: number) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  let next: number;
  switch (event.key) {
    case "ArrowLeft": next = index - 1; break;
    case "ArrowRight": next = index + 1; break;
    case "Home": next = 0; break;
    case "End": next = count - 1; break;
    default: return;
  }
  event.preventDefault();
  event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
}

function Sparkline({ series }: { series: number[] }) {
  const max = Math.max(1, ...series);
  const points = series.map((n, i) => (100 * i / (series.length - 1)) + "," + (32 - 29 * n / max)).join(" ");
  return <svg viewBox="0 0 100 36" aria-hidden="true">
    <polygon points={`0,36 ${points} 100,36`} fill="currentColor" opacity=".1"/>
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"/>
  </svg>;
}

export default function Charts({ days }: { days: ActivityDay[] }) {
  const [period, setPeriod] = useState(14);
  // Brak pomiaru to poprawnie wczytany dzień. Awaria odczytu dotyczy całej serii.
  const available = (key: Metric) => days.some(row => row[key] !== null || (key === "tokens" && row.possibleTokenGap));
  const [metric, setMetric] = useState<Metric>(() => metrics.find(([key]) => available(key))?.[0] ?? "chats");
  const [picked, setPicked] = useState<string | null>(null);
  const rows = days.slice(-period);
  const incomplete = rows.some(row => row.possibleTokenGap);
  const coverage = tokenSummary(rows.reduce((sum, row) => sum + (row.tokens ?? 0), 0), incomplete);
  const last = rows[rows.length - 1];
  const active = rows.find(row => row.date === picked) ?? last;
  const index = rows.indexOf(active);
  const ticks = [0, 1, 2, 3].map(i => Math.round(i * (period - 1) / 3));
  const max = Math.max(...rows.map(row => row[metric] ?? 0));
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, max / 4))));
  const step = Math.max(1, Math.ceil(max / (4 * unit))) * unit;
  const missing = metrics.filter(([key]) => !available(key));
  return <>
    <div className={s.title}>
      <div><h1>Twoje statystyki</h1><p>{date(rows[0].date)} – {date(last.date)} · do dziś</p></div>
      <div className={s.period} role="group" aria-label="Zakres czasu">
        {[7,14,30].map(n => <button key={n} aria-pressed={period === n}
          onClick={() => {setPeriod(n); setPicked(null);}}>{n} dni</button>)}
      </div>
    </div>
    {missing.length > 0 && <p className="error" role="alert">Nie udało się wczytać danych ({missing.map(m => m[1]).join(", ")}). <a href="/statystyki">Spróbuj ponownie</a></p>}
    <p className={s.hint}>Wybierz kafelek, aby zobaczyć wykres dzień po dniu.</p>
    <div className={s.cards} role="group" aria-label="Wybierz wykres">
      {metrics.map(([key, title, , path]) => {
        const series = rows.map(row => row[key]).filter(n => n !== null);
        const total = !available(key) ? null : key === "tokens" ? coverage.tokens : series.reduce((a,b) => a+b, 0);
        const partial = key === "tokens" && coverage.tokensPartial;
        return <button key={key} aria-pressed={metric === key} disabled={!available(key)} onClick={() => setMetric(key)}>
          <span><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>{title}</span>
          <strong data-unknown={total === null}>{value(total)}</strong>
          {partial && <small className={s.partial}>niepełne dane</small>}
          {total !== null && !partial && <Sparkline series={series}/>}
        </button>;
      })}
    </div>
    {incomplete && <p className={s.coverage} role="status">
      {!available("messages") ? "Bez historii wiadomości nie możemy sprawdzić, czy zapisano zużycie tokenów dla każdej odpowiedzi."
        : coverage.tokensPartial ? "Suma tokenów obejmuje tylko zapisane pomiary." : "Brakuje pomiarów tokenów w tym okresie."}
      {" "}Sprawdź szczegóły w tabeli „Dane dzień po dniu”.
    </p>}
    {available(metric) && <section className={s.chart}>
      <div className={s.heading}>
        <h2>{metrics.find(([key]) => key === metric)?.[2]} według dnia</h2>
        {max > 0 && <div className={s.reading}>
          <div className={s.dayPicker} role="group" aria-label="Wybór dnia">
            <button type="button" className="secondary" aria-label="Poprzedni dzień"
              disabled={index === 0} onClick={() => setPicked(rows[index - 1].date)}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 6-6 6 6 6" /></svg>
            </button>
            <select aria-label="Dzień na wykresie" value={active.date} onChange={event => setPicked(event.target.value)}>
              {rows.map(row => <option key={row.date} value={row.date}>{date(row.date)}</option>)}
            </select>
            <button type="button" className="secondary" aria-label="Następny dzień"
              disabled={index === rows.length - 1} onClick={() => setPicked(rows[index + 1].date)}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>
            </button>
          </div>
          <output aria-atomic="true">
            <span>{date(active.date)}, </span>{value(active[metric])}
            {partialTokens(active, metric) && <small> niepełne dane</small>}
          </output>
        </div>}
      </div>
      {max === 0 ? <p className={s.empty}>
        {metric === "tokens" && incomplete ? "Nie ma wystarczających danych do narysowania wykresu." :
          emptyMessages[metric]}
      </p> :
        <div className={s.plot}>
          <div className={s.scale} aria-hidden="true">{[4,3,2,1,0].map(n => <span key={n}>{value(n * step)}</span>)}</div>
          <div className={s.bars} role="group" aria-label="Wykres dzienny. Zmieniaj dzień strzałkami w lewo i w prawo.">
            {rows.map((row,i) => <button key={row.date} aria-label={date(row.date) + ", " + dailyValue(row, metric)}
              tabIndex={i === index ? 0 : -1} onKeyDown={event => navigateDays(event, i, rows.length)}
              aria-pressed={row.date === active.date} onFocus={() => setPicked(row.date)} data-zero={row[metric] === 0}
              onPointerEnter={event => {
                if (event.pointerType === "mouse" && !event.currentTarget.parentElement?.querySelector(":focus-visible")) {
                  setPicked(row.date);
                }
              }} onClick={() => setPicked(row.date)}>
              {row[metric] === null ? <span className={s.gap}/> :
                <span data-partial={metric === "tokens" && row.possibleTokenGap}
                  style={{ height: (row[metric] / (4 * step) * 100) + "%" }}/>}
              {ticks.includes(i) &&
                <small aria-hidden="true">{date(row.date)}</small>}
            </button>)}
          </div>
        </div>}
      {max > 0 && metric === "tokens" && incomplete && <div className={s.legend}>
        {rows.some(row => row.tokens === null) && <span className={s.gapKey}>brak danych</span>}
        {rows.some(row => row.possibleTokenGap && row.tokens !== null) && <span className={s.partialKey}>niepełne dane</span>}
      </div>}
    </section>}
    <details className={s.details}>
      <summary>Dane dzień po dniu</summary>
      <div className={s.scroll} role="region" aria-label="Dane dzienne" tabIndex={0}>
        <table><thead><tr><th scope="col">Data</th>{metrics.map(([key,title]) => <th scope="col" key={key}>{title}</th>)}</tr></thead>
          <tbody>{[...rows].reverse().map(row => <tr key={row.date}><th scope="row">{date(row.date)}</th>
            {metrics.map(([key]) => <td key={key}>{dailyValue(row, key)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  </>;
}
