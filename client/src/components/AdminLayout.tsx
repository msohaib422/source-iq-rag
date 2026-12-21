import type { ReactNode } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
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
import { initials } from '../lib/format';

interface NavItem {
  to: string;
  label: string;
  end: boolean;
  Icon: () => ReactNode;
  index: string;
}

const NAV: NavItem[] = [
  { to: '/admin', label: 'Dashboard', end: true, Icon: DashboardIcon, index: '01' },
  { to: '/admin/documents', label: 'Documents', end: false, Icon: DocumentIcon, index: '02' },
  { to: '/admin/queries', label: 'Queries', end: false, Icon: InboxIcon, index: '03' },
  { to: '/admin/evaluations', label: 'Evaluation', end: false, Icon: EvalIcon, index: '04' },
  { to: '/admin/settings', label: 'Settings', end: false, Icon: SettingsIcon, index: '05' },
  { to: '/chat', label: 'Chat', end: false, Icon: ChatIcon, index: '06' },
];

/**
 * Administrative shell: the instrument spine.
 *
 * A single dark rail carries the identity, the numbered primary index, the
 * embedding signature and the session controls; the stage to its right is the
 * working paper. There is no separate top header competing with the pages.
 * The rail folds to icons on medium screens and to a top deck on narrow ones,
 * where the same `.app-nav` becomes a horizontally scrollable index.
 */
export function AdminLayout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  return (
    <div className="desk">
      <aside className="spine" aria-label="Workspace">
        <div className="spine-top">
          <NavLink to="/admin" className="brand-link" aria-label="SourceIQ home">
            <Brand />
          </NavLink>
          <span className="spine-edition" aria-hidden="true">
            Field station / 01
          </span>
        </div>

        <nav className="app-nav" aria-label="Primary">
          {NAV.map(({ to, label, end, Icon, index }) => (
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

        <div className="spine-foot">
          <div className="spine-signal" aria-label="Embedding signature">
            <span className="signal-line">
              <span className="signal-dot" aria-hidden="true" />
              <span className="signal-title">Embedding desk</span>
            </span>
            <span className="signal-model">bge-small-en-v1.5</span>
            <span className="signal-meta">384 dims · CLS · L2</span>
          </div>

          {user ? (
            <div className="spine-session">
              <span className="spine-monogram" aria-hidden="true">
                {initials(user.name, user.email)}
              </span>
              <span className="spine-identity">
                <span className="spine-name">{user.name}</span>
                <span className="spine-role">Administrator</span>
              </span>
              <span className="spine-controls">
                <button
                  type="button"
                  className="icon-btn spine-icon"
                  onClick={toggleTheme}
                  aria-label="Toggle theme"
                  title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
                >
                  {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
                </button>
                <button
                  type="button"
                  className="icon-btn spine-icon"
                  aria-label="Sign out"
                  title="Sign out"
                  onClick={() => {
                    logout();
                    navigate('/', { replace: true });
                  }}
                >
                  <LogoutIcon />
                </button>
              </span>
            </div>
          ) : null}
        </div>
      </aside>

      <div className="stage">
        <main className="stage-main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
