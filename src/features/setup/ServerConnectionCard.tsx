// Admin "Copy 1-Click Friend Invite Code" (plain OR AES-GCM-256 password-locked)
// & "Saved Servers Quick-Switcher" / "Switch / Disconnect Server" controls.
// Used inside Settings -> My Account and compactly on the Login screen footer.
import { useState } from 'react';
import { Check, Copy, Lock, LogOut, Server, Trash2 } from 'lucide-react';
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
import { useAppStore } from '../../stores/useAppStore';

export function ServerConnectionCard({ compact = false }: { compact?: boolean }) {
  const addToast = useAppStore((s) => s.addToast);
  const cfg = getEffectiveServerConfig();
  const source = getServerConfigSource();
  const [copied, setCopied] = useState(false);
  const [protectWithPass, setProtectWithPass] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [savedServers, setSavedServers] = useState<SavedServerEntry[]>(() => listSavedServers());

  if (!cfg) return null;

  let host = cfg.supabaseUrl;
  try {
    host = new URL(cfg.supabaseUrl).hostname;
  } catch {}

  const handleCopyInvite = async () => {
    setBusy(true);
    try {
      let code: string;
      if (protectWithPass) {
        if (passphrase.trim().length < 4) {
          addToast('Enter a passphrase (at least 4 characters) first.');
          setBusy(false);
          return;
        }
        code = await encodeLockedServerInviteCode(cfg, passphrase);
        await navigator.clipboard.writeText(code);
        addToast('Copied Password-Locked Server Code (AES-GCM-256)!');
      } else {
        code = encodeServerInviteCode(cfg);
        await navigator.clipboard.writeText(code);
        addToast('Copied 1-Click Friend Invite Code (URL + Publishable Key only)!');
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not copy invite code.');
    } finally {
      setBusy(false);
    }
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
          onClick={() => void handleCopyInvite()}
          className="inline-flex items-center gap-1 underline hover:text-[var(--text-primary)] cursor-pointer"
        >
          {copied ? <Check size={11} style={{ color: '#4ADE80' }} /> : <Copy size={11} />}
          <span>{copied ? 'Copied Invite!' : 'Copy Invite Code'}</span>
        </button>
        <span>·</span>
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          className="underline hover:text-[var(--text-primary)] cursor-pointer"
        >
          Switch Server
        </button>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Switch or Disconnect Server?"
          description={`This clears "${cfg.name}" from this PC and returns to the Server Setup Wizard. Your account & server data remain completely safe.`}
          cancelLabel="Cancel"
          confirmLabel="Switch Server"
          destructive
          onConfirm={() => void handleDisconnect()}
        />
      </div>
    );
  }

  const otherSaved = savedServers.filter((s) => s.supabaseUrl !== cfg.supabaseUrl);

  return (
    <div
      className="p-4 rounded-[12px] space-y-3"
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

      <p className="text-[11.5px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
        Share a <strong>1-Click Friend Invite Code</strong> for instant joining, or toggle <strong>Protect with Passphrase</strong> to create an encrypted personal backup code (AES-GCM-256). Never includes Secret, service_role, or LiveKit keys.
      </p>

      {/* Passphrase Lock Toggle */}
      <div
        className="p-2.5 rounded-[9px] space-y-2"
        style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
            <Lock size={13} style={{ color: protectWithPass ? 'var(--accent)' : 'var(--text-muted)' }} />
            <span>Protect with Passphrase</span>
          </div>
          <LcSwitch
            checked={protectWithPass}
            onCheckedChange={(v) => {
              setProtectWithPass(v);
              setCopied(false);
            }}
            ariaLabel="Protect invite code with passphrase"
          />
        </div>
        {protectWithPass && (
          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Enter passphrase (min 4 chars) to encrypt code…"
            className="w-full h-8 px-2.5 rounded-[7px] text-[12px] focus:outline-none focus:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-primary)',
            }}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer hover:bg-white/5"
          style={{ color: '#F87171', border: '1px solid rgba(218,55,60,0.3)' }}
        >
          <LogOut size={13} />
          <span>Switch / Disconnect Server</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleCopyInvite()}
          className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          {copied ? <Check size={13} /> : protectWithPass ? <Lock size={13} /> : <Copy size={13} />}
          <span>
            {copied
              ? 'Copied Code!'
              : protectWithPass
                ? 'Copy Password-Locked Code'
                : 'Copy 1-Click Friend Invite Code'}
          </span>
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
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Switch or Disconnect Server?"
        description={`This clears "${cfg.name}" from this PC and returns to the Server Setup Wizard. Your saved servers list stays ready for 1-click reconnect.`}
        cancelLabel="Cancel"
        confirmLabel="Switch Server"
        destructive
        onConfirm={() => void handleDisconnect()}
      />
    </div>
  );
}
