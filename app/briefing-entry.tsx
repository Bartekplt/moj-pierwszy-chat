import { formatBriefing, formatBriefingTime, type BriefingStatus } from "../lib/briefing.ts";
import type { BriefingTrigger } from "../lib/server/briefing-store.ts";

export default function BriefingEntry({ briefing }: {
  briefing: { created_at: string; status: BriefingStatus; content: string; sources: unknown; trigger_type?: BriefingTrigger };
}) {
  return (
    <article className="message-content" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
      <p className="briefing-meta">
        <time dateTime={briefing.created_at}>{formatBriefingTime(briefing.created_at)}</time>
        {briefing.trigger_type && ` · ${briefing.trigger_type}`} · {briefing.status}
      </p>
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
  );
}
