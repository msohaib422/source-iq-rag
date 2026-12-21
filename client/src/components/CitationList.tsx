import type { Citation } from '../api/types';
import { useCopyToClipboard } from '../hooks';
import { ordinal, shortUrl } from '../lib/format';
import { CheckIcon } from './icons';

export function CitationList({
  citations,
  onOpenDocument,
  showDiagnostics = true,
}: {
  citations: Citation[];
  onOpenDocument?: (documentId: string, chunkId: string) => void;
  /** Retrieval diagnostics (similarity score) - admin only. */
  showDiagnostics?: boolean;
}) {
  const { copied, copy } = useCopyToClipboard();

  if (!citations.length) return null;

  return (
    <div className="citations" data-testid="citations">
      <div className="citations-head">
        <span className="citations-title">Evidence</span>
        <span className="citations-count">{citations.length} passages</span>
      </div>
      <ol className="citation-list">
        {citations.map((citation, index) => (
          <li className="citation" key={citation.chunkId} data-testid="citation">
            <span className="citation-index" aria-hidden="true">
              {ordinal(index + 1)}
            </span>
            <div className="citation-main">
              <div className="citation-head">
                <span className="citation-title">{citation.documentTitle}</span>
                {citation.page ? <span className="badge">p. {citation.page}</span> : null}
                {citation.pageUrl ? (
                  <a
                    className="badge"
                    href={citation.pageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={citation.pageUrl}
                  >
                    {shortUrl(citation.pageUrl)}
                  </a>
                ) : null}
                <span className="badge">chunk {citation.ordinal + 1}</span>
                {showDiagnostics ? (
                  <span className="citation-score" title="Cosine similarity against the query">
                    {citation.score.toFixed(3)}
                  </span>
                ) : null}
              </div>
              <div className="citation-snippet">{citation.snippet}</div>
              <div className="citation-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => void copy(citation.snippet, citation.chunkId)}
                >
                  {copied === citation.chunkId ? (
                    <>
                      <CheckIcon /> Copied
                    </>
                  ) : (
                    'Copy'
                  )}
                </button>
                {onOpenDocument ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => onOpenDocument(citation.documentId, citation.chunkId)}
                  >
                    Open in document
                  </button>
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
