import { Outlet } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';
import { Brand } from './Brand';
import { MoonIcon, SunIcon } from './icons';

/**
 * Public shell: the open field.
 *
 * No administrative chrome at all - identity, one quiet descriptor and the
 * theme control. The chat owns the rest of the screen.
 */
export function PublicLayout() {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="public-shell">
      <header className="public-bar">
        <span className="brand-link">
          <Brand compact />
        </span>
        <span className="public-note">Open reading · no account needed</span>
        <button
          type="button"
          className="icon-btn"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
        >
          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>
      </header>

      <main className="public-main">
        <Outlet />
      </main>
    </div>
  );
}
