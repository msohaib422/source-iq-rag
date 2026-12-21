import type { DocumentStatus } from '../api/types';

const LABELS: Record<DocumentStatus, string> = {
  pending: 'Pending',
  processing: 'Indexing',
  ready: 'Indexed',
  failed: 'Failed',
};

export function StatusBadge({ status }: { status: DocumentStatus }) {
  return (
    <span className={`badge badge-${status}`}>
      {status === 'processing' ? (
        <span className="spinner badge-spinner" aria-hidden="true" />
      ) : (
        <span className="badge-dot" aria-hidden="true" />
      )}
      {LABELS[status]}
    </span>
  );
}
