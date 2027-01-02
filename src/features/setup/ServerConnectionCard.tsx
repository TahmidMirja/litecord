// Admin "Copy 1-Click Friend Invite Code" (plain OR AES-GCM-256 passphrase-locked)
// & non-destructive "Switch Server" vs explicit destructive "Disconnect Server" controls
// + Saved Servers Quick-Switcher.
// Global button order: Cancel / Remove / Disconnect LEFT · Copy / Switch / Connect RIGHT.
import { useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Server,
  Trash2,
} from 'lucide-react';
import {
  clearServerConfig,
  encodeLockedServerInviteCode,
  encodeServerInviteCode,
  getEffectiveServerConfig,
  getServerConfigSource,
  listSavedServers,
  removeSavedServer,
  saveServerConfig,
  testServerConnection,
  type SavedServerEntry,
} from '../../lib/serverConfig';
import { resetSupabaseClient, signOutUser } from '../../lib/supabase';
import { ConfirmDialog, LcSwitch } from '../../components/ui/primitives';
import { SmoothInput } from '../../components/ui/SmoothCaret';
import { useAppStore } from '../../stores/useAppStore';

function generateStrongPassphrase(): string {
  const words = [
    'Cedar', 'Nova', 'Orbit', 'Pulse', 'Drift', 'Amber', 'Ridge', 'Frost',
    'Spark', 'Cloud', 'Pine', 'Echo', 'Bolt', 'Wave', 'Mint', 'Atlas',
  ];
  const buf = new Uint32Array(4);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < 4; i++) buf[i] = Math.floor(Math.random() * 100000);
  }
  const w1 = words[buf[0] % words.length];
  const w2 = words[buf[1] % words.length];
  const num = (buf[2] % 900) + 100;
  return `${w1}-${w2}-${num}`;
}

export interface ServerConnectionCardProps {
  compact?: boolean;
  onRequestSwitchServer?: () => void;
}

