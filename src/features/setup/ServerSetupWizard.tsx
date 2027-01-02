// First-Run "Connect Your Own Server" Wizard (Bring Your Own Backend — 100% Open-Source & Self-Hostable).
// 3 Clear Paths:
//   1) Friend Invite Code (plain litecord-cfg:... OR password-locked litecord-locked:...)
//   2) Your Own Supabase (Full Private Instance + In-App SELF_HOST_GUIDE.md Modal)
//   3) Offline / Local LAN Mode (No account or internet required)
// Plus local Saved Servers Quick-Switcher!
// Global button order: Reset/Cancel/Back/Remove LEFT · Test/Unlock/Connect/Save RIGHT.
import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Loader2,
  Server,
  ShieldCheck,
  Trash2,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { BrandMark } from '../../components/ui/BrandMark';
import { SmoothInput } from '../../components/ui/SmoothCaret';
import {
  decodeLockedServerInviteCode,
  decodeServerInviteCode,
  encodeLockedServerInviteCode,
  encodeServerInviteCode,
  getEffectiveServerConfig,
  isLockedInviteCode,
  listSavedServers,
  removeSavedServer,
  saveServerConfig,
  setStandaloneOfflineMode,
  testServerConnection,
  validateServerConfig,
  type SavedServerEntry,
  type ServerConfig,
} from '../../lib/serverConfig';
import { resetSupabaseClient } from '../../lib/supabase';
import { SelfHostGuideModal } from './SelfHostGuideModal';

export interface ServerSetupWizardProps {
  onConnected: (config: ServerConfig) => void;
  onEnterOffline: () => void;
  /** When opened non-destructively from Switch Server, returns cleanly without wiping config/caches. */
  returnToServerName?: string | null;
  onCancelSwitch?: () => void;
}

