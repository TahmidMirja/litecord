// Full-screen hardened Authentication Gate (zero fake sessions, zero demo bypass!)
// Connects directly to Supabase Auth with live @username uniqueness check, password strength meter,
// optional 13+ DOB eligibility check, Terms & Privacy consent, email verification resend cooldown,
// and non-leaking password reset copy.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BrandMark } from '../../components/ui/BrandMark';
import { SmoothInput } from '../../components/ui/SmoothCaret';
import {
  getSupabase,
  isSupabaseConfigured,
  resetPasswordEmail,
  signInWithEmail,
  signUpWithEmail,
} from '../../lib/supabase';
import { ServerConnectionCard } from '../setup/ServerConnectionCard';

export interface AuthGateProps {
  notice?: string | null;
  initialEmail?: string;
  onAuthSuccess?: () => void;
  /** When opened non-destructively from Switch Account, returns instantaneously without signing out! */
  returnToAccount?: { displayName: string; username?: string } | null;
  onCancelSwitch?: () => void;
  /** Opens ServerSetupWizard non-destructively without clearing current server config. */
  onOpenServerSetup?: () => void;
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3;
  label: 'Weak' | 'Fair' | 'Strong';
  hint: string;
  color: string;
  pct: number;
}

const NEUTRAL_RESET_MESSAGE = 'If an account exists for that email, a recovery link has been sent.';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9_.]{3,24}$/;
const RESEND_COOLDOWN_SECONDS = 60;
const SECURITY_QUESTION_PRESETS = [
  'What was the name of your first pet?',
  'What city were you born in?',
  'What was the name of your favorite school teacher?',
  'What is your favorite childhood game?',
  'What was your first nickname?',
] as const;

export function evaluatePasswordStrength(password: string): PasswordStrength {
  if (!password) {
    return { score: 0, label: 'Weak', hint: 'Use at least 8 characters.', color: '#D94F4F', pct: 0 };
  }
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);
  const variety = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;

  if (password.length < 8 || variety < 2) {
    return {
      score: 1,
      label: 'Weak',
      hint: password.length < 8 ? 'Use at least 8 characters.' : 'Mix letters, numbers, or symbols.',
      color: '#D94F4F',
      pct: 33,
    };
  }
  if ((password.length >= 10 && variety >= 3) || (password.length >= 14 && variety >= 2)) {
    return {
      score: 3,
      label: 'Strong',
      hint: 'Good length and character mix.',
      color: '#3BA55D',
      pct: 100,
    };
  }
  return {
    score: 2,
    label: 'Fair',
    hint: 'Add uppercase, numbers, or symbols for a stronger password.',
    color: '#E5A030',
    pct: 66,
  };
}

function validateDobIfProvided(rawDob: string): string | null {
  const trimmed = rawDob.trim();
  if (!trimmed) return null;
  const parts = trimmed.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return 'Enter a valid date of birth.';
  }
  const [y, m, d] = parts;
  const dob = new Date(Date.UTC(y, m - 1, d));
  if (dob.getUTCFullYear() !== y || dob.getUTCMonth() !== m - 1 || dob.getUTCDate() !== d) {
    return 'Enter a valid date of birth.';
  }
  const now = new Date();
  if (dob.getTime() > now.getTime()) {
    return 'Date of birth cannot be in the future.';
  }
  let age = now.getUTCFullYear() - y;
  const monthDiff = now.getUTCMonth() - (m - 1);
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < d)) {
    age -= 1;
  }
  if (age < 13) {
    return 'You must be at least 13 years old to create a LiteCord account.';
  }
  if (age > 120) {
    return 'Enter a valid date of birth.';
  }
  return null;
}

function isNetworkFailure(err: unknown): boolean {
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return lower.includes('failed to fetch') || lower.includes('network');
}

function mapAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'Incorrect email or password.';
  if (lower.includes('user already registered')) return 'An account with that email already exists.';
  if (lower.includes('password should be at least')) return 'Password must be at least 8 characters long.';
  if (lower.includes('email not confirmed')) return 'Please verify your email address before signing in.';
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Network error — check your internet connection.';
  }
  if (lower.includes('rate limit')) return 'Too many attempts. Please wait a minute and try again.';
  return raw || 'Something went wrong. Please try again.';
}

