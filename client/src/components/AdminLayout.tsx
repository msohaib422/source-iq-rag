import { Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Masthead, type NavItem } from './Masthead';
import { ChatIcon, DashboardIcon, DocumentIcon, EvalIcon, InboxIcon, LogoutIcon, MoonIcon, SettingsIcon, SunIcon } from './icons';

const NAV: NavItem[] = [
  { to: '/admin', label: 'Dashboard', end: true, Icon: DashboardIcon, index: '01' },
  { to: '/admin/documents', label: 'Documents', end: false, Icon: DocumentIcon, index: '02' },
  { to: '/admin/queries', label: 'Queries', end: false, Icon: InboxIcon, index: '03' },
  { to: '/admin/evaluations', label: 'Evaluation', end: false, Icon: EvalIcon, index: '04' },
  { to: '/admin/settings', label: 'Settings', end: false, Icon: SettingsIcon, index: '05' },
  { to: '/chat', label: 'Chat', end: false, Icon: ChatIcon, index: '06' },
];

/** First letters of the admin's name, for the masthead monogram. */
function initials(name: string, email: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return email.slice(0, 2).toUpperCase();
}

/**
 * Administrative shell.
 *
 * Rendered only behind the admin route guard, so it is never mounted for an
 * anonymous visitor. It carries the numbered primary index, the signed-in
 * admin and the session controls. The chat route stays reachable from here,
 * which is how the admin tests the RAG system without losing access.
 */
export function AdminLayout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  return (
    <div className="app-shell">
      <Masthead
        nav={NAV}
        actions={
          user ? (
            <>
              <span className="user-chip" title={user.email}>
                <span className="user-chip-avatar" aria-hidden="true">
                  {initials(user.name, user.email)}
                </span>
                <span className="user-chip-text">
                  <span className="user-chip-name nowrap">{user.name}</span>
                  <span className="user-chip-role">Admin</span>
                </span>
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={toggleTheme}
                aria-label="Toggle theme"
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              >
                {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
              </button>
              <button
                type="button"
                className="btn btn-sm signout-btn"
                aria-label="Sign out"
                onClick={() => {
                  logout();
                  navigate('/', { replace: true });
                }}
              >
                <span className="action-label">Sign out</span>
                <LogoutIcon />
              </button>
            </>
          ) : null
        }
      />

      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
