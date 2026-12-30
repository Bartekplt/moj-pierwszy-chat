"use client";

import WorkspaceHeader from "./workspace-header";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return <main className="workspace">
    <WorkspaceHeader />
    <div className="workspace-title"><h1>Nie udało się otworzyć strony</h1></div>
    <section className="analysis-panel" role="alert">
      <p className="status">Sprawdź połączenie z internetem i spróbuj ponownie.</p>
      <button type="button" onClick={retry}>Spróbuj ponownie</button>
    </section>
  </main>;
}
