import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { Alert } from '../components/Alert';
import { PageHeader } from '../components/PageHeader';
import { ArrowLeftIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { useAsync } from '../hooks';
import { plural } from '../lib/format';

function pct(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : (v * 100).toFixed(1) + '%';
}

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
    <div className="page">
      <PageHeader
        index="04"
        kicker="Quality · Evaluation record"
        back={
          <Link to="/admin/evaluations" className="back-link">
            <ArrowLeftIcon /> Evaluations
          </Link>
        }
        title="Evaluation detail"
        subtitle={e.question}
        actions={
          <>
            <span className={`badge mode-${e.mode}`}>{e.mode}</span>
            <span className="badge">{new Date(e.createdAt).toLocaleString()}</span>
          </>
        }
      />

      <div className="eval-grid">
        <section className="card panel eval-answer">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">Prompt</div>
              <h2 className="panel-title">Question</h2>
            </div>
          </div>
          <div className="panel-body">
            <p className="eval-question">{e.question}</p>
          </div>
          <div className="panel-head eval-answer-head">
            <div>
              <div className="panel-kicker">Response</div>
              <h2 className="panel-title">Answer</h2>
            </div>
            <span className="panel-stamp">{e.tokenUsage ?? '—'} tokens</span>
          </div>
          <div className="panel-body">
            <p className="eval-answer-text">{e.answer}</p>
          </div>
        </section>

        <section className="card panel">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">Scores</div>
              <h2 className="panel-title">Metrics</h2>
            </div>
            <span className="badge">{e.retrievalQuality ?? 'No quality label'}</span>
          </div>
          <div className="panel-body">
            <dl className="fact-list fact-list-tight">
              <div className="fact fact-meter">
                <dt>Faithfulness</dt>
                <dd>
                  <span className="mono">{pct(e.faithfulnessScore)}</span>
                  {meter(e.faithfulnessScore)}
                </dd>
              </div>
              <div className="fact fact-meter">
                <dt>Answer relevancy</dt>
                <dd>
                  <span className="mono">{pct(e.answerRelevancyScore)}</span>
                  {meter(e.answerRelevancyScore)}
                </dd>
              </div>
              <div className="fact fact-meter">
                <dt>Context precision</dt>
                <dd>
                  <span className="mono">{pct(e.contextPrecision)}</span>
                  {meter(e.contextPrecision)}
                </dd>
              </div>
              <div className="fact fact-meter">
                <dt>Context recall</dt>
                <dd>
                  <span className="mono">{pct(e.contextRecall)}</span>
                  {meter(e.contextRecall)}
                </dd>
              </div>
              <div className="fact fact-meter">
                <dt>Answer correctness</dt>
                <dd>
                  <span className="mono">{pct(e.answerCorrectness)}</span>
                  {meter(e.answerCorrectness, 'success')}
                </dd>
              </div>
              <div className="fact">
                <dt>Retries</dt>
                <dd className="mono">{e.retryCount}</dd>
              </div>
              <div className="fact">
                <dt>Latency</dt>
                <dd className="mono">{e.processingTimeMs !== null ? `${e.processingTimeMs} ms` : '—'}</dd>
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
          </div>
        </section>

        <section className="card panel">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">Retrieval</div>
              <h2 className="panel-title">Retrieved chunks</h2>
            </div>
            <span className="panel-stamp">{plural(e.retrievedChunkIds.length, 'passage')}</span>
          </div>
          <div className="panel-body">
            {e.retrievalScores.length ? (
              <ul className="score-list">
                {e.retrievalScores.map((score, i) => (
                  <li key={i} className="score-item">
                    <span className="score-rank">{String(i + 1).padStart(2, '0')}</span>
                    <span className="score-track" aria-hidden="true">
                      <span style={{ width: `${Math.max(2, (score / maxScore) * 100)}%` }} />
                    </span>
                    <span className="mono small">{score.toFixed(3)}</span>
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
          </div>
        </section>

        <section className="card panel">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">Grounding</div>
              <h2 className="panel-title">Hallucination findings</h2>
            </div>
            <span className="badge">{e.hallucinationFindings.length}</span>
          </div>
          <div className="panel-body">
            {e.hallucinationFindings.length ? (
              <ol className="event-list event-list-danger">
                {e.hallucinationFindings.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ol>
            ) : (
              <p className="small faint">None recorded.</p>
            )}
          </div>
        </section>

        <section className="card panel">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">Control loop</div>
              <h2 className="panel-title">Self-RAG decisions</h2>
            </div>
            <span className="badge">{e.selfRagDecisions.length}</span>
          </div>
          <div className="panel-body">
            {e.selfRagDecisions.length ? (
              <ol className="event-list">
                {e.selfRagDecisions.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ol>
            ) : (
              <p className="small faint">No decisions recorded.</p>
            )}
          </div>
        </section>

        <section className="card panel">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">Control loop</div>
              <h2 className="panel-title">CRAG actions</h2>
            </div>
            <span className="badge">{e.cragActions.length}</span>
          </div>
          <div className="panel-body">
            {e.cragActions.length ? (
              <ol className="event-list">
                {e.cragActions.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ol>
            ) : (
              <p className="small faint">No actions recorded.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
