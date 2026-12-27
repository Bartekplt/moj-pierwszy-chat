"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import ThemeSwitch from "./theme-switch";
import styles from "./chat-layout.module.css";

const destinations = [
  { href: "/", label: "Czat", icon: "chat" },
  { href: "/history", label: "Historia", icon: "history" },
  { href: "/upload", label: "Baza wiedzy", icon: "knowledge", admin: true },
  { href: "/admin/security", label: "Bezpieczeństwo", icon: "history", admin: true },
  { href: "/email-triage", label: "Triage", icon: "triage" },
  { href: "/misje", label: "Misje", icon: "mission" },
  { href: "/briefing", label: "Briefing", icon: "history" },
  { href: "/briefings", label: "Briefingi", icon: "history" },
  { href: "/dashboard", label: "Podróże", icon: "travel" },
] as const;

export default function ChatNavigation({ title, name, avatar, disableNew, disableLogout, leaving, canManageKnowledge, onNew, onLogout }: {
  title: string;
  name: string;
  avatar?: string;
  disableNew: boolean;
  disableLogout: boolean;
  leaving: boolean;
  canManageKnowledge: boolean;
  onNew: () => void;
  onLogout: () => void;
}) {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const navigationToggle = useRef<HTMLButtonElement>(null);
  const accountMenu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function closeAccountOutside(event: PointerEvent) {
      const account = accountMenu.current;
      if (account?.open && event.target instanceof Node && !account.contains(event.target)) account.open = false;
    }

    document.addEventListener("pointerdown", closeAccountOutside);
    return () => document.removeEventListener("pointerdown", closeAccountOutside);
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
        <span className={styles.mobileBrand}>Mój chatbot</span>
        <h1 className={styles.title} title={title}>{title}</h1>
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
            <Link href="/profile" prefetch={false}>Profil</Link>
            <div className={styles.themeControl}>
              <span>Motyw</span>
              <ThemeSwitch />
            </div>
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
          <span className="chat-mark" aria-hidden="true" />
          <strong>Mój chatbot</strong>
        </div>
        <button type="button" className={styles.sidebarNew} onClick={onNew} disabled={disableNew}>
          <span aria-hidden="true">+</span> Nowa rozmowa
        </button>
        <nav className={styles.links} aria-label="Nawigacja główna">
          {destinations.filter((destination) => !("admin" in destination) || canManageKnowledge).map(({ href, label, icon }) => (
            <Link key={href} href={href} prefetch={false} aria-current={href === "/" ? "page" : undefined}
              onClick={() => setNavigationOpen(false)}>
              <span className={styles.navIcon} data-icon={icon} aria-hidden="true">{icon === "travel" ? "✈︎" : ""}</span>
              {label}
            </Link>
          ))}
        </nav>
      </aside>
    </>
  );
}
