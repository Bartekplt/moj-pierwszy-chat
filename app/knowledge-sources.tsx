import type { KnowledgeSource } from "../lib/knowledge-sources";

export default function KnowledgeSources({ sources }: { sources: KnowledgeSource[] }) {
  if (!sources.length) return null;
  return (
    <div className="sources knowledge-sources">
      <strong>Źródła z bazy wiedzy</strong>
      <ul>
        {sources.map(({ chunkId, title, similarity, content }) => (
          <li key={chunkId}>
            <strong>{title}</strong>
            <span className="knowledge-source-score">
              Podobieństwo {(similarity * 100).toFixed(1).replace(".", ",")}%
            </span>
            <details>
              <summary>Pokaż fragment</summary>
              <p>{content ?? "Treść tego fragmentu nie jest już dostępna w bazie."}</p>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
