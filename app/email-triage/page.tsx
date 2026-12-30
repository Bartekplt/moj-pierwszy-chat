import WorkspaceHeader from "../workspace-header";
import { requirePageSession } from "../../lib/server/page-auth.ts";
import EmailTriageForm from "./triage-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sortowanie maili | Boguś" };

export default async function EmailTriagePage() {
  await requirePageSession("/email-triage");

  return (
    <main className="workspace triage-workspace">
      <WorkspaceHeader />
      <div className="workspace-title">
        <div><h1>Sortowanie maili</h1><p>Sprawdź, na które wiadomości warto odpowiedzieć najpierw.</p></div>
      </div>
      <EmailTriageForm />
    </main>
  );
}
