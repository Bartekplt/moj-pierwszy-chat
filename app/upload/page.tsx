import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySession } from "../../lib/server/session";
import { listKnowledgeDocuments } from "../../lib/supabase";
import UploadForm from "./upload-form";

export const metadata = { title: "Baza wiedzy | Mój chatbot" };

export default async function UploadPage() {
  if (!verifySession((await cookies()).get(SESSION_COOKIE)?.value)) redirect("/");

  const documents = await listKnowledgeDocuments().catch(() => null);

  return (
    <main className="workspace upload-workspace">
      <header className="chat-header history-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Baza wiedzy</h1>
        </div>
        <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
      </header>
      <UploadForm documents={documents} />
    </main>
  );
}
