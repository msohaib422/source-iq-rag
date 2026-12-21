import { SourceGlyph } from './icons';

/**
 * The SourceIQ identity block.
 *
 * `compact` drops the descriptor line for tight spots (mobile headers, auth
 * screens); the mark and the two-tone wordmark always stay together.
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
        {compact ? null : <span className="brand-sub">Document intelligence desk</span>}
      </span>
    </span>
  );
}
