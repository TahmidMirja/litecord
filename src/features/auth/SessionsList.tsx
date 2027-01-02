// Active session view, sign out other devices, login alerts toggle,
// password change form, and confirmed account deletion request.
import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Laptop, Loader2, LogOut, Trash2 } from 'lucide-react';
import { LcSwitch } from '../../components/ui/primitives';
import { getSupabase, isSupabaseConfigured, signOutUser } from '../../lib/supabase';
import { clearLocalCaches } from '../../lib/tauri';
import { evaluatePasswordStrength } from './AuthGate';

const LOGIN_ALERTS_KEY = 'litecord:pref:login_alerts';

export interface SessionsListProps {
  onAccountDeleted?: () => void;
  onSignedOutOthers?: () => void;
  onPasswordChanged?: () => void;
}

interface SessionUserSummary {
  email: string;
  provider: string;
  createdAt?: string;
  lastSignInAt?: string;
}

function formatDateTime(iso?: string): string {
  if (!iso) return 'Unavailable';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unavailable';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

function readLoginAlertsPref(): boolean {
  try {
    return localStorage.getItem(LOGIN_ALERTS_KEY) === 'true';
  } catch {
    return false;
  }
}

export function SessionsList({
  onAccountDeleted,
  onSignedOutOthers,
  onPasswordChanged,
}: SessionsListProps) {
  const [userSummary, setUserSummary] = useState<SessionUserSummary | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [signOutMsg, setSignOutMsg] = useState<string | null>(null);
  const [signOutErr, setSignOutErr] = useState<string | null>(null);

  const [loginAlerts, setLoginAlerts] = useState<boolean>(() => readLoginAlertsPref());

  // Change password state
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwInfo, setPwInfo] = useState<string | null>(null);

  // Account deletion state
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const sb = getSupabase();
      if (!sb) {
        if (active) setLoadingUser(false);
        return;
      }
      try {
        const { data } = await sb.auth.getUser();
        if (!active) return;
        const u = data.user;
        if (u) {
          const provider = String(u.app_metadata?.provider || 'email');
          setUserSummary({
            email: u.email || 'Unknown',
            provider,
            createdAt: u.created_at,
            lastSignInAt: u.last_sign_in_at,
          });
        }
      } catch {
        // ignore transient load failure
      } finally {
        if (active) setLoadingUser(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleToggleAlerts = (checked: boolean) => {
    setLoginAlerts(checked);
    try {
      localStorage.setItem(LOGIN_ALERTS_KEY, checked ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  };

  const handleSignOutOthers = async () => {
    const sb = getSupabase();
    if (!sb || signOutBusy) return;
    setSignOutBusy(true);
    setSignOutErr(null);
    setSignOutMsg(null);
    try {
      const { error } = await sb.auth.signOut({ scope: 'others' });
      if (error) throw error;
      setSignOutMsg('Signed out all other active devices.');
      onSignedOutOthers?.();
    } catch (err) {
      setSignOutErr(err instanceof Error ? err.message : 'Could not sign out other devices.');
    } finally {
      setSignOutBusy(false);
    }
  };

  const strength = evaluatePasswordStrength(newPw);

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb || pwBusy) return;
    setPwError(null);
    setPwInfo(null);

    if (!currentPw) {
      setPwError('Enter your current password.');
      return;
    }
    if (newPw.length < 8) {
      setPwError('New password must be at least 8 characters long.');
      return;
    }
    if (newPw !== confirmPw) {
      setPwError('New password and confirmation do not match.');
      return;
    }
    if (newPw === currentPw) {
      setPwError('New password must be different from your current password.');
      return;
    }
    if (!userSummary?.email || userSummary.email === 'Unknown') {
      setPwError('Account email could not be determined for verification.');
      return;
    }

    setPwBusy(true);
    try {
      const { error: reauthErr } = await sb.auth.signInWithPassword({
        email: userSummary.email,
        password: currentPw,
      });
      if (reauthErr) {
        const lower = (reauthErr.message || '').toLowerCase();
        if (lower.includes('network') || lower.includes('fetch')) {
          setPwError('Network error — check your internet connection.');
        } else if (lower.includes('rate')) {
          setPwError('Too many attempts. Please wait a minute and try again.');
        } else {
          setPwError('Current password is incorrect.');
        }
        return;
      }
      const { error: updateErr } = await sb.auth.updateUser({ password: newPw });
      if (updateErr) throw updateErr;
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setPwInfo('Password updated successfully.');
      onPasswordChanged?.();
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setPwBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    const sb = getSupabase();
    if (!sb || deleteBusy || deleteConfirmText !== 'DELETE') return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const { error } = await sb.rpc('delete_my_account');
      if (error) {
        const msg = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
        if (
          msg.includes('pgrst202') ||
          msg.includes('could not find the function') ||
          msg.includes('does not exist') ||
          msg.includes('404') ||
          msg.includes('disabled')
        ) {
          setDeleteError(
            'Self-service account deletion is not enabled on this server yet. Contact the project administrator to delete your account and associated data.',
          );
        } else {
          setDeleteError(error.message || 'Account deletion request failed.');
        }
        return;
      }
      await clearLocalCaches().catch(() => {});
      await signOutUser();
      onAccountDeleted?.();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Account deletion request failed.');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Active Session & Devices */}
      <section
        className="rounded-[12px] p-4 space-y-3.5"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2.5">
            <div
              className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Laptop size={15} />
            </div>
            <div>
              <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Current Session &amp; Devices
              </h3>
              <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                Manage your active sign-in and revoke all other sessions.
              </p>
            </div>
          </div>

          {isSupabaseConfigured() && (
            <button
              type="button"
              disabled={signOutBusy}
              onClick={() => void handleSignOutOthers()}
              className="lc-press h-8 px-3 rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              style={{
                backgroundColor: 'var(--surface-3)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-default)',
              }}
            >
              {signOutBusy ? <Loader2 size={13} className="animate-spin" /> : <LogOut size={13} />}
              <span>Sign out other devices</span>
            </button>
          )}
        </div>

        {loadingUser ? (
          <div className="inline-flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <Loader2 size={13} className="animate-spin" /> Loading session metadata…
          </div>
        ) : userSummary ? (
          <dl
            className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-[8px] text-[12px]"
            style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
          >
            <div>
              <dt style={{ color: 'var(--text-muted)' }}>Signed-in email</dt>
              <dd className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                {userSummary.email}
              </dd>
            </div>
            <div>
              <dt style={{ color: 'var(--text-muted)' }}>Sign-in method</dt>
              <dd className="font-medium capitalize" style={{ color: 'var(--text-primary)' }}>
                {userSummary.provider}
              </dd>
            </div>
            <div>
              <dt style={{ color: 'var(--text-muted)' }}>Last sign-in</dt>
              <dd className="font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
                {formatDateTime(userSummary.lastSignInAt)}
              </dd>
            </div>
            <div>
              <dt style={{ color: 'var(--text-muted)' }}>Account created</dt>
              <dd className="font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
                {formatDateTime(userSummary.createdAt)}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            No active session found.
          </p>
        )}

        {signOutErr && (
          <div role="alert" className="text-[12px]" style={{ color: '#F28B8B' }}>
            {signOutErr}
          </div>
        )}
        {signOutMsg && (
          <div role="status" className="text-[12px]" style={{ color: '#7AD498' }}>
            {signOutMsg}
          </div>
        )}

        <div
          className="pt-3 flex items-center justify-between gap-4"
          style={{ borderTop: '1px solid var(--border-subtle)' }}
        >
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
              Login alerts
            </div>
            <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Preference stored on this device for new-login email notifications when enabled on the server.
            </div>
          </div>
          <LcSwitch
            checked={loginAlerts}
            onCheckedChange={handleToggleAlerts}
            ariaLabel="Toggle login alerts preference"
          />
        </div>
      </section>

      {/* Change Password */}
      <section
        className="rounded-[12px] p-4 space-y-3"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Change Password
            </h3>
            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              Confirm your current password before setting a new one.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPw((v) => !v)}
            aria-label={showPw ? 'Hide passwords' : 'Show passwords'}
            className="w-8 h-8 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-3)] cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>

        <form onSubmit={handleChangePassword} className="space-y-2.5 text-[12.5px]" noValidate>
          <input
            type={showPw ? 'text' : 'password'}
            autoComplete="current-password"
            placeholder="Current password"
            value={currentPw}
            onChange={(e) => setCurrentPw(e.target.value)}
            className="w-full h-9 px-3 rounded-[8px]"
            style={{
              backgroundColor: 'var(--surface-1)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-primary)',
            }}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type={showPw ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="New password (8+ chars)"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              className="w-full h-9 px-3 rounded-[8px]"
              style={{
                backgroundColor: 'var(--surface-1)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            />
            <input
              type={showPw ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Confirm new password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              className="w-full h-9 px-3 rounded-[8px]"
              style={{
                backgroundColor: 'var(--surface-1)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {newPw.length > 0 && (
            <div className="flex items-center gap-2 text-[11px]">
              <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-4)' }}>
                <div className="h-full rounded-full" style={{ width: `${strength.pct}%`, backgroundColor: strength.color }} />
              </div>
              <span className="font-semibold" style={{ color: strength.color }}>
                {strength.label}
              </span>
            </div>
          )}

          {pwError && (
            <div role="alert" className="text-[12px]" style={{ color: '#F28B8B' }}>
              {pwError}
            </div>
          )}
          {pwInfo && (
            <div role="status" className="text-[12px]" style={{ color: '#7AD498' }}>
              {pwInfo}
            </div>
          )}

          <button
            type="submit"
            disabled={pwBusy || !isSupabaseConfigured()}
            className="lc-press h-9 px-4 rounded-[8px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {pwBusy && <Loader2 size={14} className="animate-spin" />}
            <span>Update Password</span>
          </button>
        </form>
      </section>

      {/* Delete Account Danger Zone */}
      <section
        className="rounded-[12px] p-4 space-y-3"
        style={{ backgroundColor: 'rgba(217,79,79,0.06)', border: '1px solid rgba(217,79,79,0.28)' }}
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-[13.5px] font-semibold" style={{ color: '#F28B8B' }}>
              Delete Account
            </h3>
            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              Permanently remove your account and clear all cached data on this device. This cannot be undone.
            </p>
          </div>
          {!deleteOpen && (
            <button
              type="button"
              onClick={() => {
                setDeleteOpen(true);
                setDeleteConfirmText('');
                setDeleteError(null);
              }}
              className="lc-press h-8 px-3 rounded-[8px] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: 'rgba(217,79,79,0.16)',
                color: '#F28B8B',
                border: '1px solid rgba(217,79,79,0.34)',
              }}
            >
              <Trash2 size={13} />
              <span>Delete Account</span>
            </button>
          )}
        </div>

        {deleteOpen && (
          <div className="space-y-2.5 pt-2" style={{ borderTop: '1px solid rgba(217,79,79,0.22)' }}>
            <label className="block space-y-1 text-[12px]">
              <span style={{ color: 'var(--text-secondary)' }}>
                Type <strong className="mono-font text-[#F28B8B]">DELETE</strong> to confirm account deletion:
              </span>
              <input
                type="text"
                autoComplete="off"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="w-full max-w-[220px] h-9 px-3 rounded-[8px] mono-font text-[13px]"
                style={{
                  backgroundColor: 'var(--surface-1)',
                  border: '1px solid rgba(217,79,79,0.45)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            {deleteError && (
              <div
                role="alert"
                className="px-3 py-2 rounded-[8px] text-[12px]"
                style={{
                  backgroundColor: 'rgba(217,79,79,0.12)',
                  border: '1px solid rgba(217,79,79,0.34)',
                  color: '#F28B8B',
                }}
              >
                {deleteError}
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deleteBusy || deleteConfirmText !== 'DELETE' || !isSupabaseConfigured()}
                onClick={() => void handleDeleteAccount()}
                className="lc-press h-9 px-4 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ backgroundColor: '#D94F4F', color: '#FFFFFF' }}
              >
                {deleteBusy && <Loader2 size={13} className="animate-spin" />}
                <span>Permanently Delete Account</span>
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => {
                  setDeleteOpen(false);
                  setDeleteConfirmText('');
                  setDeleteError(null);
                }}
                className="lc-press h-9 px-3 rounded-[8px] text-[12.5px] cursor-pointer"
                style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default SessionsList;
