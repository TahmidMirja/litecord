// Feature 8: App Lock (4-6 digit PIN, salted PBKDF2-SHA256) & Privacy Blur Mode (Ctrl+Shift+B / Ctrl+Shift+L)
import { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, Unlock } from 'lucide-react';
import {
  clearStoredPin,
  computeLockoutAfterFailure,
  hashPin,
  isValidPinFormat,
  loadAppLockConfig,
  loadLockoutState,
  loadPrivacyBlur,
  loadStoredPin,
  saveAppLockConfig,
  saveLockoutState,
  savePrivacyBlur,
  saveStoredPin,
  verifyPinRecord,
  type AppLockConfig,
} from '../../lib/appLock';
import { useAppStore } from '../../stores/useAppStore';

export function AppLockOverlay({ onUnlock }: { onUnlock: () => void }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lockout, setLockout] = useState(() => loadLockoutState());

  const remainingSec = Math.max(0, Math.ceil((lockout.lockedUntilMs - Date.now()) / 1000));

  useEffect(() => {
    if (remainingSec <= 0) return;
    const t = window.setInterval(() => setLockout(loadLockoutState()), 1000);
    return () => window.clearInterval(t);
  }, [remainingSec]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockout.lockedUntilMs > Date.now()) return;
    const stored = loadStoredPin();
    if (!stored) { onUnlock(); return; }
    setBusy(true);
    setErr(null);
    const ok = await verifyPinRecord(pin, stored);
    setBusy(false);
    if (ok) {
      saveLockoutState({ failures: 0, lockedUntilMs: 0 });
      setPin('');
      onUnlock();
    } else {
      const next = computeLockoutAfterFailure(loadLockoutState());
      saveLockoutState(next);
      setLockout(next);
      setPin('');
      setErr(next.lockedUntilMs > Date.now() ? `Too many attempts. Locked for ${Math.ceil((next.lockedUntilMs - Date.now()) / 1000)}s.` : 'Incorrect PIN.');
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(11, 13, 18, 0.96)' }}>
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-[340px] rounded-[16px] p-6 space-y-4 text-center shadow-2xl"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
      >
        <div className="w-12 h-12 mx-auto rounded-full flex items-center justify-center" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
          <Lock size={22} />
        </div>
        <div>
          <h2 className="text-[17px] font-semibold" style={{ color: 'var(--text-primary)' }}>LiteCord Locked</h2>
          <p className="text-[12px] mt-1" style={{ color: 'var(--text-muted)' }}>Enter your 4–6 digit PIN to resume.</p>
        </div>
        <input
          type="password"
          inputMode="numeric"
          autoFocus
          maxLength={6}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="••••"
          disabled={remainingSec > 0 || busy}
          className="w-full h-11 text-center text-[20px] tracking-[0.4em] rounded-[10px] outline-none"
          style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
        />
        {err && <div className="text-[12px]" style={{ color: '#F28B8B' }}>{err}</div>}
        {remainingSec > 0 && <div className="text-[12px] tabular-nums" style={{ color: '#F0B232' }}>Try again in {remainingSec}s</div>}
        <button
          type="submit"
          disabled={remainingSec > 0 || busy || pin.length < 4}
          className="lc-press w-full h-10 rounded-[9px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          <Unlock size={14} /> Unlock
        </button>
      </form>
    </div>
  );
}

export function AppLockSettingsCard({
  onLockNow,
}: {
  onLockNow: () => void;
}) {
  const addToast = useAppStore((s) => s.addToast);
  const [cfg, setCfg] = useState<AppLockConfig>(() => loadAppLockConfig());
  const [hasPin, setHasPin] = useState(() => Boolean(loadStoredPin()));
  const [pinDraft, setPinDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [blurOn, setBlurOn] = useState(() => loadPrivacyBlur());

  const updateCfg = (patch: Partial<AppLockConfig>) => {
    setCfg((prev) => {
      const next = { ...prev, ...patch };
      saveAppLockConfig(next);
      return next;
    });
  };

  const handleSavePin = async () => {
    if (!isValidPinFormat(pinDraft)) {
      addToast('PIN must be 4 to 6 digits.');
      return;
    }
    setBusy(true);
    try {
      const rec = await hashPin(pinDraft);
      saveStoredPin(rec);
      setHasPin(true);
      setPinDraft('');
      updateCfg({ enabled: true });
      addToast('App Lock PIN saved (salted PBKDF2-SHA256).');
    } finally {
      setBusy(false);
    }
  };

  const handleRemovePin = () => {
    clearStoredPin();
    setHasPin(false);
    updateCfg({ enabled: false });
    addToast('App Lock PIN removed.');
  };

  const toggleBlur = () => {
    const next = !blurOn;
    setBlurOn(next);
    savePrivacyBlur(next);
    document.body.classList.toggle('lc-privacy-blur', next);
    window.dispatchEvent(new CustomEvent('lc:privacy-blur', { detail: next }));
  };

  return (
    <div className="space-y-3 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
      <div className="p-4 rounded-[10px] space-y-3" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {blurOn ? <EyeOff size={15} style={{ color: 'var(--accent)' }} /> : <Eye size={15} style={{ color: 'var(--text-secondary)' }} />}
            <div>
              <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>Privacy Blur Mode ({cfg.privacyHotkey})</div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>Instantly blurs sensitive DMs, names, emails & previews while streaming.</div>
            </div>
          </div>
          <button type="button" onClick={toggleBlur} className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer" style={{ backgroundColor: blurOn ? 'var(--accent)' : 'var(--surface-3)', color: blurOn ? 'var(--accent-ink)' : 'var(--text-secondary)' }}>
            {blurOn ? 'Blur ON' : 'Blur OFF'}
          </button>
        </div>
      </div>

      <div className="p-4 rounded-[10px] space-y-3" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck size={15} style={{ color: hasPin ? '#23A559' : 'var(--text-secondary)' }} />
            <div>
              <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>App Lock PIN ({cfg.lockHotkey})</div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {hasPin ? 'PIN active (stored strictly as salted PBKDF2-SHA256 hash).' : 'Set a 4–6 digit PIN to lock LiteCord on demand or idle.'}
              </div>
            </div>
          </div>
          {hasPin && (
            <button type="button" onClick={onLockNow} className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)' }}>
              Lock Now
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pinDraft}
            onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder={hasPin ? 'New 4–6 digit PIN' : 'Set 4–6 digit PIN'}
            className="h-8 px-3 rounded-[7px] text-[12.5px] w-44"
            style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
          />
          <select
            value={cfg.idleMinutes}
            onChange={(e) => updateCfg({ idleMinutes: Number(e.target.value) })}
            className="h-8 px-2 rounded-[7px] text-[12px]"
            style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
          >
            <option value={0}>Manual lock only</option>
            <option value={1}>Auto-lock after 1m</option>
            <option value={5}>Auto-lock after 5m</option>
            <option value={15}>Auto-lock after 15m</option>
            <option value={30}>Auto-lock after 30m</option>
          </select>
          <div className="ml-auto flex items-center gap-2">
            {hasPin && (
              <button type="button" onClick={handleRemovePin} className="h-8 px-3 rounded-[7px] text-[12px] cursor-pointer" style={{ backgroundColor: 'rgba(218,55,60,0.14)', color: '#F28B8B' }}>
                Remove PIN
              </button>
            )}
            <button type="button" disabled={busy || pinDraft.length < 4} onClick={() => void handleSavePin()} className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer disabled:opacity-45" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
              Save PIN
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
