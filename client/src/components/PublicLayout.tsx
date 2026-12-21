import { Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Masthead } from './Masthead';
import { MoonIcon, SunIcon } from './icons';

/**
 * Public shell.
 *
 * Anonymous visitors never see administrative chrome: no navigation, no
 * statistics, no management. The masthead carries branding and the theme
 * control only. The /login route and the server-side authentication it guards
 * are untouched.
 */
export function PublicLayout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  return (
    <div className="app-shell">
      <Masthead
        actions={
          <>
            {user ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  logout();
                  navigate('/', { replace: true });
                }}
              >
                Sign out
              </button>
            ) : null}
            <button
              type="button"
              className="icon-btn"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
            </button>
          </>
        }
      />

      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
