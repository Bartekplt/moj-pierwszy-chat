import { logSecurityEvent } from "../../lib/server/security-store.ts";
import { canManageKnowledge } from "../../lib/server/admin.ts";
import WorkspaceHeader from "../workspace-header";
import { requirePageSession } from "../../lib/server/page-auth.ts";
import { listKnowledgeDocuments } from "../../lib/supabase";
import UploadForm from "./upload-form";

export const dynamic = "force-dynamic";

export const metadata = { title: "Baza wiedzy | Boguś" };

export default async function UploadPage() {
  const { client, session } = await requirePageSession("/upload");
  const isAdmin = canManageKnowledge(session);
  if (!isAdmin) await logSecurityEvent(session, "brak dostępu", "Próba otwarcia strony bazy wiedzy.");

  const documents = isAdmin ? await listKnowledgeDocuments(client).catch(() => null) : null;

  return (
    <main className="workspace upload-workspace">
      <WorkspaceHeader />
      <div className="workspace-title">
        <h1>Baza wiedzy</h1>
      </div>
      {isAdmin ? <UploadForm documents={documents} /> : <p className="error" role="alert">Brak dostępu. Dokumentami może zarządzać tylko administrator.</p>}
    </main>
  );
}
