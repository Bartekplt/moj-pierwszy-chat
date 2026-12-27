import Link from "next/link";
import { formatBriefingTime } from "../../../lib/briefing.ts";
import { canManageKnowledge } from "../../../lib/server/admin.ts";
import { pageAuth } from "../../../lib/server/page-auth.ts";
import { loadSecurityOverview, logSecurityEvent } from "../../../lib/server/security-store.ts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bezpieczeństwo | Mój chatbot" };

const numbers = new Intl.NumberFormat("pl-PL");

function accountLabel({ user_email, user_id }: { user_email: string | null; user_id: string | null }) {
  return user_email ?? user_id ?? "Bez zalogowania";
}

function remainingTime(seconds: number) {
  if (seconds < 60) return "mniej niż minuta";
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} godz. ${minutes % 60} min` : `${minutes} min`;
}

export default async function SecurityPage() {
  const { session } = await pageAuth();
  const allowed = session && canManageKnowledge(session);
  if (!allowed) await logSecurityEvent(session, "brak dostępu", "Próba otwarcia panelu bezpieczeństwa.");
  const overview = allowed ? await loadSecurityOverview(session).catch(() => null) : null;

  return (
    <main className="workspace upload-workspace">
      <header className="chat-header history-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Bezpieczeństwo</h1>
        </div>
        <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
      </header>
      {!allowed ? <p role="alert">Brak dostępu</p> : !overview ? (
        <p role="alert">Nie udało się wczytać panelu bezpieczeństwa. Spróbuj ponownie.</p>
      ) : (
        <>
          <section aria-labelledby="security-period">
            <h2 id="security-period">Bieżący dzień rozliczeniowy</h2>
            <p>Od <time dateTime={overview.period.startsAt}>{formatBriefingTime(overview.period.startsAt)}</time>.</p>
            <p>Do odnowienia zostało {remainingTime(overview.period.remainingSeconds)}.
              {" "}Limit odnowi się <time dateTime={overview.period.endsAt}>{formatBriefingTime(overview.period.endsAt)}</time>.
            </p>
          </section>
          <section aria-labelledby="security-logs">
            <h2 id="security-logs">Ostatnie zdarzenia</h2>
            {overview.logs.length ? <ul className="upload-document-list">
              {overview.logs.map((event) => <li key={event.id}>
                <strong>{event.kind}</strong>
                <div>{accountLabel(event)}</div>
                <time dateTime={event.created_at}>{formatBriefingTime(event.created_at)}</time>
                <p>{event.reason}</p>
              </li>)}
            </ul> : <p>Brak zdarzeń.</p>}
          </section>
          <section aria-labelledby="security-alerts">
            <h2 id="security-alerts">Dzisiejsze alerty</h2>
            {overview.alerts.length || overview.warnings.length ? <ul className="upload-document-list">
              {overview.alerts.map((alert) => <li key={`${alert.user_id}:${alert.kind}`}>
                <strong>{accountLabel(alert)}</strong>
                <div>{alert.kind}</div>
                <time dateTime={alert.created_at}>{formatBriefingTime(alert.created_at)}</time>
              </li>)}
              {overview.warnings.map((warning) => <li key={`${warning.user_id}:80%`}>
                <strong>{accountLabel(warning)}</strong>
                <div>Zużyto co najmniej 80% limitu dziennego ({numbers.format(warning.tokens)} tokenów).</div>
                <time dateTime={warning.created_at}>{formatBriefingTime(warning.created_at)}</time>
              </li>)}
            </ul> : <p>Dziś nie odnotowano ostrzeżeń ani przekroczeń limitu.</p>}
          </section>
          <section aria-labelledby="security-usage">
            <h2 id="security-usage">Największe zużycie tokenów dzisiaj</h2>
            {overview.leaders.length ? <ol className="upload-document-list">
              {overview.leaders.map((user) => <li key={user.user_id}>
                <strong>{accountLabel(user)}</strong>
                <div>{numbers.format(user.tokens)} tokenów łącznie</div>
                <div>Wejście {numbers.format(user.input_tokens)} · wyjście {numbers.format(user.output_tokens)}</div>
              </li>)}
            </ol> : <p>Dziś nie zarejestrowano użycia tokenów.</p>}
          </section>
        </>
      )}
    </main>
  );
}
