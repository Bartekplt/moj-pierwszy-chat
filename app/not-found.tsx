import Link from "./page-link";
import WorkspaceHeader from "./workspace-header";

export const metadata = { title: "Nie znaleziono strony | Boguś" };

export default function NotFound() {
  return (
    <main className="workspace">
      <WorkspaceHeader hideChatLink />
      <div className="workspace-title">
        <div>
          <span className="error-code">Błąd 404</span>
          <h1>Nie znaleziono strony</h1>
          <p>Sprawdź, czy adres jest poprawny.</p>
        </div>
      </div>
      <Link className="workspace-link primary" href="/" prefetch={false}>Wróć na stronę główną</Link>
    </main>
  );
}
