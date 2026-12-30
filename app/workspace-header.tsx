import Link from "./page-link";
import Mark from "./brand-mark";
import ThemeSwitch from "./theme-switch";

export default function WorkspaceHeader({ hideChatLink = false }: { hideChatLink?: boolean }) {
  return (
    <header className="workspace-header">
      <Link href="/" prefetch={false} className="wordmark"><Mark />Boguś</Link>
      <div className="workspace-actions">
        <ThemeSwitch />
        {!hideChatLink && <Link href="/" prefetch={false} aria-label="Wróć do czatu">
          <span aria-hidden="true">←</span><span className="long-back">Wróć do czatu</span><span className="short-back">Czat</span>
        </Link>}
      </div>
    </header>
  );
}
