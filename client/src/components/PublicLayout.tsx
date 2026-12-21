import { Outlet, NavLink } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';
import { Brand } from './Brand';
import { MoonIcon, SunIcon } from './icons';

/**
 * Public shell: the reading room.
 *
 * No administrative chrome at all - identity, a quiet descriptor and the
 * theme control. The chat itself owns the rest of the screen.
 */
export function PublicLayout() {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="reading-shell">
      <header className="reading-top">
        <NavLink to="/" className="brand-link" aria-label="SourceIQ home">
          <Brand compact />
        </NavLink>
        <span className="reading-top-label" aria-hidden="true">
          Public reading room
        </span>
        <div className="reading-top-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
        </div>
      </header>

      <main className="reading-main">
        <Outlet />
      </main>
    </div>
  );
}
