import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../api/client';
import { Alert } from '../components/Alert';
import { PageHeader } from '../components/PageHeader';
import { ArrowRightIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { useAsync } from '../hooks';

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

export function EvaluationPage() {
  const [mode, setMode] = useState<'all' | 'online' | 'offline'>('all');
  const stats = useAsync(() => api.evaluationStats(), []);
  const list = useAsync(
    () => api.listEvaluations({ limit: 50, mode: mode === 'all' ? undefined : mode }),
    [mode],
  );

  const s = stats.data?.stats;

  return (
    <div className="page">
      <PageHeader
        index="04"
        kicker="Quality · RAG evaluation"
        title="Evaluation"
        subtitle="Retrieval quality, faithfulness and Self-RAG / CRAG activity across evaluated queries."
        actions={
          <Link to="/admin" className="btn btn-sm">
            Back to dashboard
          </Link>
        }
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
        <section className="card panel mb">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">Quality matrix</div>
              <h2 className="panel-title">Averages across the desk</h2>
            </div>
            <span className="panel-stamp">Live from the RAG pipeline</span>
          </div>
          <div className="panel-body">
            <div className="stat-grid matrix">
              <div className="card stat-card">
                <span className="stat-label">Evaluated queries</span>
                <span className="stat-value">{s.total}</span>
                <span className="stat-hint">Total recorded</span>
              </div>
              <div className="card stat-card">
                <span className="stat-label">Avg faithfulness</span>
                <span className="stat-value">{num(s.avgFaithfulness)}</span>
                {meter(s.avgFaithfulness)}
                <span className="stat-hint">Answer support</span>
              </div>
              <div className="card stat-card">
                <span className="stat-label">Avg answer relevancy</span>
                <span className="stat-value">{num(s.avgAnswerRelevancy)}</span>
                {meter(s.avgAnswerRelevancy)}
                <span className="stat-hint">Question coverage</span>
              </div>
              <div className="card stat-card">
                <span className="stat-label">Avg context precision</span>
                <span className="stat-value">{num(s.avgContextPrecision)}</span>
                {meter(s.avgContextPrecision)}
                <span className="stat-hint">Retrieved relevance</span>
              </div>
              <div className="card stat-card">
                <span className="stat-label">Retrieval success</span>
                <span className="stat-value">{num(s.retrievalSuccessRate)}</span>
                {meter(s.retrievalSuccessRate, 'success')}
                <span className="stat-hint">CORRECT rate</span>
              </div>
              <div className="card stat-card">
                <span className="stat-label">Hallucination rate</span>
                <span className="stat-value">{num(s.hallucinationRate)}</span>
                {meter(s.hallucinationRate, 'danger')}
                <span className="stat-hint">Unsupported claims</span>
              </div>
              <div className="card stat-card">
                <span className="stat-label">Avg latency</span>
                <span className="stat-value stat-value-tight">
                  {s.avgLatencyMs ? Math.round(s.avgLatencyMs) + ' ms' : '—'}
                </span>
                <span className="stat-hint">Processing time</span>
              </div>
              <div className="card stat-card">
                <span className="stat-label">Avg retries</span>
                <span className="stat-value stat-value-tight">
                  {s.avgRetryCount !== null ? s.avgRetryCount.toFixed(2) : '—'}
                </span>
                <span className="stat-hint">Self-RAG retries</span>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <section className="card panel">
        <div className="panel-head">
          <div>
            <div className="panel-kicker">Evaluation log</div>
            <h2 className="panel-title">History</h2>
            <p className="section-sub">Recent evaluated queries, newest first.</p>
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

        <div className="panel-body panel-body-flush">
          {list.loading ? (
            <div className="center-state">
              <Spinner />
            </div>
          ) : list.error ? (
            <div className="panel-pad">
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
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Question</th>
                    <th className="num">Faithfulness</th>
                    <th className="num">Relevancy</th>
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
                      <td className="mono small nowrap">{new Date(e.createdAt).toLocaleString()}</td>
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
