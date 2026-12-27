import Link from "next/link";
import { formatBriefing } from "../../lib/briefing.ts";
import { briefingStore, BriefingError } from "../../lib/server/briefing-store.ts";
import { requirePageSession } from "../../lib/server/page-auth.ts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Poranny briefing | Mój chatbot" };

const dateFormat = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "long", timeStyle: "short", timeZone: "Europe/Warsaw",
});

export default async function BriefingPage() {
  await requirePageSession("/briefing");

  let briefing;
  let error;
  try {
    briefing = await briefingStore().latest();
  } catch (cause) {
    error = cause instanceof BriefingError ? cause.message : "Nie udało się odczytać porannego briefingu.";
  }

  return (
    <main className="workspace missions-workspace">
      <header className="chat-header history-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Poranny briefing</h1>
        </div>
        <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
      </header>
      {briefing ? (
        <article className="message-content" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          <p><time dateTime={briefing.created_at}>{dateFormat.format(new Date(briefing.created_at))}</time> · {briefing.status}</p>
          {formatBriefing(briefing).split("\n\n").map((paragraph, index) => (
            <p key={index}>{paragraph.split("\n").map((line, lineIndex) => {
              const url = URL.parse(line);
              return (
                <span key={lineIndex}>
                  {lineIndex > 0 && "\n"}
                  {url?.origin === "https://news.google.com" ? <a href={line}>Otwórz wiadomość</a> : line}
                </span>
              );
            })}</p>
          ))}
        </article>
      ) : <p>{error ?? "Nie ma jeszcze porannego briefingu."}</p>}
    </main>
  );
}
