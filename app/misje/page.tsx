import Link from "next/link";
import { missions } from "../../lib/missions.ts";
import { requirePageSession } from "../../lib/server/page-auth.ts";
import { listInventoryRuns } from "../../lib/supabase.ts";
import MissionPicker from "./mission-picker";

export const dynamic = "force-dynamic";
export const metadata = { title: "Misje | Mój chatbot" };

export default async function MissionsPage() {
  const { client, session } = await requirePageSession("/misje");
  const inventoryRuns = await listInventoryRuns(client, session.userId).catch(() => null);
  const options = missions.map(({ instructions, ...mission }) => mission);

  return (
    <main className="workspace missions-workspace">
      <header className="chat-header history-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Misje</h1>
        </div>
        <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
      </header>
      <MissionPicker missions={options} inventoryRuns={inventoryRuns} />
    </main>
  );
}
