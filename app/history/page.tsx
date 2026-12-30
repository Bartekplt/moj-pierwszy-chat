import WorkspaceHeader from "../workspace-header";
import Link from "../page-link";
import { requirePageSession } from "../../lib/server/page-auth.ts";
import { listConversations } from "../../lib/supabase";
import ConversationList from "./conversation-list";

export const dynamic = "force-dynamic";

export const metadata = { title: "Historia rozmów | Boguś" };

const dateFormat = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Warsaw",
});
const numberFormat = new Intl.NumberFormat("pl-PL");
const plural = new Intl.PluralRules("pl-PL");

export default async function HistoryPage() {
  const { client } = await requirePageSession("/history");

  const conversations = await listConversations(client).catch(() => null);
  return (
    <main className="workspace history-workspace">
      <WorkspaceHeader />
      <div className="workspace-title">
        <h1>Historia rozmów</h1>
        <Link className="workspace-link primary" href="/?new=1" prefetch={false}>+ Nowa rozmowa</Link>
      </div>
      {conversations === null ? (
        <p className="error" role="alert">Nie udało się wczytać historii. Odśwież stronę, aby spróbować ponownie.</p>
      ) : (
        <ConversationList conversations={conversations.map(({ id, title, createdAt, messageCount }) => ({
          id, title: title?.trim() || "Rozmowa", createdAt,
          dateLabel: dateFormat.format(new Date(createdAt)),
          messageLabel: `${numberFormat.format(messageCount)} ${plural.select(messageCount) === "one" ? "wiadomość" : "wiadomości"}`,
        }))} />
      )}
    </main>
  );
}
