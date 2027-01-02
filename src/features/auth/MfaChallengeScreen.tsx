// Real Supabase Auth TOTP (aal2) login verification screen.
// Shown whenever an account has a verified TOTP factor and the current session is only aal1.
import { useState, type FormEvent } from 'react';
import { Loader2, LogOut, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../../components/ui/BrandMark';
import { getSupabase, signOutUser } from '../../lib/supabase';

export interface MfaChallengeScreenProps {
  factorId: string;
  friendlyName: string;
  onVerified: () => void;
  onSignedOut: () => void;
}

export function MfaChallengeScreen({
  factorId,
  friendlyName,
  onVerified,
  onSignedOut,
}: MfaChallengeScreenProps) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitCode = async (rawCode: string) => {
    const clean = rawCode.replace(/\D/g, '').slice(0, 6);
    if (clean.length !== 6) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    const sb = getSupabase();
    if (!sb) {
      setError('Backend is not configured.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: verifyErr } = await sb.auth.mfa.challengeAndVerify({
        factorId,
        code: clean,
      });
      if (verifyErr) {
        setError(verifyErr.message || 'Invalid verification code. Please try again.');
        setCode('');
        return;
      }
      onVerified();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed. Try again.');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    void submitCode(code);
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOutUser();
    } finally {
      setSigningOut(false);
      onSignedOut();
    }
  };

  return (
    <div
      className="h-screen w-screen flex items-center justify-center p-4 select-none"
      style={{ backgroundColor: 'var(--surface-0)', color: 'var(--text-primary)' }}
    >
      <div
        className="lc-pop-in w-full max-w-[400px] rounded-[16px] p-6 space-y-5"
        style={{
          backgroundColor: 'var(--surface-2)',
          border: '1px solid var(--border-strong)',
          boxShadow: 'var(--shadow-popover)',
        }}
      >
        <div className="flex flex-col items-center text-center gap-2.5">
          <BrandMark size={44} />
          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold"
            style={{ backgroundColor: 'rgba(59,165,93,0.16)', color: '#7AD498' }}
          >
            <ShieldCheck size={12} />
            <span>Two-Factor Verification</span>
          </div>
          <h1 className="text-[19px] font-bold tracking-[-0.015em]">
            Enter Authenticator Code
          </h1>
          <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Open <strong>{friendlyName}</strong> (Google Authenticator, Bitwarden, Authy, or 1Password) and enter your 6-digit code to finish signing in.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="px-3 py-2 rounded-[8px] text-[12px]"
            style={{
              backgroundColor: 'rgba(218,55,60,0.12)',
              border: '1px solid rgba(218,55,60,0.34)',
              color: '#F59B9B',
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            autoFocus
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, '').slice(0, 6);
              setCode(next);
              setError(null);
            }}
            placeholder="000000"
            aria-label="6-digit two-factor code"
            className="w-full h-12 rounded-[10px] mono-font text-[22px] tracking-[0.35em] text-center focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
            style={{
              backgroundColor: 'var(--surface-0)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-primary)',
            }}
          />

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={busy || signingOut}
              onClick={() => void handleSignOut()}
              className="lc-press h-10 px-3.5 rounded-[9px] text-[13px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              style={{
                backgroundColor: 'var(--surface-3)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border-default)',
              }}
            >
              {signingOut ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} />}
              <span>Sign Out</span>
            </button>

            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className="lc-press flex-1 h-10 rounded-[9px] text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {busy && <Loader2 size={14} className="animate-spin" />}
              <span>Verify &amp; Continue</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
