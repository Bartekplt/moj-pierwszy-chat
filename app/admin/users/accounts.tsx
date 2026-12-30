"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { AdminAccount } from "../../../lib/server/admin-data";
import s from "./users.module.css";

const numbers = new Intl.NumberFormat("pl-PL");
const dates = new Intl.DateTimeFormat("pl-PL", { dateStyle: "short", timeZone: "Europe/Warsaw" });
const logins = new Intl.DateTimeFormat("pl-PL", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Warsaw" });
type SortKey = "tokens" | "today";
type Notice = { kind: "success" | "error"; title: string; account: string; hint?: string };

function failureHint(status: number, message?: unknown) {
  switch (status) {
    case 401: return "Zaloguj się ponownie.";
    case 403: return "Nie masz uprawnień do zmiany tego konta.";
    case 404: return "Sprawdź, czy konto nadal jest na liście.";
    case 409: return "Stan konta się zmienił. Sprawdź go na liście.";
    case 503:
      if (message === "Brak wpisu w dzienniku. Nie zmieniono stanu konta.") return message;
      if (message === "Wpis w dzienniku czeka na potwierdzenie. Sprawdź stan konta na liście.") return message;
  }
  return "Sprawdź stan konta na liście przed kolejną próbą.";
}

function TokenCount({ value, partial }: { value: number | null; partial: boolean }) {
  if (value === null) return <span className={s.unknown}>brak danych</span>;
  return <>{numbers.format(value)}{partial && <small className={s.partial}>niepełne dane</small>}</>;
}

export default function Accounts({ accounts }: { accounts: AdminAccount[] }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "tokens", desc: true });
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const [refreshing, refresh] = useTransition();
  const router = useRouter();
  useEffect(() => {
    if (notice) feedback.current?.scrollIntoView({ block: "nearest" });
  }, [notice]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return accounts.filter(row => (row.email ?? "").toLowerCase().includes(term))
      .sort((a, b) => {
        const left = a[sort.key], right = b[sort.key];
        if (left === null && right !== null) return 1;
        if (left !== null && right === null) return -1;
        return ((left ?? 0) - (right ?? 0)) * (sort.desc ? -1 : 1)
          || (a.email ?? a.id).localeCompare(b.email ?? b.id, "pl");
      });
  }, [accounts, query, sort]);

  async function change(row: AdminAccount) {
    if (pending || refreshing || row.protectedAccount) return;
    const label = row.email ?? row.id;
    const prompt = row.banned ? "Odblokować konto " + label + "?" :
      "Zablokować konto " + label + "? Blokada zadziała przy kolejnej próbie skorzystania z aplikacji.";
    if (!window.confirm(prompt)) return;
    setPending(row.id);
    setNotice(null);
    const failure = row.banned ? "Nie udało się potwierdzić odblokowania." : "Nie udało się potwierdzić blokady.";
    try {
      const result = await fetch("/api/admin/users", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: row.id, action: row.banned ? "unblock" : "block", expectedEmail: row.email }),
      });
      const message: unknown = (await result.json().catch(() => null))?.message;
      const title = row.banned ? "Konto zostało odblokowane." : "Konto zostało zablokowane.";
      if (result.ok && !result.redirected && message === title) {
        setNotice({ kind: "success", title, account: label });
      } else {
        setNotice({ kind: "error", title: failure, account: label, hint: failureHint(result.status, message) });
      }
    } catch {
      setNotice({ kind: "error", title: failure, account: label, hint: failureHint(0) });
    } finally {
      refresh(() => router.refresh());
      setPending(null);
    }
  }

  function sortHeading(key: SortKey, label: string) {
    const selected = sort.key === key;
    return <th scope="col" aria-sort={selected ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button type="button" className={s.sort} onClick={() => setSort({ key, desc: selected ? !sort.desc : true })}
        aria-label={"Sortuj według liczby tokenów " + label + (selected && sort.desc ? " rosnąco" : " malejąco")}>
        Tokeny · {label} <span aria-hidden="true">{selected ? sort.desc ? "↓" : "↑" : "↕"}</span>
      </button>
    </th>;
  }

  return <>
    <div className={s.toolbar}>
      <div className={s.search}>
        <label htmlFor="account-search">Szukaj po adresie e-mail</label>
        <div className={s.searchField}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6" />
          </svg>
          <input id="account-search" type="search" autoComplete="off" placeholder="Wpisz adres lub jego część"
            value={query} onChange={event => setQuery(event.target.value)} />
        </div>
      </div>
      <span aria-live="polite">Konta · {filtered.length} z {accounts.length}</span>
    </div>
    {notice && <p ref={feedback} role={notice.kind === "error" ? "alert" : "status"}
      className={s.notice + (notice.kind === "error" ? " error" : "")}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round">
        {notice.kind === "success" ? <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></> :
          <path d="M12 3 2 21h20L12 3Zm0 6v5m0 3v.1" />}
      </svg>
      <span><strong>{notice.title}</strong> {notice.hint}<span className={s.account}>{notice.account}</span></span>
    </p>}
    {refreshing && <p role="status" className="status">Odświeżam listę kont…</p>}
    {filtered.length > 0 && <p className={s.swipe}>Przesuń tabelę w bok, aby zobaczyć kolejne kolumny.</p>}
    {!filtered.length && <p className="history-empty" role="status">{accounts.length ? "Nie znaleziono kont. Wpisz krótszy fragment adresu e-mail." : "Pierwsze konto pojawi się po rejestracji."}</p>}
    <div className={s.scroll} role="region" tabIndex={0} aria-label="Lista kont. Przewiń w poziomie, aby zobaczyć wszystkie kolumny.">
      <table className={s.table}>
        <thead><tr>
          <th scope="col">Adres e-mail</th>
          <th scope="col">Założono</th>
          <th scope="col">Ostatnie logowanie</th>
          <th scope="col">Rozmowy</th>
          {sortHeading("tokens", "7 dni")}
          {sortHeading("today", "dziś")}
          <th scope="col">Zablokowane próby</th>
          <th scope="col">Stan konta</th>
          <th scope="col">Działanie</th>
        </tr></thead>
        <tbody>
          {filtered.map(row => <tr key={row.id}>
            <th scope="row">{row.email ?? row.id}</th>
            <td><time dateTime={row.created}>{dates.format(new Date(row.created))}</time></td>
            <td>{row.lastLogin ? <time dateTime={row.lastLogin}>{logins.format(new Date(row.lastLogin))}</time> : "Nigdy"}</td>
            <td>{numbers.format(row.conversations)}</td>
            <td><TokenCount value={row.tokens} partial={row.tokensPartial} /></td>
            <td><TokenCount value={row.today} partial={row.todayPartial} /></td>
            <td>{numbers.format(row.blockedAttempts)}</td>
            <td><span className={s.state} data-banned={row.banned}>{row.banned ? "Zablokowane" : "Aktywne"}</span></td>
            <td>
              <span className={s.actionAccount} aria-hidden="true">{row.email ?? row.id}</span>
              {row.protectedAccount ? <span className={s.protected}>Chronione</span> :
                <button type="button" className="secondary" disabled={!!pending || refreshing}
                  aria-label={(row.banned ? "Odblokuj " : "Zablokuj ") + (row.email ?? row.id)}
                  onClick={() => change(row)}>
                  {pending === row.id ? "Zapisuję…" : row.banned ? "Odblokuj" : "Zablokuj"}
                </button>}
            </td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <p className={s.note}>Rozmowy i zablokowane próby liczymy od założenia konta. Próby to zapisane odmowy, blokady filtrów i przekroczenia limitów.
      Powtórzenia tego samego limitu w ciągu 10 minut są łączone. Wpisy bez identyfikatora przypisujemy po aktualnym adresie e-mail.
      Tokeny obejmują wejście i wyjście. Przy niepełnych danych pokazujemy tylko zmierzoną część zużycia.
      Dni liczymy według czasu polskiego.</p>
  </>;
}
