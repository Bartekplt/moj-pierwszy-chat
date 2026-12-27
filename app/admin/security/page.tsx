import Link from "next/link";
import styles from "./security.module.css";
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
    <main className={`workspace ${styles.panel}`}>
      <header className={`chat-header history-header ${styles.header}`}>
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Bezpieczeństwo</h1>
        </div>
        <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
      </header>
      {!allowed ? <p role="alert">Brak dostępu</p> : !overview ? (
        <p role="alert">Nie udało się wczytać panelu bezpieczeństwa. Spróbuj ponownie.</p>
      ) : (
        <div className={styles.sections}>
          <section aria-labelledby="security-period" className={styles.period}>
            <h2 id="security-period">Bieżący dzień rozliczeniowy</h2>
            <p>Od <time dateTime={overview.period.startsAt}>{formatBriefingTime(overview.period.startsAt)}</time>.</p>
            <p>Do odnowienia zostało {remainingTime(overview.period.remainingSeconds)}.
              {" "}Limit odnowi się <time dateTime={overview.period.endsAt}>{formatBriefingTime(overview.period.endsAt)}</time>.
            </p>
          </section>
          <section aria-labelledby="security-logs">
            <h2 id="security-logs">Ostatnie zdarzenia</h2>
            {overview.logs.length ? <ul className={styles.list}>
              {overview.logs.map((event) => <li key={event.id}>
                <div className={styles.entryHeader}>
                  <div className={styles.identity}>
                    <strong>{event.kind}</strong>
                    {(event.user_email || event.user_id || event.kind === "brak dostępu") &&
                      <span className={styles.detail}>{accountLabel(event)}</span>}
                  </div>
                  <time className={styles.detail} dateTime={event.created_at}>{formatBriefingTime(event.created_at)}</time>
                </div>
                <p>{event.reason}</p>
              </li>)}
            </ul> : <p>Brak zdarzeń.</p>}
          </section>
          <section aria-labelledby="security-alerts">
            <h2 id="security-alerts">Dzisiejsze alerty</h2>
            {overview.alerts.length || overview.warnings.length ? <ul className={styles.list}>
              {overview.alerts.map((alert) => <li key={`${alert.user_id}:${alert.kind}`}>
                <div className={styles.entryHeader}>
                  <strong>{accountLabel(alert)}</strong>
                  <time className={styles.detail} dateTime={alert.created_at}>{formatBriefingTime(alert.created_at)}</time>
                </div>
                <p>{alert.kind}</p>
              </li>)}
              {overview.warnings.map((warning) => <li key={`${warning.user_id}:80%`}>
                <div className={styles.entryHeader}>
                  <strong>{accountLabel(warning)}</strong>
                  <time className={styles.detail} dateTime={warning.created_at}>{formatBriefingTime(warning.created_at)}</time>
                </div>
                <p>Zużyto co najmniej 80% limitu dziennego ({numbers.format(warning.tokens)} tokenów).</p>
              </li>)}
            </ul> : <p>Dziś nie odnotowano ostrzeżeń ani przekroczeń limitu.</p>}
          </section>
          <section aria-labelledby="security-usage">
            <h2 id="security-usage">Największe zużycie tokenów dzisiaj</h2>
            {overview.leaders.length ? <ol className={styles.list}>
              {overview.leaders.map((user) => <li key={user.user_id}>
                <div className={styles.entryHeader}>
                  <strong>{accountLabel(user)}</strong>
                  <span>{numbers.format(user.tokens)} tokenów łącznie</span>
                </div>
                <p className={styles.detail}>Wejście {numbers.format(user.input_tokens)} · wyjście {numbers.format(user.output_tokens)}</p>
              </li>)}
            </ol> : <p>Dziś nie zarejestrowano użycia tokenów.</p>}
          </section>
        </div>
      )}
    </main>
  );
}
