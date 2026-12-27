import Link from "next/link";
import BriefingEntry from "../briefing-entry";
import { briefingStore, BriefingError } from "../../lib/server/briefing-store.ts";
import { requirePageSession } from "../../lib/server/page-auth.ts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Poranny briefing | Mój chatbot" };

export default async function BriefingPage() {
  await requirePageSession("/briefing");

  let briefing;
  let error;
  try {
    briefing = await briefingStore().latest();
  } catch (cause) {
    error = cause instanceof BriefingError ? cause.message : "Nie udało się odczytać porannego briefingu.";
  }

  return (
    <main className="workspace missions-workspace">
      <header className="chat-header history-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Poranny briefing</h1>
        </div>
        <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
      </header>
      {briefing ? (
        <BriefingEntry briefing={briefing} />
      ) : <p>{error ?? "Nie ma jeszcze porannego briefingu."}</p>}
    </main>
  );
}
