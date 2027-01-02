// Real Supabase Auth TOTP MFA enroll / challengeAndVerify / listFactors / unenroll
// Renders QR strictly via safe data: URI inside <img> (zero dangerouslySetInnerHTML).
// Includes honest WebAuthn Passkeys readiness notice.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Copy, KeyRound, Loader2, Shield, ShieldCheck, ShieldOff } from 'lucide-react';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';

interface VerifiedFactor {
  id: string;
  friendlyName: string;
  createdAt?: string;
}

interface PendingEnroll {
  factorId: string;
  qrDataUri: string;
  secret: string;
}

export function toSafeQrDataUri(raw: string): string {
  const trimmed = raw.trim();
  if (/^data:image\/(svg\+xml|png)[;,]/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('<svg')) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(trimmed)}`;
  }
  return '';
}

function formatDate(iso?: string): string {
  if (!iso) return 'Active';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Active';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(d);
}

export function MfaSetupCard() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const inFlightRef = useRef(false);
  const [factors, setFactors] = useState<VerifiedFactor[]>([]);
  const [pending, setPending] = useState<PendingEnroll | null>(null);
  const [code, setCode] = useState('');
  const [confirmUnenrollId, setConfirmUnenrollId] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const loadFactors = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data, error: listErr } = await sb.auth.mfa.listFactors();
      if (listErr) throw listErr;
      const verified = (data?.totp ?? [])
        .filter((f) => f.status === 'verified')
        .map((f) => ({
          id: f.id,
          friendlyName: f.friendly_name || 'Authenticator App',
          createdAt: f.created_at,
        }));
      setFactors(verified);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load two-factor settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFactors();
  }, [loadFactors]);

  const handleEnroll = async () => {
    const sb = getSupabase();
    if (!sb || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    setCode('');
    try {
      // Clean up any stale unverified TOTP factors so re-enrollment never hits a duplicate-name error.
      const { data: existing } = await sb.auth.mfa.listFactors();
      for (const f of existing?.totp ?? []) {
        if (f.status !== 'verified') {
          await sb.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
        }
      }
      const { data, error: enrollErr } = await sb.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'LiteCord Desktop',
      });
      if (enrollErr) throw enrollErr;
      const qrDataUri = toSafeQrDataUri(data.totp.qr_code || '');
      if (!qrDataUri) {
        await sb.auth.mfa.unenroll({ factorId: data.id }).catch(() => {});
        throw new Error('Server returned an invalid QR code payload.');
      }
      setPending({
        factorId: data.id,
        qrDataUri,
        secret: data.totp.secret,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start 2FA enrollment.');
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb || !pending || inFlightRef.current) return;
    const cleanCode = code.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    inFlightRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const { error: verifyErr } = await sb.auth.mfa.challengeAndVerify({
        factorId: pending.factorId,
        code: cleanCode,
      });
      if (verifyErr) throw verifyErr;
      setPending(null);
      setCode('');
      setInfo('Two-factor authentication is now enabled.');
      await loadFactors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification code was rejected. Try again.');
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const handleCancelEnroll = async () => {
    const sb = getSupabase();
    const id = pending?.factorId;
    setPending(null);
    setCode('');
    setError(null);
    if (sb && id) {
      await sb.auth.mfa.unenroll({ factorId: id }).catch(() => {});
    }
  };

  const handleUnenroll = async (factorId: string) => {
    const sb = getSupabase();
    if (!sb || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const { error: unenrollErr } = await sb.auth.mfa.unenroll({ factorId });
      if (unenrollErr) throw unenrollErr;
      setConfirmUnenrollId(null);
      setInfo('Two-factor authentication has been removed.');
      await loadFactors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not disable 2FA.');
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const copySecret = () => {
    if (!pending?.secret) return;
    void navigator.clipboard?.writeText(pending.secret);
    setCopiedSecret(true);
    window.setTimeout(() => setCopiedSecret(false), 1800);
  };

  return (
    <div className="space-y-3">
      <section
        className="rounded-[12px] p-4 space-y-3.5"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: factors.length > 0 ? 'rgba(59,165,93,0.14)' : 'var(--accent-soft)',
                color: factors.length > 0 ? '#7AD498' : 'var(--accent)',
              }}
            >
              {factors.length > 0 ? <ShieldCheck size={16} /> : <Shield size={16} />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Two-Factor Authentication (TOTP)
                </h3>
                {factors.length > 0 && (
                  <span
                    className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold"
                    style={{ backgroundColor: 'rgba(59,165,93,0.16)', color: '#7AD498' }}
                  >
                    Enabled
                  </span>
                )}
              </div>
              <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                Protect your account with a 6-digit code from an authenticator app.
              </p>
            </div>
          </div>

          {!loading && !pending && factors.length === 0 && isSupabaseConfigured() && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEnroll()}
              className="lc-press h-8 px-3.5 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {busy && <Loader2 size={13} className="animate-spin" />}
              <span>Enable 2FA</span>
            </button>
          )}
        </div>

        {!isSupabaseConfigured() && (
          <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Connect a Supabase server to enable two-factor authentication.
          </p>
        )}

        {loading && (
          <div className="inline-flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <Loader2 size={13} className="animate-spin" /> Loading MFA status…
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="px-3 py-2 rounded-[8px] text-[12px]"
            style={{
              backgroundColor: 'rgba(217,79,79,0.12)',
              border: '1px solid rgba(217,79,79,0.32)',
              color: '#F28B8B',
            }}
          >
            {error}
          </div>
        )}

        {info && (
          <div
            role="status"
            className="px-3 py-2 rounded-[8px] text-[12px]"
            style={{
              backgroundColor: 'rgba(59,165,93,0.12)',
              border: '1px solid rgba(59,165,93,0.32)',
              color: '#7AD498',
            }}
          >
            {info}
          </div>
        )}

        {pending && (
          <form onSubmit={handleVerify} className="pt-2 space-y-3" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              <div
                className="p-2 rounded-[10px] shrink-0 bg-white"
                style={{ border: '1px solid var(--border-default)' }}
              >
                <img
                  src={pending.qrDataUri}
                  alt="TOTP authenticator setup QR code"
                  width={136}
                  height={136}
                  className="block rounded-[4px]"
                />
              </div>
              <div className="flex-1 min-w-0 space-y-2.5 text-[12.5px]">
                <p style={{ color: 'var(--text-secondary)' }}>
                  Scan this QR code with Bitwarden, 1Password, Authy, or Google Authenticator, then enter the 6-digit code below.
                </p>
                <div className="space-y-1">
                  <div className="text-[11px] uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                    Manual entry key
                  </div>
                  <div className="flex items-center gap-2">
                    <code
                      className="mono-font px-2.5 py-1.5 rounded-[6px] text-[12px] break-all select-all"
                      style={{
                        backgroundColor: 'var(--surface-1)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {pending.secret}
                    </code>
                    <button
                      type="button"
                      onClick={copySecret}
                      aria-label="Copy setup key"
                      className="h-8 w-8 rounded-[6px] flex items-center justify-center shrink-0 cursor-pointer hover:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                    >
                      {copiedSecret ? <Check size={13} style={{ color: '#7AD498' }} /> : <Copy size={13} />}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    aria-label="6-digit authenticator code"
                    className="w-32 h-9 px-3 rounded-[8px] mono-font text-[14px] tracking-[0.2em] text-center"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={busy || code.length !== 6}
                    className="lc-press h-9 px-4 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    {busy && <Loader2 size={13} className="animate-spin" />}
                    <span>Verify &amp; Enable</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCancelEnroll()}
                    className="lc-press h-9 px-3 rounded-[8px] text-[12.5px] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface-3)',
                      color: 'var(--text-secondary)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        {factors.length > 0 && (
          <div className="space-y-2 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            {factors.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-[8px]"
                style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                    {f.friendlyName}
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    Added {formatDate(f.createdAt)}
                  </div>
                </div>
                {confirmUnenrollId === f.id ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleUnenroll(f.id)}
                      className="lc-press h-8 px-3 rounded-[6px] text-[12px] font-semibold cursor-pointer disabled:opacity-60"
                      style={{ backgroundColor: '#D94F4F', color: '#FFFFFF' }}
                    >
                      Confirm Disable
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmUnenrollId(null)}
                      className="lc-press h-8 px-2.5 rounded-[6px] text-[12px] cursor-pointer"
                      style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmUnenrollId(f.id)}
                    className="lc-press h-8 px-3 rounded-[6px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    style={{
                      backgroundColor: 'rgba(217,79,79,0.14)',
                      color: '#F28B8B',
                      border: '1px solid rgba(217,79,79,0.3)',
                    }}
                  >
                    <ShieldOff size={13} />
                    <span>Disable 2FA</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section
        className="rounded-[12px] px-4 py-3 flex items-start gap-3"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
      >
        <div
          className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
          style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-muted)' }}
        >
          <KeyRound size={15} />
        </div>
        <div className="min-w-0">
          <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Passkeys (WebAuthn)
          </div>
          <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            Passkeys (WebAuthn) — ready when enabled in Supabase project. Sign-in with Windows Hello and hardware security keys will unlock here once WebAuthn is turned on server-side.
          </p>
        </div>
      </section>
    </div>
  );
}

export default MfaSetupCard;
