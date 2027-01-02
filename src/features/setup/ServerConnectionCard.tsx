// Admin "Copy 1-Click Friend Invite Code" & "Switch / Disconnect Server" controls.
// Used inside Settings -> My Account and compactly on the Login screen footer.
import { useState } from 'react';
import { Check, Copy, LogOut, Server } from 'lucide-react';
import {
  clearServerConfig,
  encodeServerInviteCode,
  getEffectiveServerConfig,
  getServerConfigSource,
} from '../../lib/serverConfig';
import { resetSupabaseClient, signOutUser } from '../../lib/supabase';
import { ConfirmDialog } from '../../components/ui/primitives';
import { useAppStore } from '../../stores/useAppStore';

export function ServerConnectionCard({ compact = false }: { compact?: boolean }) {
  const addToast = useAppStore((s) => s.addToast);
  const cfg = getEffectiveServerConfig();
  const source = getServerConfigSource();
  const [copied, setCopied] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (!cfg) return null;

  let host = cfg.supabaseUrl;
  try {
    host = new URL(cfg.supabaseUrl).hostname;
  } catch {}

  const handleCopyInvite = async () => {
    try {
      const code = encodeServerInviteCode(cfg);
      await navigator.clipboard.writeText(code);
      setCopied(true);
      addToast('Copied 1-Click Friend Invite Code (URL + public Anon Key only)!');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      addToast('Could not copy invite code.');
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
        Share your <strong>1-Click Friend Invite Code</strong> so friends connect instantly (contains only server name, URL, and public Anon Key — never LiveKit or service_role secrets).
      </p>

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
          onClick={() => void handleCopyInvite()}
          className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[12px] font-semibold cursor-pointer"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? 'Copied Invite Code!' : 'Copy 1-Click Friend Invite Code'}</span>
        </button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Switch or Disconnect Server?"
        description={`This clears "${cfg.name}" from this PC and returns to the Server Setup Wizard. You can reconnect anytime with your invite code or Supabase URL.`}
        cancelLabel="Cancel"
        confirmLabel="Switch Server"
        destructive
        onConfirm={() => void handleDisconnect()}
      />
    </div>
  );
}
