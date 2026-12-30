import WorkspaceHeader from "../workspace-header";
import { requirePageSession } from "../../lib/server/page-auth.ts";
import ResearchForm from "./research-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sprawdź temat | Boguś" };

export default async function MissionsPage() {
  await requirePageSession("/missions");

  return (
    <main className="workspace missions-workspace">
      <WorkspaceHeader />
      <div className="workspace-title">
        <h1>Sprawdź temat</h1>
      </div>
      <ResearchForm />
    </main>
  );
}
