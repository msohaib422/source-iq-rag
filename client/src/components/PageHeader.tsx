import type { ReactNode } from 'react';

/**
 * The editorial page header shared by the administrative screens.
 *
 * A margin folio, a kicker line, the display title, one supporting paragraph
 * and the page actions - closed by a heavy rule. It is a heading, not a card:
 * no container, no shadow, no rounded surface.
 */
export function PageHeader({
  folio,
  kicker,
  title,
  subtitle,
  actions,
  back,
  afterTitle,
}: {
  /** Two-digit section number, e.g. "02". */
  folio: string;
  kicker: string;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
  /** An inline editor or note that belongs under the title, outside the h1. */
  afterTitle?: ReactNode;
}) {
  return (
    <header className="page-head">
      <span className="page-folio" aria-hidden="true">
        {folio}
      </span>
      <div className="page-head-main">
        {back ? <div className="page-back">{back}</div> : null}
        <div className="page-kicker">
          <span className="kicker-tick" aria-hidden="true" />
          <span>{kicker}</span>
        </div>
        <h1 className="page-title">{title}</h1>
        {afterTitle}
        {subtitle ? <p className="page-lede">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-head-actions">{actions}</div> : null}
    </header>
  );
}
