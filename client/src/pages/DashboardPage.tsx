import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { api } from '../api/client';
import { Alert } from '../components/Alert';
import { PageHeader } from '../components/PageHeader';
import { ArrowRightIcon, BookIcon, ChatIcon, DocumentIcon, EvalIcon, InboxIcon, LayersIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { StatusBadge } from '../components/StatusBadge';
import { useAsync } from '../hooks';
import { useAuth } from '../context/AuthContext';
import { formatDate, plural } from '../lib/format';

/** One figure in the workspace ledger. */
function LedgerCell({
  value,
  label,
  hint,
  icon,
  code,
}: {
  value: string | number;
  label: string;
  hint?: string;
  icon: ReactNode;
  code: string;
}) {
  const tight = String(value).length >= 5;
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span className="stat-label">
          <span className="stat-ico" aria-hidden="true">
            {icon}
          </span>
          {label}
        </span>
        <span className="stat-code" aria-hidden="true">
          {code}
        </span>
      </div>
      <span className={`stat-value${tight ? ' stat-value-tight' : ''}`}>{value}</span>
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
    <div className="page dashboard-page">
      <PageHeader
        folio="01"
        kicker="Workspace / Overview"
        title={<>Welcome back{firstName ? `, ${firstName}` : ''}</>}
        subtitle="The knowledge base, its index and the questions still waiting for review."
        actions={
          <>
            <Link to="/chat" className="btn btn-ghost">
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
        <section className="stat-grid dashboard-ledger" aria-label="Workspace ledger">
          <LedgerCell
            value={stats.data?.documents ?? 0}
            label="Documents"
            hint={`${stats.data?.ready ?? 0} indexed · ${stats.data?.failed ?? 0} failed`}
            icon={<DocumentIcon />}
            code="M·01"
          />
          <LedgerCell
            value={stats.data?.chunks ?? 0}
            label="Indexed chunks"
            hint="384-dim vectors"
            icon={<LayersIcon />}
            code="M·02"
          />
          <LedgerCell
            value={stats.data?.pages ?? 0}
            label="Pages"
            hint="Extracted text"
            icon={<BookIcon />}
            code="M·03"
          />
          <Link to="/admin/queries" className="stat-card">
            <div className="stat-top">
              <span className="stat-label">
                <span className="stat-ico" aria-hidden="true">
                  <InboxIcon />
                </span>
                Queries
              </span>
              <span className="stat-code" aria-hidden="true">
                M·04
              </span>
            </div>
            <span className="stat-value">{stats.data?.queries ?? 0}</span>
            <span className="stat-hint">Unanswered, pending review</span>
          </Link>
        </section>
      )}

      <div className="dash-grid">
        <section className="panel dash-recent">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">Source material</div>
              <h2 className="panel-title">Recent acquisitions</h2>
              <p className="section-sub">The latest files and crawls added to the library.</p>
            </div>
            <Link to="/admin/documents" className="text-link">
              View all <ArrowRightIcon />
            </Link>
          </div>

          <div className="panel-body panel-body-flush">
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
                  <Link key={doc.id} to={`/admin/documents/${doc.id}`} className="doc-row">
                    <span className="doc-ordinal" aria-hidden="true">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className={`doc-icon doc-icon-${doc.sourceType === 'website' ? 'web' : 'pdf'}`}>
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
                    <span className="doc-row-go" aria-hidden="true">
                      <ArrowRightIcon />
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>

        <aside className="dash-aside">
          <nav className="desk-index" aria-label="Desk index">
            <h2 className="aside-title">Desk index</h2>
            <Link to="/chat" className="desk-link">
              <span className="desk-link-index" aria-hidden="true">
                01
              </span>
              <span className="desk-link-text">
                <span className="desk-link-title">Chat</span>
                <span className="desk-link-sub">Ask the knowledge base</span>
              </span>
              <ChatIcon />
            </Link>
            <Link to="/admin/queries" className="desk-link">
              <span className="desk-link-index" aria-hidden="true">
                02
              </span>
              <span className="desk-link-text">
                <span className="desk-link-title">Queries</span>
                <span className="desk-link-sub">{stats.data?.queries ?? 0} awaiting review</span>
              </span>
              <InboxIcon />
            </Link>
            <Link to="/admin/evaluations" className="desk-link">
              <span className="desk-link-index" aria-hidden="true">
                03
              </span>
              <span className="desk-link-text">
                <span className="desk-link-title">Evaluation</span>
                <span className="desk-link-sub">Retrieval quality and faithfulness</span>
              </span>
              <EvalIcon />
            </Link>
          </nav>

          <section className="signature" aria-label="Instrument signature">
            <div className="signature-head">
              <span className="signal-line">
                <span className={`signal-dot${embedding?.loaded ? ' live' : ''}`} aria-hidden="true" />
                <span className="signal-title">Embedding desk</span>
              </span>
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
