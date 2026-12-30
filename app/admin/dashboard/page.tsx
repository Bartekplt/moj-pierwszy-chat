import Link from "../../page-link";
import Panel, { NoAccess, panelSession } from "../panel";
import { loadAdminDashboard } from "../../../lib/server/admin-data.ts";
import { priceDate } from "../../../lib/server/model-prices.ts";
import { displayValue, isPartial, metrics, shortDate, tokenSeries } from "./metrics";
import Charts from "./charts";
import s from "./dashboard.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Panel administratora | Boguś" };

const range = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const columns = [metrics[0], metrics[1], metrics[2], ...tokenSeries, metrics[3]];

export default async function AdminDashboard({ searchParams }: PageProps<"/admin/dashboard">) {
  const session = await panelSession("dashboard");
  if (!session) return <NoAccess />;
  const period = (await searchParams).days === "30" ? 30 : 7;
  const data = await loadAdminDashboard(session, period).catch(() => null);
  if (!data) return <Panel active="dashboard"><p className="error" role="alert">Nie udało się pobrać statystyk. Odśwież stronę.</p></Panel>;
  const { days, totals, tasks } = data;
  const first = days[0].date, last = days[days.length - 1].date;
  return <Panel active="dashboard">
    <div className={s.period}>
      <div aria-live="polite">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7.5 3v4m9-4v4M3 10h18"/>
        </svg>
        {range.formatRange(new Date(first), new Date(last))}
      </div>
      <nav aria-label="Okres statystyk">
        {([7, 30] as const).map(n => <Link key={n} href={"/admin/dashboard?days=" + n}
          prefetch={false} scroll={false} replace aria-current={n === period ? "true" : undefined}>
          {n} dni
        </Link>)}
      </nav>
    </div>
    <section className={s.tiles} aria-label={"Ostatnie " + period + " dni"}>
      {metrics.map(({ key, title, table, icon }) =>
        <article className={s.tile} key={key}>
          <div className={s.label}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icon} /></svg>
            <h2>{title}{key === "cost" && <span> · szacunek</span>}</h2>
          </div>
          <div className={s.reading}>
            <strong data-cost={key === "cost"} data-unknown={totals[key] === null}>
              {displayValue(totals[key], key === "cost")}
            </strong>
            {isPartial(totals, key) && <span className={s.badge}>niepełne dane</span>}
          </div>
          {key === "tokens" && totals.tokens !== null && <dl className={s.split}>
            {tokenSeries.map(series => <div key={series.key}>
              <dt data-series={series.key}>{series.title}</dt><dd>{displayValue(totals[series.key], false)}</dd>
            </div>)}
          </dl>}
          {key === "cost" && totals.missing > 0 && <div className={s.unpriced}>
            Wywołania bez wyceny <b>{displayValue(totals.missing, false)} z {displayValue(totals.calls, false)} zapisanych</b>
          </div>}
          <small>{table} · {period} dni <span>({shortDate(first)}–{shortDate(last)})</span></small>
        </article>)}
    </section>
    {(totals.costPartial || totals.cost === null) && <p className={s.notice}>
      {totals.tokens === null ? "Brakuje pomiarów tokenów za ten okres. Nie można oszacować kosztu."
        : totals.tokensPartial ? "Brakuje części pomiarów. Suma tokenów i szacunek kosztu obejmują tylko znane wartości."
        : totals.cost === null ? "Brakuje stawek dla użytych modeli. Nie można oszacować kosztu."
        : "Brakuje stawek dla części modeli. Koszt obejmuje tylko wywołania ze znaną ceną."}
    </p>}
    <article className={s.tile + " " + s.tasks} aria-labelledby="saved-tasks">
      <div>
        <div className={s.label}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 12a9 9 0 1 1-5-8M8 11l4 4L21 5" />
          </svg>
          <h2 id="saved-tasks">Zadania z zapisanym wynikiem</h2>
        </div>
        <div className={s.taskTotal}>
          <strong data-unknown={tasks?.total == null}>{displayValue(tasks?.total ?? null, false)}</strong>
          {tasks?.partial && <span className={s.badge}>niepełne dane</span>}
        </div>
        <small>mission_runs i briefings · {period} dni</small>
      </div>
      {tasks ? <div>
        <dl>
          <div><dt>Analizy zapasów</dt><dd data-unknown={tasks.inventory === null}>{displayValue(tasks.inventory, false)}</dd></div>
          <div><dt>Poranne podsumowania</dt><dd data-unknown={tasks.summaries === null}>{displayValue(tasks.summaries, false)}</dd></div>
          <div><dt>Notatki z automatyzacji</dt><dd data-unknown={tasks.notes === null}>{displayValue(tasks.notes, false)}</dd></div>
        </dl>
        <small>Pomijamy czat, inne misje, niepełne podsumowania i usunięte wyniki.</small>
      </div> : <small>Nie udało się pobrać wszystkich wyników zadań. Odśwież stronę.</small>}
    </article>
    {totals.users === 0 && totals.conversations === 0 && totals.calls === 0 && totals.tokens === 0 && tasks?.total === 0 &&
      <p className="history-empty">Nie ma jeszcze aktywności w tym okresie. Spróbuj wybrać inny zakres dat.</p>}
    <Charts key={period} days={days} />
    <details className={s.details}>
      <summary>Wartości dzienne i sposób liczenia</summary>
      <div className={s.scroll} tabIndex={0} role="region" aria-label="Dane dzienne">
        <table>
          <thead><tr><th scope="col">Dzień</th>{columns.map(m => <th scope="col" key={m.key}>{m.title}</th>)}</tr></thead>
          <tbody>{days.map(day => <tr key={day.date}>
            <th scope="row">{shortDate(day.date)}</th>
            {columns.map(({ key, title }) => <td key={key} data-unknown={day[key] === null}>
              <span className={s.mobileLabel} aria-hidden="true">{title}</span>
              <span>{displayValue(day[key], key === "cost")}</span>
              {(key === "tokens" || key === "cost") && isPartial(day, key) && <span className={s.badge}>niepełne dane</span>}
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <p>Okres obejmuje dziś i {period - 1} poprzednich dni według czasu polskiego. Liczymy konta założone w tym okresie,
        zapisane rozmowy według daty utworzenia oraz sumę tokenów wejściowych i wyjściowych.</p>
      <p>W dni bez aktywności pokazujemy zero. Sprawdzamy, czy w ciągu dwóch minut przed odpowiedzią Bogusia
        zapisano pomiar dla tego samego konta. Jeden pomiar przypisujemy do jednej odpowiedzi.
        Dopasowanie po czasie jest przybliżone.</p>
      <p>Koszt szacujemy według stawek OpenRouter z {priceDate.split("-").reverse().join(".")}.
        Pomijamy rabaty i dodatkowe opłaty, np. za obrazy.
        Do wywołań bez wyceny zaliczamy te, dla których brakuje pomiaru lub stawki.
        Obliczenia zapasów nie zużywają tokenów. Starsze wpisy bez nazwy misji mogą nadal wskazywać brak pomiaru.
        Nie da się policzyć wywołań, których nie zapisano.</p>
    </details>
  </Panel>;
}
