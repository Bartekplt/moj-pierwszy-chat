"use client";

import Mark from "./brand-mark";
import Link from "./page-link";
import { useEffect, useRef, useState } from "react";
import ThemeSwitch from "./theme-switch";
import styles from "./chat-layout.module.css";

const iconPaths = {
  chat: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2Z M8 10h8m-8 4h4",
  stats: "M4 20h16M6 16V9m6 7V4m6 12v-5",
  history: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2",
  knowledge: "M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14",
  security: "m12 2 8 3v6q0 7-8 11-8-4-8-11V5Zm-4 9 3 3 5-5",
  triage: "M3 5h18v14H3Zm0 1 9 7 9-7",
  mission: "M20 11a8 8 0 1 1-7-7m3 8a4 4 0 1 1-4-4m0 4 9-9m-4 1v3h3",
  morning: "M3 18h18M6 21h12m-12-6a6 6 0 0 1 12 0M12 3v3M3 7l2 2m16-2-2 2",
  archive: "M3 4h18v5H3zm2 5v11h14V9m-9 4h4",
  travel: "m3 12 8-3 2-6q1-2 2 0v6l7 4v2l-8-2-1 5 2 2v1l-4-1-4 1v-1l3-2 1-5-8 1Z",
};

const destinations = [
  { href: "/", label: "Czat", icon: "chat" },
  { href: "/statystyki", label: "Twoje statystyki", icon: "stats" },
  { href: "/history", label: "Historia rozmów", icon: "history" },
  { href: "/upload", label: "Baza wiedzy", icon: "knowledge", admin: true },
  { href: "/admin/dashboard", label: "Panel", icon: "security", admin: true },
  { href: "/email-triage", label: "Sortowanie maili", icon: "triage" },
  { href: "/misje", label: "Misje", icon: "mission" },
  { href: "/briefing", label: "Poranny briefing", icon: "morning" },
  { href: "/briefings", label: "Archiwum", icon: "archive" },
  { href: "/dashboard", label: "Asystent podróży", icon: "travel" },
] as const;

export default function ChatNavigation({ title, name, avatar, disableNew, disableLogout, leaving, canManageKnowledge, onNew, onLogout, confirmLeave }: {
  title: string;
  name: string;
  avatar?: string;
  disableNew: boolean;
  disableLogout: boolean;
  leaving: boolean;
  canManageKnowledge: boolean;
  onNew?: () => void;
  onLogout: () => void;
  confirmLeave: () => boolean;
}) {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const navigationToggle = useRef<HTMLButtonElement>(null);
  const accountMenu = useRef<HTMLDetailsElement>(null);

  function navigate(event: { preventDefault: () => void }) {
    if (!confirmLeave()) {
      event.preventDefault();
      return;
    }
    setNavigationOpen(false);
  }

  useEffect(() => {
    function closeAccountOutside(event: Event) {
      const account = accountMenu.current;
      if (account?.open && event.target instanceof Node && !account.contains(event.target)) account.open = false;
    }

    document.addEventListener("pointerdown", closeAccountOutside);
    document.addEventListener("focusin", closeAccountOutside);
    return () => {
      document.removeEventListener("pointerdown", closeAccountOutside);
      document.removeEventListener("focusin", closeAccountOutside);
    };
  }, []);

  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase() || "?";

  return (
    <>
      <header className={styles.header}>
        <button ref={navigationToggle} className={styles.menuButton} type="button" aria-label="Menu nawigacji"
          aria-expanded={navigationOpen} aria-controls="chat-navigation" onClick={() => {
            if (accountMenu.current) accountMenu.current.open = false;
            setNavigationOpen(!navigationOpen);
          }} onKeyDown={(event) => {
            if (event.key === "Escape" && navigationOpen) setNavigationOpen(false);
          }}>
          <span className={styles.menuIcon} aria-hidden="true" />
        </button>
        <span className={styles.mobileBrand}><Mark /></span>
        <h1 className={styles.title} title={title}>{title}</h1>
        <ThemeSwitch />
        <details ref={accountMenu} className={styles.account} onToggle={(event) => {
          if (event.currentTarget.open) setNavigationOpen(false);
        }} onKeyDown={(event) => {
          if (event.key === "Escape" && event.currentTarget.open) {
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }
        }}>
          <summary className={styles.accountToggle} aria-label={`Menu konta: ${name}`}>
            {avatar ? <img className={styles.avatar} src={avatar} width={32} height={32} alt="" referrerPolicy="no-referrer" />
              : <span className={styles.avatarFallback} aria-hidden="true">{initials}</span>}
            <span className={styles.accountName} title={name}>{name}</span>
            <span className={styles.chevron} aria-hidden="true" />
          </summary>
          <div className={styles.accountMenu}>
            <strong>{name}</strong>
            <Link href="/profile" prefetch={false} onNavigate={navigate}>Mój profil</Link>
            <button type="button" className="secondary" disabled={disableLogout} onClick={onLogout}>
              {leaving ? "Wylogowuję…" : "Wyloguj"}
            </button>
          </div>
        </details>
      </header>

      <aside className={styles.sidebar} data-open={navigationOpen} id="chat-navigation" onKeyDown={(event) => {
        if (event.key === "Escape" && navigationOpen) {
          setNavigationOpen(false);
          navigationToggle.current?.focus();
        }
      }}>
        <div className={styles.brand}>
          <Mark />
          <strong>Boguś</strong>
        </div>
        {onNew && <button type="button" className={styles.sidebarNew} onClick={onNew} disabled={disableNew}>
          <span aria-hidden="true">+</span> Nowa rozmowa
        </button>}
        <nav className={styles.links} aria-label="Nawigacja główna">
          {destinations.filter((destination) => !("admin" in destination) || canManageKnowledge).map(({ href, label, icon }) => (
            <Link key={href} href={href} prefetch={false} aria-current={href === "/" ? "page" : undefined}
              onNavigate={navigate}>
              <svg className={styles.navIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={iconPaths[icon]} />
              </svg>
              {label}
            </Link>
          ))}
        </nav>
      </aside>
    </>
  );
}
