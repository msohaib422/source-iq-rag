import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type { DocumentStatus } from '../api/types';
import { Alert } from '../components/Alert';
import { ConfirmDialog } from '../components/Modal';
import { PageHeader } from '../components/PageHeader';
import { DocumentIcon, GlobeIcon, SearchIcon, UploadIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { StatusBadge } from '../components/StatusBadge';
import { UploadZone } from '../components/UploadZone';
import { WebsiteIngest } from '../components/WebsiteIngest';
import { useAuth } from '../context/AuthContext';
import { useAsync, useDebounced } from '../hooks';
import { formatBytes, formatDate, plural } from '../lib/format';

const FILTERS: Array<{ label: string; value: DocumentStatus | 'all' }> = [
  { label: 'All', value: 'all' },
  { label: 'Indexed', value: 'ready' },
  { label: 'Indexing', value: 'processing' },
  { label: 'Failed', value: 'failed' },
];

export function DocumentsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  // Only the admin manages the knowledge base; visitors get a read-only view.
  const isAdmin = Boolean(user);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<DocumentStatus | 'all'>('all');
  const debouncedSearch = useDebounced(search, 300);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Bulk selection: document ids picked with the row checkboxes. There is no
  // bulk endpoint - deletion reuses the existing per-document DELETE route, so
  // the server's own authorisation and cleanup (chunks, vectors, upload file)
  // apply to every record.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDelete, setBulkDelete] = useState<null | { mode: 'selected' | 'all' }>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const documents = useAsync(
    () =>
      api.listDocuments({
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(status !== 'all' ? { status } : {}),
      }),
    [debouncedSearch, status],
  );

  const onUploaded = useCallback(
    (result: { documentId: string; title: string; ok: boolean; error?: string }) => {
      if (result.ok) {
        setNotice({ tone: 'success', text: `“${result.title}” is indexed and ready to search.` });
        void documents.refetch(true);
      } else {
        setNotice({ tone: 'error', text: result.error ?? 'Indexing failed.' });
      }
    },
    [documents],
  );

  const onCrawlSettled = useCallback(
    (result: { documentId: string; title: string; ok: boolean; error?: string }) => {
      if (result.ok) {
        setNotice({ tone: 'success', text: `“${result.title}” crawled and indexed — ready to search.` });
      } else {
        setNotice({ tone: 'error', text: result.error ?? 'The crawl failed.' });
      }
      void documents.refetch(true);
    },
    [documents],
  );

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api.deleteDocument(pendingDelete);
      setNotice({ tone: 'success', text: 'Document deleted.' });
      setPendingDelete(null);
      await documents.refetch(true);
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof ApiError ? err.message : 'Delete failed.' });
    } finally {
      setDeleting(false);
    }
  }

  /** Toggle one document's checkbox. */
  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Select (or clear) every document currently displayed in the list. */
  function toggleSelectAll() {
    setSelected((prev) => {
      if (list.length > 0 && list.every((d) => prev.has(d.id))) return new Set<string>();
      return new Set(list.map((d) => d.id));
    });
  }

  /**
   * Bulk delete either the selected documents or every document currently
   * listed. Each record goes through the existing DELETE route so the server
   * keeps enforcing authorisation and cleans up chunks, vectors and the stored
   * file. Failures are counted instead of aborting the remaining deletions.
   */
  async function confirmBulkDelete() {
    if (!bulkDelete || bulkDeleting) return;
    const ids =
      bulkDelete.mode === 'all'
        ? list.map((d) => d.id)
        : [...selected].filter((id) => list.some((d) => d.id === id));
    if (ids.length === 0) {
      setBulkDelete(null);
      return;
    }
    setBulkDeleting(true);
    let deleted = 0;
    let failed = 0;
    for (const id of ids) {
      try {
        await api.deleteDocument(id);
        deleted += 1;
      } catch {
        failed += 1;
      }
    }
    setBulkDeleting(false);
    setBulkDelete(null);
    if (failed === 0) {
      setSelected(new Set());
      setNotice({
        tone: 'success',
        text: `${deleted} document${deleted === 1 ? '' : 's'} deleted.`,
      });
    } else if (deleted === 0) {
      setNotice({ tone: 'error', text: `Could not delete the selected documents.` });
    } else {
      // Successfully removed ids drop out of the refreshed list and out of the
      // selection; the failed ones stay listed and selected.
      setNotice({
        tone: 'error',
        text: `Deleted ${deleted} of ${ids.length} documents — ${failed} could not be deleted.`,
      });
    }
    await documents.refetch(true);
  }

  const list = documents.data?.documents ?? [];
  const totalChunks = list.reduce((sum, d) => sum + d.chunkCount, 0);

  // Keep the selection in step with what is displayed: ids no longer present
  // (refiltered, deleted elsewhere, gone from a quiet refetch) are pruned,
  // so "Delete selected" never targets an invisible record.
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      const visible = new Set(list.map((d) => d.id));
      for (const id of prev) if (visible.has(id)) next.add(id);
      return next.size === prev.size ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documents.data]);

  const selectedCount = selected.size;
  const allSelected = list.length > 0 && list.every((d) => selected.has(d.id));

  return (
    <div className="page page-library">
      <PageHeader
        region="02"
        label="Library / Source material"
        title="Documents"
        lede={
          documents.loading
            ? 'Loading the library…'
            : `${plural(list.length, 'document')} · ${plural(totalChunks, 'indexed chunk')}`
        }
      />

      {notice ? (
        <div className="page-notice">
          <Alert tone={notice.tone} onDismiss={() => setNotice(null)}>
            {notice.text}
          </Alert>
        </div>
      ) : null}

      {isAdmin ? (
        <section className="intake" aria-label="Add source material">
          <div className="intake-head">
            <span className="coord tone-green">Intake</span>
            <span className="intake-note">PDF · 25 MB max / Web · Firecrawl</span>
          </div>
          <div className="intake-grid">
            <div className="intake-slot intake-slot-pdf">
              <div className="intake-slot-head">
                <span className="intake-index" aria-hidden="true">
                  01
                </span>
                <h2 className="intake-slot-title">
                  <UploadIcon /> Document
                </h2>
                <span className="intake-kind">PDF</span>
              </div>
              <UploadZone onUploaded={onUploaded} />
            </div>

            <div className="intake-slot intake-slot-web">
              <div className="intake-slot-head">
                <span className="intake-index" aria-hidden="true">
                  02
                </span>
                <h2 className="intake-slot-title">
                  <GlobeIcon /> Website
                </h2>
                <span className="intake-kind">CRAWL</span>
              </div>
              <WebsiteIngest
                onSettled={onCrawlSettled}
                onStarted={() => void documents.refetch(true)}
                resumeFrom={list.find(
                  (d) => d.sourceType === 'website' && (d.status === 'processing' || d.status === 'pending'),
                )}
              />
            </div>
          </div>
        </section>
      ) : null}

      <section className="register" aria-label="Library index">
        <div className="register-head">
          <div className="register-title">
            <span className="coord tone-green">Library index</span>
            <h2>All sources</h2>
          </div>
          <div className="register-tools">
            <div className="segmented" role="group" aria-label="Filter documents by status">
              {FILTERS.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  className={`seg-btn${status === filter.value ? ' active' : ''}`}
                  aria-pressed={status === filter.value}
                  onClick={() => setStatus(filter.value)}
                >
                  {filter.label}
                </button>
              ))}
            </div>
            <div className="search-field">
              <SearchIcon />
              <input
                className="input"
                type="search"
                placeholder="Search titles…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search documents"
              />
            </div>
          </div>
        </div>

        {isAdmin && list.length > 0 ? (
          <div className="selection-bar">
            <label className="check-label">
              <input
                type="checkbox"
                className="row-check"
                ref={(el) => {
                  // Indeterminate while only part of the list is selected.
                  if (el) el.indeterminate = selectedCount > 0 && selectedCount < list.length;
                }}
                checked={allSelected}
                onChange={toggleSelectAll}
                aria-label="Select all documents"
                data-testid="document-select-all"
              />
              Select all
            </label>
            {selectedCount > 0 ? <span className="selection-count">{selectedCount} selected</span> : null}
            <span className="spacer" />
            <button
              type="button"
              className="btn btn-sm btn-danger"
              disabled={selectedCount === 0}
              onClick={() => setBulkDelete({ mode: 'selected' })}
              data-testid="document-delete-selected"
            >
              Delete selected
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => setBulkDelete({ mode: 'all' })}
              data-testid="document-delete-all"
            >
              Delete all
            </button>
          </div>
        ) : null}

        <div className="register-body">
          {documents.loading ? (
            <div className="center-state">
              <Spinner size="lg" />
            </div>
          ) : documents.error ? (
            <div className="register-pad">
              <Alert tone="error" title="Could not load documents">
                {documents.error}
              </Alert>
            </div>
          ) : list.length === 0 ? (
            <div className="empty-state">
              <div className="empty-ico" aria-hidden="true">
                <DocumentIcon />
              </div>
              <p className="empty-title">
                {search || status !== 'all' ? 'Nothing matches this filter' : 'The library is empty'}
              </p>
              <p className="empty-hint">
                {search || status !== 'all'
                  ? 'No documents match this filter. Try a broader term or clear the status.'
                  : isAdmin
                    ? 'Upload a PDF or crawl a site to get started.'
                    : 'Sign in as the admin to add documents.'}
              </p>
            </div>
          ) : (
            <>
              {isAdmin ? (
                <div className="register-cols" aria-hidden="true">
                  <span />
                  <span>Type</span>
                  <span>Document</span>
                  <span>State</span>
                  <span>Actions</span>
                </div>
              ) : null}
              <div className="doc-list register-list" data-testid="document-list">
                {list.map((doc) => (
                  <div className={`doc-row${isAdmin ? ' register-row' : ''}`} key={doc.id} data-testid="document-row">
                    {isAdmin ? (
                      <input
                        type="checkbox"
                        className="row-check"
                        checked={selected.has(doc.id)}
                        onChange={() => toggleSelect(doc.id)}
                        aria-label={`Select ${doc.title}`}
                        data-testid="document-select"
                      />
                    ) : null}
                    <span className={`doc-type ${doc.sourceType === 'website' ? 'doc-type-web' : 'doc-type-pdf'}`}>
                      {doc.sourceType === 'website' ? 'WEB' : 'PDF'}
                    </span>
                    <span className="doc-info">
                      <Link to={`/admin/documents/${doc.id}`} className="doc-title">
                        {doc.title}
                      </Link>
                      <span className="doc-meta">
                        <span title={new Date(doc.createdAt).toLocaleString()}>{formatDate(doc.createdAt)}</span>
                        <span>{plural(doc.pageCount, 'page')}</span>
                        <span>{plural(doc.chunkCount, 'chunk')}</span>
                        <span>{formatBytes(doc.sizeBytes)}</span>
                      </span>
                      {doc.status === 'failed' && doc.error ? <span className="doc-error">{doc.error}</span> : null}
                    </span>
                    <StatusBadge status={doc.status} />
                    <span className="doc-actions">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => navigate(`/admin/documents/${doc.id}`)}
                      >
                        Open
                      </button>
                      {isAdmin ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => setPendingDelete(doc.id)}
                          aria-label={`Delete ${doc.title}`}
                          data-testid="document-delete"
                        >
                          Delete
                        </button>
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this document?"
        message="This permanently removes the document, all of its chunks and their vectors from the index. It cannot be undone."
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={bulkDelete !== null}
        title={bulkDelete?.mode === 'all' ? 'Delete all documents?' : 'Delete selected documents?'}
        message={
          bulkDelete === null
            ? null
            : bulkDelete.mode === 'all'
              ? `This permanently removes all ${list.length} document${list.length === 1 ? '' : 's'} currently listed, together with all of their chunks and vectors from the index. It cannot be undone.`
              : `This permanently removes the selected ${selectedCount} document${selectedCount === 1 ? '' : 's'}, together with all of their chunks and vectors from the index. It cannot be undone.`
        }
        busy={bulkDeleting}
        onConfirm={() => void confirmBulkDelete()}
        onCancel={() => setBulkDelete(null)}
      />
    </div>
  );
}
