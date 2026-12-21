import type { ReactNode } from 'react';

/**
 * The region mast shared by the administrative screens.
 *
 * A survey coordinate in the margin, a small region label, the display title
 * and one supporting line - closed by a heavy rule. It is a heading, not a
 * container: no card, no shadow, no rounded surface.
 */
export function PageHeader({
  region,
  label,
  title,
  lede,
  actions,
  back,
  afterTitle,
}: {
  /** Coordinate of the region, e.g. "02". */
  region: string;
  /** Region name, e.g. "Library / Source material". */
  label: string;
  title: ReactNode;
  lede?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
  /** An inline editor or note that belongs under the title, outside the h1. */
  afterTitle?: ReactNode;
}) {
  return (
    <header className="mast">
      <div className="mast-side">
        <span className="mast-region" aria-hidden="true">
          {region}
        </span>
        <span className="mast-label">{label}</span>
        {back ? <span className="mast-back">{back}</span> : null}
      </div>
      <div className="mast-main">
        <h1 className="mast-title">{title}</h1>
        {afterTitle}
        {lede ? <p className="mast-lede">{lede}</p> : null}
      </div>
      {actions ? <div className="mast-actions">{actions}</div> : null}
    </header>
  );
}
