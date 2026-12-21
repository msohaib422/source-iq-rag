import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { Alert } from '../components/Alert';
import { Brand } from '../components/Brand';
import { ArrowRightIcon, MoonIcon, SunIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export function LoginPage() {
  const { user, login, error, clearError } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  if (user) return <Navigate to="/admin" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFieldErrors({});
    try {
      await login(email, password);
      // Signing in means "show me the dashboard": default there, or back to the
      // admin page the visitor was originally sent away from.
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== '/login' ? from : '/admin', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <section className="auth-plate" aria-label="SourceIQ">
        <div className="auth-plate-top">
          <Brand />
          <span className="auth-plate-code">Access / 00</span>
        </div>

        <div className="auth-statement">
          <p className="auth-overline">
            <span className="kicker-tick" aria-hidden="true" />
            Source intelligence
          </p>
          <p className="auth-line">
            Every answer
            <br />
            traces back
            <br />
            to <em>a source.</em>
          </p>
          <p className="auth-lede">
            SourceIQ turns a document library into an answerable knowledge base: local embeddings, cited
            retrieval and a desk built for inspection.
          </p>
        </div>

        <div className="auth-plate-foot">
          <span>bge-small-en-v1.5</span>
          <span aria-hidden="true">/</span>
          <span>384 dims</span>
          <span aria-hidden="true">/</span>
          <span>Cited retrieval</span>
          <span className="auth-plate-year">MMXXVI</span>
        </div>
      </section>

      <section className="auth-access">
        <div className="auth-access-top">
          <span className="auth-mobile-brand">
            <Brand />
          </span>
          <span className="auth-access-note">Restricted · single administrator</span>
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

        <div className="auth-card">
          <div className="auth-head">
            <div className="page-kicker">
              <span className="kicker-tick" aria-hidden="true" />
              Sign in
            </div>
            <h1 className="auth-title">Admin access</h1>
            <p className="auth-sub">Manage the library, inspect chunks and read the system diagnostics.</p>
          </div>

          {error ? (
            <Alert tone="error" onDismiss={clearError}>
              {error}
            </Alert>
          ) : null}

          <form onSubmit={onSubmit} noValidate className="form">
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                className="input"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
              {fieldErrors.email ? <span className="field-error">{fieldErrors.email}</span> : null}
            </div>

            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                className="input"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
              {fieldErrors.password ? <span className="field-error">{fieldErrors.password}</span> : null}
            </div>

            <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={busy}>
              {busy ? <Spinner /> : null} Sign in
              {busy ? null : <ArrowRightIcon />}
            </button>
          </form>

          <p className="auth-foot">
            Public chat is open. Administrative routes are guarded server-side.
          </p>
        </div>

        <div className="auth-access-foot">
          <span>SourceIQ / Field station</span>
          <span>Local embeddings · Atlas vector search</span>
        </div>
      </section>
    </div>
  );
}
