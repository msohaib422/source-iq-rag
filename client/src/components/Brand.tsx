import { SourceGlyph } from './icons';

/**
 * The SourceIQ identity block.
 *
 * An acid aperture mark, a tight grotesque wordmark and - where there is room
 * - the product descriptor set in mono. `compact` drops the descriptor.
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
        {compact ? null : <span className="brand-sub">Information field</span>}
      </span>
    </span>
  );
}
