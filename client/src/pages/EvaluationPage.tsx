import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../api/client';
import { Alert } from '../components/Alert';
import { PageHeader } from '../components/PageHeader';
import { ArrowRightIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { useAsync } from '../hooks';
import { formatDateTime, formatMs } from '../lib/format';

function num(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return (v * 100).toFixed(1) + '%';
}

function meter(v: number | null | undefined, tone: 'accent' | 'success' | 'danger' = 'accent') {
  if (v === null || v === undefined || Number.isNaN(v)) return null;
  const pct = Math.max(0, Math.min(100, v * 100));
  return (
    <span className={`metric-meter meter-${tone}`} aria-hidden="true">
      <span style={{ width: `${pct}%` }} />
    </span>
  );
}

function MetricRow({
  label,
  value,
  hint,
  ratio,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  ratio?: number | null;
  tone?: 'accent' | 'success' | 'danger';
}) {
  return (
    <div className="calibration-metric">
      <span className="calibration-metric-label">{label}</span>
      <span className="calibration-metric-value">{value}</span>
      {meter(ratio, tone)}
      <span className="calibration-metric-hint">{hint}</span>
    </div>
  );
}

export function EvaluationPage() {
  const [mode, setMode] = useState<'all' | 'online' | 'offline'>('all');
  const stats = useAsync(() => api.evaluationStats(), []);
  const list = useAsync(
    () => api.listEvaluations({ limit: 50, mode: mode === 'all' ? undefined : mode }),
    [mode],
  );

  const s = stats.data?.stats;

  return (
    <div className="page page-evaluation">
      <PageHeader
        region="04"
        label="Quality / RAG evaluation"
        title="Evaluation"
        lede="Retrieval quality, faithfulness and Self-RAG / CRAG activity across evaluated queries."
      />

      {stats.error ? (
        <Alert tone="error" title="Could not load stats">
          {stats.error}
        </Alert>
      ) : null}

      {stats.loading ? (
        <div className="center-state">
          <Spinner size="lg" />
        </div>
      ) : s ? (
        <section className="calibration" aria-label="Quality matrix">
          <div className="calibration-lead">
            <span className="calibration-kicker">Quality matrix</span>
            <h2 className="calibration-title">
              Averages
              <br />
              across the field
            </h2>
            <p className="calibration-total">
              <span>{s.total}</span> evaluated queries
            </p>
            <span className="calibration-stamp">Live from the RAG pipeline</span>
            <span className="calibration-marker" aria-hidden="true">
              ◇
            </span>
          </div>
          <div className="calibration-metrics">
            <MetricRow
              label="Faithfulness"
              value={num(s.avgFaithfulness)}
              hint="Answer support"
              ratio={s.avgFaithfulness}
            />
            <MetricRow
              label="Answer relevancy"
              value={num(s.avgAnswerRelevancy)}
              hint="Question coverage"
              ratio={s.avgAnswerRelevancy}
            />
            <MetricRow
              label="Context precision"
              value={num(s.avgContextPrecision)}
              hint="Retrieved relevance"
              ratio={s.avgContextPrecision}
            />
            <MetricRow
              label="Retrieval success"
              value={num(s.retrievalSuccessRate)}
              hint="CORRECT rate"
              ratio={s.retrievalSuccessRate}
              tone="success"
            />
            <MetricRow
              label="Hallucination rate"
              value={num(s.hallucinationRate)}
              hint="Unsupported claims"
              ratio={s.hallucinationRate}
              tone="danger"
            />
            <MetricRow
              label="Average latency"
              value={formatMs(s.avgLatencyMs)}
              hint="Processing time"
            />
            <MetricRow
              label="Average retries"
              value={s.avgRetryCount !== null ? s.avgRetryCount.toFixed(2) : '—'}
              hint="Self-RAG retries"
            />
            <MetricRow
              label="Context recall"
              value={num(s.avgContextRecall)}
              hint="Relevant context found"
              ratio={s.avgContextRecall}
            />
          </div>
        </section>
      ) : null}

      <section className="evaluation-log" aria-label="Evaluation history">
        <div className="evaluation-log-head">
          <div>
            <span className="coord tone-blue">Evaluation log</span>
            <h2 className="evaluation-log-title">History</h2>
          </div>
          <div className="segmented" role="group" aria-label="Filter evaluations by mode">
            {(['all', 'online', 'offline'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`seg-btn${mode === m ? ' active' : ''}`}
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
              >
                {m === 'all' ? 'All' : m === 'online' ? 'Online' : 'Offline'}
              </button>
            ))}
          </div>
        </div>

        <div className="evaluation-log-body">
          {list.loading ? (
            <div className="center-state">
              <Spinner />
            </div>
          ) : list.error ? (
            <div className="evaluation-pad">
              <Alert tone="error" title="Could not load history">
                {list.error}
              </Alert>
            </div>
          ) : (list.data?.items?.length ?? 0) === 0 ? (
            <div className="empty-state empty-state-compact">
              <p className="empty-title">No evaluations yet</p>
              <p className="empty-hint">Evaluated queries will appear here as the pipeline records them.</p>
            </div>
          ) : (
            <div className="table-scroll">
              <table className="data-table eval-table">
                <thead>
                  <tr>
                    <th>Question</th>
                    <th className="num">Faith.</th>
                    <th className="num">Relev.</th>
                    <th>Quality</th>
                    <th>Mode</th>
                    <th>Date</th>
                    <th aria-label="Open" />
                  </tr>
                </thead>
                <tbody>
                  {list.data!.items.map((e) => (
                    <tr key={e.id}>
                      <td className="cell-question">
                        <Link to={`/admin/evaluations/${e.id}`}>{e.question}</Link>
                      </td>
                      <td className="num mono">
                        {e.faithfulnessScore !== null ? (e.faithfulnessScore * 100).toFixed(0) + '%' : '—'}
                      </td>
                      <td className="num mono">
                        {e.answerRelevancyScore !== null ? (e.answerRelevancyScore * 100).toFixed(0) + '%' : '—'}
                      </td>
                      <td>
                        <span className="badge">{e.retrievalQuality ?? '—'}</span>
                      </td>
                      <td>
                        <span className={`badge mode-${e.mode}`}>{e.mode}</span>
                      </td>
                      <td className="mono small nowrap">{formatDateTime(e.createdAt)}</td>
                      <td className="cell-go">
                        <Link to={`/admin/evaluations/${e.id}`} aria-label={`Open evaluation of ${e.question}`}>
                          <ArrowRightIcon />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
