import { logSecurityEvent } from "../../lib/server/security-store.ts";
import { canManageKnowledge } from "../../lib/server/admin.ts";
import Link from "next/link";
import { requirePageSession } from "../../lib/server/page-auth.ts";
import { listKnowledgeDocuments } from "../../lib/supabase";
import UploadForm from "./upload-form";

export const dynamic = "force-dynamic";

export const metadata = { title: "Baza wiedzy | Mój chatbot" };

export default async function UploadPage() {
  const { client, session } = await requirePageSession("/upload");
  const isAdmin = canManageKnowledge(session);
  if (!isAdmin) await logSecurityEvent(session, "brak dostępu", "Próba otwarcia strony bazy wiedzy.");

  const documents = isAdmin ? await listKnowledgeDocuments(client).catch(() => null) : null;

  return (
    <main className="workspace upload-workspace">
      <header className="chat-header history-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Baza wiedzy</h1>
        </div>
        <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
      </header>
      {isAdmin ? <UploadForm documents={documents} /> : <p role="alert">Brak dostępu</p>}
    </main>
  );
}
