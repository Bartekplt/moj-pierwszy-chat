import Panel, { NoAccess, panelSession } from "../panel";
import styles from "./security.module.css";
import { displayTime } from "../../display-time";
import { loadSecurityOverview } from "../../../lib/server/security-store.ts";
import { todayTokenGaps } from "../../../lib/server/admin-data.ts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bezpieczeństwo | Boguś" };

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
  const session = await panelSession("security");
  if (!session) return <NoAccess />;
  const [overview, gaps] = await Promise.all([
    loadSecurityOverview(session).catch(() => null),
    todayTokenGaps(session).catch(() => null),
  ]);

  return (
    <Panel active="security">
      {!overview ? (
        <p className="error" role="alert">Nie udało się wczytać panelu bezpieczeństwa. Spróbuj ponownie.</p>
      ) : (
        <div className={styles.sections}>
          <section aria-labelledby="security-period" className={styles.period}>
            <h2 id="security-period">Dzisiejsze limity</h2>
            <p>Od <time dateTime={overview.period.startsAt}>{displayTime(overview.period.startsAt)}</time> czasu polskiego.</p>
            <p>Do odnowienia limitu pozostało {remainingTime(overview.period.remainingSeconds)}.
              {" "}Nowy okres zacznie się <time dateTime={overview.period.endsAt}>{displayTime(overview.period.endsAt)}</time>.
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
                  <time className={styles.detail} dateTime={event.created_at}>{displayTime(event.created_at)}</time>
                </div>
                <p>{event.reason === "Nieprawidłowe dane JSON w żądaniu agenta."
                  ? "Nie udało się odczytać danych przesłanych do Bogusia." : event.reason}</p>
              </li>)}
            </ul> : <p>Nie ma jeszcze zdarzeń. Nowe wpisy zobaczysz tutaj po odświeżeniu strony.</p>}
          </section>
          <section aria-labelledby="security-alerts">
            <h2 id="security-alerts">Dzisiejsze alerty</h2>
            {overview.alerts.length || overview.warnings.length ? <ul className={styles.list}>
              {overview.alerts.map((alert) => <li key={`${alert.user_id}:${alert.kind}`}>
                <div className={styles.entryHeader}>
                  <strong>{accountLabel(alert)}</strong>
                  <time className={styles.detail} dateTime={alert.created_at}>{displayTime(alert.created_at)}</time>
                </div>
                <p>{alert.kind}</p>
              </li>)}
              {overview.warnings.map((warning) => <li key={`${warning.user_id}:80%`}>
                <div className={styles.entryHeader}>
                  <strong>{accountLabel(warning)}</strong>
                  <time className={styles.detail} dateTime={warning.created_at}>{displayTime(warning.created_at)}</time>
                </div>
                <p>Zużyto co najmniej 80% limitu dziennego ({numbers.format(warning.tokens)} tokenów).
                  {gaps?.has(warning.user_id) && " Niepełne dane."}</p>
              </li>)}
            </ul> : <p>Dziś nie odnotowano ostrzeżeń ani przekroczeń limitu.</p>}
          </section>
          <section aria-labelledby="security-usage">
            <h2 id="security-usage">Największe zużycie tokenów dzisiaj</h2>
            {!gaps && <p className="error" role="alert">Nie udało się sprawdzić kompletności pomiarów.</p>}
            {!!gaps?.size && !!overview.leaders.length && <p>Niepełne dane. Ranking obejmuje tylko zapisane pomiary.</p>}
            {overview.leaders.length ? <ol className={styles.list}>
              {overview.leaders.map((user) => <li key={user.user_id}>
                <div className={styles.entryHeader}>
                  <strong>{accountLabel(user)}</strong>
                  <span>{numbers.format(user.tokens)} tokenów{gaps?.has(user.user_id) && " · niepełne dane"}</span>
                </div>
                <p className={styles.detail}>Wejście {numbers.format(user.input_tokens)} · wyjście {numbers.format(user.output_tokens)}</p>
              </li>)}
            </ol> : <p>{!gaps || gaps.size ? "Zużycie tokenów · brak danych" : "Dziś nie zarejestrowano użycia tokenów."}</p>}
          </section>
        </div>
      )}
    </Panel>
  );
}
