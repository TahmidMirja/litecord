// Lazy-Loaded Auth Modal (aligned with hardened AuthGate design tokens & security rules)
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { SmoothInput } from '../../components/ui/SmoothCaret';
import { Eye, EyeOff, Loader2, Lock, X } from 'lucide-react';
import {
  getSupabase,
  isSupabaseConfigured,
  resetPasswordEmail,
  signInWithEmail,
  signUpWithEmail,
} from '../../lib/supabase';
import { evaluatePasswordStrength } from './AuthGate';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9_.]{3,24}$/;
const NEUTRAL_RESET_MESSAGE = 'If an account exists for that email, a recovery link has been sent.';
const RESEND_COOLDOWN_SECONDS = 60;

export default function AuthModal({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset' | 'verify'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const strength = evaluatePasswordStrength(password);

  const switchMode = (next: 'login' | 'signup' | 'reset' | 'verify') => {
    setMode(next);
    setError(null);
    setInfo(null);
  };

  const handleResend = async () => {
    if (cooldown > 0 || submittingRef.current) return;
    const sb = getSupabase();
    if (!sb) {
      setError('Supabase is not configured in .env.');
      return;
    }
    submittingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await sb.auth.resend({ type: 'signup', email: pendingEmail || email.trim() });
      setInfo('If that email is awaiting confirmation, a fresh verification link has been sent.');
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch {
      setError('Could not resend verification email right now.');
    } finally {
      setBusy(false);
      submittingRef.current = false;
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || busy) return;
    setError(null);
    setInfo(null);

    if (!isSupabaseConfigured()) {
      setError('No server connected yet. Complete Server Setup first.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    submittingRef.current = true;
    setBusy(true);
    try {
      if (mode === 'login') {
        if (!password) {
          setError('Please enter your password.');
          return;
        }
        await signInWithEmail(cleanEmail, password);
        onClose();
      } else if (mode === 'signup') {
        const cleanUser = username.trim().replace(/^@/, '').toLowerCase();
        if (!USERNAME_RE.test(cleanUser)) {
          setError('Username must be 3–24 chars using lowercase letters, numbers, dots, or underscores.');
          return;
        }
        if (password.length < 8) {
          setError('Password must be at least 8 characters long.');
          return;
        }
        const res = await signUpWithEmail(cleanEmail, password, cleanUser, displayName.trim() || cleanUser);
        if (!res.session) {
          setPendingEmail(cleanEmail);
          setCooldown(RESEND_COOLDOWN_SECONDS);
          setMode('verify');
        } else {
          onClose();
        }
      } else if (mode === 'reset') {
        try {
          await resetPasswordEmail(cleanEmail);
        } catch (err) {
          const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
          if (msg.includes('failed to fetch') || msg.includes('network')) {
            setError('Network error — check your internet connection.');
            return;
          }
        }
        setInfo(NEUTRAL_RESET_MESSAGE);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
      submittingRef.current = false;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0,0,0,0.62)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="LiteCord Account"
        onClick={(e) => e.stopPropagation()}
        className="lc-pop-in w-full max-w-sm rounded-[12px] p-5 space-y-4"
        style={{
          backgroundColor: 'var(--surface-2)',
          border: '1px solid var(--border-strong)',
          boxShadow: 'var(--shadow-popover)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            <Lock size={15} style={{ color: 'var(--accent)' }} />
            <span>
              {mode === 'login'
                ? 'Sign In'
                : mode === 'signup'
                  ? 'Create Free Account'
                  : mode === 'verify'
                    ? 'Verify Email'
                    : 'Reset Password'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close auth modal"
            className="w-7 h-7 flex items-center justify-center rounded-[6px] hover:bg-[var(--surface-3)] cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X size={16} />
          </button>
        </div>

        {!isSupabaseConfigured() && (
          <div
            className="p-2.5 rounded-[8px] text-[11.5px]"
            style={{
              backgroundColor: 'rgba(217,119,66,0.14)',
              color: 'var(--accent-warm)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            No server connected yet. Use the Server Setup Wizard to join with a 1-click invite code or connect your own Supabase project.
          </div>
        )}

        {mode === 'verify' ? (
          <div className="space-y-3 text-[12.5px]">
            <p style={{ color: 'var(--text-secondary)' }}>
              Check <strong>{pendingEmail || email}</strong> for your confirmation link before signing in.
            </p>
            {error && (
              <p className="text-[12px]" style={{ color: '#F28B8B' }} role="alert">
                {error}
              </p>
            )}
            {info && (
              <p className="text-[12px]" style={{ color: '#7AD498' }} role="status">
                {info}
              </p>
            )}
            <button
              type="button"
              disabled={busy || cooldown > 0}
              onClick={() => void handleResend()}
              className="lc-press w-full h-9 rounded-[8px] font-semibold cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {cooldown > 0 ? `Resend (${cooldown}s)` : 'Resend verification email'}
            </button>
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="w-full text-[12px] hover:underline cursor-pointer"
              style={{ color: 'var(--accent)' }}
            >
              Back to sign in
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-2.5 text-[12.5px]" noValidate>
            {mode === 'signup' && (
              <>
                <SmoothInput
                  type="text"
                  wrapperClassName="w-full"
                  required
                  maxLength={24}
                  placeholder="Unique @username (3-24 chars)"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
                  className="w-full h-9 px-3 rounded-[8px] mono-font"
                  style={{
                    backgroundColor: 'var(--surface-1)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                />
                <SmoothInput
                  type="text"
                  wrapperClassName="w-full"
                  maxLength={40}
                  placeholder="Display Name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full h-9 px-3 rounded-[8px]"
                  style={{
                    backgroundColor: 'var(--surface-1)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                />
              </>
            )}
            <SmoothInput
              type="email"
              wrapperClassName="w-full"
              required
              autoComplete="email"
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-9 px-3 rounded-[8px]"
              style={{
                backgroundColor: 'var(--surface-1)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            />
            {mode !== 'reset' && (
              <div className="space-y-1.5">
                <div className="relative">
                  <SmoothInput
                    type={showPw ? 'text' : 'password'}
                    wrapperClassName="w-full"
                    required
                    minLength={mode === 'signup' ? 8 : 6}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    placeholder={mode === 'signup' ? 'Password (8+ chars)' : 'Password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-9 pl-3 pr-9 rounded-[8px]"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-[5px] cursor-pointer hover:bg-[var(--surface-3)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
                {mode === 'signup' && password.length > 0 && (
                  <div className="flex items-center gap-2 text-[11px]">
                    <div className="flex-1 h-1 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-4)' }}>
                      <div className="h-full rounded-full" style={{ width: `${strength.pct}%`, backgroundColor: strength.color }} />
                    </div>
                    <span className="font-medium" style={{ color: strength.color }}>
                      {strength.label}
                    </span>
                  </div>
                )}
              </div>
            )}

            {error && (
              <p className="text-[12px]" style={{ color: '#F28B8B' }} role="alert">
                {error}
              </p>
            )}
            {info && (
              <p className="text-[12px]" style={{ color: '#7AD498' }} role="status">
                {info}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="lc-press w-full h-9 rounded-[8px] font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {busy && <Loader2 size={14} className="animate-spin" />}
              <span>{mode === 'login' ? 'Sign In' : mode === 'signup' ? 'Create Account' : 'Send Reset Link'}</span>
            </button>
          </form>
        )}

        {mode !== 'verify' && (
          <div className="flex justify-between text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            <button
              type="button"
              onClick={() => switchMode(mode === 'signup' ? 'login' : 'signup')}
              className="hover:underline cursor-pointer"
            >
              {mode === 'signup' ? 'Already have an account?' : 'Need an account?'}
            </button>
            <button
              type="button"
              onClick={() => switchMode(mode === 'reset' ? 'login' : 'reset')}
              className="hover:underline cursor-pointer"
            >
              {mode === 'reset' ? 'Back to sign in' : 'Forgot password?'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
