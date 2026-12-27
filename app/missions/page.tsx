import Link from "next/link";
import { requirePageSession } from "../../lib/server/page-auth.ts";
import ResearchForm from "./research-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Misje | Mój chatbot" };

export default async function MissionsPage() {
  await requirePageSession("/missions");

  return (
    <main className="workspace missions-workspace">
      <header className="chat-header history-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Misje</h1>
        </div>
        <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
      </header>
      <ResearchForm />
    </main>
  );
}
