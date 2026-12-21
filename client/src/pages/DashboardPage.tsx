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
import { plural } from '../lib/format';

/**
 * One metric in the overview ledger. The ledger is a single connected surface
 * (hairline-separated cells) rather than four floating cards; the numbers are
 * informational and the detail lives on their own pages.
 */
function Stat({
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
  // Counts of five digits or more shrink so they stay comfortable in the cell.
  const tight = String(value).length >= 5;
  return (
    <div className="card stat-card">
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
  // The health call is connectivity feedback (and the quiet desk footer);
  // the embedding/LLM metrics panel is not part of this dashboard.
  const health = useAsync(() => api.health(), []);

  const recent = (docs.data?.documents ?? []).slice(0, 5);
  const embedding = health.data?.embedding;

  return (
    <div className="page">
      <PageHeader
        index="01"
        kicker="Workspace · Overview"
        title={<>Welcome back{user?.name ? `, ${user.name.split(' ')[0]}` : ''}</>}
        subtitle="Your knowledge base, indexing activity and query insights in one place."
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
        <div className="stat-grid mb">
          <Stat
            value={stats.data?.documents ?? 0}
            label="Documents"
            hint={`${stats.data?.ready ?? 0} indexed · ${stats.data?.failed ?? 0} failed`}
            icon={<DocumentIcon />}
            code="M·01"
          />
          <Stat
            value={stats.data?.chunks ?? 0}
            label="Indexed chunks"
            hint="384-dim vectors"
            icon={<LayersIcon />}
            code="M·02"
          />
          <Stat value={stats.data?.pages ?? 0} label="Pages" hint="Extracted text" icon={<BookIcon />} code="M·03" />
          <Stat
            value={stats.data?.queries ?? 0}
            label="Queries"
            hint="Unanswered, pending review"
            icon={<InboxIcon />}
            code="M·04"
          />
        </div>
      )}

      <div className="dash-grid">
        <section className="card panel dash-recent">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">Source material</div>
              <h2 className="panel-title">Recent documents</h2>
              <p className="section-sub">The latest files added to your knowledge base.</p>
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
                  // The detail route lives under /admin - a bare /documents/:id
                  // hits the catch-all and bounces to the public chat.
                  <Link key={doc.id} to={`/admin/documents/${doc.id}`} className="doc-row">
                    <span className="doc-ordinal" aria-hidden="true">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="doc-icon">{doc.sourceType === 'website' ? 'WEB' : 'PDF'}</span>
                    <span className="doc-info">
                      <span className="doc-title">{doc.title}</span>
                      <span className="doc-meta">
                        <span>{plural(doc.chunkCount, 'chunk')}</span>
                        <span>{plural(doc.pageCount, 'page')}</span>
                        <span>{(doc.sizeBytes / 1024).toFixed(0)} KB</span>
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

        <aside className="card panel desk-index">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">Desk index</div>
              <h2 className="panel-title">Jump back in</h2>
            </div>
          </div>
          <div className="panel-body desk-links">
            <Link to="/chat" className="desk-link">
              <span className="desk-link-ico" aria-hidden="true">
                <ChatIcon />
              </span>
              <span className="desk-link-text">
                <span className="desk-link-title">Chat</span>
                <span className="desk-link-sub">Ask the knowledge base</span>
              </span>
              <ArrowRightIcon />
            </Link>
            <Link to="/admin/queries" className="desk-link">
              <span className="desk-link-ico" aria-hidden="true">
                <InboxIcon />
              </span>
              <span className="desk-link-text">
                <span className="desk-link-title">Queries</span>
                <span className="desk-link-sub">
                  {stats.data?.queries ?? 0} awaiting review
                </span>
              </span>
              <ArrowRightIcon />
            </Link>
            <Link to="/admin/evaluations" className="desk-link">
              <span className="desk-link-ico" aria-hidden="true">
                <EvalIcon />
              </span>
              <span className="desk-link-text">
                <span className="desk-link-title">Evaluation</span>
                <span className="desk-link-sub">Retrieval quality and faithfulness</span>
              </span>
              <ArrowRightIcon />
            </Link>
          </div>
          <div className="desk-foot">
            <span className={`status-dot${embedding?.loaded ? ' live' : ''}`} aria-hidden="true" />
            <span className="mono small faint truncate">
              {embedding
                ? `${embedding.expectedModel} · ${embedding.dimensions} dims`
                : health.loading
                  ? 'Reading embedding desk…'
                  : 'Embedding desk offline'}
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
