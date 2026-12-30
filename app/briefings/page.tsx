import WorkspaceHeader from "../workspace-header";
import BriefingEntry from "../briefing-entry";
import { briefingStore } from "../../lib/server/briefing-store.ts";
import { requirePageSession } from "../../lib/server/page-auth.ts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Archiwum | Boguś" };

export default async function BriefingsPage() {
  const { session } = await requirePageSession("/briefings");

  let briefings;
  try {
    briefings = await briefingStore().recent(session);
  } catch {
    briefings = null;
  }

  return (
    <main className="workspace history-workspace">
      <WorkspaceHeader />
      <div className="workspace-title">
        <div><h1>Archiwum</h1><p>Rozwiń wpis, aby przeczytać szczegóły.</p></div>
      </div>
      {briefings === null && <p className="error" role="alert">Nie udało się wczytać archiwum. Odśwież stronę.</p>}
      {briefings?.length === 0 && <p className="history-empty">Gdy Boguś przygotuje pierwszy briefing, znajdziesz go tutaj.</p>}
      {briefings && briefings.length > 0 && (
        <ol className="briefing-history">
          {briefings.map((briefing) => <li key={briefing.id}><BriefingEntry briefing={briefing} collapsible /></li>)}
        </ol>
      )}
    </main>
  );
}
