import Link from "next/link";
import BriefingEntry from "../briefing-entry";
import { briefingStore } from "../../lib/server/briefing-store.ts";
import { requirePageSession } from "../../lib/server/page-auth.ts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Briefingi | Mój chatbot" };

export default async function BriefingsPage() {
  await requirePageSession("/briefings");

  let briefings;
  try {
    briefings = await briefingStore().recent();
  } catch {
    briefings = null;
  }

  return (
    <main className="workspace history-workspace">
      <header className="chat-header history-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Briefingi</h1>
        </div>
        <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
      </header>
      {briefings === null && <p className="error" role="alert">Nie udało się wczytać briefingów.</p>}
      {briefings?.length === 0 && <p className="history-empty">Nie ma jeszcze zapisanych briefingów.</p>}
      {briefings && briefings.length > 0 && (
        <ol className="briefing-history">
          {briefings.map((briefing) => <li key={briefing.id}><BriefingEntry briefing={briefing} collapsible /></li>)}
        </ol>
      )}
    </main>
  );
}