export function ServerConnectionCard({
  compact = false,
  onRequestSwitchServer,
}: ServerConnectionCardProps) {
  const addToast = useAppStore((s) => s.addToast);
  const cfg = getEffectiveServerConfig();
  const source = getServerConfigSource();
  const [copiedPlain, setCopiedPlain] = useState(false);
  const [copiedLocked, setCopiedLocked] = useState(false);
  const [protectWithPass, setProtectWithPass] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [busy, setBusy] = useState(false);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);
  const [savedServers, setSavedServers] = useState<SavedServerEntry[]>(() => listSavedServers());

  if (!cfg) return null;

  let host = cfg.supabaseUrl;
  try {
    host = new URL(cfg.supabaseUrl).hostname;
  } catch {}

  const plainCode = encodeServerInviteCode(cfg);

  const handleCopyPlain = async () => {
    setBusy(true);
    try {
      await navigator.clipboard.writeText(plainCode);
      setCopiedPlain(true);
      addToast('Copied 1-Click Friend Invite Code (URL + Publishable Key only)!');
      window.setTimeout(() => setCopiedPlain(false), 2200);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not copy invite code.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyLocked = async () => {
    const cleanPass = passphrase.trim();
    if (cleanPass.length < 6) {
      addToast('Enter a passphrase (at least 6 characters) first.');
      return;
    }
    setBusy(true);
    try {
      const code = await encodeLockedServerInviteCode(cfg, cleanPass);
      await navigator.clipboard.writeText(code);
      setCopiedLocked(true);
      addToast('Generated & copied AES-GCM-256 locked server code!');
      window.setTimeout(() => setCopiedLocked(false), 2200);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not encrypt invite code.');
    } finally {
      setBusy(false);
    }
  };

  const triggerSwitchServer = () => {
    if (onRequestSwitchServer) {
      onRequestSwitchServer();
      return;
    }
    try {
      window.dispatchEvent(new CustomEvent('lc:open-switch-server'));
    } catch {}
  };

  const handleDisconnect = async () => {
    try {
      await signOutUser();
    } catch {}
    await clearServerConfig({ clearLocalCache: true });
    resetSupabaseClient();
    await useAppStore.getState().syncAuthSession(null);
    window.location.reload();
  };

  const handleSwitchSaved = async (target: SavedServerEntry) => {
    setBusy(true);
    try {
      const check = await testServerConnection(target.supabaseUrl, target.supabaseAnonKey);
      if (!check.ok) {
        addToast(check.error || 'Could not reach saved server.');
        return;
      }
      try {
        await signOutUser();
      } catch {}
      await saveServerConfig(target, { clearCacheIfSwitched: true });
      resetSupabaseClient();
      await useAppStore.getState().syncAuthSession(null);
      window.location.reload();
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveSaved = async (url: string) => {
    const next = await removeSavedServer(url);
    setSavedServers(next);
    addToast('Removed saved server');
  };

  if (compact) {
    return (
      <div className="flex flex-wrap items-center justify-center gap-2 pt-3 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
        <span className="inline-flex items-center gap-1.5">
          <Server size={12} />
          <span>{cfg.name}</span>
          <span className="mono-font opacity-75">({host})</span>
        </span>
        <button
          type="button"
          onClick={() => void handleCopyPlain()}
          className="inline-flex items-center gap-1 underline hover:text-[var(--text-primary)] cursor-pointer"
        >
          {copiedPlain ? <Check size={11} style={{ color: '#4ADE80' }} /> : <Copy size={11} />}
          <span>{copiedPlain ? 'Copied Invite!' : 'Copy Invite Code'}</span>
        </button>
        <span>·</span>
        <button
          type="button"
          onClick={triggerSwitchServer}
          className="underline hover:text-[var(--text-primary)] cursor-pointer"
        >
          Switch Server
        </button>
      </div>
    );
  }

  const otherSaved = savedServers.filter((s) => s.supabaseUrl !== cfg.supabaseUrl);

  return (
    <div
      className="p-4 rounded-[12px] space-y-3.5"
      style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Server size={16} />
          </div>
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
              {cfg.name}
            </div>
            <div className="mono-font text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
              {host} · {source === 'runtime' ? 'Custom Server Config' : 'Local Dev .env'}
            </div>
          </div>
        </div>
      </div>

      {/* Option A — 1-Click Friend Invite Code */}
      <div
        className="p-3 rounded-[10px] space-y-2"
        style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            <KeyRound size={13} style={{ color: 'var(--accent)' }} />
            <span>Option A · 1-Click Friend Invite Code</span>
          </div>
          <button
            type="button"
            disabled={busy}
            data-testid="copy-plain-invite-code"
            onClick={() => void handleCopyPlain()}
            className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: copiedPlain ? '#16A34A' : 'var(--accent)',
              color: '#FFFFFF',
            }}
          >
            {copiedPlain ? <Check size={13} /> : <Copy size={13} />}
            <span>{copiedPlain ? 'Copied!' : 'Copy 1-Click Friend Invite Code'}</span>
          </button>
        </div>
        <div
          className="mono-font text-[10.5px] truncate px-2 py-1 rounded-[6px]"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}
          title={plainCode}
        >
          {plainCode.slice(0, 62)}…
        </div>
        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          Includes only Project URL + Public Publishable Key. Never includes Secret, service_role, or LiveKit keys.
        </p>
      </div>

      {/* Option B — Passphrase-Protected Encrypted Code */}
      <div
        className="p-3 rounded-[10px] space-y-2.5"
        style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            <Lock size={13} style={{ color: protectWithPass ? 'var(--accent)' : 'var(--text-muted)' }} />
            <span>Option B · Passphrase-Protected Code (AES-GCM-256)</span>
          </div>
          <LcSwitch
            checked={protectWithPass}
            onCheckedChange={(v) => {
              setProtectWithPass(v);
              setCopiedLocked(false);
            }}
            ariaLabel="Protect invite code with passphrase"
          />
        </div>
        {protectWithPass && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <SmoothInput
                  type={showPassphrase ? 'text' : 'password'}
                  wrapperClassName="w-full"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Set passphrase (min 6 chars)…"
                  className="w-full h-8 pl-2.5 pr-8 rounded-[7px] text-[12px] focus:outline-none focus:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassphrase((v) => !v)}
                  aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded cursor-pointer hover:bg-white/10"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {showPassphrase ? <EyeOff size={12} /> : <Eye size={12} />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  const gen = generateStrongPassphrase();
                  setPassphrase(gen);
                  setShowPassphrase(true);
                  addToast('Strong passphrase generated — share it privately!');
                }}
                className="lc-press h-8 px-2.5 rounded-[7px] text-[11.5px] font-medium cursor-pointer shrink-0 hover:bg-[var(--surface-3)]"
                style={{ color: 'var(--text-primary)', border: '1px solid var(--border-default)' }}
              >
                Generate Strong
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                Encrypted locally with WebCrypto PBKDF2 (100k iterations) + AES-GCM-256.
              </span>
              <button
                type="button"
                disabled={busy || passphrase.trim().length < 6}
                data-testid="copy-locked-invite-code"
                onClick={() => void handleCopyLocked()}
                className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 shrink-0"
                style={{
                  backgroundColor: copiedLocked ? '#16A34A' : 'var(--accent)',
                  color: '#FFFFFF',
                }}
              >
                {copiedLocked ? <Check size={12} /> : <Lock size={12} />}
                <span>{copiedLocked ? 'Copied Locked!' : 'Generate & Copy Locked Code'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Non-destructive Switch Server vs Explicit Destructive Disconnect (LEFT destructive, RIGHT non-destructive) */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          data-testid="disconnect-server-btn"
          onClick={() => setDisconnectConfirmOpen(true)}
          className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer hover:bg-white/5"
          style={{ color: '#F87171', border: '1px solid rgba(218,55,60,0.3)' }}
        >
          <LogOut size={13} />
          <span>Disconnect Server</span>
        </button>
        <button
          type="button"
          data-testid="switch-server-btn"
          onClick={triggerSwitchServer}
          className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-semibold cursor-pointer hover:bg-[var(--surface-3)]"
          style={{ color: 'var(--text-primary)', border: '1px solid var(--border-default)' }}
        >
          <ArrowLeftRight size={13} />
          <span>Switch Server</span>
        </button>
      </div>

      {/* Saved Servers Quick-Switcher */}
      {otherSaved.length > 0 && (
        <div className="pt-2 space-y-1.5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.04em]" style={{ color: 'var(--text-muted)' }}>
            Saved Servers Quick-Switch
          </div>
          {otherSaved.map((srv) => {
            let h = srv.supabaseUrl;
            try {
              h = new URL(srv.supabaseUrl).hostname;
            } catch {}
            return (
              <div
                key={srv.supabaseUrl}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px]"
                style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-subtle)' }}
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{srv.name}</div>
                  <div className="mono-font text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>{h}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRemoveSaved(srv.supabaseUrl)}
                    className="h-6 px-2 rounded-[6px] inline-flex items-center gap-1 text-[10.5px] font-medium cursor-pointer hover:bg-white/10"
                    style={{ color: '#F87171' }}
                  >
                    <Trash2 size={11} /> Remove
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSwitchSaved(srv)}
                    className="h-6 px-2.5 rounded-[6px] text-[10.5px] font-semibold cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    Switch
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={disconnectConfirmOpen}
        onOpenChange={setDisconnectConfirmOpen}
        title="Disconnect Server?"
        description={`This signs you out and clears "${cfg.name}" from this PC. Your account and server data remain completely safe on Supabase, and your Saved Servers list stays ready for 1-click reconnect.`}
        cancelLabel="Cancel"
        confirmLabel="Disconnect"
        destructive
        onConfirm={() => void handleDisconnect()}
      />
    </div>
  );
}
