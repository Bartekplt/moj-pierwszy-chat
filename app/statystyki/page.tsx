import WorkspaceHeader from "../workspace-header";
import { requirePageSession } from "../../lib/server/page-auth.ts";
import { loadActivity } from "../../lib/server/activity.ts";
import Charts from "./charts";
import s from "./stats.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Twoje statystyki | Boguś" };

export default async function StatsPage() {
  const user = await requirePageSession("/statystyki");
  const days = await loadActivity(user);
  return <main className={s.page}>
    <div className={s.wrap}>
      <WorkspaceHeader />
      <Charts days={days} />
      <p className={s.note}>Liczymy zapisane rozmowy, Twoje wiadomości i odpowiedzi Bogusia.
        Sumujemy tokeny wysłane i odebrane we wszystkich mierzonych funkcjach. Usunięcie rozmowy nie zmniejsza zużycia tokenów.
        Dni liczymy według czasu polskiego.</p>
    </div>
  </main>;
}
