import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { Alert } from '../components/Alert';
import { PageHeader } from '../components/PageHeader';
import { ArrowLeftIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { useAsync } from '../hooks';
import { asPercent, formatDateTime, formatMs, plural } from '../lib/format';

function meter(v: number | null | undefined, tone: 'accent' | 'success' | 'danger' = 'accent') {
  if (v === null || v === undefined) return null;
  const width = Math.max(0, Math.min(100, v * 100));
  return (
    <span className={`metric-meter meter-${tone}`} aria-hidden="true">
      <span style={{ width: `${width}%` }} />
    </span>
  );
}

export function EvaluationDetailPage() {
  const { id } = useParams();
  const detail = useAsync(() => api.getEvaluation(id!), [id]);

  if (detail.loading)
    return (
      <div className="center-state" style={{ minHeight: '50vh' }}>
        <Spinner size="lg" />
      </div>
    );
  if (detail.error)
    return (
      <div className="page">
        <Alert tone="error" title="Could not load evaluation">
          {detail.error}
        </Alert>
        <Link to="/admin/evaluations" className="btn">
          <ArrowLeftIcon /> Back to evaluations
        </Link>
      </div>
    );
  const e = detail.data?.evaluation;
  if (!e)
    return (
      <div className="page">
        <Alert tone="error" title="Not found">
          Evaluation not found.
        </Alert>
        <Link to="/admin/evaluations" className="btn">
          <ArrowLeftIcon /> Back to evaluations
        </Link>
      </div>
    );

  const maxScore = Math.max(...e.retrievalScores, 0.0001);

  return (
    <div className="page page-case">
      <PageHeader
        region="04"
        label="Quality / Evaluation record"
        back={
          <Link to="/admin/evaluations" className="back-link">
            <ArrowLeftIcon /> Evaluations
          </Link>
        }
        title="Evaluation record"
        lede={e.question}
        actions={
          <>
            <span className={`badge mode-${e.mode}`}>{e.mode}</span>
            <span className="badge">{formatDateTime(e.createdAt)}</span>
          </>
        }
      />

      <section className="case-brief">
        <div className="case-brief-head">
          <span className="coord tone-blue">Prompt</span>
          <span className="case-brief-code">Q / 01</span>
        </div>
        <p className="case-question">{e.question}</p>

        <div className="case-answer-head">
          <span className="coord tone-blue">Response</span>
          <span className="case-stamp">{e.tokenUsage ?? '—'} tokens</span>
        </div>
        <p className="case-answer-text">{e.answer}</p>
      </section>

      <div className="case-field">
        <div className="case-main">
          <section className="case-section" aria-label="Retrieved chunks">
            <div className="case-section-head">
              <div>
                <span className="coord tone-blue">Retrieval</span>
                <h2 className="case-section-title">Retrieved evidence</h2>
              </div>
              <span className="case-stamp">{plural(e.retrievedChunkIds.length, 'passage')}</span>
            </div>

            {e.retrievalScores.length ? (
              <ul className="score-list">
                {e.retrievalScores.map((score, i) => (
                  <li key={i} className="score-item">
                    <span className="score-rank">{String(i + 1).padStart(2, '0')}</span>
                    <span className="score-track" aria-hidden="true">
                      <span style={{ width: `${Math.max(2, (score / maxScore) * 100)}%` }} />
                    </span>
                    <span className="mono small score-value">{score.toFixed(3)}</span>
                    <code className="chip-code">{e.retrievedChunkIds[i] ?? '—'}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small faint">No retrieval scores recorded.</p>
            )}

            {e.retrievedDocumentIds.length ? (
              <div className="chip-row">
                {e.retrievedDocumentIds.map((docId) => (
                  <code className="chip-code" key={docId}>
                    {docId}
                  </code>
                ))}
              </div>
            ) : null}
          </section>

          <section className="case-section" aria-label="Hallucination findings">
            <div className="case-section-head">
              <div>
                <span className="coord tone-rose">Grounding</span>
                <h2 className="case-section-title">Hallucination findings</h2>
              </div>
              <span className={`badge${e.hallucinationFindings.length ? ' badge-failed' : ''}`}>
                {e.hallucinationFindings.length}
              </span>
            </div>
            {e.hallucinationFindings.length ? (
              <ol className="event-list event-list-danger">
                {e.hallucinationFindings.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ol>
            ) : (
              <p className="small faint">None recorded.</p>
            )}
          </section>

          <div className="case-loop-grid">
            <section className="case-section" aria-label="Self-RAG decisions">
              <div className="case-section-head">
                <div>
                  <span className="coord tone-amber">Control loop</span>
                  <h2 className="case-section-title">Self-RAG decisions</h2>
                </div>
                <span className="badge">{e.selfRagDecisions.length}</span>
              </div>
              {e.selfRagDecisions.length ? (
                <ol className="event-list">
                  {e.selfRagDecisions.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ol>
              ) : (
                <p className="small faint">No decisions recorded.</p>
              )}
            </section>

            <section className="case-section" aria-label="CRAG actions">
              <div className="case-section-head">
                <div>
                  <span className="coord tone-amber">Control loop</span>
                  <h2 className="case-section-title">CRAG actions</h2>
                </div>
                <span className="badge">{e.cragActions.length}</span>
              </div>
              {e.cragActions.length ? (
                <ol className="event-list">
                  {e.cragActions.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ol>
              ) : (
                <p className="small faint">No actions recorded.</p>
              )}
            </section>
          </div>
        </div>

        <aside className="case-side">
          <section className="record-panel" aria-label="Evaluation metrics">
            <div className="record-head">
              <span className="coord tone-blue">Metrics</span>
              <span className="badge">{e.retrievalQuality ?? 'No quality label'}</span>
            </div>
            <dl className="fact-list fact-list-tight">
              <div className="fact fact-meter">
                <dt>Faithfulness</dt>
                <dd>
                  <span className="mono">{asPercent(e.faithfulnessScore)}</span>
                  {meter(e.faithfulnessScore)}
                </dd>
              </div>
              <div className="fact fact-meter">
                <dt>Answer relevancy</dt>
                <dd>
                  <span className="mono">{asPercent(e.answerRelevancyScore)}</span>
                  {meter(e.answerRelevancyScore)}
                </dd>
              </div>
              <div className="fact fact-meter">
                <dt>Context precision</dt>
                <dd>
                  <span className="mono">{asPercent(e.contextPrecision)}</span>
                  {meter(e.contextPrecision)}
                </dd>
              </div>
              <div className="fact fact-meter">
                <dt>Context recall</dt>
                <dd>
                  <span className="mono">{asPercent(e.contextRecall)}</span>
                  {meter(e.contextRecall)}
                </dd>
              </div>
              <div className="fact fact-meter">
                <dt>Answer correctness</dt>
                <dd>
                  <span className="mono">{asPercent(e.answerCorrectness)}</span>
                  {meter(e.answerCorrectness, 'success')}
                </dd>
              </div>
              <div className="fact">
                <dt>Retries</dt>
                <dd className="mono">{e.retryCount}</dd>
              </div>
              <div className="fact">
                <dt>Latency</dt>
                <dd className="mono">{formatMs(e.processingTimeMs)}</dd>
              </div>
              <div className="fact">
                <dt>Tokens</dt>
                <dd className="mono">{e.tokenUsage ?? '—'}</dd>
              </div>
              <div className="fact">
                <dt>Est. cost</dt>
                <dd className="mono">{e.estimatedCost !== null ? `$${e.estimatedCost.toFixed(4)}` : '—'}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