export function ServerSetupWizard({
  onConnected,
  onEnterOffline,
  returnToServerName = null,
  onCancelSwitch,
}: ServerSetupWizardProps) {
  const [tab, setTab] = useState<'invite' | 'custom' | 'offline'>('invite');
  const [guideOpen, setGuideOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [sharePass, setSharePass] = useState('');
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const activeCfg = getEffectiveServerConfig();

  useEffect(() => {
    if (!returnToServerName || !onCancelSwitch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancelSwitch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [returnToServerName, onCancelSwitch]);

  // Saved Servers quick-switcher
  const [savedServers, setSavedServers] = useState<SavedServerEntry[]>(() => listSavedServers());

  // Tab 1: 1-Click Friend Invite Code (or Password-Locked Code)
  const [inviteCode, setInviteCode] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);

  // Tab 2: Custom Supabase
  const [serverName, setServerName] = useState('');
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseAnonKey, setSupabaseAnonKey] = useState('');

  // Shared status
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testOk, setTestOk] = useState<string | null>(null);

  const locked = isLockedInviteCode(inviteCode);
  const decodedPreview = inviteCode.trim() && !locked ? decodeServerInviteCode(inviteCode) : null;

  const resetForm = () => {
    setInviteCode('');
    setPassphrase('');
    setServerName('');
    setSupabaseUrl('');
    setSupabaseAnonKey('');
    setError(null);
    setTestOk(null);
  };

  const finalizeConnection = async (cfg: ServerConfig) => {
    const saved = await saveServerConfig(cfg);
    resetSupabaseClient();
    setSavedServers(listSavedServers());
    onConnected(saved);
  };

  const handleQuickConnectSaved = async (entry: SavedServerEntry) => {
    setError(null);
    setTestOk(null);
    setTesting(true);
    const check = await testServerConnection(entry.supabaseUrl, entry.supabaseAnonKey);
    setTesting(false);
    if (!check.ok) {
      setError(check.error || 'Could not reach saved server.');
      return;
    }
    setSaving(true);
    try {
      setTestOk(`Connected (${check.latencyMs} ms)!`);
      await finalizeConnection(entry);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not switch to saved server.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveSaved = async (url: string) => {
    const next = await removeSavedServer(url);
    setSavedServers(next);
  };

  const handleConnectInvite = async () => {
    setError(null);
    setTestOk(null);

    let targetConfig: ServerConfig;
    if (locked) {
      const unlocked = await decodeLockedServerInviteCode(inviteCode, passphrase);
      if (!unlocked.ok) {
        setError(unlocked.error);
        return;
      }
      targetConfig = unlocked.config;
    } else {
      const decoded = decodeServerInviteCode(inviteCode);
      if (!decoded.ok) {
        setError(decoded.error);
        return;
      }
      targetConfig = decoded.config;
    }

    setTesting(true);
    const check = await testServerConnection(targetConfig.supabaseUrl, targetConfig.supabaseAnonKey);
    setTesting(false);
    if (!check.ok) {
      setError(check.error || 'Could not reach server.');
      return;
    }
    setSaving(true);
    try {
      setTestOk(`Connected (${check.latencyMs} ms)!`);
      await finalizeConnection(targetConfig);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save server config.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestCustom = async () => {
    setError(null);
    setTestOk(null);
    setTesting(true);
    const check = await testServerConnection(supabaseUrl, supabaseAnonKey);
    setTesting(false);
    if (check.ok) {
      setTestOk(`Connected (${check.latencyMs} ms)! Ready to save & sign up.`);
    } else {
      setError(check.error || 'Connection test failed.');
    }
  };

  const handleConnectCustom = async () => {
    setError(null);
    setTestOk(null);
    const validated = validateServerConfig({
      name: serverName || 'My LiteCord Server',
      supabaseUrl,
      supabaseAnonKey,
    });
    if (!validated.ok) {
      setError(validated.error);
      return;
    }
    setSaving(true);
    try {
      const check = await testServerConnection(validated.config.supabaseUrl, validated.config.supabaseAnonKey);
      if (!check.ok) {
        setError(check.error || 'Connection test failed.');
        setSaving(false);
        return;
      }
      setTestOk(`Connected (${check.latencyMs} ms)!`);
      await finalizeConnection(validated.config);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save server config.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 pt-[28px] flex items-center justify-center p-4 overflow-y-auto lc-scroll"
      style={{
        background:
          'radial-gradient(ellipse 80% 55% at 50% 0%, rgba(79,125,243,0.14), transparent 60%), var(--surface-0, #0C0E12)',
        color: 'var(--text-primary, #EEF0F4)',
      }}
    >
      <div
        role="dialog"
        aria-label="Connect Your LiteCord Server"
        className="w-full max-w-[620px] rounded-[18px] p-6 space-y-5 my-auto"
        style={{
          backgroundColor: 'rgba(20, 23, 30, 0.92)',
          border: '1px solid rgba(255, 255, 255, 0.09)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.55)',
          backdropFilter: 'blur(18px)',
        }}
      >
        {/* Top-left non-destructive Back button when switching servers */}
        {returnToServerName && onCancelSwitch && (
          <div className="flex items-center justify-between -mt-1">
            <button
              type="button"
              data-testid="setup-back-to-server-top"
              onClick={onCancelSwitch}
              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer hover:bg-white/10"
              style={{ color: 'var(--text-secondary)', border: '1px solid rgba(255,255,255,0.1)' }}
            >
              <ArrowLeft size={13} />
              <span>Back to {returnToServerName}</span>
            </button>
          </div>
        )}

        {/* Header */}
        <div className="flex items-center gap-3.5">
          <BrandMark size={44} />
          <div className="min-w-0">
            <h1 className="text-[19px] font-semibold tracking-[-0.015em]">
              Connect Your Own Server
            </h1>
            <p className="text-[12.5px]" style={{ color: 'var(--text-secondary, #9CA3B2)' }}>
              LiteCord is 100% open-source &amp; free forever — bring your own free Supabase backend, join a friend in 1 click, or run offline over Local LAN.
            </p>
          </div>
        </div>

        {/* Saved Servers Quick-Switcher */}
        {savedServers.length > 0 && (
          <div
            data-testid="saved-servers-list"
            className="p-3 rounded-[12px] space-y-2"
            style={{ backgroundColor: 'rgba(10, 12, 16, 0.6)', border: '1px solid rgba(255,255,255,0.08)' }}
          >
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.05em]" style={{ color: '#8A93A6' }}>
              Saved Servers ({savedServers.length})
            </div>
            <div className="space-y-1.5 max-h-[120px] overflow-y-auto lc-scroll pr-1">
              {savedServers.map((srv) => {
                let host = srv.supabaseUrl;
                try {
                  host = new URL(srv.supabaseUrl).hostname;
                } catch {}
                return (
                  <div
                    key={srv.supabaseUrl}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px]"
                    style={{ backgroundColor: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold truncate">{srv.name}</div>
                      <div className="mono-font text-[10.5px] truncate" style={{ color: '#7D8596' }}>{host}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={testing || saving}
                        onClick={() => void handleRemoveSaved(srv.supabaseUrl)}
                        aria-label={`Remove ${srv.name}`}
                        className="lc-press inline-flex items-center gap-1 h-7 px-2 rounded-[6px] text-[11px] font-medium cursor-pointer hover:bg-white/10"
                        style={{ color: '#F87171', border: '1px solid rgba(218,55,60,0.28)' }}
                      >
                        <Trash2 size={11} />
                        <span>Remove</span>
                      </button>
                      <button
                        type="button"
                        disabled={testing || saving}
                        onClick={() => void handleQuickConnectSaved(srv)}
                        className="lc-press h-7 px-3 rounded-[6px] text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                        style={{ backgroundColor: 'var(--accent, #4F7DF3)', color: '#FFFFFF' }}
                      >
                        Connect
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 3-Path Selector with clear micro-copy */}
        <div
          role="tablist"
          aria-label="Setup method"
          className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1.5 rounded-[12px]"
          style={{ backgroundColor: 'rgba(10, 12, 16, 0.7)', border: '1px solid rgba(255,255,255,0.06)' }}
        >
          {([
            {
              id: 'invite',
              label: 'Friend Invite Code',
              sub: '1-Click Join · Paste a friend or password-locked code → Login / Sign Up',
              icon: KeyRound,
            },
            {
              id: 'custom',
              label: 'Your Own Supabase',
              sub: 'Full Private Instance · Unlimited servers, accounts, voice & chat',
              icon: Server,
            },
            {
              id: 'offline',
              label: 'Offline / Local LAN',
              sub: 'No Account or Internet · Same Wi-Fi/hotspot 4-digit PIN chat & file drop',
              icon: WifiOff,
            },
          ] as const).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`setup-tab-${item.id}`}
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                  setTestOk(null);
                }}
                className="lc-press px-3 py-2.5 rounded-[9px] text-left cursor-pointer transition-colors flex flex-col gap-1"
                style={{
                  backgroundColor: active ? 'rgba(79,125,243,0.16)' : 'transparent',
                  border: active ? '1px solid rgba(79,125,243,0.42)' : '1px solid transparent',
                }}
              >
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: active ? '#EEF0F4' : '#B6BDCB' }}>
                  <Icon size={14} style={{ color: active ? '#6D93F6' : '#7D8596' }} className="shrink-0" />
                  <span className="truncate">{item.label}</span>
                </div>
                <div className="text-[10.5px] leading-snug" style={{ color: '#8A93A6' }}>{item.sub}</div>
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        {tab === 'invite' && (
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <label htmlFor="setup-invite-input" className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Paste 1-Click Server Setup Code <span style={{ color: '#7D8596' }}>(litecord-cfg:... or litecord-locked:...)</span>
              </label>
              <textarea
                id="setup-invite-input"
                data-testid="setup-invite-input"
                rows={3}
                value={inviteCode}
                onChange={(e) => {
                  setInviteCode(e.target.value);
                  setError(null);
                  setTestOk(null);
                }}
                placeholder="litecord-cfg:... or litecord-locked:..."
                className="mono-font w-full px-3 py-2.5 rounded-[10px] text-[12px] resize-none focus:outline-none focus:border-[#4F7DF3]"
                style={{
                  backgroundColor: 'rgba(10, 12, 16, 0.8)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {/* Auto-revealed Passphrase field for litecord-locked: codes */}
            {locked && (
              <div
                data-testid="locked-passphrase-box"
                className="p-3 rounded-[10px] space-y-2"
                style={{ backgroundColor: 'rgba(79,125,243,0.1)', border: '1px solid rgba(79,125,243,0.34)' }}
              >
                <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: '#93B4FF' }}>
                  <Lock size={13} />
                  <span>Password-Locked Server Code Detected (AES-GCM-256)</span>
                </div>
                <div className="relative">
                  <SmoothInput
                    type={showPassphrase ? 'text' : 'password'}
                    wrapperClassName="w-full"
                    data-testid="locked-passphrase-input"
                    value={passphrase}
                    onChange={(e) => {
                      setPassphrase(e.target.value);
                      setError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && passphrase.trim().length >= 4) void handleConnectInvite();
                    }}
                    placeholder="Enter passphrase to decrypt & connect…"
                    className="w-full h-9 pl-3 pr-9 rounded-[8px] text-[12.5px] focus:outline-none focus:border-[#4F7DF3]"
                    style={{
                      backgroundColor: 'rgba(10, 12, 16, 0.85)',
                      border: '1px solid rgba(255,255,255,0.14)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassphrase((v) => !v)}
                    aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded cursor-pointer hover:bg-white/10"
                    style={{ color: '#9CA3B2' }}
                  >
                    {showPassphrase ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
              </div>
            )}

            {decodedPreview && (
              decodedPreview.ok ? (
                <div
                  className="px-3.5 py-2.5 rounded-[10px] flex items-center justify-between gap-2 text-[12px]"
                  style={{ backgroundColor: 'rgba(35,165,89,0.12)', border: '1px solid rgba(35,165,89,0.32)' }}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#4ADE80] truncate">{decodedPreview.config.name}</div>
                    <div className="mono-font text-[11px] truncate" style={{ color: '#9CA3B2' }}>
                      {new URL(decodedPreview.config.supabaseUrl).hostname}
                    </div>
                  </div>
                  <CheckCircle2 size={16} style={{ color: '#4ADE80' }} className="shrink-0" />
                </div>
              ) : (
                <div className="px-3 py-2 rounded-[9px] flex items-center gap-2 text-[11.5px]" style={{ backgroundColor: 'rgba(218,55,60,0.12)', color: '#F87171', border: '1px solid rgba(218,55,60,0.3)' }}>
                  <XCircle size={14} className="shrink-0" />
                  <span>{decodedPreview.error}</span>
                </div>
              )
            )}

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={resetForm}
                className="lc-press h-9 px-3.5 rounded-[9px] text-[12.5px] font-medium cursor-pointer hover:bg-white/5"
                style={{ color: 'var(--text-secondary)', border: '1px solid rgba(255,255,255,0.08)' }}
              >
                Reset
              </button>
              <button
                type="button"
                data-testid="setup-invite-connect"
                disabled={testing || saving || (locked ? passphrase.trim().length < 4 : !decodedPreview?.ok)}
                onClick={() => void handleConnectInvite()}
                className="lc-press inline-flex items-center gap-2 h-9 px-4 rounded-[9px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-45"
                style={{ backgroundColor: 'var(--accent, #4F7DF3)', color: '#FFFFFF' }}
              >
                {(testing || saving) && <Loader2 size={14} className="animate-spin" />}
                <span>{locked ? 'Unlock & Connect' : 'Connect to Server'}</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'custom' && (
          <div className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="setup-server-name" className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Server Display Name
              </label>
              <SmoothInput
                id="setup-server-name"
                type="text"
                wrapperClassName="w-full"
                value={serverName}
                onChange={(e) => setServerName(e.target.value)}
                placeholder="e.g. Squad HQ"
                className="w-full h-9 px-3 rounded-[9px] text-[13px] focus:outline-none focus:border-[#4F7DF3]"
                style={{ backgroundColor: 'rgba(10,12,16,0.8)', border: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-primary)' }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="setup-supabase-url" className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Supabase Project URL
              </label>
              <SmoothInput
                id="setup-supabase-url"
                type="url"
                wrapperClassName="w-full"
                value={supabaseUrl}
                onChange={(e) => {
                  setSupabaseUrl(e.target.value);
                  setTestOk(null);
                  setError(null);
                }}
                placeholder="https://your-project-ref.supabase.co"
                className="mono-font w-full h-9 px-3 rounded-[9px] text-[12px] focus:outline-none focus:border-[#4F7DF3]"
                style={{ backgroundColor: 'rgba(10,12,16,0.8)', border: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-primary)' }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="setup-supabase-key" className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Supabase Publishable Key (or Legacy Anon Key)
              </label>
              <textarea
                id="setup-supabase-key"
                rows={2}
                value={supabaseAnonKey}
                onChange={(e) => {
                  setSupabaseAnonKey(e.target.value);
                  setTestOk(null);
                  setError(null);
                }}
                placeholder="sb_publishable_... (from Connect or Settings -> API Keys)"
                className="mono-font w-full px-3 py-2 rounded-[9px] text-[11.5px] resize-none focus:outline-none focus:border-[#4F7DF3]"
                style={{ backgroundColor: 'rgba(10,12,16,0.8)', border: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-primary)' }}
              />
            </div>

            <div
              className="px-3 py-2 rounded-[9px] flex items-start gap-2 text-[11.5px] leading-snug"
              style={{ backgroundColor: 'rgba(79,125,243,0.1)', border: '1px solid rgba(79,125,243,0.28)', color: '#B6C7F5' }}
            >
              <ShieldCheck size={14} className="shrink-0 mt-0.5" style={{ color: '#6D93F6' }} />
              <span>
                <strong>LiveKit keys NEVER go in the desktop app.</strong> Put <code>LIVEKIT_URL</code>, <code>LIVEKIT_API_KEY</code>, and <code>LIVEKIT_API_SECRET</code> inside Supabase Edge Function Secrets.{' '}
                <button
                  type="button"
                  data-testid="open-self-host-guide"
                  onClick={() => setGuideOpen(true)}
                  className="inline-flex items-center gap-0.5 underline text-[#93B4FF] hover:text-white cursor-pointer font-medium"
                >
                  SELF_HOST_GUIDE.md
                </button>
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={resetForm}
                className="lc-press h-9 px-3.5 rounded-[9px] text-[12.5px] font-medium cursor-pointer hover:bg-white/5"
                style={{ color: 'var(--text-secondary)', border: '1px solid rgba(255,255,255,0.08)' }}
              >
                Reset
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={testing || saving || !supabaseUrl.trim() || !supabaseAnonKey.trim()}
                  onClick={() => void handleTestCustom()}
                  className="lc-press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[9px] text-[12.5px] font-medium cursor-pointer disabled:opacity-45 hover:bg-white/5"
                  style={{ color: 'var(--text-primary)', border: '1px solid rgba(255,255,255,0.14)' }}
                >
                  {testing && <Loader2 size={13} className="animate-spin" />}
                  <span>Test Connection</span>
                </button>
                <button
                  type="button"
                  disabled={testing || saving || !supabaseUrl.trim() || !supabaseAnonKey.trim()}
                  onClick={() => void handleConnectCustom()}
                  className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[9px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent, #4F7DF3)', color: '#FFFFFF' }}
                >
                  {saving && <Loader2 size={13} className="animate-spin" />}
                  <span>Save &amp; Connect</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'offline' && (
          <div className="space-y-4">
            <div
              className="p-4 rounded-[12px] space-y-2"
              style={{ backgroundColor: 'rgba(10, 12, 16, 0.72)', border: '1px solid rgba(255,255,255,0.07)' }}
            >
              <div className="text-[13.5px] font-semibold">Zero Account · Zero Internet · Zero Server</div>
              <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Jump straight into LiteCord&apos;s built-in Offline Workspace:
              </p>
              <ul className="text-[12px] space-y-1 pl-4 list-disc" style={{ color: '#B6BDCB' }}>
                <li><strong>Local LAN Mode</strong> — Same Wi-Fi/hotspot 4-digit PIN chat &amp; 25 MB file drop</li>
                <li><strong>Whiteboard Studio</strong> — Infinite canvas, auto-saved locally, PNG/SVG/JSON export</li>
                <li><strong>Offline Scratchpad Notes</strong> — Markdown &amp; Bangla/English auto-saved locally</li>
                <li><strong>Mini-Games &amp; Focus</strong> — Typing Test (EN/BN), 2048, Tic-Tac-Toe AI &amp; persistent scores</li>
              </ul>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setTab('invite')}
                className="lc-press h-9 px-3.5 rounded-[9px] text-[12.5px] font-medium cursor-pointer hover:bg-white/5"
                style={{ color: 'var(--text-secondary)', border: '1px solid rgba(255,255,255,0.08)' }}
              >
                Back
              </button>
              <button
                type="button"
                data-testid="setup-enter-offline"
                onClick={() => {
                  setStandaloneOfflineMode(true);
                  onEnterOffline();
                }}
                className="lc-press inline-flex items-center gap-2 h-9 px-4 rounded-[9px] text-[12.5px] font-semibold cursor-pointer"
                style={{ backgroundColor: '#23A559', color: '#FFFFFF' }}
              >
                <WifiOff size={14} />
                <span>Continue Offline / LAN Mode</span>
              </button>
            </div>
          </div>
        )}

        {/* Collapsible Share or Lock Your Server Code helper (Phase 5) */}
        {(activeCfg || (supabaseUrl.trim() && supabaseAnonKey.trim())) && (
          <div
            className="rounded-[10px] overflow-hidden"
            style={{ backgroundColor: 'rgba(10,12,16,0.5)', border: '1px solid rgba(255,255,255,0.08)' }}
          >
            <button
              type="button"
              onClick={() => setShareOpen((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 text-[11.5px] font-medium cursor-pointer hover:bg-white/5"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span className="inline-flex items-center gap-1.5">
                <Lock size={12} style={{ color: '#6D93F6' }} />
                <span>Share or Lock Your Server Code</span>
              </span>
              <ChevronDown size={13} className={`transition-transform ${shareOpen ? 'rotate-180' : ''}`} />
            </button>
            {shareOpen && (
              <div className="px-3 pb-3 pt-1 space-y-2 text-[11.5px]">
                <SmoothInput
                  type="password"
                  wrapperClassName="w-full"
                  value={sharePass}
                  onChange={(e) => setSharePass(e.target.value)}
                  placeholder="Optional passphrase (min 6 chars) for encrypted backup code…"
                  className="w-full h-8 px-2.5 rounded-[7px] text-[11.5px]"
                  style={{ backgroundColor: 'rgba(10,12,16,0.85)', border: '1px solid rgba(255,255,255,0.12)', color: 'var(--text-primary)' }}
                />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = activeCfg ?? (supabaseUrl && supabaseAnonKey ? { name: serverName || 'My LiteCord Server', supabaseUrl, supabaseAnonKey } : null);
                      if (!target) return;
                      const v = validateServerConfig(target);
                      if (!v.ok) { setShareStatus(v.error); return; }
                      void navigator.clipboard.writeText(encodeServerInviteCode(v.config)).then(() => setShareStatus('Copied 1-Click Friend Code!'));
                    }}
                    className="h-7 px-2.5 rounded-[6px] text-[11px] font-medium cursor-pointer hover:bg-white/10"
                    style={{ color: '#B6C7F5', border: '1px solid rgba(255,255,255,0.12)' }}
                  >
                    Copy 1-Click Code
                  </button>
                  <button
                    type="button"
                    disabled={sharePass.trim().length < 6}
                    onClick={() => {
                      const target = activeCfg ?? (supabaseUrl && supabaseAnonKey ? { name: serverName || 'My LiteCord Server', supabaseUrl, supabaseAnonKey } : null);
                      if (!target) return;
                      const v = validateServerConfig(target);
                      if (!v.ok) { setShareStatus(v.error); return; }
                      void encodeLockedServerInviteCode(v.config, sharePass.trim())
                        .then((code) => navigator.clipboard.writeText(code))
                        .then(() => setShareStatus('Copied AES-GCM-256 Locked Code!'));
                    }}
                    className="h-7 px-2.5 rounded-[6px] text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                    style={{ backgroundColor: 'var(--accent, #4F7DF3)', color: '#FFFFFF' }}
                  >
                    Copy Locked Code
                  </button>
                </div>
                {shareStatus && <div className="text-[11px]" style={{ color: '#4ADE80' }}>{shareStatus}</div>}
              </div>
            )}
          </div>
        )}

        {/* Bottom-left non-destructive Back button when switching servers */}
        {returnToServerName && onCancelSwitch && (
          <div className="flex items-center justify-start pt-1" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <button
              type="button"
              data-testid="setup-back-to-server-bottom"
              onClick={onCancelSwitch}
              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer hover:bg-white/10"
              style={{ color: 'var(--text-primary)', border: '1px solid rgba(255,255,255,0.12)' }}
            >
              <ArrowLeft size={13} />
              <span>Back to {returnToServerName}</span>
            </button>
          </div>
        )}

        {/* Shared Error / Success banners */}
        {error && (
          <div className="px-3 py-2 rounded-[9px] flex items-center gap-2 text-[12px]" style={{ backgroundColor: 'rgba(218,55,60,0.12)', color: '#F87171', border: '1px solid rgba(218,55,60,0.32)' }}>
            <XCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {testOk && (
          <div className="px-3 py-2 rounded-[9px] flex items-center gap-2 text-[12px]" style={{ backgroundColor: 'rgba(35,165,89,0.12)', color: '#4ADE80', border: '1px solid rgba(35,165,89,0.32)' }}>
            <CheckCircle2 size={14} className="shrink-0" />
            <span>{testOk}</span>
          </div>
        )}
      </div>

      {guideOpen && <SelfHostGuideModal onClose={() => setGuideOpen(false)} />}
    </div>
  );
}
