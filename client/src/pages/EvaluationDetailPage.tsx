import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { Alert } from '../components/Alert';
import { Spinner } from '../components/Spinner';
import { useAsync } from '../hooks';

export function EvaluationDetailPage() {
  const { id } = useParams();
  const detail = useAsync(() => api.getEvaluation(id!), [id]);

  if (detail.loading) return <div className="center-state"><Spinner size="lg" /></div>;
  if (detail.error) return <Alert tone="error" title="Could not load evaluation">{detail.error}</Alert>;
  const e = detail.data?.evaluation;
  if (!e) return <Alert tone="error" title="Not found">Evaluation not found.</Alert>;

  return (
    <div className="page page-evaluation-detail">
      <div className="card page-hero page-head">
        <div>
          <h1>Evaluation detail</h1>
          <p className="subtitle">{e.question}</p>
        </div>
        <Link to="/admin/evaluations" className="btn btn-sm">Back</Link>
      </div>

      <div className="eval-report">
        <div className="card eval-card eval-card-qa">
          <h2>Question</h2>
          <p>{e.question}</p>
          <h2>Answer</h2>
          <p style={{ whiteSpace: 'pre-wrap' }}>{e.answer}</p>
        </div>

        <div className="card eval-card eval-card-metrics">
          <h2>Metrics</h2>
          <ul className="eval-metrics">
            <li><span>Faithfulness:</span> <span className="eval-metric-value">{e.faithfulnessScore !== null ? (e.faithfulnessScore * 100).toFixed(1) + '%' : '—'}</span></li>
            <li><span>Answer relevancy:</span> <span className="eval-metric-value">{e.answerRelevancyScore !== null ? (e.answerRelevancyScore * 100).toFixed(1) + '%' : '—'}</span></li>
            <li><span>Context precision:</span> <span className="eval-metric-value">{e.contextPrecision !== null ? (e.contextPrecision * 100).toFixed(1) + '%' : '—'}</span></li>
            <li><span>Context recall:</span> <span className="eval-metric-value">{e.contextRecall !== null ? (e.contextRecall * 100).toFixed(1) + '%' : '—'}</span></li>
            <li><span>Answer correctness:</span> <span className="eval-metric-value">{e.answerCorrectness !== null ? (e.answerCorrectness * 100).toFixed(1) + '%' : '—'}</span></li>
            <li><span>Retrieval quality:</span> <span className="eval-metric-value">{e.retrievalQuality ?? '—'}</span></li>
            <li><span>Retry count:</span> <span className="eval-metric-value">{e.retryCount}</span></li>
            <li><span>Latency:</span> <span className="eval-metric-value">{e.processingTimeMs !== null ? e.processingTimeMs + ' ms' : '—'}</span></li>
            <li><span>Token usage:</span> <span className="eval-metric-value">{e.tokenUsage ?? '—'}</span></li>
          </ul>
        </div>

        <div className="card eval-card eval-card-chunks">
          <h2>Retrieved chunks</h2>
          <div className="chunk-data">
            <p>Scores: {e.retrievalScores.map((s) => s.toFixed(3)).join(', ') || '—'}</p>
            <p>Chunk IDs: {e.retrievedChunkIds.join(', ') || '—'}</p>
          </div>
        </div>

        <div className="card eval-card eval-card-findings">
          <h2>Hallucination findings</h2>
          {e.hallucinationFindings.length ? (
            <ul>{e.hallucinationFindings.map((c, i) => <li key={i}>{c}</li>)}</ul>
          ) : <p>None.</p>}
        </div>

        <div className="card eval-card eval-card-selfrag">
          <h2>Self-RAG decisions</h2>
          <ul>{e.selfRagDecisions.map((d, i) => <li key={i}>{d}</li>)}</ul>
        </div>

        <div className="card eval-card eval-card-crag">
          <h2>CRAG actions</h2>
          <ul>{e.cragActions.map((d, i) => <li key={i}>{d}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}