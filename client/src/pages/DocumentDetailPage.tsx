import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type { Chunk } from '../api/types';
import { Alert } from '../components/Alert';
import { ChunkEditor } from '../components/ChunkEditor';
import { PageHeader } from '../components/PageHeader';
import { ArrowLeftIcon, ArrowRightIcon, ExternalLinkIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useAsync } from '../hooks';
import { formatBytes, formatDate, plural } from '../lib/format';

const PAGE_SIZE = 25;

export function DocumentDetailPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  // Rename/re-embed/chunk edits mutate the knowledge base: admin only.
  const isAdmin = Boolean(user);
  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = useState(0);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState('');
  const [reindexing, setReindexing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Deep link target: /documents/:id?chunk=<chunkId> highlights a cited chunk.
  const highlightChunkId = searchParams.get('chunk');

  const doc = useAsync(() => api.getDocument(id), [id]);
  const paged = useAsync(() => api.listChunks(id, { limit: PAGE_SIZE, skip: page * PAGE_SIZE }), [id, page]);

  // Scroll the highlighted chunk into view once its page has loaded.
  useEffect(() => {
    if (!highlightChunkId || paged.loading || !paged.data) return;
    const node = document.querySelector(`[data-chunk-id="${CSS.escape(highlightChunkId)}"]`);
    node?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlightChunkId, paged.loading, paged.data]);

  if (doc.loading) {
    return (
      <div className="center-state" style={{ minHeight: '50vh' }}>
        <Spinner size="lg" />
      </div>
    );
  }

  if (doc.error || !doc.data) {
    return (
      <div className="page">
        <Alert tone="error" title="Could not open document">
          {doc.error ?? 'Document not found.'}
        </Alert>
        <Link to="/admin/documents" className="btn">
          <ArrowLeftIcon /> Back to documents
        </Link>
      </div>
    );
  }

  const document_ = doc.data.document;
  const chunks = paged.data?.chunks ?? [];
  const total = document_.chunkCount;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function applyChunk(updated: Chunk) {
    if (!paged.data) return;
    paged.setData({
      ...paged.data,
      chunks: paged.data.chunks.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
    });
    setNotice('Chunk saved and re-embedded.');
  }

  function removeChunk(chunkId: string) {
    if (!paged.data) return;
    paged.setData({ ...paged.data, chunks: paged.data.chunks.filter((c) => c.id !== chunkId) });
    setNotice('Chunk deleted and removed from the vector index.');
  }

  async function saveTitle() {
    setError(null);
    try {
      await api.renameDocument(id, title.trim());
      setRenaming(false);
      await doc.refetch(true);
      setNotice('Title updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not rename.');
    }
  }

  async function reindex() {
    setReindexing(true);
    setError(null);
    try {
      const result = await api.reindexDocument(id);
      setNotice(`Re-embedded ${result.updated} chunks with BAAI/bge-small-en-v1.5.`);
      await Promise.all([doc.refetch(true), paged.refetch(true)]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Re-index failed.');
    } finally {
      setReindexing(false);
    }
  }

  return (
    <div className="page page-dossier">
      <PageHeader
        region="02"
        label="Library / Document dossier"
        back={
          <Link to="/admin/documents" className="back-link">
            <ArrowLeftIcon /> Documents
          </Link>
        }
        title={<span data-testid="document-title">{document_.title}</span>}
        afterTitle={
          renaming ? (
            <div className="rename-row">
              <input
                className="input"
                value={title}
                autoFocus
                onChange={(e) => setTitle(e.target.value)}
                aria-label="Document title"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void saveTitle();
                  if (e.key === 'Escape') setRenaming(false);
                }}
              />
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveTitle()}>
                Save
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setRenaming(false)}>
                Cancel
              </button>
            </div>
          ) : null
        }
        lede={
          <>
            {document_.websiteUrl ? (
              <a href={document_.websiteUrl} target="_blank" rel="noopener noreferrer" className="inline-link mono">
                {document_.websiteUrl} <ExternalLinkIcon />
              </a>
            ) : (
              <span className="mono">{document_.originalName}</span>
            )}{' '}
            · {plural(document_.pageCount, 'page')} · {plural(total, 'chunk')} · {formatBytes(document_.sizeBytes)}
          </>
        }
        actions={
          <>
            <StatusBadge status={document_.status} />
            {isAdmin ? (
              <>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setTitle(document_.title);
                    setRenaming(true);
                  }}
                >
                  Rename
                </button>
                <button type="button" className="btn btn-sm" onClick={() => void reindex()} disabled={reindexing}>
                  {reindexing ? <Spinner /> : null} Re-embed all
                </button>
              </>
            ) : null}
            <Link to={`/chat?documents=${document_.id}`} className="btn btn-primary btn-sm">
              Ask about this
            </Link>
          </>
        }
      />

      {highlightChunkId ? (
        <div className="page-notice">
          <Alert tone="info" title="Cited passage">
            Highlighting the chunk that backed an answer.{' '}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                const next = new URLSearchParams(searchParams);
                next.delete('chunk');
                setSearchParams(next, { replace: true });
              }}
            >
              Clear
            </button>
          </Alert>
        </div>
      ) : null}

      {error ? (
        <div className="page-notice">
          <Alert tone="error" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        </div>
      ) : null}
      {notice ? (
        <div className="page-notice">
          <Alert tone="success" onDismiss={() => setNotice(null)}>
            {notice}
          </Alert>
        </div>
      ) : null}
      {document_.status === 'failed' ? (
        <div className="page-notice">
          <Alert tone="error" title="This document failed to index">
            {document_.error ?? 'Unknown error.'}{' '}
            {document_.sourceType === 'website'
              ? 'Delete it and crawl the website again.'
              : 'Delete it and re-upload a text-based PDF.'}
          </Alert>
        </div>
      ) : null}
      {document_.status === 'ready' && document_.crawl?.failedDetail ? (
        <div className="page-notice">
          <Alert tone="warning" title="Some pages were skipped">
            {document_.crawl.failedDetail}
          </Alert>
        </div>
      ) : null}

      <div className="dossier">
        <aside className="dossier-record">
          <div className="record-head">
            <span className="coord tone-green">Record</span>
            <span className="record-code">DOC / 02</span>
          </div>
          <dl className="fact-list">
            <div className="fact">
              <dt>State</dt>
              <dd>
                <StatusBadge status={document_.status} />
              </dd>
            </div>
            <div className="fact">
              <dt>Source</dt>
              <dd>{document_.sourceType === 'website' ? 'Website crawl' : 'PDF upload'}</dd>
            </div>
            <div className="fact">
              <dt>Pages</dt>
              <dd className="mono">{document_.pageCount}</dd>
            </div>
            <div className="fact">
              <dt>Chunks</dt>
              <dd className="mono">{total}</dd>
            </div>
            <div className="fact">
              <dt>Size</dt>
              <dd className="mono">{formatBytes(document_.sizeBytes)}</dd>
            </div>
            <div className="fact">
              <dt>Characters</dt>
              <dd className="mono">
                {typeof document_.charCount === 'number' ? document_.charCount.toLocaleString() : '—'}
              </dd>
            </div>
            <div className="fact">
              <dt>Added</dt>
              <dd className="mono">{formatDate(document_.createdAt)}</dd>
            </div>
            <div className="fact">
              <dt>Updated</dt>
              <dd className="mono">{formatDate(document_.updatedAt)}</dd>
            </div>
          </dl>
          <div className="record-note">
            <span className="signal-square" aria-hidden="true" />
            <span>Embedding desk · bge-small-en-v1.5 · 384 dims</span>
          </div>
        </aside>

        <section className="dossier-chunks" aria-label="Document chunks">
          <div className="dossier-bar">
            <div className="dossier-bar-title">
              <span className="coord tone-green">Vector register</span>
              <h2>Chunks</h2>
            </div>
            {totalPages > 1 ? (
              <div className="pager">
                <button
                  type="button"
                  className="btn btn-sm pager-btn"
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  disabled={page === 0}
                  aria-label="Previous chunk page"
                >
                  <ArrowLeftIcon />
                </button>
                <span className="pager-label">
                  {String(page + 1).padStart(2, '0')} / {String(totalPages).padStart(2, '0')}
                </span>
                <button
                  type="button"
                  className="btn btn-sm pager-btn"
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  disabled={page >= totalPages - 1}
                  aria-label="Next chunk page"
                >
                  <ArrowRightIcon />
                </button>
              </div>
            ) : null}
          </div>

          <p className="note-line">
            Each chunk is embedded independently into a 384-dimensional vector by{' '}
            <code>BAAI/bge-small-en-v1.5</code> using CLS pooling and L2 normalisation. Editing a chunk re-embeds
            it immediately.
          </p>

          {paged.loading ? (
            <div className="center-state">
              <Spinner />
            </div>
          ) : chunks.length === 0 ? (
            <div className="empty-state">
              <p className="empty-title">No chunks</p>
              <p className="empty-hint">This document has no indexed passages yet.</p>
            </div>
          ) : (
            <div className="chunk-list">
              {chunks.map((chunk) => (
                <div key={chunk.id} className={highlightChunkId === chunk.id ? 'chunk-highlight' : undefined}>
                  <ChunkEditor chunk={chunk} onChanged={applyChunk} onDeleted={removeChunk} readOnly={!isAdmin} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
