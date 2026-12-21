import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CloseIcon } from './icons';

/**
 * Dialog primitive.
 *
 * Labelled dialog semantics, Escape to close, focus moved in on open and
 * restored on close, and a scroll lock while it is up.
 */
export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  // Keep the latest close handler without re-running the open/close effect on
  // every parent render (which would steal focus mid-dialog).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Focus the dialog itself: Tab then reaches its controls in order.
    ref.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      restoreRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={ref} className="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <span className="modal-tick modal-tick-tl" aria-hidden="true" />
        <span className="modal-tick modal-tick-br" aria-hidden="true" />
        <div className="modal-head">
          <span className="modal-kicker" aria-hidden="true">
            Field note / confirm
          </span>
          <h2 className="modal-title">{title}</h2>
          <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Close dialog">
            <CloseIcon />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Delete',
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [armed, setArmed] = useState(false);

  // A closed dialog must reopen unarmed: the first click always just arms it.
  useEffect(() => {
    if (!open) setArmed(false);
  }, [open]);

  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn btn-danger${armed ? ' armed' : ''}`}
            onClick={() => {
              if (!armed) {
                setArmed(true);
                return;
              }
              onConfirm();
            }}
            disabled={busy}
          >
            {busy ? <span className="spinner" /> : null}
            {armed ? `Click again to ${confirmLabel.toLowerCase()}` : confirmLabel}
          </button>
        </>
      }
    >
      <div className="modal-message">{message}</div>
    </Modal>
  );
}
