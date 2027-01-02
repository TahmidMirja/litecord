// 12-Category User Settings Modal (Radix Dialog + quick search + layoutId glide + Esc to close)
// 100% Free Forever — zero paywalls, zero window.confirm().
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { m } from 'motion/react';
import {
  Activity,
  Bell,
  Check,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Gauge,
  Globe,
  HardDrive,
  Info,
  Keyboard,
  Link2,
  Loader2,
  Lock,
  Mic,
  Palette,
  Play,
  Plus,
  Power,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ACCENT_PRESETS,
  BRAND,
  STREAM_PRESETS,
} from '../../config/brand';
import {
  SFX_EVENTS,
  SFX_EVENT_META,
  SFX_LABELS,
  getSfxSettings,
  previewSfx,
  resetSfxSettings,
  stopRingtone,
  subscribeSfxSettings,
  updateSfxSettings,
  type SfxCategory,
  type SfxSettings,
} from '../../lib/sfx';
import { getCurrentSessionUser, getSupabase, signOutUser } from '../../lib/supabase';
import {
  allowWebviewMediaPermissions,
  clearLocalCaches,
  getStorageSummary,
  isTauri,
  openSafeUrl,
  openWindowsMicSettings,
  openWindowsSoundSettings,
  quitApp,
  sendNativeNotification,
  type StorageSummaryDto,
} from '../../lib/tauri';
import {
  APP_VERSION,
  checkForAppUpdate,
  downloadAndInstallUpdate,
  restartAppToUpdate,
  type UpdateProgress,
} from '../../lib/updater';
import {
  ALL_FREE_THEMES,
  GLASS_OPACITY_MAX,
  GLASS_OPACITY_MIN,
  useAppStore,
} from '../../stores/useAppStore';
import { useVoiceStore, type StreamQualityId } from '../../stores/useVoiceStore';
import type { SettingsSection, UserStatus } from '../../types/models';
import { ProfileBannerEffect } from '../../components/effects/MotionEffects';
import { Avatar } from '../../components/ui/Avatar';
import { SmoothInput } from '../../components/ui/SmoothCaret';
import { StatusIcon } from '../../components/ui/StatusIcon';
import {
  THEME_TOGGLE_VARIANTS,
  ThemeToggleSvg,
  loadThemeToggleVariant,
  saveThemeToggleVariant,
  type ThemeToggleVariant,
} from '../../components/ui/ThemeToggleIcons';
import { ConfirmDialog, LcSlider, LcSwitch } from '../../components/ui/primitives';
import { AboutDeveloperTab, type UpdateCheckStatus } from '../about/AboutDeveloperTab';
import { AccountSwitcher } from '../auth/AccountSwitcher';
import { buildSafeDiagnosticsReport } from '../../lib/safeDiagnostics';
import { MfaSetupCard } from '../auth/MfaSetupCard';
import { SecurityQuestionCard } from '../auth/SecurityQuestionCard';
import { SessionsList } from '../auth/SessionsList';
import { ServerConnectionCard } from '../setup/ServerConnectionCard';
import { ProfileEffectsSection } from './ProfileEffectsSection';
import { CustomSoundsAndQuietCard } from './CustomSoundsAndQuietCard';
import { MicPresetsAndDuckingCard } from './MicPresetsAndDuckingCard';
import { AppLockSettingsCard } from '../lock/AppLockOverlay';
import { useCosmeticsStore } from '../../stores/useCosmeticsStore';

function CosmeticsVisibilityRow() {
  const showCosmetics = useCosmeticsStore((s) => s.showCosmetics);
  const setShowCosmetics = useCosmeticsStore((s) => s.setShowCosmetics);
  return (
    <Row
      title="Animated cosmetics & effects"
      description="Show avatar decorations, nameplates, profile effects, and frames. Turn OFF for minimal zero-overhead UI."
      control={<LcSwitch checked={showCosmetics} onCheckedChange={setShowCosmetics} ariaLabel="Toggle animated cosmetics" />}
    />
  );
}

function CacheCapSelector() {
  const [capMb, setCapMb] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('lc.cacheCapMb'));
      return v === 100 || v === 250 || v === 500 ? v : 250;
    } catch {
      return 250;
    }
  });
  const setCap = (val: number) => {
    setCapMb(val);
    try { localStorage.setItem('lc.cacheCapMb', String(val)); } catch {}
  };
  return (
    <Row
      title="Auto-prune media cache cap"
      description="Automatically trims older cached images, audio, and whiteboard snapshots once local storage crosses this cap. Live messages and sessions are never touched."
      control={
        <div className="flex items-center gap-1 p-1 rounded-[8px]" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
          {[100, 250, 500].map((mb) => {
            const active = capMb === mb;
            return (
              <button
                key={mb}
                type="button"
                onClick={() => setCap(mb)}
                className="lc-press h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--accent-ink)' : 'var(--text-secondary)',
                }}
              >
                {mb} MB
              </button>
            );
          })}
        </div>
      }
    />
  );
}

function ThemeToggleIconRow({
  isDark,
  onToggleLightDark,
}: {
  isDark: boolean;
  onToggleLightDark: () => void;
}) {
  const [variant, setVariant] = useState<ThemeToggleVariant>(() => loadThemeToggleVariant());
  return (
    <section
      aria-label="Theme toggle icon style"
      className="p-4 rounded-[10px] space-y-3"
      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
            Animated theme toggle icon
          </div>
          <div className="text-[12px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Pick a morphing SVG icon style and click it to toggle dark / light themes.
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleLightDark}
          aria-label={isDark ? 'Switch to Soft Daylight theme' : 'Switch to Obsidian Slate theme'}
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer shrink-0"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid var(--border-default)',
            color: 'var(--text-primary)',
          }}
        >
          <ThemeToggleSvg variant={variant} isDark={isDark} size={17} />
          <span>{isDark ? 'Dark' : 'Light'}</span>
        </button>
      </div>
      <div className="grid grid-cols-5 gap-2">
        {THEME_TOGGLE_VARIANTS.map((item) => {
          const active = variant === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setVariant(item.id);
                saveThemeToggleVariant(item.id);
                if (active) onToggleLightDark();
              }}
              aria-pressed={active}
              className="lc-press flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-[9px] text-[10.5px] font-medium cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              <ThemeToggleSvg variant={item.id} isDark={isDark} size={20} />
              <span className="truncate w-full text-center">{item.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

type AvailabilityOption = 'online' | 'idle' | 'dnd' | 'invisible' | 'offline';
type ConnectionProvider = 'youtube' | 'twitch' | 'steam' | 'github';
type FriendReqPref = 'everyone' | 'mutual' | 'none';

interface ConnectedAccountRow {
  id: string;
  user_id: string;
  provider: ConnectionProvider;
  handle: string;
  url: string | null;
  visible: boolean;
  created_at: string;
}

const NAV: { id: SettingsSection; label: string; group: string; keywords: string; icon: typeof User }[] = [
  { id: 'account', label: 'My Account', group: 'Account', keywords: 'profile email auth friend id mfa 2fa sessions switch sign out wizard', icon: User },
  { id: 'profile', label: 'Profile & Effects', group: 'Account', keywords: 'avatar bio banner username rename water ember aurora rain stardust frame ring nameplate server', icon: Sparkles },
  { id: 'privacy', label: 'Privacy & Safety', group: 'Account', keywords: 'dm messages friends activity visibility block sensitive media startup streamer mode developer copy id', icon: Lock },
  { id: 'connections', label: 'Connections & Apps', group: 'Account', keywords: 'youtube twitch steam github links apps integrations', icon: Link2 },
  { id: 'appearance', label: 'Appearance & Themes', group: 'App & Visuals', keywords: 'theme dark light obsidian glass frost carbon classic warm graphite accent density font bangla বাংলা language english 24h 12h time opacity', icon: Palette },
  { id: 'performance', label: 'Performance & Motion', group: 'App & Visuals', keywords: 'rich potato lite ultra reduced motion pause background cpu ram tray glass', icon: Gauge },
  { id: 'activity', label: 'Activity & Status', group: 'App & Visuals', keywords: 'status custom presence voice activity idle preview visibility', icon: Radio },
  { id: 'voice', label: 'Voice & Video', group: 'Voice & Audio', keywords: 'mic input output camera device test krisp noise echo agc ptt vad screen share 480p 720p 1080p source', icon: Mic },
  { id: 'notifications', label: 'Notifications & Sounds', group: 'Voice & Audio', keywords: 'desktop alert sound chime sfx studio volume ringtone incoming outgoing dnd mute preview channel', icon: Bell },
  { id: 'keybinds', label: 'Keybinds & Shortcuts', group: 'Voice & Audio', keywords: 'hotkey ptt mute deafen ctrl k shift esc shortcut', icon: Keyboard },
  { id: 'diagnostics', label: 'Data Export & Diagnostics', group: 'System', keywords: 'ping ram cpu mumbai export json cache clear updater storage', icon: Activity },
  { id: 'about', label: 'About & Developer', group: 'System', keywords: 'tahmid mirja orix automation update version region mumbai free', icon: Info },
];

const PROVIDERS: { id: ConnectionProvider; label: string; placeholder: string; hint: string; color: string }[] = [
  { id: 'youtube', label: 'YouTube', placeholder: '@channelhandle', hint: 'https://youtube.com/@...', color: '#E05D5D' },
  { id: 'twitch', label: 'Twitch', placeholder: 'twitch_username', hint: 'https://twitch.tv/...', color: '#8A70D6' },
  { id: 'steam', label: 'Steam', placeholder: 'steam_id', hint: 'https://steamcommunity.com/id/...', color: '#5E8EC2' },
  { id: 'github', label: 'GitHub', placeholder: 'github_username', hint: 'https://github.com/...', color: '#8D96A6' },
];

const STREAM_PRESET_CARDS: {
  id: StreamQualityId;
  label: string;
  resolution: string;
  fpsLabel: string;
  maxBitrateLabel: string;
  note: string;
}[] = [
  ...STREAM_PRESETS.map((p) => ({
    id: p.id as StreamQualityId,
    label: p.label,
    resolution: p.resolution,
    fpsLabel: `${p.fps} fps`,
    maxBitrateLabel: p.maxBitrateLabel,
    note: p.note,
  })),
  {
    id: 'source',
    label: 'Source · Original Resolution',
    resolution: 'Native',
    fpsLabel: '60 fps',
    maxBitrateLabel: 'Max / Source',
    note: 'Full native sharpness & frame rate — 100% free forever (higher bandwidth)',
  },
];

const SENSITIVE_MEDIA_KEY = 'lc.sensitiveMediaFilter';
const FRIEND_REQ_PREF_KEY = 'lc.friendReqPref';
const AGC_PREF_KEY = 'lc.agc';

const EXPORT_ALLOW_PREFIXES = ['lc.', 'litecord.sfx.v1', 'litecord.voicePrefs.v1', 'litecord.userVolumes.v1', 'litecord:pref:'];

function readLocalBool(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === 'true';
  } catch {
    return fallback;
  }
}

function readFriendReqPref(): FriendReqPref {
  try {
    const v = localStorage.getItem(FRIEND_REQ_PREF_KEY);
    return v === 'mutual' || v === 'none' ? v : 'everyone';
  } catch {
    return 'everyone';
  }
}

function validateHttpsUrl(raw: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 300) return { ok: false, error: 'URL must be 300 characters or fewer.' };
  if (!/^https:\/\//i.test(trimmed)) return { ok: false, error: 'URL must start with https://.' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return { ok: false, error: 'Only https:// links are allowed.' };
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, error: 'Enter a valid https:// URL.' };
  }
}

