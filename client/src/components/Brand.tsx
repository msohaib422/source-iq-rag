import { SourceGlyph } from './icons';

/**
 * The SourceIQ identity block.
 *
 * The mark and the wordmark always travel together: a square instrument mark,
 * a serif "Source" and a boxed mono "IQ". `compact` drops the descriptor line
 * for tight spots (mobile headers, the collapsed spine).
 */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="brand">
      <span className="brand-mark" aria-hidden="true">
        <SourceGlyph />
      </span>
      <span className="brand-text">
        <span className="brand-name">
          Source<span className="brand-iq">IQ</span>
        </span>
        {compact ? null : <span className="brand-sub">Source intelligence</span>}
      </span>
    </span>
  );
}
