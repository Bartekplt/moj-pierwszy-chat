import { formatBriefing, type BriefingStatus } from "../lib/briefing.ts";
import { displayTime } from "./display-time";
import type { BriefingTrigger } from "../lib/server/briefing-store.ts";

export default function BriefingEntry({ briefing, collapsible = false }: {
  briefing: { created_at: string; status: BriefingStatus; content: string; sources: unknown; trigger_type?: BriefingTrigger };
  collapsible?: boolean;
}) {
  const triggers = { cron: "Poranny briefing", ręcznie: "Na żądanie", webhook: "Notatka z automatyzacji" };
  const statuses = { ok: "Gotowe", częściowy: "Niepełne dane", błąd: "Nie udało się pobrać danych" };
  const metadata = (
    <span className="briefing-meta">
      <time dateTime={briefing.created_at} title="Czas polski">{displayTime(briefing.created_at)}</time>
      {briefing.trigger_type && <span className="briefing-trigger">{triggers[briefing.trigger_type]}</span>}
      <span className="briefing-status" data-status={briefing.status}>{statuses[briefing.status]}</span>
    </span>
  );
  const content = (
    <div className="message-content briefing-content">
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
    </div>
  );

  return collapsible ? (
    <details>
      <summary>{metadata}</summary>
      {content}
    </details>
  ) : (
    <article>
      <p>{metadata}</p>
      {content}
    </article>
  );
}
