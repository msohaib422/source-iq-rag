import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { Brand } from './Brand';

export interface NavItem {
  to: string;
  label: string;
  end: boolean;
  Icon: () => ReactNode;
  /** Two-digit index shown before the label, like a printed table of contents. */
  index: string;
}

/**
 * The shell masthead shared by the public and administrative layouts.
 *
 * It is deliberately a masthead rather than a toolbar: brand on the left, a
 * numbered index for navigation, and only the session controls on the right.
 * The nav is a plain horizontal strip of links (`.app-nav`) - no container
 * pills - so each link owns its active state. On narrow screens it becomes a
 * swipeable row under the identity line instead of collapsing behind a menu,
 * keeping every destination reachable at every breakpoint.
 */
export function Masthead({ nav, actions }: { nav?: NavItem[]; actions?: ReactNode }) {
  const brandTarget = nav ? '/admin' : '/';

  return (
    <header className="app-header">
      <div className="masthead-inner">
        <NavLink to={brandTarget} className="brand-link" aria-label="SourceIQ home">
          <Brand />
        </NavLink>

        {nav ? (
          <nav className="app-nav" aria-label="Primary">
            {nav.map(({ to, label, end, Icon, index }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              >
                <span className="nav-index" aria-hidden="true">
                  {index}
                </span>
                <span className="nav-ico" aria-hidden="true">
                  <Icon />
                </span>
                <span className="nav-label">{label}</span>
              </NavLink>
            ))}
          </nav>
        ) : null}

        <div className="masthead-actions">{actions}</div>
      </div>
    </header>
  );
}