type AuthMode = 'login' | 'signup' | 'reset' | 'verify';
type UsernameAvailability = 'idle' | 'invalid' | 'checking' | 'available' | 'taken' | 'unknown';

export function AuthGate({
  notice = null,
  initialEmail = '',
  onAuthSuccess,
  returnToAccount = null,
  onCancelSwitch,
  onOpenServerSetup,
}: AuthGateProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<UsernameAvailability>('idle');
  const [dob, setDob] = useState('');
  const [secQuestion, setSecQuestion] = useState<string>(SECURITY_QUESTION_PRESETS[0]);
  const [secCustomQuestion, setSecCustomQuestion] = useState('');
  const [secAnswer, setSecAnswer] = useState('');
  const [resetQuestion, setResetQuestion] = useState<string | null>(null);
  const [resetAnswer, setResetAnswer] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetMethod, setResetMethod] = useState<'security' | 'email'>('security');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [legalSheet, setLegalSheet] = useState<'terms' | 'privacy' | null>(null);
  const [pendingEmail, setPendingEmail] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submittingRef = useRef(false);
  const usernameSeqRef = useRef(0);

  useEffect(() => {
    if (initialEmail) setEmail(initialEmail);
  }, [initialEmail]);

  // Allow Esc to return cleanly when switching accounts non-destructively
  useEffect(() => {
    if (!returnToAccount || !onCancelSwitch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancelSwitch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [returnToAccount, onCancelSwitch]);

  useEffect(() => {
    setNoticeDismissed(false);
  }, [notice]);

  // 60s resend verification email cooldown timer
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  // Debounced live @username availability check on Sign Up
  useEffect(() => {
    if (mode !== 'signup') return;
    const clean = username.trim().replace(/^@/, '').toLowerCase();
    if (!clean) {
      setUsernameStatus('idle');
      return;
    }
    if (!USERNAME_RE.test(clean)) {
      setUsernameStatus('invalid');
      return;
    }
    if (!isSupabaseConfigured()) {
      setUsernameStatus('unknown');
      return;
    }

    const seq = ++usernameSeqRef.current;
    setUsernameStatus('checking');
    const timer = window.setTimeout(async () => {
      const sb = getSupabase();
      if (!sb || usernameSeqRef.current !== seq) return;
      try {
        const { data, error: rpcErr } = await sb.rpc('is_username_available', { p_username: clean });
        if (usernameSeqRef.current !== seq) return;
        if (rpcErr) setUsernameStatus('unknown');
        else setUsernameStatus(data === true ? 'available' : 'taken');
      } catch {
        if (usernameSeqRef.current === seq) setUsernameStatus('unknown');
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [mode, username]);

  const strength = evaluatePasswordStrength(password);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setInfo(null);
    if (next !== 'reset') {
      setResetQuestion(null);
      setResetAnswer('');
      setResetNewPw('');
    }
  };

  const handleResendVerification = async () => {
    if (cooldown > 0 || submittingRef.current) return;
    const target = pendingEmail || email.trim();
    if (!EMAIL_RE.test(target)) {
      setError('Enter a valid email address.');
      return;
    }
    const sb = getSupabase();
    if (!sb) {
      setError('Backend configuration missing. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.');
      return;
    }
    submittingRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const { error: resendErr } = await sb.auth.resend({ type: 'signup', email: target });
      if (resendErr) {
        if (isNetworkFailure(resendErr)) {
          setError(mapAuthError(resendErr));
        } else {
          // Avoid leaking whether an email is registered while keeping UX clear
          setInfo('If that email is awaiting confirmation, a fresh verification link has been sent.');
          setCooldown(RESEND_COOLDOWN_SECONDS);
        }
      } else {
        setInfo(`Verification email resent to ${target}.`);
        setCooldown(RESEND_COOLDOWN_SECONDS);
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
      submittingRef.current = false;
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || busy) return;

    setError(null);
    setInfo(null);

    if (!isSupabaseConfigured()) {
      setError('No server connected yet. Use the Server Setup Wizard to connect.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (mode === 'login') {
      if (!password) {
        setError('Please enter your password.');
        return;
      }
    } else if (mode === 'signup') {
      const cleanName = displayName.trim();
      if (cleanName.length < 1 || cleanName.length > 40) {
        setError('Display name must be 1–40 characters.');
        return;
      }
      const cleanUser = username.trim().replace(/^@/, '').toLowerCase();
      if (!USERNAME_RE.test(cleanUser)) {
        setError('Username must be 3–24 chars using lowercase letters, numbers, dots, or underscores.');
        return;
      }
      if (usernameStatus === 'taken') {
        setError(`@${cleanUser} is already taken. Choose another username.`);
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      const dobErr = validateDobIfProvided(dob);
      if (dobErr) {
        setError(dobErr);
        return;
      }
      if (!acceptedTerms) {
        setError('Please accept the Terms of Service and Privacy Policy to continue.');
        return;
      }
    }

    submittingRef.current = true;
    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(cleanEmail, password);
        onAuthSuccess?.();
      } else if (mode === 'signup') {
        const cleanUser = username.trim().replace(/^@/, '').toLowerCase();
        const cleanName = displayName.trim();
        const sb = getSupabase();
        if (sb) {
          const { data: avail, error: chkErr } = await sb.rpc('is_username_available', { p_username: cleanUser });
          if (!chkErr && avail === false) {
            setUsernameStatus('taken');
            setError(`@${cleanUser} is already taken. Choose another username.`);
            return;
          }
        }
        const res = await signUpWithEmail(cleanEmail, password, cleanUser, cleanName);
        const chosenQ = secQuestion === '__custom__' ? secCustomQuestion.trim() : secQuestion;
        const cleanAns = secAnswer.trim();
        if (res.session && sb && chosenQ.length >= 6 && cleanAns.length >= 2) {
          await sb.rpc('set_security_question', { p_question: chosenQ, p_answer: cleanAns }).then(() => {}, () => {});
        }
        if (!res.session) {
          setPendingEmail(cleanEmail);
          setCooldown(RESEND_COOLDOWN_SECONDS);
          setInfo(
            chosenQ.length >= 6 && cleanAns.length >= 2
              ? 'After confirming your email and signing in, save your recovery question in Settings → My Account.'
              : null,
          );
          setMode('verify');
        } else {
          onAuthSuccess?.();
        }
      } else if (mode === 'reset') {
        if (resetMethod === 'security') {
          const sb = getSupabase();
          if (!sb) {
            setError('Backend is not configured.');
            return;
          }
          if (!resetQuestion) {
            const { data: qData, error: qErr } = await sb.rpc('get_security_question_by_email', { p_email: cleanEmail });
            if (qErr) {
              setError(qErr.message || 'Security question reset is not available yet — use Email Link below.');
              return;
            }
            if (!qData || typeof qData !== 'string') {
              setError('No security question is set for this email. Switch to Email Recovery Link below.');
              return;
            }
            setResetQuestion(qData);
            setInfo('Answer your security question to reset your password immediately.');
            return;
          }
          if (resetAnswer.trim().length < 2) {
            setError('Enter your security question answer.');
            return;
          }
          if (resetNewPw.length < 8) {
            setError('New password must be at least 8 characters long.');
            return;
          }
          const { error: rErr } = await sb.rpc('reset_password_with_security_answer', {
            p_email: cleanEmail,
            p_answer: resetAnswer.trim(),
            p_new_password: resetNewPw,
          });
          if (rErr) {
            setError(rErr.message || 'Incorrect security answer.');
            return;
          }
          setResetQuestion(null);
          setResetAnswer('');
          setResetNewPw('');
          setPassword('');
          setMode('login');
          setInfo('Password reset successfully! Sign in with your new password.');
          return;
        }
        try {
          await resetPasswordEmail(cleanEmail);
        } catch (err) {
          if (isNetworkFailure(err)) {
            setError(mapAuthError(err));
            return;
          }
          // Intentionally swallow non-network errors to never reveal whether an email exists
        }
        setInfo(NEUTRAL_RESET_MESSAGE);
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
      submittingRef.current = false;
    }
  };

  return (
    <div
      className="h-screen w-screen flex flex-col items-center justify-center p-6 overflow-y-auto"
      style={{
        background: 'radial-gradient(ellipse at 50% 0%, rgba(79,125,243,0.12), transparent 55%), var(--surface-0)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Top drag region (stops before global z-[99999] WindowControls) */}
      <div data-tauri-drag-region className="fixed top-0 left-0 right-[114px] h-[30px] z-10" />

      <div
        className="w-full max-w-[430px] rounded-[14px] p-7 space-y-5 my-auto"
        style={{
          backgroundColor: 'var(--surface-2)',
          border: '1px solid var(--border-default)',
          boxShadow: 'var(--shadow-popover)',
        }}
      >
        {/* Top-left non-destructive Back button (zero dead-end navigation traps!) */}
        {(returnToAccount || mode !== 'login' || onOpenServerSetup) && (
          <div className="flex items-center justify-between gap-2 -mt-1">
            {returnToAccount && onCancelSwitch ? (
              <button
                type="button"
                data-testid="auth-back-to-account-top"
                onClick={onCancelSwitch}
                className="lc-press inline-flex items-center gap-1.5 text-[12px] font-medium px-2.5 py-1 rounded-[7px] cursor-pointer hover:bg-[var(--surface-3)]"
                style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
              >
                <ArrowLeft size={13} />
                <span>Back to {returnToAccount.username ? `@${returnToAccount.username}` : returnToAccount.displayName}</span>
              </button>
            ) : mode !== 'login' ? (
              <button
                type="button"
                data-testid="auth-back-to-signin-top"
                onClick={() => switchMode('login')}
                className="lc-press inline-flex items-center gap-1.5 text-[12px] font-medium px-2.5 py-1 rounded-[7px] cursor-pointer hover:bg-[var(--surface-3)]"
                style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
              >
                <ArrowLeft size={13} />
                <span>Back to Sign In</span>
              </button>
            ) : onOpenServerSetup ? (
              <button
                type="button"
                data-testid="auth-back-to-setup-top"
                onClick={onOpenServerSetup}
                className="lc-press inline-flex items-center gap-1.5 text-[12px] font-medium px-2.5 py-1 rounded-[7px] cursor-pointer hover:bg-[var(--surface-3)]"
                style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
              >
                <ArrowLeft size={13} />
                <span>Back to Server Setup</span>
              </button>
            ) : (
              <span />
            )}
            {mode === 'signup' && onOpenServerSetup && (
              <button
                type="button"
                data-testid="signup-back-to-setup"
                onClick={onOpenServerSetup}
                className="text-[11.5px] underline cursor-pointer hover:text-[var(--text-primary)]"
                style={{ color: 'var(--text-muted)' }}
              >
                Server Setup
              </button>
            )}
          </div>
        )}
        {notice && !noticeDismissed && (
          <div
            role="status"
            className="flex items-start gap-2.5 px-3 py-2.5 rounded-[8px] text-[12.5px]"
            style={{
              backgroundColor: 'rgba(229,160,48,0.12)',
              border: '1px solid rgba(229,160,48,0.34)',
              color: '#F2C679',
            }}
          >
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span className="flex-1">{notice}</span>
            <button
              type="button"
              onClick={() => setNoticeDismissed(true)}
              aria-label="Dismiss notice"
              className="opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
        )}

        <div className="flex flex-col items-center text-center gap-2">
          <div
            className="w-12 h-12 rounded-[14px] flex items-center justify-center"
            style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)' }}
          >
            {mode === 'verify' ? <Mail size={24} style={{ color: 'var(--accent)' }} /> : <BrandMark size={28} />}
          </div>
          <h1 className="text-[20px] font-semibold tracking-[-0.015em]">
            {mode === 'login'
              ? 'Welcome back to LiteCord'
              : mode === 'signup'
                ? 'Create your LiteCord account'
                : mode === 'verify'
                  ? 'Check your email'
                  : 'Reset password'}
          </h1>
          <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            {mode === 'login'
              ? 'Fast, calm, 100% free voice, video & chat.'
              : mode === 'signup'
                ? 'Zero paywalls, zero bloat — built for everyday PCs.'
                : mode === 'verify'
                  ? `We sent a verification link to ${pendingEmail || email.trim()}. Confirm it, then sign in.`
                  : 'Enter your email and we will send a recovery link.'}
          </p>
        </div>

        {mode === 'verify' ? (
          <div className="space-y-3.5">
            {error && (
              <div
                role="alert"
                className="px-3 py-2 rounded-[8px] text-[12.5px]"
                style={{
                  backgroundColor: 'rgba(217,79,79,0.12)',
                  border: '1px solid rgba(217,79,79,0.35)',
                  color: '#F28B8B',
                }}
              >
                {error}
              </div>
            )}
            {info && (
              <div
                role="status"
                className="px-3 py-2 rounded-[8px] text-[12.5px]"
                style={{
                  backgroundColor: 'rgba(59,165,93,0.12)',
                  border: '1px solid rgba(59,165,93,0.35)',
                  color: '#7AD498',
                }}
              >
                {info}
              </div>
            )}
            <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Don&apos;t see the message? Check your spam folder or wait for the timer to request a new verification link.
            </p>
            <button
              type="button"
              disabled={busy || cooldown > 0}
              onClick={() => void handleResendVerification()}
              className="lc-press w-full h-10 rounded-[8px] font-semibold text-[13.5px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {busy && <Loader2 size={15} className="animate-spin" />}
              <span>
                {cooldown > 0 ? `Resend verification email (${cooldown}s)` : 'Resend verification email'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="lc-press w-full h-9 rounded-[8px] text-[13px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--surface-3)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-default)',
              }}
            >
              Back to Log In
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
            {mode === 'signup' && (
              <>
                <label className="block space-y-1.5 text-[12px]">
                  <span className="font-medium uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                    Display Name
                  </span>
                  <SmoothInput
                    type="text"
                    wrapperClassName="w-full"
                    required
                    maxLength={40}
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="How friends see you"
                    className="w-full h-10 px-3 rounded-[8px] text-[13.5px]"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>

                <label className="block space-y-1.5 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                      Unique @username
                    </span>
                    {usernameStatus === 'checking' && (
                      <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <Loader2 size={11} className="animate-spin" /> Checking…
                      </span>
                    )}
                    {usernameStatus === 'available' && (
                      <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: '#7AD498' }}>
                        <CheckCircle2 size={11} /> Available
                      </span>
                    )}
                    {usernameStatus === 'taken' && (
                      <span className="text-[11px]" style={{ color: '#F28B8B' }}>
                        Already taken
                      </span>
                    )}
                    {usernameStatus === 'invalid' && (
                      <span className="text-[11px]" style={{ color: '#F2C679' }}>
                        3–24 chars (a–z, 0–9, _ .)
                      </span>
                    )}
                  </div>
                  <SmoothInput
                    type="text"
                    wrapperClassName="w-full"
                    required
                    maxLength={24}
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
                    placeholder="e.g. tahmid.dev"
                    className="w-full h-10 px-3 rounded-[8px] text-[13.5px] mono-font"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: `1px solid ${
                        usernameStatus === 'taken'
                          ? 'rgba(217,79,79,0.65)'
                          : usernameStatus === 'available'
                            ? 'rgba(59,165,93,0.55)'
                            : 'var(--border-default)'
                      }`,
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>
              </>
            )}

            <label className="block space-y-1.5 text-[12px]">
              <span className="font-medium uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                Email
              </span>
              <SmoothInput
                type="email"
                wrapperClassName="w-full"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full h-10 px-3 rounded-[8px] text-[13.5px]"
                style={{
                  backgroundColor: 'var(--surface-1)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            {mode === 'reset' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-[8px]" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
                  <button
                    type="button"
                    onClick={() => { setResetMethod('security'); setError(null); setInfo(null); }}
                    className="h-7 rounded-[6px] text-[12px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: resetMethod === 'security' ? 'var(--surface-3)' : 'transparent',
                      color: resetMethod === 'security' ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    Security Question
                  </button>
                  <button
                    type="button"
                    onClick={() => { setResetMethod('email'); setError(null); setInfo(null); }}
                    className="h-7 rounded-[6px] text-[12px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: resetMethod === 'email' ? 'var(--surface-3)' : 'transparent',
                      color: resetMethod === 'email' ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    Email Link
                  </button>
                </div>

                {resetMethod === 'security' && resetQuestion && (
                  <div className="space-y-2.5">
                    <div className="p-2.5 rounded-[8px] text-[12.5px] font-medium" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>
                      {resetQuestion}
                    </div>
                    <label className="block space-y-1 text-[12px]">
                      <span className="font-medium uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>Your Answer</span>
                      <SmoothInput
                        type="text"
                        wrapperClassName="w-full"
                        required
                        value={resetAnswer}
                        onChange={(e) => setResetAnswer(e.target.value)}
                        placeholder="Enter your saved answer"
                        className="w-full h-10 px-3 rounded-[8px] text-[13.5px]"
                        style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                      />
                    </label>
                    <label className="block space-y-1 text-[12px]">
                      <span className="font-medium uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>New Password</span>
                      <SmoothInput
                        type="password"
                        wrapperClassName="w-full"
                        required
                        minLength={8}
                        value={resetNewPw}
                        onChange={(e) => setResetNewPw(e.target.value)}
                        placeholder="At least 8 characters"
                        className="w-full h-10 px-3 rounded-[8px] text-[13.5px]"
                        style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                      />
                    </label>
                  </div>
                )}
              </div>
            )}

            {mode !== 'reset' && (
              <div className="space-y-1.5 text-[12px]">
                <label className="block space-y-1.5">
                  <span className="font-medium uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                    Password
                  </span>
                  <div className="relative">
                    <SmoothInput
                      type={showPw ? 'text' : 'password'}
                      wrapperClassName="w-full"
                      required
                      minLength={mode === 'signup' ? 8 : 6}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                      className="w-full h-10 pl-3 pr-10 rounded-[8px] text-[13.5px]"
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
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-[6px] cursor-pointer hover:bg-[var(--surface-3)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {showPw ? <EyeOff size={15} strokeWidth={1.75} /> : <Eye size={15} strokeWidth={1.75} />}
                    </button>
                  </div>
                </label>

                {mode === 'signup' && password.length > 0 && (
                  <div className="space-y-1 pt-0.5" aria-live="polite">
                    <div className="h-1.5 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-4)' }}>
                      <div
                        className="h-full rounded-full transition-all duration-150"
                        style={{ width: `${strength.pct}%`, backgroundColor: strength.color }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold" style={{ color: strength.color }}>
                        {strength.label}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>{strength.hint}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {mode === 'signup' && (
              <>
                <div className="space-y-2 pt-1 rounded-[10px] p-3" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
                  <div className="text-[11.5px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                    Security Question <span style={{ color: 'var(--text-muted)', textTransform: 'none' }}>(for instant password reset)</span>
                  </div>
                  <select
                    value={secQuestion}
                    onChange={(e) => setSecQuestion(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-[7px] text-[12.5px]"
                    style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                  >
                    {SECURITY_QUESTION_PRESETS.map((q) => (
                      <option key={q} value={q}>{q}</option>
                    ))}
                    <option value="__custom__">Write my own question…</option>
                  </select>
                  {secQuestion === '__custom__' && (
                    <SmoothInput
                      type="text"
                      wrapperClassName="w-full"
                      maxLength={160}
                      value={secCustomQuestion}
                      onChange={(e) => setSecCustomQuestion(e.target.value)}
                      placeholder="Enter your custom recovery question"
                      className="w-full h-9 px-2.5 rounded-[7px] text-[12.5px]"
                      style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                    />
                  )}
                  <SmoothInput
                    type="text"
                    wrapperClassName="w-full"
                    maxLength={120}
                    value={secAnswer}
                    onChange={(e) => setSecAnswer(e.target.value)}
                    placeholder="Your secret answer (remember this!)"
                    className="w-full h-9 px-2.5 rounded-[7px] text-[12.5px]"
                    style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                  />
                </div>

                <label className="block space-y-1.5 text-[12px]">
                  <span className="font-medium uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                    Date of Birth <span style={{ color: 'var(--text-muted)', textTransform: 'none' }}>(optional · 13+ check)</span>
                  </span>
                  <input
                    type="date"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    className="w-full h-10 px-3 rounded-[8px] text-[13.5px]"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>

                <label className="flex items-start gap-2.5 text-[12px] cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="sr-only peer"
                    aria-label="Accept Terms of Service and Privacy Policy"
                  />
                  <span
                    className="mt-0.5 w-4 h-4 rounded-[4px] shrink-0 flex items-center justify-center peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--accent)]"
                    style={{
                      backgroundColor: acceptedTerms ? 'var(--accent)' : 'var(--surface-1)',
                      border: `1px solid ${acceptedTerms ? 'var(--accent)' : 'var(--border-strong)'}`,
                      color: 'var(--accent-ink)',
                    }}
                  >
                    {acceptedTerms && <Check size={11} strokeWidth={2.5} />}
                  </span>
                  <span className="leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    I agree to the{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setLegalSheet('terms');
                      }}
                      className="underline cursor-pointer"
                      style={{ color: 'var(--accent)' }}
                    >
                      Terms of Service
                    </button>{' '}
                    and{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setLegalSheet('privacy');
                      }}
                      className="underline cursor-pointer"
                      style={{ color: 'var(--accent)' }}
                    >
                      Privacy Policy
                    </button>
                    .
                  </span>
                </label>
              </>
            )}

            {error && (
              <div
                role="alert"
                className="px-3 py-2 rounded-[8px] text-[12.5px]"
                style={{
                  backgroundColor: 'rgba(217,79,79,0.12)',
                  border: '1px solid rgba(217,79,79,0.35)',
                  color: '#F28B8B',
                }}
              >
                {error}
              </div>
            )}

            {info && (
              <div
                role="status"
                className="px-3 py-2 rounded-[8px] text-[12.5px]"
                style={{
                  backgroundColor: 'rgba(59,165,93,0.12)',
                  border: '1px solid rgba(59,165,93,0.35)',
                  color: '#7AD498',
                }}
              >
                {info}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="lc-press w-full h-10 rounded-[8px] font-semibold text-[14px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              <span>
                {mode === 'login'
                  ? 'Log In'
                  : mode === 'signup'
                    ? 'Create Account'
                    : resetMethod === 'security'
                      ? resetQuestion
                        ? 'Reset Password'
                        : 'Find My Security Question'
                      : 'Send Reset Link'}
              </span>
            </button>
          </form>
        )}

        {mode !== 'verify' && (
          <div className="flex items-center justify-between text-[12.5px] pt-1" style={{ color: 'var(--text-secondary)' }}>
            {mode === 'login' ? (
              <>
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className="hover:underline cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Create account
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('reset')}
                  className="hover:underline cursor-pointer"
                >
                  Forgot Password?
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="hover:underline cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                Already have an account? Log In
              </button>
            )}
          </div>
        )}

        <div
          className="flex flex-col items-center gap-1.5 pt-2 text-[11px]"
          style={{ color: 'var(--text-muted)', borderTop: '1px solid var(--border-subtle)' }}
        >
          {returnToAccount && onCancelSwitch && (
            <button
              type="button"
              data-testid="auth-back-to-account-bottom"
              onClick={onCancelSwitch}
              className="lc-press w-full h-8 rounded-[8px] text-[12px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--surface-3)]"
              style={{ color: 'var(--text-primary)', border: '1px solid var(--border-default)' }}
            >
              <ArrowLeft size={13} />
              <span>Back to {returnToAccount.username ? `@${returnToAccount.username}` : returnToAccount.displayName}</span>
            </button>
          )}
          <ServerConnectionCard compact onRequestSwitchServer={onOpenServerSetup} />
          <div className="flex items-center justify-center gap-1.5">
            <ShieldCheck size={13} strokeWidth={1.75} />
            <span>Open-Source · 100% Free Forever · Zero Ads</span>
          </div>
        </div>
      </div>

      {legalSheet && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.65)' }}
          onClick={() => setLegalSheet(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={legalSheet === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[12px] p-5 space-y-3"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: '1px solid var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold">
                {legalSheet === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
              </h2>
              <button
                type="button"
                onClick={() => setLegalSheet(null)}
                aria-label="Close legal summary"
                className="w-7 h-7 flex items-center justify-center rounded-[6px] hover:bg-[var(--surface-3)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={15} />
              </button>
            </div>
            <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {legalSheet === 'terms'
                ? 'LiteCord is a community voice, video, and chat platform. Be respectful, follow applicable laws, do not share harmful or abusive content, and keep your account credentials secure.'
                : 'LiteCord stores only your account profile, messages, and media required to deliver the service. Zero ads and zero data selling. Local SQLite caches are scoped per account and cleared when you sign out.'}
            </p>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setLegalSheet(null)}
                className="lc-press h-8 px-4 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
