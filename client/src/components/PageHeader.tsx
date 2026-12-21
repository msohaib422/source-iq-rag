import type { ReactNode } from 'react';

/**
 * The page intro shared by every administrative screen: a section index, a
 * short kicker, the display title, one supporting line and the page actions.
 *
 * It is an editorial header, not another card: a single hairline closes it off
 * and an accent segment marks the start of the section.
 */
export function PageHeader({
  index,
  kicker,
  title,
  subtitle,
  actions,
  back,
  afterTitle,
}: {
  /** Two-digit section number, e.g. "02". */
  index: string;
  kicker: string;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
  /** An inline editor or note that belongs under the title, outside the h1. */
  afterTitle?: ReactNode;
}) {
  return (
    <header className="page-intro">
      <div className="page-intro-main">
        {back ? <div className="page-back">{back}</div> : null}
        <div className="eyebrow">
          <span className="eyebrow-index">{index}</span>
          <span className="eyebrow-mark" aria-hidden="true" />
          <span>{kicker}</span>
        </div>
        <h1 className="page-title">{title}</h1>
        {afterTitle}
        {subtitle ? <p className="page-sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-intro-actions">{actions}</div> : null}
    </header>
  );
}
