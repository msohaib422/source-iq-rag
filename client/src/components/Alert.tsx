import type { ReactNode } from 'react';
import { CloseIcon } from './icons';

type Tone = 'error' | 'success' | 'info' | 'warning';

const ICONS: Record<Tone, string> = { error: '!', success: '✓', info: 'i', warning: '!' };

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
      <span className="alert-marker" aria-hidden="true">
        {ICONS[tone]}
      </span>
      <div className="alert-body">
        {title ? <div className="alert-title">{title}</div> : null}
        {children}
      </div>
      {onDismiss ? (
        <button type="button" className="alert-close" onClick={onDismiss} aria-label="Dismiss">
          <CloseIcon />
        </button>
      ) : null}
    </div>
  );
}
