import type { ReactNode } from 'react';
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Brand } from './Brand';
import {
  ChatIcon,
  DashboardIcon,
  DocumentIcon,
  EvalIcon,
  InboxIcon,
  LogoutIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
} from './icons';

interface NavItem {
  to: string;
  label: string;
  end: boolean;
  Icon: () => ReactNode;
  index: string;
  tone: string;
}

/**
 * The six regions of the field. Order is a map, not a menu: the dock at the
 * bottom of the screen keeps every region one step away, and each region owns
 * a signal colour that follows it through the interface.
 */
const NAV: NavItem[] = [
  { to: '/admin', label: 'Dashboard', end: true, Icon: DashboardIcon, index: '01', tone: 'tone-acid' },
  { to: '/admin/documents', label: 'Documents', end: false, Icon: DocumentIcon, index: '02', tone: 'tone-green' },
  { to: '/admin/queries', label: 'Queries', end: false, Icon: InboxIcon, index: '03', tone: 'tone-rose' },
  { to: '/admin/evaluations', label: 'Evaluation', end: false, Icon: EvalIcon, index: '04', tone: 'tone-blue' },
  { to: '/admin/settings', label: 'Settings', end: false, Icon: SettingsIcon, index: '05', tone: 'tone-amber' },
  { to: '/chat', label: 'Chat', end: false, Icon: ChatIcon, index: '06', tone: 'tone-orange' },
];

/**
 * Administrative shell: the field.
 *
 * A thin coordinate strip carries identity and session controls; the working
 * field fills everything between it and the signal dock. There is no sidebar
 * and no page-level top header - navigation is a single horizontal instrument
 * at the bottom of the screen, colour-coded by region.
 */
export function AdminLayout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const current =
    NAV.find((item) => (item.end ? location.pathname === item.to : location.pathname.startsWith(item.to))) ??
    NAV[0]!;

  return (
    <div className="deck">
      <header className="deck-bar">
        <NavLink to="/admin" className="brand-link" aria-label="SourceIQ home">
          <Brand />
        </NavLink>
        <span className="deck-coord" aria-hidden="true">
          <b>{current.index}</b> / {current.label}
        </span>
        <span className="deck-status">
          <span className="pulse" aria-hidden="true" />
          Field live
        </span>
        <div className="deck-utils">
          <button
            type="button"
            className="util-btn"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
            <span className="util-label">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          {user ? (
            <button
              type="button"
              className="util-btn"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => {
                logout();
                navigate('/', { replace: true });
              }}
            >
              <LogoutIcon />
              <span className="util-label">Sign out</span>
            </button>
          ) : null}
        </div>
      </header>

      <div className="deck-stage">
        <main className="deck-main" key={location.pathname}>
          <Outlet />
        </main>
      </div>

      <nav className="app-nav deck-dock" aria-label="Primary">
        {NAV.map(({ to, label, end, Icon, index, tone }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => `nav-link ${tone}${isActive ? ' active' : ''}`}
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
    </div>
  );
}
