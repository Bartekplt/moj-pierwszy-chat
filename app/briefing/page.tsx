import WorkspaceHeader from "../workspace-header";
import BriefingEntry from "../briefing-entry";
import { briefingStore } from "../../lib/server/briefing-store.ts";
import { requirePageSession } from "../../lib/server/page-auth.ts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Poranny briefing | Boguś" };

export default async function BriefingPage() {
  await requirePageSession("/briefing");

  let briefing;
  let error;
  try {
    briefing = await briefingStore().latest();
  } catch {
    error = "Nie udało się wczytać porannego briefingu. Odśwież stronę, aby spróbować ponownie.";
  }

  return (
    <main className="workspace missions-workspace">
      <WorkspaceHeader />
      <div className="workspace-title">
        <h1>Poranny briefing</h1>
      </div>
      {briefing ? (
        <div className="analysis-panel"><BriefingEntry briefing={briefing} /></div>
      ) : error ? <p className="error" role="alert">{error}</p> : (
        <p className="history-empty">Pierwsze podsumowanie pojawi się tutaj, gdy Boguś je przygotuje. Zajrzyj ponownie rano.</p>
      )}
    </main>
  );
}
