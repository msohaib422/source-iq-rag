import type { ReactNode } from 'react';
import { CloseIcon } from './icons';

type Tone = 'error' | 'success' | 'info' | 'warning';

const CODES: Record<Tone, string> = { error: 'ERR', success: 'OK', info: 'INFO', warning: 'WARN' };

export function Alert({
  tone = 'info',
  title,
  children,
  onDismiss,
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  onDismiss?: () => void;
}) {
  return (
    <div className={`alert alert-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span className="alert-code" aria-hidden="true">
        {CODES[tone]}
      </span>
      <div className="alert-body">
        {title ? <div className="alert-title">{title}</div> : null}
        <div className="alert-text">{children}</div>
      </div>
      {onDismiss ? (
        <button type="button" className="alert-close" onClick={onDismiss} aria-label="Dismiss">
          <CloseIcon />
        </button>
      ) : null}
    </div>
  );
}
