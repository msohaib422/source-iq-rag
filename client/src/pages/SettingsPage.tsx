import { useState } from 'react';
import { Alert } from '../components/Alert';
import { PageHeader } from '../components/PageHeader';
import { EyeIcon, EyeOffIcon, KeyIcon, LockIcon, MoonIcon, PaletteIcon, SunIcon, UserIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { formatDate, initials } from '../lib/format';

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

  const monogram = initials(user?.name, user?.email);

  return (
    <div className="page settings-page">
      <PageHeader
        folio="05"
        kicker="Preferences / Account"
        title="Settings"
        subtitle="Manage your profile, password and the appearance of the desk."
      />

      <div className="control-grid">
        <div className="control-main">
          <section className="control-section" aria-label="Appearance">
            <div className="control-head">
              <span className="control-index" aria-hidden="true">
                01
              </span>
              <div>
                <div className="panel-kicker">
                  <PaletteIcon /> Appearance
                </div>
                <h2 className="control-title">Theme</h2>
              </div>
            </div>
            <div className="control-body">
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
                    <span />
                  </span>
                  <span className="theme-option-text">
                    <span className="theme-option-title">
                      <SunIcon /> Light
                    </span>
                    <span className="theme-option-sub">Warm paper, ink type</span>
                  </span>
                  <span className="theme-option-state" aria-hidden="true">
                    {theme === 'light' ? '●' : '○'}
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
                    <span />
                  </span>
                  <span className="theme-option-text">
                    <span className="theme-option-title">
                      <MoonIcon /> Dark
                    </span>
                    <span className="theme-option-sub">Night reading room</span>
                  </span>
                  <span className="theme-option-state" aria-hidden="true">
                    {theme === 'dark' ? '●' : '○'}
                  </span>
                </button>
              </div>
            </div>
          </section>

          <section className="control-section" aria-label="Profile">
            <div className="control-head">
              <span className="control-index" aria-hidden="true">
                02
              </span>
              <div>
                <div className="panel-kicker">
                  <UserIcon /> Profile
                </div>
                <h2 className="control-title">Admin profile</h2>
              </div>
            </div>
            <div className="control-body">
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

          <section className="control-section" aria-label="Security">
            <div className="control-head">
              <span className="control-index" aria-hidden="true">
                03
              </span>
              <div>
                <div className="panel-kicker">
                  <KeyIcon /> Security
                </div>
                <h2 className="control-title">Change password</h2>
              </div>
            </div>
            <div className="control-body">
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

        <aside className="control-aside">
          <section className="signature session-plate" aria-label="Session identity">
            <div className="signature-head">
              <span className="signal-line">
                <span className="signal-dot live" aria-hidden="true" />
                <span className="signal-title">Session</span>
              </span>
              <span className="signature-code">ADMIN</span>
            </div>
            <span className="session-monogram" aria-hidden="true">
              {monogram}
            </span>
            <div className="session-name">{user?.name ?? 'Administrator'}</div>
            <div className="session-email mono">{user?.email ?? '—'}</div>
            <span className="badge badge-indexed session-role">
              {user?.role === 'admin' ? 'Administrator' : 'Member'}
            </span>
            <dl className="signature-facts">
              <div>
                <dt>Member since</dt>
                <dd>{user?.createdAt ? formatDate(user.createdAt) : '—'}</dd>
              </div>
              <div>
                <dt>Session</dt>
                <dd>Active</dd>
              </div>
            </dl>
            <p className="session-note">
              <LockIcon />
              <span>Admin access is server-enforced. There is no public registration.</span>
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
