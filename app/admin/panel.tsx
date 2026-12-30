import "server-only";
import Link from "../page-link";
import type { ReactNode } from "react";
import WorkspaceHeader from "../workspace-header";
import { canManageKnowledge } from "../../lib/server/admin.ts";
import { requirePageSession } from "../../lib/server/page-auth.ts";
import { logSecurityEvent } from "../../lib/server/security-store.ts";
import styles from "./panel.module.css";

const sections = {
  dashboard: "Przegląd",
  users: "Użytkownicy",
  security: "Bezpieczeństwo",
};
type Section = keyof typeof sections;

export async function panelSession(section: Section) {
  const { session } = await requirePageSession("/admin/" + section);
  if (canManageKnowledge(session)) return session;
  await logSecurityEvent(session, "brak dostępu", "Próba otwarcia panelu administratora.");
  return null;
}

export function NoAccess() {
  return <main className="workspace"><WorkspaceHeader /><h1>Brak dostępu</h1></main>;
}

export default function Panel({ active, children }: { active: Section; children: ReactNode }) {
  return <main className={styles.page}>
    <WorkspaceHeader />
    <div className={styles.top}>
      <div>
        <p>Panel administratora</p>
        <h1>{sections[active]}</h1>
      </div>
      <nav className={styles.nav} aria-label="Panel administratora">
        {Object.entries(sections).map(([key, title]) =>
          <Link key={key} href={"/admin/" + key} prefetch={false}
            aria-current={key === active ? "page" : undefined}>{title}</Link>)}
      </nav>
    </div>
    {children}
  </main>;
}
