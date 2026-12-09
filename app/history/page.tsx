import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySession } from "../../lib/server/session";
import { listConversations } from "../../lib/supabase";
import ConversationList from "./conversation-list";

export const metadata = { title: "Historia rozmów | Mój chatbot" };

const dateFormat = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Warsaw",
});
const numberFormat = new Intl.NumberFormat("pl-PL");
const plural = new Intl.PluralRules("pl-PL");

export default async function HistoryPage() {
  const cookieStore = await cookies();
  if (!verifySession(cookieStore.get(SESSION_COOKIE)?.value)) redirect("/");

  const conversations = await listConversations().catch(() => null);
  return (
    <main className="workspace history-workspace">
      <header className="chat-header history-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Historia rozmów</h1>
        </div>
        <div className="header-actions">
          <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
          <Link className="workspace-link history-new" href="/?new=1" prefetch={false}>Nowa rozmowa</Link>
        </div>
      </header>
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
