import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Alert } from '../components/Alert';
import { PageHeader } from '../components/PageHeader';
import { ArrowRightIcon, ChatIcon, DocumentIcon, EvalIcon, InboxIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { StatusBadge } from '../components/StatusBadge';
import { useAsync } from '../hooks';
import { useAuth } from '../context/AuthContext';
import { formatDate, plural } from '../lib/format';

/** One figure in the workspace ledger - a measured cell, not a card. */
function LedgerCell({
  value,
  label,
  hint,
  code,
  tone,
}: {
  value: string | number;
  label: string;
  hint?: string;
  code: string;
  tone: string;
}) {
  return (
    <div className={`stat-card ${tone}`}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        <span className="stat-code" aria-hidden="true">
          {code}
        </span>
      </div>
      <span className="stat-value">{value}</span>
      <span className="stat-hint">{hint ?? ''}</span>
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const stats = useAsync(() => api.stats(), []);
  const docs = useAsync(() => api.listDocuments(), []);
  const health = useAsync(() => api.health(), []);

  const recent = (docs.data?.documents ?? []).slice(0, 5);
  const embedding = health.data?.embedding;
  const llm = health.data?.llm;
  const store = health.data?.store;
  const firstName = user?.name?.split(' ')[0];

  return (
    <div className="page page-dashboard">
      <PageHeader
        region="01"
        label="Workspace / Overview"
        title={
          <>
            Welcome back{firstName ? (
              <>
                , <em className="title-accent">{firstName}</em>
              </>
            ) : null}
          </>
        }
        lede="The knowledge base, its index and the questions still waiting for review."
        actions={
          <>
            <Link to="/chat" className="btn">
              Open chat
            </Link>
            {user ? (
              <Link to="/admin/documents" className="btn btn-primary">
                Manage documents
              </Link>
            ) : null}
          </>
        }
      />

      {health.error ? (
        <Alert tone="error" title="API unreachable">
          {health.error}
        </Alert>
      ) : null}

      {stats.loading ? (
        <div className="center-state ledger-loading">
          <Spinner size="lg" label="Reading the workspace ledger…" />
        </div>
      ) : stats.error ? (
        <Alert tone="error" title="Could not load workspace statistics">
          {stats.error}
        </Alert>
      ) : (
        <section className="ledger" aria-label="Workspace ledger">
          <LedgerCell
            value={stats.data?.documents ?? 0}
            label="Documents"
            hint={`${stats.data?.ready ?? 0} indexed · ${stats.data?.failed ?? 0} failed`}
            code="M·01"
            tone="tone-green"
          />
          <LedgerCell
            value={stats.data?.chunks ?? 0}
            label="Indexed chunks"
            hint="384-dim vectors"
            code="M·02"
            tone="tone-blue"
          />
          <LedgerCell
            value={stats.data?.pages ?? 0}
            label="Pages"
            hint="Extracted text"
            code="M·03"
            tone="tone-amber"
          />
          <Link to="/admin/queries" className="stat-card stat-link tone-rose">
            <div className="stat-top">
              <span className="stat-label">Queries</span>
              <span className="stat-code" aria-hidden="true">
                M·04
              </span>
            </div>
            <span className="stat-value">{stats.data?.queries ?? 0}</span>
            <span className="stat-hint">Unanswered, pending review</span>
            <span className="stat-go" aria-hidden="true">
              <ArrowRightIcon />
            </span>
          </Link>
        </section>
      )}

      <div className="dash-field">
        <section className="recent" aria-label="Recent acquisitions">
          <div className="block-head">
            <div>
              <span className="coord tone-green">Source material</span>
              <h2 className="block-title">Recent acquisitions</h2>
            </div>
            <Link to="/admin/documents" className="text-link">
              View all <ArrowRightIcon />
            </Link>
          </div>

          <div className="recent-body">
            {docs.loading ? (
              <div className="center-state">
                <Spinner />
              </div>
            ) : recent.length === 0 ? (
              <div className="empty-state">
                <div className="empty-ico" aria-hidden="true">
                  <DocumentIcon />
                </div>
                <p className="empty-title">No documents yet</p>
                <p className="empty-hint">The library is where PDFs and crawled sites become searchable.</p>
                {user ? (
                  <Link to="/admin/documents" className="btn btn-primary">
                    Upload your first PDF
                  </Link>
                ) : null}
              </div>
            ) : (
              <div className="doc-list">
                {recent.map((doc, index) => (
                  <Link key={doc.id} to={`/admin/documents/${doc.id}`} className="doc-line">
                    <span className="doc-ordinal" aria-hidden="true">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className={`doc-type ${doc.sourceType === 'website' ? 'doc-type-web' : 'doc-type-pdf'}`}>
                      {doc.sourceType === 'website' ? 'WEB' : 'PDF'}
                    </span>
                    <span className="doc-info">
                      <span className="doc-title">{doc.title}</span>
                      <span className="doc-meta">
                        <span>{plural(doc.chunkCount, 'chunk')}</span>
                        <span>{plural(doc.pageCount, 'page')}</span>
                        <span>{formatDate(doc.createdAt)}</span>
                      </span>
                    </span>
                    <StatusBadge status={doc.status} />
                    <span className="doc-go" aria-hidden="true">
                      <ArrowRightIcon />
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>

        <aside className="dash-aside">
          <nav className="field-index" aria-label="Field index">
            <span className="coord">Field index</span>
            <Link to="/chat" className="field-link tone-orange">
              <span className="field-no" aria-hidden="true">
                06
              </span>
              <span className="field-text">
                <span className="field-title">Chat</span>
                <span className="field-sub">Ask the knowledge base</span>
              </span>
              <ChatIcon />
            </Link>
            <Link to="/admin/queries" className="field-link tone-rose">
              <span className="field-no" aria-hidden="true">
                03
              </span>
              <span className="field-text">
                <span className="field-title">Queries</span>
                <span className="field-sub">{stats.data?.queries ?? 0} awaiting review</span>
              </span>
              <InboxIcon />
            </Link>
            <Link to="/admin/evaluations" className="field-link tone-blue">
              <span className="field-no" aria-hidden="true">
                04
              </span>
              <span className="field-text">
                <span className="field-title">Evaluation</span>
                <span className="field-sub">Retrieval quality & faithfulness</span>
              </span>
              <EvalIcon />
            </Link>
          </nav>

          <section className="signature" aria-label="Instrument signature">
            <div className="signature-head">
              <span className="signature-title">Embedding desk</span>
              <span className="signature-code">ONNX / LOCAL</span>
            </div>
            <p className="signature-model">{embedding?.expectedModel ?? 'BAAI/bge-small-en-v1.5'}</p>
            <dl className="signature-facts">
              <div>
                <dt>Dimensions</dt>
                <dd>384 dims</dd>
              </div>
              <div>
                <dt>Pooling</dt>
                <dd>{embedding ? `${embedding.pooling} · L2` : 'CLS · L2'}</dd>
              </div>
              <div>
                <dt>Generation</dt>
                <dd>{llm ? `${llm.provider} / ${llm.model}` : '—'}</dd>
              </div>
              <div>
                <dt>Datastore</dt>
                <dd>{store ? `${store.driver === 'atlas' ? 'Atlas' : 'In-memory'} · ${store.dbName}` : '—'}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
