import { formatBriefing, formatBriefingTime, type BriefingStatus } from "../lib/briefing.ts";
import type { BriefingTrigger } from "../lib/server/briefing-store.ts";

export default function BriefingEntry({ briefing, collapsible = false }: {
  briefing: { created_at: string; status: BriefingStatus; content: string; sources: unknown; trigger_type?: BriefingTrigger };
  collapsible?: boolean;
}) {
  const metadata = (
    <span className="briefing-meta">
      <time dateTime={briefing.created_at}>{formatBriefingTime(briefing.created_at)}</time>
      {briefing.trigger_type && <span className="briefing-trigger">{briefing.trigger_type}</span>}
      <span>{briefing.status}</span>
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
