import Link from "next/link";
import { requirePageSession } from "../../lib/server/page-auth.ts";
import EmailTriageForm from "./triage-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Triage | Mój chatbot" };

export default async function EmailTriagePage() {
  await requirePageSession("/email-triage");

  return (
    <main className="workspace triage-workspace">
      <header className="chat-header history-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Triage</h1>
        </div>
        <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
      </header>
      <EmailTriageForm />
    </main>
  );
}
