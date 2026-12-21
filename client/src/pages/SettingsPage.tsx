import { useState } from 'react';
import { Alert } from '../components/Alert';
import { PageHeader } from '../components/PageHeader';
import { EyeIcon, EyeOffIcon, KeyIcon, LockIcon, MoonIcon, PaletteIcon, SunIcon, UserIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

/** A password field with its own reveal control, kept accessible by label. */
function PasswordField({
  id,
  label,
  placeholder,
  value,
  onChange,
  disabled,
  visible,
  onToggle,
  autoComplete,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  visible: boolean;
  onToggle: () => void;
  autoComplete: string;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-group">
        <input
          id={id}
          className="input"
          type={visible ? 'text' : 'password'}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          autoComplete={autoComplete}
        />
        <button
          type="button"
          className="icon-btn input-affix"
          onClick={onToggle}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const { user, updateProfile, changePassword } = useAuth();
  const { theme, setTheme } = useTheme();

  // Profile state
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  async function handleProfileSubmit(e: React.FormEvent) {
    e.preventDefault();
    setProfileNotice(null);
    if (!name.trim()) {
      setProfileNotice({ tone: 'error', text: 'Name is required.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setProfileNotice({ tone: 'error', text: 'Enter a valid email address.' });
      return;
    }
    setProfileBusy(true);
    try {
      await updateProfile({ name: name.trim(), email: email.trim() });
      setProfileNotice({ tone: 'success', text: 'Profile updated.' });
    } catch (err) {
      setProfileNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setProfileBusy(false);
    }
  }

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPasswordNotice(null);
    if (!currentPassword) {
      setPasswordNotice({ tone: 'error', text: 'Current password is required.' });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordNotice({ tone: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordNotice({ tone: 'error', text: 'New passwords do not match.' });
      return;
    }
    setPasswordBusy(true);
    try {
      await changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordNotice({ tone: 'success', text: 'Password changed successfully.' });
    } catch (err) {
      setPasswordNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Password change failed.' });
    } finally {
      setPasswordBusy(false);
    }
  }

  const monogram = user
    ? user.name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0])
        .join('')
        .toUpperCase() || user.email.slice(0, 2).toUpperCase()
    : 'SQ';

  return (
    <div className="page">
      <PageHeader
        index="05"
        kicker="Preferences · Account"
        title="Settings"
        subtitle="Manage your profile, password and the appearance of the desk."
      />

      <div className="settings-grid">
        <div className="settings-main">
          <section className="card panel">
            <div className="panel-head">
              <div>
                <div className="panel-kicker">
                  <PaletteIcon /> 01 · Appearance
                </div>
                <h2 className="panel-title">Theme</h2>
              </div>
            </div>
            <div className="panel-body">
              <div className="theme-options" role="group" aria-label="Interface theme">
                <button
                  type="button"
                  className={`theme-option${theme === 'light' ? ' active' : ''}`}
                  onClick={() => setTheme('light')}
                  aria-pressed={theme === 'light'}
                >
                  <span className="theme-preview theme-preview-light" aria-hidden="true">
                    <span />
                    <span />
                  </span>
                  <span className="theme-option-text">
                    <span className="theme-option-title">
                      <SunIcon /> Light
                    </span>
                    <span className="theme-option-sub">Warm paper, ink type</span>
                  </span>
                </button>
                <button
                  type="button"
                  className={`theme-option${theme === 'dark' ? ' active' : ''}`}
                  onClick={() => setTheme('dark')}
                  aria-pressed={theme === 'dark'}
                >
                  <span className="theme-preview theme-preview-dark" aria-hidden="true">
                    <span />
                    <span />
                  </span>
                  <span className="theme-option-text">
                    <span className="theme-option-title">
                      <MoonIcon /> Dark
                    </span>
                    <span className="theme-option-sub">Deep ink, signal accents</span>
                  </span>
                </button>
              </div>
            </div>
          </section>

          <section className="card panel">
            <div className="panel-head">
              <div>
                <div className="panel-kicker">
                  <UserIcon /> 02 · Profile
                </div>
                <h2 className="panel-title">Admin profile</h2>
              </div>
            </div>
            <div className="panel-body">
              {profileNotice ? (
                <Alert tone={profileNotice.tone} onDismiss={() => setProfileNotice(null)}>
                  {profileNotice.text}
                </Alert>
              ) : null}
              <form onSubmit={handleProfileSubmit} className="form">
                <div className="form-row">
                  <div className="field">
                    <label htmlFor="settings-name">Name</label>
                    <input
                      id="settings-name"
                      className="input"
                      type="text"
                      placeholder="Enter admin name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      disabled={profileBusy}
                      autoComplete="name"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="settings-email">Email address</label>
                    <input
                      id="settings-email"
                      className="input"
                      type="email"
                      placeholder="Enter email address"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={profileBusy}
                      autoComplete="email"
                    />
                  </div>
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn btn-primary" disabled={profileBusy}>
                    {profileBusy ? <Spinner /> : null} Save profile
                  </button>
                </div>
              </form>
            </div>
          </section>

          <section className="card panel">
            <div className="panel-head">
              <div>
                <div className="panel-kicker">
                  <KeyIcon /> 03 · Security
                </div>
                <h2 className="panel-title">Change password</h2>
              </div>
            </div>
            <div className="panel-body">
              {passwordNotice ? (
                <Alert tone={passwordNotice.tone} onDismiss={() => setPasswordNotice(null)}>
                  {passwordNotice.text}
                </Alert>
              ) : null}
              <form onSubmit={handlePasswordSubmit} className="form">
                <PasswordField
                  id="settings-current"
                  label="Current password"
                  placeholder="Enter current password"
                  value={currentPassword}
                  onChange={setCurrentPassword}
                  disabled={passwordBusy}
                  visible={showCurrent}
                  onToggle={() => setShowCurrent((v) => !v)}
                  autoComplete="current-password"
                />
                <div className="form-row">
                  <PasswordField
                    id="settings-new"
                    label="New password"
                    placeholder="At least 8 characters"
                    value={newPassword}
                    onChange={setNewPassword}
                    disabled={passwordBusy}
                    visible={showNew}
                    onToggle={() => setShowNew((v) => !v)}
                    autoComplete="new-password"
                  />
                  <PasswordField
                    id="settings-confirm"
                    label="Confirm new password"
                    placeholder="Repeat new password"
                    value={confirmPassword}
                    onChange={setConfirmPassword}
                    disabled={passwordBusy}
                    visible={showConfirm}
                    onToggle={() => setShowConfirm((v) => !v)}
                    autoComplete="new-password"
                  />
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn btn-primary" disabled={passwordBusy}>
                    {passwordBusy ? <Spinner /> : null} Change password
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>

        <aside className="card panel settings-aside">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">Identity</div>
              <h2 className="panel-title">Session</h2>
            </div>
          </div>
          <div className="panel-body account-card">
            <span className="account-monogram" aria-hidden="true">
              {monogram}
            </span>
            <div className="account-name">{user?.name ?? 'Administrator'}</div>
            <div className="account-email mono">{user?.email ?? '—'}</div>
            <span className="badge badge-indexed">{user?.role === 'admin' ? 'Administrator' : 'Member'}</span>
            <dl className="fact-list fact-list-tight account-facts">
              <div className="fact">
                <dt>Member since</dt>
                <dd className="mono">
                  {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}
                </dd>
              </div>
              <div className="fact">
                <dt>Session</dt>
                <dd>
                  <span className="badge badge-ready">
                    <span className="badge-dot" aria-hidden="true" /> Active
                  </span>
                </dd>
              </div>
            </dl>
            <div className="account-note">
              <LockIcon />
              <span>Admin access is server-enforced. There is no public registration.</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