function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function Row({
  title,
  description,
  control,
}: {
  title: string;
  description: string;
  control: React.ReactNode;
}) {
  return (
    <div
      className="flex items-center justify-between gap-4 p-4 rounded-[10px]"
      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
    >
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>{title}</div>
        <div className="text-[12px] mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{description}</div>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

interface MicTestResources {
  stream: MediaStream;
  ctx: AudioContext;
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  rafId: number;
}

function GameModeAndOverlaySettings() {
  const autoGameMode = useVoiceStore((s) => s.autoGameMode);
  const manualGameMode = useVoiceStore((s) => s.manualGameMode);
  const gameModeActive = useVoiceStore((s) => s.gameModeActive);
  const overlayEnabled = useVoiceStore((s) => s.overlayEnabled);
  const overlayOpacity = useVoiceStore((s) => s.overlayOpacity);
  const setAutoGameMode = useVoiceStore((s) => s.setAutoGameMode);
  const setManualGameMode = useVoiceStore((s) => s.setManualGameMode);
  const setOverlayEnabledPref = useVoiceStore((s) => s.setOverlayEnabledPref);
  const setOverlayOpacity = useVoiceStore((s) => s.setOverlayOpacity);

  return (
    <div className="space-y-3 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
      <Row
        title={`Game Mode${gameModeActive ? ' (Active)' : ''}`}
        description="Manually pause UI animations, GIF auto-play & glass blur to free RAM and CPU while gaming."
        control={<LcSwitch checked={manualGameMode} onCheckedChange={setManualGameMode} ariaLabel="Toggle manual Game Mode" />}
      />
      <Row
        title="Auto-detect fullscreen games"
        description="Automatically activates Game Mode when another fullscreen game or app is focused (0% idle CPU)."
        control={<LcSwitch checked={autoGameMode} onCheckedChange={setAutoGameMode} ariaLabel="Toggle auto Game Mode" />}
      />
      <div className="p-4 rounded-[10px] space-y-3" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
              In-Game Mini Voice Overlay
            </div>
            <div className="text-[12px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Click-through Always-on-Top voice pills in Rich Mode. Toggle anytime with <code className="mono-font">Ctrl+Shift+O</code>.
            </div>
          </div>
          <LcSwitch checked={overlayEnabled} onCheckedChange={setOverlayEnabledPref} ariaLabel="Toggle in-game overlay" />
        </div>
        <div className="space-y-1.5 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center justify-between text-[12px]">
            <span style={{ color: 'var(--text-secondary)' }}>Overlay opacity</span>
            <span className="tabular-nums font-medium" style={{ color: 'var(--text-primary)' }}>{Math.round(overlayOpacity * 100)}%</span>
          </div>
          <LcSlider
            value={Math.round(overlayOpacity * 100)}
            min={35}
            max={100}
            step={5}
            disabled={!overlayEnabled}
            onValueChange={(v) => setOverlayOpacity(v / 100)}
            ariaLabel="Overlay opacity"
          />
        </div>
      </div>
    </div>
  );
}

function LowDataVoiceSettingRow() {
  const lowDataVoice = useVoiceStore((s) => s.lowDataVoice);
  const setLowDataVoice = useVoiceStore((s) => s.setLowDataVoice);
  return (
    <Row
      title="Low-Data Voice Mode (24 kbps · DTX)"
      description="Configures Opus to low bitrate mono with discontinuous transmission for slow Wi-Fi or mobile data."
      control={<LcSwitch checked={lowDataVoice} onCheckedChange={setLowDataVoice} ariaLabel="Toggle low-data voice mode" />}
    />
  );
}

function UiZoomScaleRow() {
  const [pct, setPct] = useState(() => {
    try {
      const n = Number(localStorage.getItem('litecord.uiZoom.v2') || '1.0');
      return Number.isFinite(n) ? Math.round(Math.min(1.35, Math.max(0.85, n)) * 100) : 100;
    } catch {
      return 100;
    }
  });

  useEffect(() => {
    const sync = (ev: Event) => {
      const val = (ev as CustomEvent<number>).detail;
      if (typeof val === 'number' && Number.isFinite(val)) {
        setPct(Math.round(Math.min(1.35, Math.max(0.85, val)) * 100));
      }
    };
    window.addEventListener('lc:ui-zoom', sync);
    return () => window.removeEventListener('lc:ui-zoom', sync);
  }, []);

  const step = (delta: number) => {
    const next = Math.min(135, Math.max(85, pct + delta));
    setPct(next);
    window.dispatchEvent(new CustomEvent('lc:ui-zoom', { detail: next / 100 }));
  };

  return (
    <div className="pt-3 space-y-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
      <div className="flex items-center justify-between gap-2 text-[13px]">
        <div>
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>App Zoom / Display Scale</span>
          <span className="block text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
            Native full-window zoom · Ctrl + Plus / Minus / 0
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => step(-5)}
            aria-label="Zoom out"
            className="lc-press w-7 h-7 rounded-[6px] text-[14px] font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
          >
            -
          </button>
          <button
            type="button"
            onClick={() => {
              setPct(100);
              window.dispatchEvent(new CustomEvent('lc:ui-zoom', { detail: 1.0 }));
            }}
            title="Reset to 100% default"
            className="lc-press h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold tabular-nums cursor-pointer"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}
          >
            {pct}%
          </button>
          <button
            type="button"
            onClick={() => step(5)}
            aria-label="Zoom in"
            className="lc-press w-7 h-7 rounded-[6px] text-[14px] font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SettingsModal() {
  const section = useAppStore((s) => s.settingsSection);
  const setSection = useAppStore((s) => s.setSettingsSection);
  const close = useAppStore((s) => s.closeSettings);

  const theme = useAppStore((s) => s.theme);
  const customAccent = useAppStore((s) => s.customAccent);
  const density = useAppStore((s) => s.density);
  const fontScale = useAppStore((s) => s.fontScale);
  const glassEnabled = useAppStore((s) => s.glassEnabled);
  const glassOpacity = useAppStore((s) => s.glassOpacity);
  const language = useAppStore((s) => s.language);
  const streamerMode = useAppStore((s) => s.streamerMode);
  const timeFormat24h = useAppStore((s) => s.timeFormat24h);
  const developerMode = useAppStore((s) => s.developerMode);
  const potatoMode = useAppStore((s) => s.potatoMode);
  const reducedMotionOverride = useAppStore((s) => s.reducedMotionOverride);
  const autoPauseUnfocused = useAppStore((s) => s.autoPauseUnfocused);
  const bannerStyle = useAppStore((s) => s.bannerStyle);
  const avatarFrame = useAppStore((s) => s.avatarFrame);
  const krispEnabled = useAppStore((s) => s.krispEnabled);
  const echoCancellation = useAppStore((s) => s.echoCancellation);
  const inputVolume = useAppStore((s) => s.inputVolume);
  const voiceMode = useAppStore((s) => s.voiceMode);
  const desktopNotifsEnabled = useAppStore((s) => s.desktopNotifsEnabled);
  const channelMuteDefault = useAppStore((s) => s.channelMuteDefault);
  const pttKey = useAppStore((s) => s.pttKey);
  const muteKey = useAppStore((s) => s.muteKey);
  const deafenKey = useAppStore((s) => s.deafenKey);
  const dmPermissions = useAppStore((s) => s.dmPermissions);
  const activityVisible = useAppStore((s) => s.activityVisible);
  const minimizeToTray = useAppStore((s) => s.minimizeToTray);
  const launchAtStartup = useAppStore((s) => s.launchAtStartup);
  const userStatus = useAppStore((s) => s.userStatus);
  const customStatusText = useAppStore((s) => s.customStatusText);
  const friends = useAppStore((s) => s.friends);
  const activeCall = useAppStore((s) => s.activeCall);
  const callConnectionLabel = useAppStore((s) => s.callConnectionLabel);
  const pingMs = useAppStore((s) => s.pingMs);
  const jitterMs = useAppStore((s) => s.jitterMs);
  const packetLoss = useAppStore((s) => s.packetLoss);
  const ramMb = useAppStore((s) => s.ramMb);
  const cpuPct = useAppStore((s) => s.cpuPct);
  const authUserId = useAppStore((s) => s.authUserId);
  const remoteProfile = useAppStore((s) => s.remoteProfile);

  const setTheme = useAppStore((s) => s.setTheme);
  const setCustomAccent = useAppStore((s) => s.setCustomAccent);
  const setDensity = useAppStore((s) => s.setDensity);
  const setFontScale = useAppStore((s) => s.setFontScale);
  const setGlassEnabled = useAppStore((s) => s.setGlassEnabled);
  const setGlassOpacity = useAppStore((s) => s.setGlassOpacity);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const setStreamerMode = useAppStore((s) => s.setStreamerMode);
  const setTimeFormat24h = useAppStore((s) => s.setTimeFormat24h);
  const setDeveloperMode = useAppStore((s) => s.setDeveloperMode);
  const setPotatoMode = useAppStore((s) => s.setPotatoMode);
  const setReducedMotionOverride = useAppStore((s) => s.setReducedMotionOverride);
  const setAutoPauseUnfocused = useAppStore((s) => s.setAutoPauseUnfocused);
  const setStreamPreset = useAppStore((s) => s.setStreamPreset);
  const setKrispEnabled = useAppStore((s) => s.setKrispEnabled);
  const setEchoCancellation = useAppStore((s) => s.setEchoCancellation);
  const setInputVolume = useAppStore((s) => s.setInputVolume);
  const setVoiceMode = useAppStore((s) => s.setVoiceMode);
  const setChimesEnabled = useAppStore((s) => s.setChimesEnabled);
  const setChimesVolume = useAppStore((s) => s.setChimesVolume);
  const setDesktopNotifsEnabled = useAppStore((s) => s.setDesktopNotifsEnabled);
  const setChannelMuteDefault = useAppStore((s) => s.setChannelMuteDefault);
  const setDmPermissions = useAppStore((s) => s.setDmPermissions);
  const setActivityVisible = useAppStore((s) => s.setActivityVisible);
  const applyHotkeys = useAppStore((s) => s.applyHotkeys);
  const disableHotkeys = useAppStore((s) => s.disableHotkeys);
  const setMinimizeToTray = useAppStore((s) => s.setMinimizeToTray);
  const setLaunchAtStartup = useAppStore((s) => s.setLaunchAtStartup);
  const setUserStatus = useAppStore((s) => s.setUserStatus);
  const setCustomStatusText = useAppStore((s) => s.setCustomStatusText);
  const setOnboardingOpen = useAppStore((s) => s.setOnboardingOpen);
  const unblockFriend = useAppStore((s) => s.unblockFriend);
  const addToast = useAppStore((s) => s.addToast);

  // Voice runtime store (real device IDs + 5 free stream presets)
  const selectedAudioInputId = useVoiceStore((s) => s.selectedAudioInputId);
  const selectedAudioOutputId = useVoiceStore((s) => s.selectedAudioOutputId);
  const selectedCameraId = useVoiceStore((s) => s.selectedCameraId);
  const streamQuality = useVoiceStore((s) => s.streamQuality);
  const liveParticipants = useVoiceStore((s) => s.participants);
  const setSelectedAudioInputId = useVoiceStore((s) => s.setSelectedAudioInputId);
  const setSelectedAudioOutputId = useVoiceStore((s) => s.setSelectedAudioOutputId);
  const setSelectedCameraId = useVoiceStore((s) => s.setSelectedCameraId);
  const setStreamQuality = useVoiceStore((s) => s.setStreamQuality);

  const meName = remoteProfile?.display_name || remoteProfile?.username || 'Member';
  const meUser = remoteProfile?.username || 'user';
  const meCode = remoteProfile?.friend_code || '';
  const meInitials = meName.trim().slice(0, 2).toUpperCase() || 'LC';
  const meAvatarUrl = remoteProfile?.avatar_url ?? null;
  const meBannerUrl = remoteProfile?.banner_url ?? null;
  const meBannerColor = remoteProfile?.banner_color || '#252A36';

  const [navSearch, setNavSearch] = useState('');
  const [sessionEmail, setSessionEmail] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const [availabilityChoice, setAvailabilityChoice] = useState<AvailabilityOption>(() =>
    remoteProfile?.preferred_status === 'invisible' ? 'invisible' : userStatus,
  );

  // Privacy state
  const [dmPermSaving, setDmPermSaving] = useState(false);
  const [dmPermMsg, setDmPermMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [sensitiveMediaFilter, setSensitiveMediaFilter] = useState(() => readLocalBool(SENSITIVE_MEDIA_KEY, true));
  const [friendReqPref, setFriendReqPref] = useState<FriendReqPref>(() => readFriendReqPref());
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  // Connections CRUD state
  const [connections, setConnections] = useState<ConnectedAccountRow[]>([]);
  const [connLoading, setConnLoading] = useState(false);
  const [connError, setConnError] = useState<string | null>(null);
  const [connProvider, setConnProvider] = useState<ConnectionProvider>('github');
  const [connHandle, setConnHandle] = useState('');
  const [connUrl, setConnUrl] = useState('');
  const [connVisible, setConnVisible] = useState(true);
  const [connBusy, setConnBusy] = useState(false);
  const [deleteConnTarget, setDeleteConnTarget] = useState<ConnectedAccountRow | null>(null);

  // Voice devices & real mic test state
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [agcEnabled, setAgcEnabled] = useState(() => readLocalBool(AGC_PREF_KEY, true));
  const [micTesting, setMicTesting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const micTestRef = useRef<MicTestResources | null>(null);
  const micTestSeqRef = useRef(0);

  // Studio SFX Engine state
  const [sfx, setSfx] = useState<SfxSettings>(() => getSfxSettings());
  const [previewingRing, setPreviewingRing] = useState<'incoming_call_ring' | 'outgoing_call_ring' | null>(null);
  const ringPreviewTimerRef = useRef<number | null>(null);

  const stopRingPreview = useCallback(() => {
    if (ringPreviewTimerRef.current !== null) {
      window.clearInterval(ringPreviewTimerRef.current);
      ringPreviewTimerRef.current = null;
    }
    stopRingtone();
    setPreviewingRing(null);
  }, []);

  // Keybinds drafts
  const [pttDraft, setPttDraft] = useState(pttKey);
  const [muteDraft, setMuteDraft] = useState(muteKey);
  const [deafenDraft, setDeafenDraft] = useState(deafenKey);
  const [hkMsg, setHkMsg] = useState<string | null>(null);

  // Activity quick custom status draft
  const [statusDraft, setStatusDraft] = useState(customStatusText);
  const [statusSaving, setStatusSaving] = useState(false);

  // Diagnostics & Updater state
  const [storageSummary, setStorageSummary] = useState<StorageSummaryDto | null>(null);
  const [storageLoading, setStorageLoading] = useState(false);
  const [clearCacheOpen, setClearCacheOpen] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateCheckStatus>('idle');
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);

  const blockedUsers = useMemo(
    () => friends.filter((f) => f.relation === 'blocked'),
    [friends],
  );

  // Load current session email for AccountSwitcher (non-sensitive display metadata only)
  useEffect(() => {
    let cancelled = false;
    if (!authUserId) {
      setSessionEmail('');
      return;
    }
    void getCurrentSessionUser().then((u) => {
      if (!cancelled) setSessionEmail(u?.email || '');
    });
    return () => { cancelled = true; };
  }, [authUserId]);

  useEffect(() => {
    setAvailabilityChoice(
      userStatus === 'offline'
        ? remoteProfile?.preferred_status === 'invisible'
          ? 'invisible'
          : 'offline'
        : userStatus,
    );
  }, [userStatus, remoteProfile?.preferred_status]);

  useEffect(() => {
    if (remoteProfile?.preferred_status === 'invisible' && userStatus === 'offline') {
      setAvailabilityChoice('invisible');
    }
  }, [remoteProfile?.id, remoteProfile?.preferred_status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setStatusDraft(customStatusText);
  }, [customStatusText]);

  // Subscribe to Studio SFX settings
  useEffect(() => {
    setSfx(getSfxSettings());
    return subscribeSfxSettings(setSfx);
  }, []);

  // Sync dm_permissions from public.profiles when opening Privacy section
  useEffect(() => {
    if (section !== 'privacy' || !authUserId) return;
    const sb = getSupabase();
    if (!sb) return;
    let cancelled = false;
    void sb
      .from('profiles')
      .select('dm_permissions')
      .eq('id', authUserId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        const raw = (data as { dm_permissions?: unknown }).dm_permissions;
        if (raw === 'everyone' || raw === 'friends' || raw === 'none') {
          setDmPermissions(raw);
        }
      });
    return () => { cancelled = true; };
  }, [section, authUserId, setDmPermissions]);

  // Load connected_accounts CRUD list
  const loadConnections = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !authUserId) {
      setConnections([]);
      return;
    }
    setConnLoading(true);
    setConnError(null);
    const { data, error } = await sb
      .from('connected_accounts')
      .select('id,user_id,provider,handle,url,visible,created_at')
      .eq('user_id', authUserId)
      .order('created_at', { ascending: true });
    setConnLoading(false);
    if (error) {
      setConnError(error.message || 'Could not load connected accounts.');
      return;
    }
    setConnections(Array.isArray(data) ? (data as ConnectedAccountRow[]) : []);
  }, [authUserId]);

  useEffect(() => {
    if (section === 'connections') {
      void loadConnections();
    }
  }, [section, loadConnections]);

  // Real media device enumeration
  const refreshMediaDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      setDeviceError('Media device enumeration is unavailable in this environment.');
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioInputs(devices.filter((d) => d.kind === 'audioinput'));
      setAudioOutputs(devices.filter((d) => d.kind === 'audiooutput'));
      setVideoInputs(devices.filter((d) => d.kind === 'videoinput'));
      setDeviceError(null);
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : 'Unable to list audio/video devices.');
    }
  }, []);

  useEffect(() => {
    if (section !== 'voice') return;
    void refreshMediaDevices();
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    const handler = () => void refreshMediaDevices();
    md.addEventListener('devicechange', handler);
    return () => {
      md.removeEventListener('devicechange', handler);
    };
  }, [section, refreshMediaDevices]);

  // Strict mic test teardown helper (cancels rAF, stops all tracks, closes AudioContext)
  const stopMicTest = useCallback(() => {
    micTestSeqRef.current += 1;
    const active = micTestRef.current;
    micTestRef.current = null;
    if (active) {
      window.cancelAnimationFrame(active.rafId);
      try { active.source.disconnect(); } catch { /* ignore */ }
      try { active.analyser.disconnect(); } catch { /* ignore */ }
      for (const track of active.stream.getTracks()) {
        try { track.stop(); } catch { /* ignore */ }
      }
      void active.ctx.close().catch(() => {});
    }
    setMicTesting(false);
    setMicLevel(0);
  }, []);

  // Automatically stop mic test & ringtone preview when switching tabs or unmounting
  useEffect(() => {
    if (section !== 'voice') {
      stopMicTest();
    }
    if (section !== 'notifications') {
      stopRingPreview();
    }
  }, [section, stopMicTest, stopRingPreview]);

  useEffect(() => {
    return () => {
      stopMicTest();
      stopRingPreview();
    };
  }, [stopMicTest, stopRingPreview]);

  const startMicTest = async () => {
    setMicError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone capture is not available in this environment.');
      return;
    }

    stopMicTest();
    const seq = ++micTestSeqRef.current;

    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    try {
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation,
        autoGainControl: agcEnabled,
        noiseSuppression: !potatoMode,
        ...(selectedAudioInputId ? { deviceId: { ideal: selectedAudioInputId } } : {}),
      };
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });

      if (micTestSeqRef.current !== seq) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) {
        for (const t of stream.getTracks()) t.stop();
        setMicError('Web Audio API is unavailable for live mic metering.');
        return;
      }

      ctx = new Ctor();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);

      const data = new Uint8Array(analyser.fftSize);
      const resources: MicTestResources = { stream, ctx, source, analyser, rafId: 0 };
      micTestRef.current = resources;
      setMicTesting(true);

      const tick = () => {
        if (micTestRef.current !== resources) return;
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const norm = (data[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / data.length);
        const scaled = Math.min(1, rms * 3.8 * (inputVolume / 100));
        setMicLevel(scaled);
        resources.rafId = window.requestAnimationFrame(tick);
      };
      resources.rafId = window.requestAnimationFrame(tick);

      // Refresh device list now that mic permission is granted (unlocks friendly labels)
      void refreshMediaDevices();
    } catch (err) {
      if (stream) {
        for (const t of stream.getTracks()) t.stop();
      }
      if (ctx) {
        void ctx.close().catch(() => {});
      }
      if (micTestSeqRef.current === seq) {
        setMicTesting(false);
        setMicLevel(0);
        setMicError(
          err instanceof Error
            ? err.message
            : 'Could not access microphone. Check Windows privacy permissions.',
        );
      }
    }
  };

  // Load storage summary when opening Diagnostics
  const loadStorageInfo = useCallback(async () => {
    setStorageLoading(true);
    try {
      const info = await getStorageSummary();
      setStorageSummary(info);
    } finally {
      setStorageLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section === 'diagnostics') {
      void loadStorageInfo();
    }
  }, [section, loadStorageInfo]);

  const handleCheckUpdate = async () => {
    setUpdateStatus('checking');
    setUpdateMessage(null);
    setUpdateProgress(null);
    const res = await checkForAppUpdate();
    if (res.state === 'available') {
      setUpdateStatus('available');
      setLatestVersion(res.update?.version ?? null);
      setUpdateMessage(res.message);
    } else if (res.state === 'up-to-date') {
      setUpdateStatus('up-to-date');
      setUpdateMessage(res.message);
    } else if (res.state === 'unconfigured') {
      setUpdateStatus('idle');
      setUpdateMessage(res.message);
    } else {
      setUpdateStatus('error');
      setUpdateMessage(res.message);
    }
  };

  const handleDownloadAndInstallUpdate = async () => {
    if (updateStatus === 'downloading' || updateStatus === 'installing') return;
    setUpdateStatus('downloading');
    setUpdateMessage(null);
    setUpdateProgress({ downloadedBytes: 0, totalBytes: null, percent: 0, phase: 'downloading' });
    const result = await downloadAndInstallUpdate(
      (progress) => {
        setUpdateProgress(progress);
        setUpdateStatus(progress.phase);
      },
      { autoRestart: true },
    );
    if (result === 'ready') {
      setUpdateStatus('ready');
    } else if (result === 'offline') {
      setUpdateStatus('error');
      setUpdateMessage('Could not download update while offline.');
    } else if (result !== 'available') {
      setUpdateStatus('error');
      setUpdateMessage('Update download failed. Please try again or install manually.');
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    stopMicTest();
    try {
      await clearLocalCaches().catch(() => {});
      await signOutUser();
      close();
    } finally {
      setLoggingOut(false);
    }
  };

  const handleSelectAvailability = (opt: AvailabilityOption) => {
    setAvailabilityChoice(opt);
    const mapped: UserStatus = opt === 'invisible' ? 'offline' : opt;
    setUserStatus(mapped);
  };

  const handleDmPermissionsChange = async (next: 'everyone' | 'friends' | 'none') => {
    setDmPermissions(next);
    setDmPermMsg(null);
    const sb = getSupabase();
    if (!sb || !authUserId) {
      setDmPermMsg({ kind: 'ok', text: 'Saved locally (sign in to sync across devices).' });
      return;
    }
    setDmPermSaving(true);
    const { error } = await sb.from('profiles').update({ dm_permissions: next }).eq('id', authUserId);
    setDmPermSaving(false);
    if (error) {
      setDmPermMsg({ kind: 'error', text: error.message || 'Failed to sync DM permission.' });
      return;
    }
    setDmPermMsg({ kind: 'ok', text: 'Synced to your account.' });
  };

  const handleAddConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnError(null);
    const handle = connHandle.trim();
    if (!handle || handle.length > 80) {
      setConnError('Handle must be between 1 and 80 characters.');
      return;
    }
    const urlCheck = validateHttpsUrl(connUrl);
    if (!urlCheck.ok) {
      setConnError(urlCheck.error);
      return;
    }
    const sb = getSupabase();
    if (!sb || !authUserId) {
      setConnError('Sign in to manage connected accounts.');
      return;
    }
    setConnBusy(true);
    const { error } = await sb.from('connected_accounts').insert({
      user_id: authUserId,
      provider: connProvider,
      handle,
      url: urlCheck.value,
      visible: connVisible,
    });
    setConnBusy(false);
    if (error) {
      setConnError(
        error.code === '23505'
          ? 'That provider and handle is already connected.'
          : error.message || 'Could not add connection.',
      );
      return;
    }
    setConnHandle('');
    setConnUrl('');
    setConnVisible(true);
    addToast('Connected account added');
    await loadConnections();
  };

  const handleToggleConnectionVisible = async (row: ConnectedAccountRow, nextVisible: boolean) => {
    const sb = getSupabase();
    if (!sb || !authUserId) return;
    setConnError(null);
    const { error } = await sb
      .from('connected_accounts')
      .update({ visible: nextVisible })
      .eq('id', row.id)
      .eq('user_id', authUserId);
    if (error) {
      setConnError(error.message || 'Could not update visibility.');
      return;
    }
    setConnections((prev) => prev.map((c) => (c.id === row.id ? { ...c, visible: nextVisible } : c)));
  };

  const handleDeleteConnectionConfirmed = async () => {
    const target = deleteConnTarget;
    if (!target || !authUserId) return;
    const sb = getSupabase();
    if (!sb) return;
    setConnError(null);
    const { error } = await sb
      .from('connected_accounts')
      .delete()
      .eq('id', target.id)
      .eq('user_id', authUserId);
    if (error) {
      setConnError(error.message || 'Could not delete connection.');
      throw error;
    }
    setConnections((prev) => prev.filter((c) => c.id !== target.id));
    addToast(`Removed ${target.provider} connection`);
  };

  const handleExportPreferences = () => {
    const preferences: Record<string, unknown> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        if (!EXPORT_ALLOW_PREFIXES.some((prefix) => key.startsWith(prefix))) continue;
        const raw = localStorage.getItem(key);
        if (raw === null) continue;
        try {
          preferences[key] = JSON.parse(raw);
        } catch {
          preferences[key] = raw;
        }
      }
    } catch {
      addToast('Unable to read local preferences.');
      return;
    }

    const payload = {
      app: BRAND.name,
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      preferences,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `litecord-preferences-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    addToast('Exported local preferences (JSON)');
  };

  const handleClearCacheConfirmed = async () => {
    setClearingCache(true);
    try {
      const removed = await clearLocalCaches();
      await loadStorageInfo();
      addToast(removed > 0 ? `Cleared local cache (${removed} entries)` : 'Local cache cleared');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to clear local cache');
      throw err;
    } finally {
      setClearingCache(false);
    }
  };

  const filteredNav = useMemo(() => {
    const q = navSearch.trim().toLowerCase();
    if (!q) return NAV;
    return NAV.filter((n) => n.label.toLowerCase().includes(q) || n.keywords.includes(q));
  }, [navSearch]);

  const activeNavMeta = NAV.find((n) => n.id === section);

  return (
    <>
      <Dialog.Root
        open
        onOpenChange={(open) => {
          if (!open) {
            if (document.querySelector('[role="alertdialog"]')) return;
            stopMicTest();
            stopRingPreview();
            close();
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay
            className="fixed inset-0 z-50"
            style={{ backgroundColor: 'rgba(0, 0, 0, 0.5)' }}
          />
          <Dialog.Content
            aria-describedby={undefined}
            onOpenAutoFocus={(e) => e.preventDefault()}
            className="lc-pop-in fixed inset-0 z-50 flex w-screen h-screen overflow-hidden focus:outline-none"
            style={{ backgroundColor: 'var(--surface-3)' }}
          >
            {/* Full-screen Left Navigation Sidebar (218px nav column) */}
            <aside
              className="flex shrink-0 justify-end h-full"
              style={{
                width: 'max(218px, min(32vw, calc(50vw - 320px)))',
                backgroundColor: 'var(--surface-1)',
                borderRight: '1px solid var(--border-subtle)',
              }}
            >
              <div className="w-[218px] shrink-0 flex flex-col p-3 pt-10 gap-2 h-full">
                <div className="relative">
                  <Search
                    size={14}
                    strokeWidth={1.75}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <SmoothInput
                    type="text"
                    wrapperClassName="w-full"
                    value={navSearch}
                    onChange={(e) => setNavSearch(e.target.value)}
                    placeholder="Search settings"
                    aria-label="Search settings"
                    className="w-full h-9 pl-8 pr-2.5 rounded-[8px] text-[13px]"
                    style={{
                      backgroundColor: 'var(--surface-0)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>

                <nav className="flex-1 overflow-y-auto lc-scroll space-y-0.5 pt-1" aria-label="Settings categories">
                  {filteredNav.length === 0 ? (
                    <div className="px-3 py-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      No matching categories.
                    </div>
                  ) : (
                    filteredNav.map(({ id, label, group, icon: Icon }, idx) => {
                      const active = section === id;
                      const showGroupHeader =
                        !navSearch.trim() && (idx === 0 || filteredNav[idx - 1].group !== group);
                      return (
                        <div key={id}>
                          {showGroupHeader && (
                            <div
                              className={`px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] ${idx > 0 ? 'pt-3 mt-1.5 border-t border-[var(--border-subtle)]' : 'pt-0.5'}`}
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {group}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => setSection(id)}
                            className="relative w-full flex items-center gap-2.5 px-3 h-9 rounded-[8px] text-[12.5px] font-medium text-left cursor-pointer lc-press"
                            style={{ color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                          >
                            {active && (
                              <m.span
                                layoutId="settings-nav-active"
                                transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                                className="absolute inset-0 rounded-[8px]"
                                style={{ backgroundColor: 'var(--surface-4)' }}
                              />
                            )}
                            <Icon size={15} strokeWidth={1.75} className="relative shrink-0" style={{ color: active ? 'var(--accent)' : undefined }} />
                            <span className="relative truncate">{label}</span>
                          </button>
                        </div>
                      );
                    })
                  )}
                </nav>

                <div
                  className="px-3 py-2 rounded-[8px] text-[11.5px]"
                  style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                >
                  <div className="font-medium" style={{ color: 'var(--text-primary)' }}>100% Free Forever</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>No subscriptions or locked perks</div>
                </div>
              </div>
            </aside>

            {/* Full-screen Right Content Pane (max-w-[740px] + circular ESC button) */}
            <div className="flex-1 min-w-0 h-full overflow-y-auto lc-scroll" style={{ backgroundColor: 'var(--surface-3)' }}>
              <div className="w-full max-w-[856px] flex items-start gap-6 px-6 md:px-10 py-10">
                <div className="flex-1 min-w-0 max-w-[740px] space-y-5">
                  <div
                    className="pb-3 flex items-center justify-between gap-3"
                    style={{ borderBottom: '1px solid var(--border-subtle)' }}
                  >
                    <Dialog.Title className="text-[20px] font-semibold tracking-[-0.015em]" style={{ color: 'var(--text-primary)' }}>
                      {activeNavMeta?.label ?? 'Settings'}
                    </Dialog.Title>
                    {streamerMode && (
                      <span
                        className="text-[11px] font-medium px-2.5 py-1 rounded-full shrink-0"
                        style={{
                          backgroundColor: 'var(--accent-warm-soft)',
                          color: 'var(--status-idle)',
                          border: '1px solid rgba(229, 160, 48, 0.28)',
                        }}
                      >
                        Streamer Mode Active
                      </span>
                    )}
                  </div>

                  <div className="space-y-5">
                {/* 1. MY ACCOUNT */}
                {section === 'account' && (
                  <div className="space-y-4">
                    <div className="shrink-0 rounded-[12px] overflow-hidden" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
                      <ProfileBannerEffect style={bannerStyle} baseColor={meBannerColor} imageUrl={meBannerUrl} heightClass="h-[124px]" />
                      <div className="relative z-10 px-5 pb-5 flex items-start justify-between gap-3 flex-wrap">
                        <div className="flex items-start gap-3.5 min-w-0">
                          <div className="-mt-9 p-1 rounded-full shrink-0" style={{ backgroundColor: 'var(--surface-2)' }}>
                            <Avatar initials={meInitials} imageUrl={meAvatarUrl} color="#4F7DF3" size={60} status={userStatus} frame={avatarFrame} ringBg="var(--surface-2)" />
                          </div>
                          <div className="pt-2.5 min-w-0">
                            <div className="text-[16px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{meName}</div>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const text = `@${meUser}`;
                                  void (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(
                                    () => addToast(`Copied ${text}`),
                                    () => {
                                      try {
                                        const ta = document.createElement('textarea');
                                        ta.value = text;
                                        document.body.appendChild(ta);
                                        ta.select();
                                        document.execCommand('copy');
                                        ta.remove();
                                        addToast(`Copied ${text}`);
                                      } catch {
                                        addToast('Could not copy username.');
                                      }
                                    },
                                  );
                                }}
                                title="Copy username"
                                className="mono-font inline-flex items-center gap-1 text-[12px] px-1.5 py-0.5 rounded-[5px] hover:bg-[var(--surface-3)] cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                <span>@{meUser}</span>
                                <Copy size={11} />
                              </button>
                              {meCode && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (streamerMode) return;
                                    const text = `#${meCode}`;
                                    void (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(
                                      () => addToast(`Copied friend code ${text}`),
                                      () => {
                                        try {
                                          const ta = document.createElement('textarea');
                                          ta.value = text;
                                          document.body.appendChild(ta);
                                          ta.select();
                                          document.execCommand('copy');
                                          ta.remove();
                                          addToast(`Copied friend code ${text}`);
                                        } catch {
                                          addToast('Could not copy friend code.');
                                        }
                                      },
                                    );
                                  }}
                                  title="Copy friend code"
                                  className="mono-font inline-flex items-center gap-1 text-[12px] px-1.5 py-0.5 rounded-[5px] hover:bg-[var(--surface-3)] cursor-pointer"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  <span>#{streamerMode ? '••••' : meCode}</span>
                                  {!streamerMode && <Copy size={11} />}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 mt-3 shrink-0">
                          <button
                            type="button"
                            disabled={loggingOut}
                            onClick={() => void handleLogout()}
                            className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            style={{ backgroundColor: 'rgba(217,79,79,0.16)', color: '#F28B8B', border: '1px solid rgba(217,79,79,0.32)' }}
                          >
                            {loggingOut && <Loader2 size={13} className="animate-spin" />}
                            <span>Log Out</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <Row
                      title="Availability"
                      description="Shown to friends and server members."
                      control={
                        <div className="flex flex-wrap gap-1.5 justify-end">
                          {(['online', 'idle', 'dnd', 'invisible', 'offline'] as AvailabilityOption[]).map((st) => {
                            const active = availabilityChoice === st;
                            return (
                              <button
                                key={st}
                                type="button"
                                onClick={() => handleSelectAvailability(st)}
                                className="lc-press inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[7px] text-[12px] font-medium capitalize cursor-pointer"
                                style={{
                                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-3)',
                                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                                  border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                                }}
                              >
                                <StatusIcon status={st} size={13} />
                                <span>{st === 'dnd' ? 'DND' : st}</span>
                              </button>
                            );
                          })}
                        </div>
                      }
                    />

                    <AccountSwitcher
                      currentAccount={
                        authUserId && sessionEmail
                          ? {
                              userId: authUserId,
                              email: sessionEmail,
                              displayName: meName,
                              username: meUser,
                              avatarUrl: meAvatarUrl,
                            }
                          : null
                      }
                      onSwitchAccount={(acc) => {
                        close();
                        window.dispatchEvent(
                          new CustomEvent('lc:open-switch-account', { detail: { email: acc.email } }),
                        );
                      }}
                      onAddAccount={() => {
                        close();
                        window.dispatchEvent(new CustomEvent('lc:open-switch-account', { detail: {} }));
                      }}
                      onSignedOut={() => close()}
                    />

                    <MfaSetupCard />

                    <SecurityQuestionCard
                      onSaved={() => addToast('Password recovery question saved!')}
                    />

                    <ServerConnectionCard
                      onRequestSwitchServer={() => {
                        close();
                        window.dispatchEvent(new CustomEvent('lc:open-switch-server'));
                      }}
                    />

                    <SessionsList
                      onAccountDeleted={() => close()}
                      onSignedOutOthers={() => addToast('Signed out other devices')}
                      onPasswordChanged={() => addToast('Password updated')}
                    />

                    <Row
                      title="Setup wizard"
                      description="Re-open the quick profile, theme, and mic check guide."
                      control={
                        <button
                          type="button"
                          onClick={() => { close(); setOnboardingOpen(true); }}
                          className="lc-press px-3.5 h-8 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        >
                          Run setup
                        </button>
                      }
                    />
                  </div>
                )}

                {/* 2. PROFILE & EFFECTS */}
                {section === 'profile' && <ProfileEffectsSection />}

                {/* 3. PRIVACY & SAFETY */}
                {section === 'privacy' && (
                  <div className="space-y-3.5">
                    <div
                      className="p-4 rounded-[10px] space-y-2"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex items-center justify-between gap-4 flex-wrap">
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                            Direct message permissions
                          </div>
                          <div className="text-[12px] mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            Synced to your Supabase profile and enforced on DM creation.
                          </div>
                        </div>
                        <select
                          aria-label="Direct message permissions"
                          disabled={dmPermSaving}
                          value={dmPermissions}
                          onChange={(e) => void handleDmPermissionsChange(e.target.value as 'everyone' | 'friends' | 'none')}
                          className="h-9 px-3 rounded-[8px] text-[13px] disabled:opacity-60"
                          style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        >
                          <option value="everyone">Everyone (mutual servers)</option>
                          <option value="friends">Friends only</option>
                          <option value="none">No one</option>
                        </select>
                      </div>
                      {dmPermMsg && (
                        <div
                          role={dmPermMsg.kind === 'error' ? 'alert' : 'status'}
                          className="text-[12px]"
                          style={{ color: dmPermMsg.kind === 'error' ? '#F28B8B' : 'var(--status-online)' }}
                        >
                          {dmPermMsg.text}
                        </div>
                      )}
                    </div>

                    <Row
                      title="Friend request visibility"
                      description="Choose who can send friend requests (local device preference)."
                      control={
                        <select
                          aria-label="Friend request visibility"
                          value={friendReqPref}
                          onChange={(e) => {
                            const v = e.target.value as FriendReqPref;
                            setFriendReqPref(v);
                            try { localStorage.setItem(FRIEND_REQ_PREF_KEY, v); } catch { /* ignore */ }
                          }}
                          className="h-9 px-3 rounded-[8px] text-[13px]"
                          style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        >
                          <option value="everyone">Everyone</option>
                          <option value="mutual">Mutual servers</option>
                          <option value="none">Off</option>
                        </select>
                      }
                    />

                    <Row
                      title="Share active voice visibility"
                      description="Show your current voice room badge on your profile card."
                      control={<LcSwitch checked={activityVisible} onCheckedChange={setActivityVisible} ariaLabel="Share voice activity" />}
                    />

                    <Row
                      title="Sensitive media filter"
                      description="Blur spoiler and flagged attachments until clicked (local device preference)."
                      control={
                        <LcSwitch
                          checked={sensitiveMediaFilter}
                          onCheckedChange={(checked) => {
                            setSensitiveMediaFilter(checked);
                            try { localStorage.setItem(SENSITIVE_MEDIA_KEY, String(checked)); } catch { /* ignore */ }
                          }}
                          ariaLabel="Sensitive media filter"
                        />
                      }
                    />

                    <Row
                      title="Streamer Mode"
                      description="Hides emails, friend codes, invite links, and silences popup & ringtone sounds while streaming."
                      control={<LcSwitch checked={streamerMode} onCheckedChange={setStreamerMode} ariaLabel="Toggle Streamer Mode" />}
                    />

                    <Row
                      title="Developer Mode"
                      description="Enables Copy ID actions on users, channels, servers, and messages in context menus."
                      control={<LcSwitch checked={developerMode} onCheckedChange={setDeveloperMode} ariaLabel="Toggle Developer Mode" />}
                    />

                    <Row
                      title="Launch at Windows startup"
                      description="Start minimized to tray when signing in to Windows."
                      control={<LcSwitch checked={launchAtStartup} onCheckedChange={setLaunchAtStartup} ariaLabel="Launch at startup" />}
                    />

                    {/* Blocked Users Summary */}
                    <section
                      aria-label="Blocked users summary"
                      className="p-4 rounded-[10px] space-y-3"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                            Blocked users
                          </div>
                          <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                            Blocked users cannot message or call you.
                          </div>
                        </div>
                        <span
                          className="mono-font text-[11.5px] font-semibold px-2 py-0.5 rounded-full tabular-nums"
                          style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                        >
                          {blockedUsers.length}
                        </span>
                      </div>

                      {blockedUsers.length === 0 ? (
                        <div
                          className="px-3 py-2.5 rounded-[8px] text-[12px]"
                          style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}
                        >
                          You haven&apos;t blocked anyone.
                        </div>
                      ) : (
                        <ul className="space-y-2">
                          {blockedUsers.map((entry) => (
                            <li
                              key={entry.user.id}
                              className="flex items-center justify-between gap-3 px-3 py-2 rounded-[8px]"
                              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar
                                  initials={entry.user.initials}
                                  imageUrl={entry.user.avatarUrl}
                                  color={entry.user.avatarColor}
                                  size={28}
                                  ringBg="var(--surface-1)"
                                />
                                <div className="min-w-0">
                                  <div className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                    {entry.user.displayName}
                                  </div>
                                  <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                    @{entry.user.username}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={unblockingId === entry.user.id}
                                onClick={async () => {
                                  setUnblockingId(entry.user.id);
                                  try {
                                    const ok = await unblockFriend(entry.user.id);
                                    if (ok) addToast(`Unblocked ${entry.user.displayName}`);
                                    else addToast('Could not unblock user.');
                                  } finally {
                                    setUnblockingId(null);
                                  }
                                }}
                                className="lc-press h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer disabled:opacity-50"
                                style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--border-default)' }}
                              >
                                {unblockingId === entry.user.id ? 'Removing…' : 'Unblock'}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                    <AppLockSettingsCard
                      onLockNow={() => {
                        close();
                        window.dispatchEvent(new CustomEvent('lc:lock-app'));
                      }}
                    />
                  </div>
                )}

                {/* 4. CONNECTIONS & APPS */}
                {section === 'connections' && (
                  <div className="space-y-4">
                    <form
                      onSubmit={(e) => void handleAddConnection(e)}
                      className="p-4 rounded-[12px] space-y-3"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div>
                        <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          Add a connection
                        </h3>
                        <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                          Link your YouTube, Twitch, Steam, or GitHub profile. Only verified <code className="mono-font">https://</code> links are accepted.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <label className="space-y-1 text-[12px]">
                          <span style={{ color: 'var(--text-secondary)' }}>Provider</span>
                          <select
                            value={connProvider}
                            onChange={(e) => setConnProvider(e.target.value as ConnectionProvider)}
                            className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                            style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                          >
                            {PROVIDERS.map((p) => (
                              <option key={p.id} value={p.id}>{p.label}</option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-1 text-[12px] sm:col-span-2">
                          <span style={{ color: 'var(--text-secondary)' }}>Handle</span>
                          <input
                            type="text"
                            maxLength={80}
                            value={connHandle}
                            onChange={(e) => setConnHandle(e.target.value)}
                            placeholder={PROVIDERS.find((p) => p.id === connProvider)?.placeholder ?? 'username'}
                            className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                            style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                          />
                        </label>
                      </div>

                      <label className="block space-y-1 text-[12px]">
                        <span style={{ color: 'var(--text-secondary)' }}>Profile URL (optional, https:// only)</span>
                        <input
                          type="url"
                          maxLength={300}
                          value={connUrl}
                          onChange={(e) => setConnUrl(e.target.value)}
                          placeholder={PROVIDERS.find((p) => p.id === connProvider)?.hint ?? 'https://'}
                          className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                          style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        />
                      </label>

                      <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                        <div className="flex items-center gap-2.5 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                          <LcSwitch checked={connVisible} onCheckedChange={setConnVisible} ariaLabel="Show on profile" />
                          <span>Visible on profile card</span>
                        </div>
                        <button
                          type="submit"
                          disabled={connBusy || !authUserId}
                          className="lc-press h-9 px-4 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          {connBusy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={14} />}
                          <span>Add Connection</span>
                        </button>
                      </div>

                      {connError && (
                        <div
                          role="alert"
                          className="px-3 py-2 rounded-[8px] text-[12px]"
                          style={{ backgroundColor: 'rgba(217,79,79,0.12)', border: '1px solid rgba(217,79,79,0.32)', color: '#F28B8B' }}
                        >
                          {connError}
                        </div>
                      )}
                    </form>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                          Connected accounts ({connections.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => void loadConnections()}
                          className="lc-press inline-flex items-center gap-1 text-[11.5px] cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <RefreshCw size={12} className={connLoading ? 'animate-spin' : undefined} />
                          <span>Refresh</span>
                        </button>
                      </div>

                      {!authUserId ? (
                        <div
                          className="p-4 rounded-[10px] text-[12.5px]"
                          style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
                        >
                          Sign in to view and manage connected accounts.
                        </div>
                      ) : connLoading && connections.length === 0 ? (
                        <div className="inline-flex items-center gap-2 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                          <Loader2 size={14} className="animate-spin" /> Loading connections…
                        </div>
                      ) : connections.length === 0 ? (
                        <div
                          className="p-4 rounded-[10px] text-[12.5px]"
                          style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
                        >
                          No accounts linked yet. Add YouTube, Twitch, Steam, or GitHub above.
                        </div>
                      ) : (
                        <ul className="space-y-2">
                          {connections.map((row) => {
                            const meta = PROVIDERS.find((p) => p.id === row.provider);
                            return (
                              <li
                                key={row.id}
                                className="flex items-center justify-between gap-3 p-3.5 rounded-[10px]"
                                style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <span
                                    className="px-2 py-1 rounded-[6px] text-[11px] font-semibold uppercase tracking-[0.04em] shrink-0"
                                    style={{
                                      backgroundColor: 'var(--surface-3)',
                                      color: meta?.color ?? 'var(--text-primary)',
                                      border: '1px solid var(--border-subtle)',
                                    }}
                                  >
                                    {meta?.label ?? row.provider}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="text-[13.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                      {row.handle}
                                    </div>
                                    {row.url && /^https:\/\//i.test(row.url) ? (
                                      <button
                                        type="button"
                                        onClick={() => void openSafeUrl(row.url!)}
                                        className="inline-flex items-center gap-1 text-[11.5px] hover:underline truncate max-w-full cursor-pointer"
                                        style={{ color: 'var(--accent)' }}
                                      >
                                        <span className="truncate">{row.url}</span>
                                        <ExternalLink size={11} className="shrink-0" />
                                      </button>
                                    ) : (
                                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>No external URL</div>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-3 shrink-0">
                                  <div className="flex items-center gap-2 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                                    <span>{row.visible ? 'Visible' : 'Hidden'}</span>
                                    <LcSwitch
                                      checked={row.visible}
                                      onCheckedChange={(v) => void handleToggleConnectionVisible(row, v)}
                                      ariaLabel={`Toggle visibility for ${row.handle}`}
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteConnTarget(row)}
                                    aria-label={`Remove ${row.provider} connection ${row.handle}`}
                                    className="w-8 h-8 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                                    style={{ color: '#F28B8B' }}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {/* 5. APPEARANCE & THEMES */}
                {section === 'appearance' && (
                  <div className="space-y-5">
                    <div className="space-y-2.5">
                      <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                        Theme (8 free curated palettes)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {ALL_FREE_THEMES.map((t) => {
                          const active = theme === t.id;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setTheme(t.id)}
                              className="lc-press p-4 rounded-[10px] text-left cursor-pointer"
                              style={{
                                backgroundColor: 'var(--surface-2)',
                                border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                              }}
                            >
                              <div className="flex items-center justify-between mb-2.5">
                                <div className="flex items-center gap-1.5">
                                  {t.preview.map((c) => (
                                    <span key={c} className="w-4 h-4 rounded-full" style={{ backgroundColor: c, border: '1px solid rgba(255,255,255,0.18)' }} />
                                  ))}
                                  {t.glass && (
                                    <span
                                      className="ml-1 px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold uppercase tracking-[0.04em]"
                                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                                    >
                                      Glass
                                    </span>
                                  )}
                                </div>
                                {active && <Check size={15} strokeWidth={2} style={{ color: 'var(--accent)' }} />}
                              </div>
                              <div className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>{t.name}</div>
                              <div className="text-[12px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>{t.description}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 5 Morphing SVG Theme Toggle Icons */}
                    <ThemeToggleIconRow
                      isDark={theme !== 'soft-daylight'}
                      onToggleLightDark={() =>
                        setTheme(theme === 'soft-daylight' ? 'obsidian-slate' : 'soft-daylight')
                      }
                    />

                    {/* Glass Effects & Opacity */}
                    <section
                      aria-label="Glass effects settings"
                      className="p-4 rounded-[10px] space-y-3"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                            Glass effects
                          </div>
                          <div className="text-[12px] mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            Subtle translucent surfaces on floating menus, popovers, and dialogs. Auto-disabled in Ultra-Potato Mode.
                          </div>
                        </div>
                        <LcSwitch
                          checked={glassEnabled && !potatoMode}
                          disabled={potatoMode}
                          onCheckedChange={setGlassEnabled}
                          ariaLabel="Toggle glass effects"
                        />
                      </div>

                      <div className="space-y-2 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                        <div className="flex items-center justify-between text-[13px]">
                          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>Glass opacity</span>
                          <span className="tabular-nums text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                            {Math.round(glassOpacity * 100)}%
                          </span>
                        </div>
                        <LcSlider
                          value={Math.round(glassOpacity * 100)}
                          min={Math.round(GLASS_OPACITY_MIN * 100)}
                          max={Math.round(GLASS_OPACITY_MAX * 100)}
                          step={1}
                          disabled={!glassEnabled || potatoMode}
                          onValueChange={(v) => setGlassOpacity(v / 100)}
                          ariaLabel="Glass opacity"
                        />
                      </div>

                      {potatoMode && (
                        <div className="text-[12px]" role="status" style={{ color: 'var(--status-idle)' }}>
                          Ultra-Potato Mode is active — glass blur and translucency are automatically disabled for maximum speed.
                        </div>
                      )}
                    </section>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>Accent color</span>
                        {customAccent && (
                          <button type="button" onClick={() => setCustomAccent(null)} className="text-[12px] cursor-pointer" style={{ color: 'var(--accent)' }}>
                            Reset default
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {ACCENT_PRESETS.map((a) => {
                          const active = customAccent?.toLowerCase() === a.hex.toLowerCase();
                          return (
                            <button
                              key={a.hex}
                              type="button"
                              onClick={() => setCustomAccent(a.hex)}
                              className="lc-press flex items-center gap-2 px-3 h-9 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: 'var(--surface-2)',
                                border: `1px solid ${active ? a.hex : 'var(--border-subtle)'}`,
                                color: 'var(--text-primary)',
                              }}
                            >
                              <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: a.hex }} />
                              <span>{a.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <Row
                      title="Language"
                      description="Select interface language preference."
                      control={
                        <div className="flex gap-1.5">
                          {([
                            { id: 'en', label: 'English' },
                            { id: 'bn', label: 'বাংলা' },
                          ] as const).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setLanguage(opt.id)}
                              className="lc-press px-3.5 h-8 rounded-[7px] text-[12.5px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: language === opt.id ? 'var(--accent-soft)' : 'var(--surface-3)',
                                color: language === opt.id ? 'var(--accent)' : 'var(--text-secondary)',
                                border: `1px solid ${language === opt.id ? 'var(--accent)' : 'var(--border-subtle)'}`,
                              }}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      }
                    />

                    <Row
                      title="Time format"
                      description="Choose 12-hour or 24-hour message timestamps."
                      control={
                        <div className="flex gap-1.5">
                          {([
                            { id: false, label: '12-hour' },
                            { id: true, label: '24-hour' },
                          ] as const).map((opt) => (
                            <button
                              key={String(opt.id)}
                              type="button"
                              onClick={() => setTimeFormat24h(opt.id)}
                              className="lc-press px-3.5 h-8 rounded-[7px] text-[12.5px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: timeFormat24h === opt.id ? 'var(--accent-soft)' : 'var(--surface-3)',
                                color: timeFormat24h === opt.id ? 'var(--accent)' : 'var(--text-secondary)',
                                border: `1px solid ${timeFormat24h === opt.id ? 'var(--accent)' : 'var(--border-subtle)'}`,
                              }}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      }
                    />

                    <Row
                      title="Message density"
                      description="Adjust vertical breathing room between chat lines."
                      control={
                        <div className="flex gap-1.5">
                          {(['cozy', 'compact'] as const).map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => setDensity(d)}
                              className="lc-press px-3.5 h-8 rounded-[7px] text-[12.5px] font-medium capitalize cursor-pointer"
                              style={{
                                backgroundColor: density === d ? 'var(--accent-soft)' : 'var(--surface-3)',
                                color: density === d ? 'var(--accent)' : 'var(--text-secondary)',
                                border: `1px solid ${density === d ? 'var(--accent)' : 'var(--border-subtle)'}`,
                              }}
                            >
                              {d}
                            </button>
                          ))}
                        </div>
                      }
                    />

                    <div className="p-4 rounded-[10px] space-y-2.5" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>Font scale</span>
                        <span className="tabular-nums text-[12px]" style={{ color: 'var(--text-secondary)' }}>{Math.round(fontScale * 100)}%</span>
                      </div>
                      <LcSlider value={Math.round(fontScale * 100)} min={90} max={120} step={5} onValueChange={(v) => setFontScale(v / 100)} ariaLabel="Font scale" />

                      <UiZoomScaleRow />
                      <p className="pt-2 text-[13.5px]" style={{ color: 'var(--text-secondary)', borderTop: '1px solid var(--border-subtle)' }}>
                        Bangla rendering check: বাংলা টেক্সট পরিষ্কার ও সহজপাঠ্য দেখাচ্ছে — {timeFormat24h ? '15:45' : '3:45 PM'}
                      </p>
                    </div>
                  </div>
                )}

                {/* 6. PERFORMANCE & MOTION */}
                {section === 'performance' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setPotatoMode(false)}
                        className="lc-press p-4 rounded-[10px] text-left cursor-pointer space-y-1"
                        style={{
                          backgroundColor: !potatoMode ? 'var(--accent-soft)' : 'var(--surface-2)',
                          border: `1.5px solid ${!potatoMode ? 'var(--accent)' : 'var(--border-subtle)'}`,
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>Rich Mode</span>
                          {!potatoMode && <Check size={15} style={{ color: 'var(--accent)' }} />}
                        </div>
                        <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          Smooth layout transitions, calm ambient banner effects, and optional Krisp noise suppression.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPotatoMode(true)}
                        className="lc-press p-4 rounded-[10px] text-left cursor-pointer space-y-1"
                        style={{
                          backgroundColor: potatoMode ? 'var(--accent-soft)' : 'var(--surface-2)',
                          border: `1.5px solid ${potatoMode ? 'var(--accent)' : 'var(--border-subtle)'}`,
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>Potato / Lite Mode</span>
                          {potatoMode && <Check size={15} style={{ color: 'var(--accent)' }} />}
                        </div>
                        <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          Stops ambient loops, caps transitions at 80 ms, and disables Krisp WASM for 4 GB RAM PCs.
                        </p>
                      </button>
                    </div>

                    <Row
                      title="Reduced motion override"
                      description="Keep UI transitions instant even when Rich Mode is enabled. OS prefers-reduced-motion is always respected."
                      control={<LcSwitch checked={reducedMotionOverride} onCheckedChange={setReducedMotionOverride} ariaLabel="Toggle reduced motion" />}
                    />
                    <Row
                      title="Auto-pause when unfocused"
                      description="Pauses all ambient CSS loops whenever LiteCord is minimized or loses focus."
                      control={<LcSwitch checked={autoPauseUnfocused} onCheckedChange={setAutoPauseUnfocused} ariaLabel="Auto-pause ambient animations" />}
                    />
                    <Row
                      title="Minimize to system tray"
                      description="Keeps LiteCord asleep in the Windows tray when closing the window."
                      control={<LcSwitch checked={minimizeToTray} onCheckedChange={setMinimizeToTray} ariaLabel="Minimize to tray" />}
                    />
                    <CosmeticsVisibilityRow />
                    <GameModeAndOverlaySettings />
                  </div>
                )}

                {/* 7. VOICE & VIDEO */}
                {section === 'voice' && (
                  <div className="space-y-4">
                    <LowDataVoiceSettingRow />
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                        Hardware devices
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await allowWebviewMediaPermissions();
                            await refreshMediaDevices();
                            addToast('Mic & camera permissions reset to Allowed.');
                          }}
                          className="lc-press inline-flex items-center gap-1 text-[11.5px] font-medium cursor-pointer"
                          style={{ color: 'var(--accent)' }}
                        >
                          <Mic size={12} />
                          <span>Reset Mic Access</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void openWindowsMicSettings()}
                          className="lc-press inline-flex items-center gap-1 text-[11.5px] cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <ExternalLink size={11} />
                          <span>Windows Privacy</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void refreshMediaDevices()}
                          className="lc-press inline-flex items-center gap-1.5 text-[11.5px] cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <RefreshCw size={12} />
                          <span>Refresh</span>
                        </button>
                      </div>
                    </div>

                    {deviceError && (
                      <div
                        role="alert"
                        className="px-3 py-2 rounded-[8px] text-[12px]"
                        style={{ backgroundColor: 'rgba(217,79,79,0.12)', border: '1px solid rgba(217,79,79,0.32)', color: '#F28B8B' }}
                      >
                        {deviceError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <label className="space-y-1.5 text-[12px]">
                        <span style={{ color: 'var(--text-secondary)' }}>Input (Microphone)</span>
                        <select
                          value={selectedAudioInputId ?? ''}
                          onChange={(e) => setSelectedAudioInputId(e.target.value || null)}
                          className="w-full h-9 px-3 rounded-[8px] text-[12.5px]"
                          style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        >
                          <option value="">System Default Microphone</option>
                          {audioInputs.map((d, idx) => (
                            <option key={d.deviceId || `in-${idx}`} value={d.deviceId}>
                              {d.label || `Microphone ${idx + 1}`}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1.5 text-[12px]">
                        <span style={{ color: 'var(--text-secondary)' }}>Output (Speakers)</span>
                        <select
                          value={selectedAudioOutputId ?? ''}
                          onChange={(e) => setSelectedAudioOutputId(e.target.value || null)}
                          className="w-full h-9 px-3 rounded-[8px] text-[12.5px]"
                          style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        >
                          <option value="">System Default Output</option>
                          {audioOutputs.map((d, idx) => (
                            <option key={d.deviceId || `out-${idx}`} value={d.deviceId}>
                              {d.label || `Speaker ${idx + 1}`}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1.5 text-[12px]">
                        <span style={{ color: 'var(--text-secondary)' }}>Camera</span>
                        <select
                          value={selectedCameraId ?? ''}
                          onChange={(e) => setSelectedCameraId(e.target.value || null)}
                          className="w-full h-9 px-3 rounded-[8px] text-[12.5px]"
                          style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        >
                          <option value="">System Default Camera</option>
                          {videoInputs.map((d, idx) => (
                            <option key={d.deviceId || `cam-${idx}`} value={d.deviceId}>
                              {d.label || `Camera ${idx + 1}`}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="p-4 rounded-[10px] space-y-3" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>Input volume &amp; live mic test</span>
                        <span className="tabular-nums text-[12px]" style={{ color: 'var(--text-secondary)' }}>{inputVolume}%</span>
                      </div>
                      <LcSlider value={inputVolume} onValueChange={setInputVolume} ariaLabel="Input volume" />
                      <div className="flex items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (micTesting) stopMicTest();
                            else void startMicTest();
                          }}
                          className="lc-press px-3.5 h-8 rounded-[8px] text-[12.5px] font-medium cursor-pointer shrink-0"
                          style={{ backgroundColor: micTesting ? 'var(--accent)' : 'var(--surface-3)', color: micTesting ? 'var(--accent-ink)' : 'var(--text-primary)' }}
                        >
                          {micTesting ? 'Stop mic test' : 'Test mic'}
                        </button>
                        <div className="flex-1 h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-0)' }}>
                          <div
                            className="h-full origin-left rounded-full"
                            style={{
                              width: '100%',
                              transform: `scaleX(${micTesting ? Math.max(0.03, micLevel) : 0})`,
                              backgroundColor: micLevel > 0.85 ? 'var(--status-idle)' : 'var(--status-online)',
                              transition: 'transform 60ms linear',
                            }}
                          />
                        </div>
                        <span className="mono-font text-[11px] tabular-nums w-9 text-right shrink-0" style={{ color: 'var(--text-muted)' }}>
                          {micTesting ? `${Math.round(micLevel * 100)}%` : 'Off'}
                        </span>
                      </div>
                      {micError && (
                        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-[12px]" style={{ color: '#F28B8B' }}>
                          <span>{micError}</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void openWindowsMicSettings()}
                              className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
                              style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--border-default)' }}
                            >
                              <ExternalLink size={11} />
                              <span>Windows Mic</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void openWindowsSoundSettings()}
                              className="lc-press inline-flex items-center gap-1 h-7 px-2 rounded-[6px] text-[11.5px] cursor-pointer"
                              style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                            >
                              <span>Sound</span>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await allowWebviewMediaPermissions();
                                await startMicTest();
                                await refreshMediaDevices();
                              }}
                              className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold cursor-pointer"
                              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                            >
                              <Mic size={12} />
                              <span>Allow Mic &amp; Retry</span>
                            </button>
                          </div>
                        </div>
                      )}
                      {!micTesting && audioInputs.length > 0 && audioInputs.every((d) => !d.label) && (
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          Click &ldquo;Test mic&rdquo; once to grant microphone permission and reveal device names.
                        </div>
                      )}
                    </div>

                    <Row
                      title="Input mode"
                      description="Choose automatic Voice Activity Detection or Push-to-Talk."
                      control={
                        <div className="flex gap-1.5">
                          {([{ id: 'vad', label: 'Voice Activity' }, { id: 'ptt', label: 'Push-to-Talk' }] as const).map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => setVoiceMode(mode.id)}
                              className="lc-press px-3 h-8 rounded-[7px] text-[12px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: voiceMode === mode.id ? 'var(--accent-soft)' : 'var(--surface-3)',
                                color: voiceMode === mode.id ? 'var(--accent)' : 'var(--text-secondary)',
                                border: `1px solid ${voiceMode === mode.id ? 'var(--accent)' : 'var(--border-subtle)'}`,
                              }}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>
                      }
                    />

                    <Row
                      title="Krisp noise suppression"
                      description={potatoMode ? 'Automatically disabled in Potato / Lite Mode.' : 'Filters keyboard and fan noise (lazy WASM module).'}
                      control={<LcSwitch checked={krispEnabled && !potatoMode} disabled={potatoMode} onCheckedChange={setKrispEnabled} ariaLabel="Toggle Krisp" />}
                    />
                    <Row
                      title="Echo cancellation (AEC)"
                      description="Native WebRTC echo suppression with zero extra RAM cost."
                      control={<LcSwitch checked={echoCancellation} onCheckedChange={setEchoCancellation} ariaLabel="Toggle echo cancellation" />}
                    />
                    <Row
                      title="Auto Gain Control (AGC)"
                      description="Balances quiet and loud speech automatically via WebRTC."
                      control={
                        <LcSwitch
                          checked={agcEnabled}
                          onCheckedChange={(checked) => {
                            setAgcEnabled(checked);
                            try { localStorage.setItem(AGC_PREF_KEY, String(checked)); } catch { /* ignore */ }
                          }}
                          ariaLabel="Toggle auto gain control"
                        />
                      }
                    />

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                          Screen share quality preset (all 5 free)
                        </span>
                        <span className="text-[11px] font-medium" style={{ color: 'var(--status-online)' }}>Zero paywalls</span>
                      </div>
                      <div className="space-y-2">
                        {STREAM_PRESET_CARDS.map((p) => {
                          const active = streamQuality === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                setStreamQuality(p.id);
                                if (p.id !== 'source') setStreamPreset(p.id);
                              }}
                              className="lc-press w-full flex items-center justify-between gap-3 px-4 py-3 rounded-[10px] text-left cursor-pointer"
                              style={{
                                backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                                border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                              }}
                            >
                              <div className="min-w-0">
                                <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>{p.label}</div>
                                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>{p.note}</div>
                              </div>
                              <div className="text-right tabular-nums text-[11.5px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                                <div>{p.resolution} @ {p.fpsLabel}</div>
                                <div>{p.maxBitrateLabel}</div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <MicPresetsAndDuckingCard />
                  </div>
                )}

                {/* 8. NOTIFICATIONS & SOUNDS */}
                {section === 'notifications' && (
                  <div className="space-y-4">
                    <Row
                      title="Desktop notifications"
                      description="Show native Windows alerts for mentions and direct messages."
                      control={<LcSwitch checked={desktopNotifsEnabled} onCheckedChange={setDesktopNotifsEnabled} ariaLabel="Desktop notifications" />}
                    />
                    <Row
                      title="Mute new channels by default"
                      description="Only alert on @mentions when joining busy servers."
                      control={<LcSwitch checked={channelMuteDefault} onCheckedChange={setChannelMuteDefault} ariaLabel="Mute channels by default" />}
                    />
                    <button
                      type="button"
                      onClick={() => void sendNativeNotification('LiteCord', 'Desktop notifications are working.')}
                      className="lc-press px-4 h-9 rounded-[8px] text-[13px] font-medium cursor-pointer"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                    >
                      Send test notification
                    </button>

                    {/* Full Studio SFX Engine controls (src/lib/sfx.ts) */}
                    <section
                      aria-label="Studio SFX Engine"
                      className="p-4 rounded-[12px] space-y-4"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex items-start justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2.5">
                          <div
                            className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
                            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                          >
                            {sfx.globalMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                          </div>
                          <div>
                            <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                              Studio SFX Engine
                            </h3>
                            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                              Clean-room Web Audio synthesis (0 KB bundled audio files, auto-suspends when idle).
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                          <span>Mute all</span>
                          <LcSwitch
                            checked={sfx.globalMuted}
                            onCheckedChange={(muted) => {
                              updateSfxSettings({ globalMuted: muted });
                              setChimesEnabled(!muted);
                            }}
                            ariaLabel="Mute all sound effects"
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[13px]">
                          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>Master SFX volume</span>
                          <span className="tabular-nums text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                            {Math.round(sfx.masterVolume * 100)}%
                          </span>
                        </div>
                        <LcSlider
                          value={Math.round(sfx.masterVolume * 100)}
                          onValueChange={(v) => {
                            const vol = v / 100;
                            updateSfxSettings({ masterVolume: vol });
                            setChimesVolume(vol);
                          }}
                          ariaLabel="Master SFX volume"
                        />
                      </div>

                      {(userStatus === 'dnd' || streamerMode) && (
                        <div
                          role="status"
                          className="px-3 py-2 rounded-[8px] text-[12px]"
                          style={{
                            backgroundColor: 'var(--accent-warm-soft)',
                            color: 'var(--status-idle)',
                            border: '1px solid rgba(229, 160, 48, 0.25)',
                          }}
                        >
                          {userStatus === 'dnd' && streamerMode
                            ? 'Do Not Disturb and Streamer Mode are active — notification popups and call ringtones are silenced.'
                            : userStatus === 'dnd'
                              ? 'Do Not Disturb is active — notification popups and call ringtones are silenced.'
                              : 'Streamer Mode is active — notification popups and call ringtones are silenced.'}
                        </div>
                      )}

                      <div className="space-y-4 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                        {([
                          { id: 'calls', title: 'Ringtones & Calls' },
                          { id: 'messages', title: 'Messages & Mentions' },
                          { id: 'voice', title: 'Voice & Audio Controls' },
                          { id: 'streams', title: 'Streaming & Status' },
                        ] as { id: SfxCategory; title: string }[]).map((grp) => {
                          const items = SFX_EVENTS.filter((evt) => SFX_EVENT_META[evt].category === grp.id);
                          return (
                            <div key={grp.id} className="space-y-2">
                              <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                                {grp.title}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {items.map((evt) => {
                                  const meta = SFX_EVENT_META[evt];
                                  const enabled = sfx.enabledEvents[evt];
                                  const isRingtone = evt === 'incoming_call_ring' || evt === 'outgoing_call_ring';
                                  const isThisRingPlaying = isRingtone && previewingRing === evt;
                                  return (
                                    <div
                                      key={evt}
                                      className="flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-[8px]"
                                      style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                                    >
                                      <div className="min-w-0">
                                        <div className="text-[12.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                          {SFX_LABELS[evt]}
                                        </div>
                                        <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                          {meta.description}
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (isRingtone) {
                                              if (isThisRingPlaying) {
                                                stopRingPreview();
                                              } else {
                                                stopRingPreview();
                                                previewSfx(evt);
                                                setPreviewingRing(evt);
                                                const intervalMs = evt === 'incoming_call_ring' ? 2400 : 3000;
                                                ringPreviewTimerRef.current = window.setInterval(() => {
                                                  previewSfx(evt);
                                                }, intervalMs);
                                              }
                                            } else {
                                              stopRingPreview();
                                              previewSfx(evt);
                                            }
                                          }}
                                          aria-label={isThisRingPlaying ? `Stop ${SFX_LABELS[evt]} preview` : `Play ${SFX_LABELS[evt]} preview`}
                                          className="lc-press inline-flex items-center gap-1 h-7 px-2 rounded-[6px] text-[11px] font-medium cursor-pointer"
                                          style={
                                            isThisRingPlaying
                                              ? {
                                                  backgroundColor: 'rgba(218,55,60,0.16)',
                                                  color: 'var(--status-dnd)',
                                                  border: '1px solid rgba(218,55,60,0.34)',
                                                }
                                              : {
                                                  backgroundColor: 'var(--surface-3)',
                                                  color: 'var(--text-secondary)',
                                                  border: '1px solid var(--border-subtle)',
                                                }
                                          }
                                        >
                                          {isThisRingPlaying ? (
                                            <>
                                              <Square size={10} fill="currentColor" strokeWidth={1.75} />
                                              <span>Stop</span>
                                            </>
                                          ) : (
                                            <>
                                              <Play size={10} strokeWidth={1.75} />
                                              <span>Play</span>
                                            </>
                                          )}
                                        </button>
                                        <LcSwitch
                                          checked={enabled}
                                          onCheckedChange={(checked) => updateSfxSettings({ enabledEvents: { [evt]: checked } })}
                                          ariaLabel={`Toggle ${SFX_LABELS[evt]}`}
                                        />
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                        <button
                          type="button"
                          onClick={() => {
                            const reset = resetSfxSettings();
                            setChimesEnabled(!reset.globalMuted);
                            setChimesVolume(reset.masterVolume);
                            addToast('Sound effects reset to defaults');
                          }}
                          className="lc-press h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)', border: '1px solid var(--border-default)' }}
                        >
                          Reset sound defaults
                        </button>
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          Per-event preferences save automatically
                        </span>
                      </div>
                    </section>
                    <CustomSoundsAndQuietCard />
                  </div>
                )}

                {/* 9. KEYBINDS & SHORTCUTS */}
                {section === 'keybinds' && (
                  <div className="space-y-4">
                    <div className="space-y-2.5">
                      {[
                        { label: 'Push-to-Talk (PTT)', val: pttDraft, set: setPttDraft },
                        { label: 'Toggle Mute', val: muteDraft, set: setMuteDraft },
                        { label: 'Toggle Deafen', val: deafenDraft, set: setDeafenDraft },
                      ].map((item) => (
                        <label
                          key={item.label}
                          className="flex items-center justify-between gap-4 p-4 rounded-[10px]"
                          style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                        >
                          <span className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>{item.label}</span>
                          <input
                            type="text"
                            value={item.val}
                            onChange={(e) => item.set(e.target.value)}
                            className="mono-font w-44 h-9 px-3 rounded-[8px] text-[12.5px] text-center"
                            style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                          />
                        </label>
                      ))}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={async () => { await disableHotkeys(); setHkMsg('Global hotkeys cleared.'); }}
                        className="lc-press px-3.5 h-9 rounded-[8px] text-[13px] cursor-pointer"
                        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}
                      >
                        Clear all
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await applyHotkeys(pttDraft, muteDraft, deafenDraft);
                            setHkMsg('Global hotkeys saved.');
                          } catch (err) {
                            setHkMsg(err instanceof Error ? err.message : 'Invalid shortcut');
                          }
                        }}
                        className="lc-press px-4 h-9 rounded-[8px] text-[13px] font-medium cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        Save keybinds
                      </button>
                      {hkMsg && <span className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>{hkMsg}</span>}
                    </div>

                    <div className="space-y-2 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                      <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                        Built-in shortcuts
                      </div>
                      <Row
                        title="Quick Switcher & Message Search"
                        description="Jump to any server, channel, DM, message, or setting."
                        control={
                          <kbd className="mono-font text-[12px] px-2.5 py-1 rounded-[6px]" style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>
                            Ctrl+K
                          </kbd>
                        }
                      />
                      <Row
                        title="Mark all channels as read"
                        description="Clear unread indicators across all joined channels."
                        control={
                          <kbd className="mono-font text-[12px] px-2.5 py-1 rounded-[6px]" style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>
                            Shift+Esc
                          </kbd>
                        }
                      />
                      <Row
                        title="Close active modal or dialog"
                        description="Dismiss Settings, Quick Switcher, or overlays."
                        control={
                          <kbd className="mono-font text-[12px] px-2.5 py-1 rounded-[6px]" style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>
                            Esc
                          </kbd>
                        }
                      />
                    </div>
                  </div>
                )}

                {/* 10. ACTIVITY & STATUS */}
                {section === 'activity' && (
                  <div className="space-y-4">
                    <Row
                      title="Display current activity"
                      description="Share your live voice channel presence with friends and server members."
                      control={<LcSwitch checked={activityVisible} onCheckedChange={setActivityVisible} ariaLabel="Display current activity" />}
                    />

                    <section
                      className="p-4 rounded-[10px] space-y-3"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div>
                        <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                          Custom status
                        </div>
                        <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                          Quickly update the status message shown beside your profile.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          maxLength={128}
                          value={statusDraft}
                          onChange={(e) => setStatusDraft(e.target.value)}
                          placeholder="What are you working on?"
                          className="flex-1 min-w-[200px] h-9 px-3 rounded-[8px] text-[13px]"
                          style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        />
                        {customStatusText && (
                          <button
                            type="button"
                            onClick={() => {
                              setStatusDraft('');
                              setCustomStatusText('');
                              addToast('Custom status cleared');
                            }}
                            className="lc-press h-9 px-3 rounded-[8px] text-[12.5px] cursor-pointer"
                            style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                          >
                            Clear
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={statusSaving}
                          onClick={() => {
                            setStatusSaving(true);
                            setCustomStatusText(statusDraft.trim());
                            addToast(statusDraft.trim() ? 'Custom status updated' : 'Custom status cleared');
                            window.setTimeout(() => setStatusSaving(false), 180);
                          }}
                          className="lc-press h-9 px-4 rounded-[8px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          Save
                        </button>
                      </div>
                    </section>

                    <Row
                      title="Availability"
                      description="Switch your live presence indicator."
                      control={
                        <div className="flex flex-wrap gap-1.5 justify-end">
                          {(['online', 'idle', 'dnd', 'invisible', 'offline'] as AvailabilityOption[]).map((st) => {
                            const active = availabilityChoice === st;
                            return (
                              <button
                                key={st}
                                type="button"
                                onClick={() => handleSelectAvailability(st)}
                                className="lc-press inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[7px] text-[12px] font-medium capitalize cursor-pointer"
                                style={{
                                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-3)',
                                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                                  border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                                }}
                              >
                                <StatusIcon status={st} size={13} />
                                <span>{st === 'dnd' ? 'DND' : st}</span>
                              </button>
                            );
                          })}
                        </div>
                      }
                    />

                    {/* Current Voice Activity Preview */}
                    <section
                      aria-label="Current voice activity preview"
                      className="p-4 rounded-[12px] space-y-2.5"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                        Current voice activity preview
                      </div>
                      {activeCall ? (
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="w-9 h-9 rounded-[9px] flex items-center justify-center shrink-0"
                              style={{ backgroundColor: 'rgba(35,165,89,0.16)', color: 'var(--status-online)' }}
                            >
                              <Volume2 size={17} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                {activityVisible ? activeCall.channelName : 'Hidden from profile card'}
                              </div>
                              <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                                {callConnectionLabel} · {liveParticipants.length || 1} participant{(liveParticipants.length || 1) === 1 ? '' : 's'}
                                {activeCall.muted ? ' · Muted' : ''}
                                {activeCall.deafened ? ' · Deafened' : ''}
                                {activeCall.screenSharing ? ' · Screen sharing' : ''}
                              </div>
                            </div>
                          </div>
                          <span
                            className="mono-font text-[11px] px-2 py-0.5 rounded-full"
                            style={{ backgroundColor: 'rgba(35,165,89,0.16)', color: 'var(--status-online)' }}
                          >
                            {activityVisible ? 'Public' : 'Private'}
                          </span>
                        </div>
                      ) : (
                        <div
                          className="px-3.5 py-3 rounded-[8px] text-[12.5px]"
                          style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
                        >
                          Not connected to a voice channel right now. When you join a call, your live room badge previews here.
                        </div>
                      )}
                    </section>
                  </div>
                )}

                {/* 11. DATA EXPORT & DIAGNOSTICS */}
                {section === 'diagnostics' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                      <div className="p-3.5 rounded-[10px] space-y-1" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                          <Globe size={12} />
                          <span>Ping</span>
                        </div>
                        <div className="text-[18px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {pingMs > 0 ? `${pingMs} ms` : '—'}
                        </div>
                        <div className="mono-font text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          IN · MUM
                        </div>
                      </div>

                      <div className="p-3.5 rounded-[10px] space-y-1" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                          <HardDrive size={12} />
                          <span>RAM</span>
                        </div>
                        <div className="text-[18px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {ramMb.toFixed(1)} MB
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          Private working set
                        </div>
                      </div>

                      <div className="p-3.5 rounded-[10px] space-y-1" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                          <Cpu size={12} />
                          <span>CPU</span>
                        </div>
                        <div className="text-[18px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {cpuPct.toFixed(1)}%
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          Process load
                        </div>
                      </div>

                      <div className="p-3.5 rounded-[10px] space-y-1" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                          <Activity size={12} />
                          <span>Network</span>
                        </div>
                        <div className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {jitterMs.toFixed(1)} ms
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          Jitter · {packetLoss.toFixed(1)}% loss
                        </div>
                      </div>
                    </div>

                    <Row
                      title="Local cache storage"
                      description={
                        storageLoading
                          ? 'Checking local SQLite database…'
                          : storageSummary
                            ? `${storageSummary.sqlite_messages} cached messages · ${formatStorageBytes(storageSummary.sqlite_bytes)} DB · ${formatStorageBytes(storageSummary.media_cache_bytes)} media cache`
                            : 'Available in desktop app build (SQLite + FTS5 local cache).'
                      }
                      control={
                        <button
                          type="button"
                          onClick={() => setClearCacheOpen(true)}
                          disabled={clearingCache}
                          className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer disabled:opacity-60"
                          style={{ backgroundColor: 'rgba(217,79,79,0.16)', color: '#F28B8B', border: '1px solid rgba(217,79,79,0.32)' }}
                        >
                          <Trash2 size={13} />
                          <span>Clear Local Cache</span>
                        </button>
                      }
                    />

                    <CacheCapSelector />

                    <Row
                      title="Export local preferences (JSON)"
                      description="Downloads your theme, voice, SFX, and UI preferences as JSON. Passwords and auth tokens are never included."
                      control={
                        <button
                          type="button"
                          onClick={handleExportPreferences}
                          className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          <Download size={13} />
                          <span>Export JSON</span>
                        </button>
                      }
                    />

                    <div
                      className="p-4 rounded-[10px] space-y-2"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div>
                          <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                            Desktop updater check
                          </div>
                          <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                            Current version v{BRAND.version} · {BRAND.regionFull}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSection('about')}
                            className="lc-press h-8 px-3 rounded-[8px] text-[12px] cursor-pointer"
                            style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
                          >
                            Open About
                          </button>
                          {updateStatus === 'available' ? (
                            <button
                              type="button"
                              onClick={() => void handleDownloadAndInstallUpdate()}
                              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-semibold text-white cursor-pointer"
                              style={{ backgroundColor: 'var(--status-online)' }}
                            >
                              <Download size={14} strokeWidth={1.75} />
                              <span>Download &amp; Install{latestVersion ? ` v${latestVersion}` : ''}</span>
                            </button>
                          ) : updateStatus === 'ready' ? (
                            <button
                              type="button"
                              onClick={() => void restartAppToUpdate()}
                              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-semibold cursor-pointer"
                              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                            >
                              <RefreshCw size={14} strokeWidth={1.75} />
                              <span>Restart Now</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={updateStatus === 'checking' || updateStatus === 'downloading' || updateStatus === 'installing'}
                              onClick={() => void handleCheckUpdate()}
                              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer disabled:opacity-60"
                              style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                            >
                              {updateStatus === 'checking' || updateStatus === 'downloading' || updateStatus === 'installing' ? (
                                <Loader2 size={14} strokeWidth={1.75} className="animate-spin" />
                              ) : (
                                <RefreshCw size={14} strokeWidth={1.75} />
                              )}
                              <span>
                                {updateStatus === 'checking'
                                  ? 'Checking…'
                                  : updateStatus === 'downloading'
                                    ? `Downloading${updateProgress?.percent != null ? ` ${Math.round(updateProgress.percent)}%` : '…'}`
                                    : updateStatus === 'installing'
                                      ? 'Installing…'
                                      : 'Check for Updates'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                      {updateMessage && (
                        <div className="text-[12px]" style={{ color: updateStatus === 'error' ? '#F28B8B' : 'var(--text-secondary)' }}>
                          {updateMessage}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 12. ABOUT & DEVELOPER */}
                {section === 'about' && (
                  <div className="space-y-4">
                    <AboutDeveloperTab
                      appVersion={APP_VERSION}
                      ramMb={ramMb}
                      cpuPct={cpuPct}
                      potatoMode={potatoMode}
                      region={BRAND.regionFull}
                      updateStatus={updateStatus}
                      updateMessage={updateMessage}
                      latestVersion={latestVersion}
                      updateProgress={updateProgress}
                      onCheckForUpdates={handleCheckUpdate}
                      onDownloadAndInstall={handleDownloadAndInstallUpdate}
                      onRestartNow={() => void restartAppToUpdate()}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 p-4 rounded-[10px]" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
                      <span className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                        Current latency estimate: <strong className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{pingMs > 0 ? `${pingMs} ms` : 'Measuring…'}</strong>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid="copy-safe-diagnostics-btn"
                          onClick={() => {
                            const report = buildSafeDiagnosticsReport({
                              performanceMode: potatoMode ? 'potato' : 'rich',
                              online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
                              isDesktop: isTauri,
                            });
                            void navigator.clipboard.writeText(report).then(
                              () => addToast('Copied Safe Diagnostics (all URLs/keys/emails stripped)!'),
                              () => addToast('Could not copy diagnostics report.'),
                            );
                          }}
                          className="lc-press inline-flex items-center gap-1.5 px-3 h-9 rounded-[8px] text-[12.5px] font-medium cursor-pointer hover:bg-[var(--surface-3)]"
                          style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        >
                          <Copy size={13} strokeWidth={1.75} /> Copy Safe Diagnostics
                        </button>
                        <button
                          type="button"
                          onClick={() => void quitApp()}
                          className="lc-press inline-flex items-center gap-2 px-4 h-9 rounded-[8px] text-[13px] font-medium text-white cursor-pointer"
                          style={{ backgroundColor: 'var(--status-dnd)' }}
                        >
                          <Power size={14} strokeWidth={1.75} /> Quit LiteCord
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                  </div>
                </div>

                {/* Circular ESC close button top-right (sticky inside full-screen scroll pane) */}
                <div className="sticky top-0 shrink-0 pt-1">
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      aria-label="Close settings (Escape)"
                      className="group flex flex-col items-center gap-1 cursor-pointer focus-visible:outline-none"
                    >
                      <span
                        className="lc-press w-9 h-9 rounded-full flex items-center justify-center group-hover:bg-[var(--surface-4)] group-focus-visible:outline-2 group-focus-visible:outline-[var(--focus-ring)] group-focus-visible:outline-offset-2"
                        style={{
                          border: '1.5px solid var(--border-strong)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <X size={17} strokeWidth={2} />
                      </span>
                      <span
                        className="text-[11px] font-semibold tracking-[0.06em] select-none"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        ESC
                      </span>
                    </button>
                  </Dialog.Close>
                </div>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Accessible confirmation dialogs (zero window.confirm) */}
      <ConfirmDialog
        open={Boolean(deleteConnTarget)}
        onOpenChange={(open) => { if (!open) setDeleteConnTarget(null); }}
        title="Remove connected account?"
        description={
          deleteConnTarget
            ? `Remove ${deleteConnTarget.provider} (${deleteConnTarget.handle}) from your LiteCord profile? You can reconnect it anytime.`
            : ''
        }
        confirmLabel="Remove"
        destructive
        onConfirm={handleDeleteConnectionConfirmed}
      />

      <ConfirmDialog
        open={clearCacheOpen}
        onOpenChange={setClearCacheOpen}
        title="Clear local cache?"
        description="This deletes cached SQLite messages and temporary media files stored on this PC. Your account, servers, and preferences stay intact."
        confirmLabel="Clear cache"
        destructive
        loading={clearingCache}
        onConfirm={handleClearCacheConfirmed}
      />
    </>
  );
}
