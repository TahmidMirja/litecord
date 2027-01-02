// First-Run "Connect Your Own Server" Wizard (Bring Your Own Backend — 100% Open-Source & Self-Hostable).
// 3 Clear Paths:
//   1) Join a Friend's Server (1-Click Invite Code: litecord-cfg:...)
//   2) Connect Your Own Supabase (URL + Public Anon Key, zero LiveKit secrets in client!)
//   3) Use Offline / Local LAN Mode (Zero server / internet required)
// Global button order: Reset/Cancel/Back LEFT · Test/Connect/Continue RIGHT.
import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Server,
  ShieldCheck,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { BrandMark } from '../../components/ui/BrandMark';
import {
  decodeServerInviteCode,
  saveServerConfig,
  setStandaloneOfflineMode,
  testServerConnection,
  validateServerConfig,
  type ServerConfig,
} from '../../lib/serverConfig';
import { resetSupabaseClient } from '../../lib/supabase';
import { openSafeUrl } from '../../lib/tauri';

export interface ServerSetupWizardProps {
  onConnected: (config: ServerConfig) => void;
  onEnterOffline: () => void;
}

const SELF_HOST_GUIDE_URL = 'https://github.com/TahmidMirja/litecord/blob/main/SELF_HOST_GUIDE.md';

export function ServerSetupWizard({ onConnected, onEnterOffline }: ServerSetupWizardProps) {
  const [tab, setTab] = useState<'invite' | 'custom' | 'offline'>('invite');

  // Tab 1: 1-Click Friend Invite Code
  const [inviteCode, setInviteCode] = useState('');

  // Tab 2: Custom Supabase
  const [serverName, setServerName] = useState('');
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseAnonKey, setSupabaseAnonKey] = useState('');

  // Shared status
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testOk, setTestOk] = useState<string | null>(null);

  const decodedPreview = inviteCode.trim() ? decodeServerInviteCode(inviteCode) : null;

  const resetForm = () => {
    setInviteCode('');
    setServerName('');
    setSupabaseUrl('');
    setSupabaseAnonKey('');
    setError(null);
    setTestOk(null);
  };

  const handleConnectInvite = async () => {
    setError(null);
    setTestOk(null);
    const decoded = decodeServerInviteCode(inviteCode);
    if (!decoded.ok) {
      setError(decoded.error);
      return;
    }
    setTesting(true);
    const check = await testServerConnection(decoded.config.supabaseUrl, decoded.config.supabaseAnonKey);
    setTesting(false);
    if (!check.ok) {
      setError(check.error || 'Could not reach server.');
      return;
    }
    setSaving(true);
    try {
      const saved = await saveServerConfig(decoded.config);
      resetSupabaseClient();
      onConnected(saved);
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
      setTestOk(`Connected successfully (${check.latencyMs} ms)! Ready to continue.`);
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
      const saved = await saveServerConfig(validated.config);
      resetSupabaseClient();
      onConnected(saved);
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
        className="w-full max-w-[600px] rounded-[18px] p-6 space-y-5"
        style={{
          backgroundColor: 'rgba(20, 23, 30, 0.92)',
          border: '1px solid rgba(255, 255, 255, 0.09)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.55)',
          backdropFilter: 'blur(18px)',
        }}
      >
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

        {/* 3-Path Selector */}
        <div
          role="tablist"
          aria-label="Setup method"
          className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1.5 rounded-[12px]"
          style={{ backgroundColor: 'rgba(10, 12, 16, 0.7)', border: '1px solid rgba(255,255,255,0.06)' }}
        >
          {([
            { id: 'invite', label: 'Friend Invite Code', sub: '1-Click Join', icon: KeyRound },
            { id: 'custom', label: 'Your Own Supabase', sub: 'Self-Host Free', icon: Server },
            { id: 'offline', label: 'Offline / Local LAN', sub: 'No Server Needed', icon: WifiOff },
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
                className="lc-press px-3 py-2.5 rounded-[9px] text-left cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? 'rgba(79,125,243,0.16)' : 'transparent',
                  border: active ? '1px solid rgba(79,125,243,0.42)' : '1px solid transparent',
                }}
              >
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: active ? '#EEF0F4' : '#B6BDCB' }}>
                  <Icon size={14} style={{ color: active ? '#6D93F6' : '#7D8596' }} />
                  <span className="truncate">{item.label}</span>
                </div>
                <div className="text-[10.5px] mt-0.5 pl-5" style={{ color: '#7D8596' }}>{item.sub}</div>
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        {tab === 'invite' && (
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <label htmlFor="setup-invite-input" className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Paste 1-Click Server Setup Code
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
                placeholder="litecord-cfg:eyJuYW1lIjoiTXkgU3F1YWQiLCJzdXBhYmFzZVVybCI6Imh0dHBzOi8vLi4uIn0"
                className="mono-font w-full px-3 py-2.5 rounded-[10px] text-[12px] resize-none focus:outline-none focus:border-[#4F7DF3]"
                style={{
                  backgroundColor: 'rgba(10, 12, 16, 0.8)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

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
                disabled={testing || saving || !decodedPreview?.ok}
                onClick={() => void handleConnectInvite()}
                className="lc-press inline-flex items-center gap-2 h-9 px-4 rounded-[9px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-45"
                style={{ backgroundColor: 'var(--accent, #4F7DF3)', color: '#FFFFFF' }}
              >
                {(testing || saving) && <Loader2 size={14} className="animate-spin" />}
                <span>Connect to Server</span>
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
              <input
                id="setup-server-name"
                type="text"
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
              <input
                id="setup-supabase-url"
                type="url"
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
                Supabase Public Anon Key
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
                placeholder="eyJhbGci... (public anon / publishable key ONLY)"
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
                  onClick={() => void openSafeUrl(SELF_HOST_GUIDE_URL)}
                  className="inline-flex items-center gap-0.5 underline text-[#93B4FF] cursor-pointer"
                >
                  SELF_HOST_GUIDE.md <ExternalLink size={10} />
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
                <li><strong>Local LAN Mode</strong> — Discover PCs on the same Wi-Fi/hotspot with 4-digit PIN chat &amp; 25 MB file drop</li>
                <li><strong>Whiteboard Studio</strong> — Infinite canvas, shapes, sticky notes &amp; PNG/SVG export</li>
                <li><strong>Offline Scratchpad Notes</strong> — Markdown &amp; Bangla/English auto-saved locally</li>
                <li><strong>Mini-Games &amp; Pomodoro</strong> — Typing Test (EN/BN), 2048, Tic-Tac-Toe AI &amp; Focus Timer</li>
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
    </div>
  );
}
