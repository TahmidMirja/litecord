// Full Dedicated Voice & Stage Channel View:
// - Compact 40px sub-header (zero clipped stats at 820px/939px, isolated 1s timer, editable VC status,
//   user limit badge, Grid/Focus toggle, Side Chat w/ unread badge, Popout, ConnectionQualityPopover)
// - Avatar-tinted matte participant tiles (min-h-[168px], crisp speaking ring, per-tile memoized
//   speaking/muted subscriptions so speaking ticks NEVER re-render sibling tiles or the whole grid!)
// - Single active <video> decoder: shows calm placeholder in Theatre when CallPopout is open for the stream
// - Watch Stream Theatre View (hover HUD, res/FPS, 0–200% stream volume, multi-stream switcher, Fullscreen,
//   Stop Watching, compact strip below, error overlay + Retry)
// - Sleek centered floating Call Control Bar (Mic/Deafen/Cam w/ widened w-7 pickers, Radix DropdownMenu
//   Share Screen quality selector — ALL FREE 480p–1080p60 + Source, Soundboard, Krisp, Popout, Disconnect pill)
// - Preserves Allow Mic & Retry / Select Mic / Windows Mic / Sound recovery banner & toggleable Side Chat

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as ContextMenu from '@radix-ui/react-context-menu';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Focus,
  HeadphoneOff,
  Headphones,
  LayoutGrid,
  Loader2,
  Maximize,
  MessageSquare,
  Mic,
  MicOff,
  Minimize,
  MonitorUp,
  Music2,
  Pencil,
  PhoneOff,
  Subtitles,
  PictureInPicture2,
  Radio,
  RefreshCw,
  ShieldCheck,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LocalTrack, RemoteTrack } from 'livekit-client';
import {
  allowWebviewMediaPermissions,
  isTauri,
  openWindowsMicSettings,
  openWindowsSoundSettings,
  winToggleFullscreen,
} from '../../lib/tauri';
import { ILLUSTRATION_ASSETS, useGeneratedAsset } from '../../config/assets';
import { STREAM_PRESETS, type StreamPresetId } from '../../config/brand';
import { getSupabase } from '../../lib/supabase';
import { playSfx } from '../../lib/sfx';
import { isUuid, markChannelReadRemote } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import {
  useVoiceStore,
  type StreamQualityId,
  type VoiceLayoutMode,
} from '../../stores/useVoiceStore';
import { MessagePane } from '../chat/MessagePane';
import { Avatar } from '../ui/Avatar';
import { DecoratedAvatar } from '../cosmetics/ZeroDriftWrappers';
import { useCosmeticsStore } from '../../stores/useCosmeticsStore';
import { LcSlider, LcTooltip } from '../ui/primitives';
import { ConnectionQualityPopover } from './ConnectionQualityPopover';
import { ScreenShareModal } from './ScreenShareModal';
import { LiveCaptionsOverlay } from '../../features/captions/LiveCaptionsOverlay';
import { ModVoiceMenu } from './ModVoiceMenu';
import { StageChannelView } from './StageChannelView';

const VC_STATUS_STORAGE_KEY = 'litecord.vcStatus.v1';
const VC_READ_MSG_STORAGE_KEY = 'litecord.vcReadMsg.v1';

function readSavedVcLastReadId(channelId: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(VC_READ_MSG_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, unknown>;
    return typeof map[channelId] === 'string' ? (map[channelId] as string) : null;
  } catch {
    return null;
  }
}

function saveVcLastReadId(channelId: string, msgId: string): void {
  if (typeof window === 'undefined' || !msgId) return;
  try {
    const raw = window.localStorage.getItem(VC_READ_MSG_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[channelId] = msgId;
    window.localStorage.setItem(VC_READ_MSG_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

const STREAM_QUALITY_OPTIONS: { id: StreamQualityId; label: string; bitrate: string }[] = [
  ...STREAM_PRESETS.map((p) => ({ id: p.id as StreamQualityId, label: p.shortLabel, bitrate: p.maxBitrateLabel })),
  { id: 'source', label: 'Source', bitrate: 'Up to 6 Mbps' },
];

// Calm desaturated matte palette used when no custom avatarColor is assigned (avoids identical flat blue circles).
const MATTE_TILE_SWATCHES = ['#4F6E9A', '#4E7B6A', '#8A6A4E', '#6E5B85', '#4A7480', '#78636A'] as const;

// Permission bits matching migrations 0005 / 0010 / 0013 (+ ADMINISTRATOR & DISCONNECT_MEMBERS)
const MOD_PERM_MASK = 8n | 2048n | 65536n | 1048576n | 2097152n | 4194304n | 8388608n;

function hashString(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function resolveTileTheme(seed: string, customColor?: string | null): { avatarColor: string; tileBg: string } {
  const hasDistinctCustom = Boolean(customColor && customColor.trim().toLowerCase() !== '#4f7df3');
  const avatarColor = hasDistinctCustom
    ? (customColor as string)
    : MATTE_TILE_SWATCHES[hashString(seed) % MATTE_TILE_SWATCHES.length];
  const rgb = hexToRgb(avatarColor) ?? [79, 110, 154];
  return {
    avatarColor,
    tileBg: buildDynamicTileBg(rgb),
  };
}

const AVATAR_BG_CACHE_MAX = 128;
const avatarBgCache = new Map<string, [number, number, number] | null>();

function cacheAvatarRgb(url: string, rgb: [number, number, number] | null) {
  if (avatarBgCache.size >= AVATAR_BG_CACHE_MAX) {
    const firstKey = avatarBgCache.keys().next().value;
    if (firstKey !== undefined) avatarBgCache.delete(firstKey);
  }
  avatarBgCache.set(url, rgb);
}

function sampleImageBackgroundRgb(img: HTMLImageElement): [number, number, number] | null {
  try {
    const size = 16;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    // Prioritize outer ring pixels so a centered character reflects the profile picture's true background.
    let er = 0;
    let eg = 0;
    let eb = 0;
    let ec = 0;
    let ar = 0;
    let ag = 0;
    let ab = 0;
    let ac = 0;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = (y * size + x) * 4;
        const a = data[i + 3];
        if (a < 48) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        ar += r;
        ag += g;
        ab += b;
        ac += 1;
        if (x < 2 || y < 2 || x >= size - 2 || y >= size - 2) {
          er += r;
          eg += g;
          eb += b;
          ec += 1;
        }
      }
    }
    if (ec >= 12) {
      return [Math.round(er / ec), Math.round(eg / ec), Math.round(eb / ec)];
    }
    if (ac > 0) {
      return [Math.round(ar / ac), Math.round(ag / ac), Math.round(ab / ac)];
    }
    return null;
  } catch {
    return null;
  }
}

function buildDynamicTileBg(rgb: [number, number, number]): string {
  const [r, g, b] = rgb;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum > 210) {
    // Bright / white avatar background (e.g. sticker on white) -> clean warm/cool ivory card
    // matching Discord's dynamic voice tile aesthetic while keeping the bottom-left dark pill crisp.
    return `linear-gradient(180deg, rgba(${r}, ${g}, ${b}, 0.94) 0%, rgba(${Math.max(0, r - 24)}, ${Math.max(0, g - 24)}, ${Math.max(0, b - 28)}, 0.86) 100%)`;
  }
  if (lum < 26) {
    // Very dark background -> soft elevated matte wash so the tile stays distinct from the black stage.
    return `linear-gradient(180deg, rgba(${Math.min(255, r + 42)}, ${Math.min(255, g + 34)}, ${Math.min(255, b + 46)}, 0.94) 0%, rgba(${Math.min(255, r + 18)}, ${Math.min(255, g + 16)}, ${Math.min(255, b + 22)}, 0.96) 100%)`;
  }
  return `linear-gradient(180deg, rgba(${r}, ${g}, ${b}, 0.62) 0%, rgba(${Math.round(r * 0.36)}, ${Math.round(g * 0.36)}, ${Math.round(b * 0.40)}, 0.92) 100%)`;
}

function useSampledAvatarRgb(avatarUrl?: string | null): [number, number, number] | null {
  const [rgb, setRgb] = useState<[number, number, number] | null>(() => {
    if (!avatarUrl) return null;
    return avatarBgCache.get(avatarUrl) ?? null;
  });

  useEffect(() => {
    if (!avatarUrl) {
      setRgb(null);
      return;
    }
    if (avatarBgCache.has(avatarUrl)) {
      setRgb(avatarBgCache.get(avatarUrl) ?? null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (cancelled) return;
      const sampled = sampleImageBackgroundRgb(img);
      cacheAvatarRgb(avatarUrl, sampled);
      setRgb(sampled);
    };
    img.onerror = () => {
      if (cancelled) return;
      cacheAvatarRgb(avatarUrl, null);
      setRgb(null);
    };
    img.src = avatarUrl;
    return () => {
      cancelled = true;
      img.onload = null;
      img.onerror = null;
    };
  }, [avatarUrl]);

  return rgb;
}

function readSavedVcStatus(channelId: string): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem(VC_STATUS_STORAGE_KEY);
    if (!raw) return '';
    const map = JSON.parse(raw) as Record<string, unknown>;
    return typeof map[channelId] === 'string' ? (map[channelId] as string) : '';
  } catch {
    return '';
  }
}

function saveVcStatus(channelId: string, text: string): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(VC_STATUS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (text.trim()) map[channelId] = text.trim().slice(0, 80);
    else delete map[channelId];
    window.localStorage.setItem(VC_STATUS_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

function formatCallDuration(joinedAt: number, now: number): string {
  const totalSec = Math.max(0, Math.floor((now - joinedAt) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface MediaDeviceOption {
  deviceId: string;
  label: string;
}

// Isolated 1s timer leaf component so ticking never re-renders VoiceStage or participant tiles.
const StageDurationBadge = memo(function StageDurationBadge({ joinedAt }: { joinedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [joinedAt]);
  return (
    <span
      className="hidden sm:inline-flex items-center mono-font text-[11px] tabular-nums shrink-0 px-1.5 h-5 rounded-[5px]"
      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
    >
      {formatCallDuration(joinedAt, now)}
    </span>
  );
});

const VideoTrackView = memo(function VideoTrackView({
  track,
  mirror = false,
  className = '',
  onError,
  onMeta,
}: {
  track: RemoteTrack | LocalTrack;
  mirror?: boolean;
  className?: string;
  onError?: (msg: string) => void;
  onMeta?: (info: { width: number; height: number; fps: number | null }) => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const onErrorRef = useRef(onError);
  const onMetaRef = useRef(onMeta);
  const hasOnMeta = Boolean(onMeta);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    onMetaRef.current = onMeta;
  }, [onMeta]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const reportMeta = () => {
      if (!onMetaRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const settings = track.mediaStreamTrack?.getSettings?.();
      onMetaRef.current({
        width: el.videoWidth || settings?.width || 0,
        height: el.videoHeight || settings?.height || 0,
        fps: typeof settings?.frameRate === 'number' ? Math.round(settings.frameRate) : null,
      });
    };

    const handleLoaded = () => reportMeta();
    const handleErr = () => onErrorRef.current?.('Stream playback encountered a decode error.');

    if (hasOnMeta) {
      el.addEventListener('loadedmetadata', handleLoaded);
      el.addEventListener('resize', handleLoaded);
    }
    el.addEventListener('error', handleErr);

    track.attach(el);
    el.play().catch((err) => {
      onErrorRef.current?.(err instanceof Error ? err.message : 'Could not start video playback.');
    });

    let metaTimer: number | null = null;
    if (hasOnMeta) {
      reportMeta();
      metaTimer = window.setInterval(reportMeta, 2500);
    }

    return () => {
      if (metaTimer !== null) window.clearInterval(metaTimer);
      if (hasOnMeta) {
        el.removeEventListener('loadedmetadata', handleLoaded);
        el.removeEventListener('resize', handleLoaded);
      }
      el.removeEventListener('error', handleErr);
      try { el.pause(); } catch {}
      try { track.detach(el); } catch {}
      try {
        el.srcObject = null;
        el.load();
      } catch {}
    };
  }, [track, hasOnMeta]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={`w-full h-full object-contain bg-black ${mirror ? 'scale-x-[-1]' : ''} ${className}`}
    />
  );
});

// Per-tile memoized leaf subscribing to primitive fields so speaking ticks only re-render the talking tile.
const ParticipantTile = memo(function ParticipantTile({
  identity,
  channelId,
  canModerate,
  compact = false,
  isFocusMain = false,
  avatarSize,
  className = '',
  onFocusTile,
  onVideoError,
}: {
  identity: string;
  channelId: string;
  canModerate: boolean;
  compact?: boolean;
  isFocusMain?: boolean;
  avatarSize?: number;
  className?: string;
  layoutMode?: VoiceLayoutMode;
  hasScreenSharer?: boolean;
  onFocusTile: (id: string) => void;
  onVideoError: (msg: string) => void;
}) {
  const isLocal = useVoiceStore((s) => s.participants.find((p) => p.identity === identity)?.isLocal ?? false);
  const rawName = useVoiceStore((s) => s.participants.find((p) => p.identity === identity)?.name ?? '');
  const isSpeaking = useVoiceStore((s) => s.participants.find((p) => p.identity === identity)?.isSpeaking ?? false);
  const isMuted = useVoiceStore((s) => s.participants.find((p) => p.identity === identity)?.isMuted ?? false);
  const isDeafened = useVoiceStore((s) => Boolean(s.participants.find((p) => p.identity === identity)?.isDeafened));
  const isCameraOn = useVoiceStore((s) => s.participants.find((p) => p.identity === identity)?.isCameraOn ?? false);
  const isScreenSharing = useVoiceStore((s) => s.participants.find((p) => p.identity === identity)?.isScreenSharing ?? false);
  const cameraTrack = useVoiceStore((s) => s.participants.find((p) => p.identity === identity)?.cameraTrack ?? null);
  const screenTrack = useVoiceStore((s) => s.participants.find((p) => p.identity === identity)?.screenTrack ?? null);
  const isLocallyMuted = useVoiceStore((s) => Boolean(s.localMutedUsers[identity]));
  const isStreamSelected = useVoiceStore((s) => s.spotlightIdentity === identity);
  const setSpotlightIdentity = useVoiceStore((s) => s.setSpotlightIdentity);

  const profile = useAppStore((s) => s.usersById[identity]);

  const displayName = profile?.serverNickname || profile?.displayName || rawName || identity.slice(0, 8);
  const initials = profile?.initials || displayName.slice(0, 2).toUpperCase();
  const sampledAvatarRgb = useSampledAvatarRgb(profile?.avatarUrl);
  const { avatarColor, tileBg } = useMemo(() => {
    const base = resolveTileTheme(`${identity}:${displayName}`, profile?.avatarColor);
    if (!sampledAvatarRgb) return base;
    return {
      avatarColor: base.avatarColor,
      tileBg: buildDynamicTileBg(sampledAvatarRgb),
    };
  }, [identity, displayName, profile?.avatarColor, sampledAvatarRgb]);
  const showCamera = isCameraOn && cameraTrack && !compact;

  const handleCardActivate = () => {
    if (isScreenSharing && screenTrack) {
      setSpotlightIdentity(isStreamSelected ? null : identity);
      return;
    }
    onFocusTile(identity);
  };

  return (
    <ModVoiceMenu
      asContextMenu
      userId={identity}
      displayName={displayName}
      currentChannelId={channelId}
      canModerate={canModerate}
      isSelf={isLocal}
      isServerDeafened={isDeafened}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={handleCardActivate}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleCardActivate();
          }
        }}
        title={
          isScreenSharing && screenTrack
            ? (isStreamSelected ? 'Click to stop spotlighting stream' : 'Click to watch & expand stream')
            : isFocusMain
              ? 'Click to return to grid'
              : 'Click to highlight & expand card'
        }
        className={`group relative rounded-[12px] overflow-hidden flex flex-col items-center justify-center transition-[border-color,box-shadow] duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] ${
          compact
            ? 'h-[92px] p-2'
            : isFocusMain
              ? 'min-h-[260px] h-full p-4'
              : 'min-h-[180px] h-full p-4'
        } ${className}`}
        style={{
          background: showCamera ? '#0B0D11' : tileBg,
          backgroundColor: showCamera ? '#0B0D11' : 'var(--surface-2)',
          border: isSpeaking
            ? '2.5px solid var(--status-online)'
            : isFocusMain || (isStreamSelected && !compact)
              ? '2px solid var(--accent)'
              : '1px solid rgba(255,255,255,0.08)',
          boxShadow: isFocusMain && !isSpeaking ? '0 0 0 1px rgba(79,125,243,0.28)' : undefined,
        }}
      >
        {/* Subtle expand / shrink hint badge on hover */}
        {!compact && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-2 right-10 z-10 w-7 h-7 rounded-[7px] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
            style={{ backgroundColor: 'rgba(13,15,19,0.72)', color: 'rgba(255,255,255,0.9)' }}
          >
            {isFocusMain ? <Minimize size={13} strokeWidth={1.75} /> : <Maximize size={13} strokeWidth={1.75} />}
          </span>
        )}

        {/* Hover kebab ModVoiceMenu trigger */}
        <div className="absolute top-2 right-2 z-10 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          <ModVoiceMenu
            userId={identity}
            displayName={displayName}
            currentChannelId={channelId}
            canModerate={canModerate}
            isSelf={isLocal}
            isServerDeafened={isDeafened}
            trigger={
              <button
                type="button"
                aria-label={`Options for ${displayName}`}
                onClick={(e) => e.stopPropagation()}
                className="lc-press w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer"
                style={{ backgroundColor: 'rgba(13,15,19,0.78)', color: 'var(--text-primary)' }}
              >
                <ChevronDown size={14} strokeWidth={1.75} />
              </button>
            }
          />
        </div>

        {showCamera ? (
          <VideoTrackView track={cameraTrack} mirror={isLocal} onError={onVideoError} />
        ) : (
          <div className="rounded-full pointer-events-none">
            <DecoratedAvatar
              initials={initials}
              imageUrl={profile?.avatarUrl}
              color={avatarColor}
              size={avatarSize ?? (compact ? 40 : isFocusMain ? 116 : 96)}
              speaking={isSpeaking}
              decorationId={useCosmeticsStore.getState().byUserId[profile?.id ?? identity]?.avatarDecorationId}
              ringBg="rgba(0,0,0,0.22)"
            />
          </div>
        )}

        {/* Crisp LIVE + Watch Stream button overlay on streaming tiles */}
        {isScreenSharing && screenTrack && !isStreamSelected && !compact && (
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 z-10">
            <span className="px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold uppercase tracking-wider bg-[#D94F4F] text-white">
              LIVE
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSpotlightIdentity(identity);
              }}
              className="lc-press h-6 px-2 rounded-[5px] text-[11px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Watch Stream
            </button>
          </div>
        )}

        {/* Sleek Bottom-Left Name + Status Pill (exact desktop VC parity) */}
        <div
          className="absolute bottom-2.5 left-2.5 max-w-[calc(100%-20px)] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px]"
          style={{ backgroundColor: 'rgba(15,17,22,0.68)' }}
        >
          {isDeafened ? (
            <HeadphoneOff size={13} strokeWidth={2} className="shrink-0" style={{ color: '#F28B8B' }} />
          ) : isMuted ? (
            <MicOff size={13} strokeWidth={2} className="shrink-0" style={{ color: '#F28B8B' }} />
          ) : null}
          {isLocallyMuted && (
            <VolumeX size={13} strokeWidth={2} className="shrink-0" style={{ color: 'var(--status-idle)' }} />
          )}
          <span
            className="text-[12.5px] font-semibold truncate text-white"
            style={{ color: isSpeaking ? '#FFFFFF' : 'rgba(255,255,255,0.95)' }}
          >
            {displayName}
            {isLocal ? ' (You)' : ''}
          </span>
          {isScreenSharing && (compact || isStreamSelected) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSpotlightIdentity(identity);
              }}
              className="ml-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase bg-[#D94F4F] text-white cursor-pointer shrink-0"
            >
              LIVE
            </button>
          )}
        </div>
      </div>
    </ModVoiceMenu>
  );
});

const deviceMenuContentStyle = {
  backgroundColor: 'var(--surface-3)',
  border: '1px solid var(--border-default)',
  boxShadow: 'var(--shadow-popover)',
};

// Centered Floating Call Control Bar (zero blur, single crisp matte pill, widened w-7 chevrons, Radix Share Quality menu)
const CallControlsBar = memo(function CallControlsBar({
  muted,
  deafened,
  cameraOn,
  screenSharing,
  serverDeafened,
  isStageAudience,
  soundboardOpen,
  krispEnabled,
  noiseSuppressionMode,
  potatoMode,
  devices,
  selectedAudioInputId,
  selectedAudioOutputId,
  selectedCameraId,
  streamQuality: _streamQuality,
  onRefreshDevices,
  onSelectAudioInput,
  onSelectAudioOutput,
  onSelectCamera,
  onToggleMute,
  onToggleDeafen,
  onToggleCamera,
  onToggleScreenShare,
  onPickStreamQuality: _onPickStreamQuality,
  onToggleSoundboard,
  onToggleKrisp,
  onOpenPopout,
  onLeave,
}: {
  muted: boolean;
  deafened: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  serverDeafened: boolean;
  isStageAudience: boolean;
  soundboardOpen: boolean;
  krispEnabled: boolean;
  noiseSuppressionMode: 'krisp' | 'webrtc' | 'off';
  potatoMode: boolean;
  devices: { inputs: MediaDeviceOption[]; outputs: MediaDeviceOption[]; cameras: MediaDeviceOption[] };
  selectedAudioInputId: string | null;
  selectedAudioOutputId: string | null;
  selectedCameraId: string | null;
  streamQuality: StreamQualityId;
  onRefreshDevices: () => void;
  onSelectAudioInput: (id: string) => void;
  onSelectAudioOutput: (id: string) => void;
  onSelectCamera: (id: string) => void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
  onPickStreamQuality: (id: StreamQualityId) => void;
  onToggleSoundboard: () => void;
  onToggleKrisp: () => void;
  onOpenPopout: () => void;
  onLeave: () => void;
}) {
  return (
    <div
      className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100%-16px)] px-2 py-1.5 rounded-full flex flex-nowrap items-center justify-start sm:justify-center gap-1.5 overflow-x-auto lc-scroll"
      style={{
        backgroundColor: 'var(--surface-1)',
        border: '1px solid var(--border-default)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      {/* Mic Mute + Input Device Picker (w-7 chevron) */}
      <div className="flex items-center rounded-full overflow-hidden shrink-0" style={{ border: '1px solid var(--border-default)' }}>
        <LcTooltip label={isStageAudience ? 'Raise hand to speak' : muted ? 'Unmute mic' : 'Mute mic'}>
          <button
            type="button"
            disabled={isStageAudience}
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
            className="lc-press h-9 w-10 flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            style={{
              backgroundColor: muted || serverDeafened ? 'rgba(218,55,60,0.2)' : 'var(--surface-3)',
              color: muted || serverDeafened ? 'var(--status-dnd)' : 'var(--text-primary)',
            }}
          >
            {muted || serverDeafened ? <MicOff size={17} strokeWidth={1.75} /> : <Mic size={17} strokeWidth={1.75} />}
          </button>
        </LcTooltip>
        <DropdownMenu.Root onOpenChange={(o) => { if (o) onRefreshDevices(); }}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label="Select microphone"
              className="h-9 w-7 flex items-center justify-center cursor-pointer hover:bg-[var(--surface-4)]"
              style={{
                backgroundColor: 'var(--surface-3)',
                color: 'var(--text-secondary)',
                borderLeft: '1px solid var(--border-subtle)',
              }}
            >
              <ChevronDown size={13} strokeWidth={1.75} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content side="top" sideOffset={10} className="lc-pop-in z-[70] w-64 p-1.5 rounded-[10px]" style={deviceMenuContentStyle}>
              <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                Input Device
              </div>
              {devices.inputs.length === 0 ? (
                <div className="px-2.5 py-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>Default microphone</div>
              ) : (
                devices.inputs.map((d) => (
                  <DropdownMenu.Item
                    key={d.deviceId}
                    onSelect={() => onSelectAudioInput(d.deviceId)}
                    className="flex items-center justify-between gap-2 px-2.5 min-h-8 rounded-[6px] text-[12.5px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <span className="truncate">{d.label}</span>
                    {selectedAudioInputId === d.deviceId && <Check size={13} style={{ color: 'var(--accent)' }} />}
                  </DropdownMenu.Item>
                ))
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>

      {/* Deafen + Output Device Picker (w-7 chevron) */}
      <div className="flex items-center rounded-full overflow-hidden shrink-0" style={{ border: '1px solid var(--border-default)' }}>
        <LcTooltip label={deafened ? 'Undeafen' : 'Deafen'}>
          <button
            type="button"
            onClick={onToggleDeafen}
            aria-label={deafened ? 'Undeafen audio' : 'Deafen audio'}
            className="lc-press h-9 w-10 flex items-center justify-center cursor-pointer"
            style={{
              backgroundColor: deafened || serverDeafened ? 'rgba(218,55,60,0.2)' : 'var(--surface-3)',
              color: deafened || serverDeafened ? 'var(--status-dnd)' : 'var(--text-primary)',
            }}
          >
            {deafened || serverDeafened ? <HeadphoneOff size={17} strokeWidth={1.75} /> : <Headphones size={17} strokeWidth={1.75} />}
          </button>
        </LcTooltip>
        <DropdownMenu.Root onOpenChange={(o) => { if (o) onRefreshDevices(); }}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label="Select speaker"
              className="h-9 w-7 flex items-center justify-center cursor-pointer hover:bg-[var(--surface-4)]"
              style={{
                backgroundColor: 'var(--surface-3)',
                color: 'var(--text-secondary)',
                borderLeft: '1px solid var(--border-subtle)',
              }}
            >
              <ChevronDown size={13} strokeWidth={1.75} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content side="top" sideOffset={10} className="lc-pop-in z-[70] w-64 p-1.5 rounded-[10px]" style={deviceMenuContentStyle}>
              <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                Output Device
              </div>
              {devices.outputs.length === 0 ? (
                <div className="px-2.5 py-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>Default speaker</div>
              ) : (
                devices.outputs.map((d) => (
                  <DropdownMenu.Item
                    key={d.deviceId}
                    onSelect={() => onSelectAudioOutput(d.deviceId)}
                    className="flex items-center justify-between gap-2 px-2.5 min-h-8 rounded-[6px] text-[12.5px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <span className="truncate">{d.label}</span>
                    {selectedAudioOutputId === d.deviceId && <Check size={13} style={{ color: 'var(--accent)' }} />}
                  </DropdownMenu.Item>
                ))
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>

      {/* Camera + Camera Device Picker (w-7 chevron) */}
      <div className="flex items-center rounded-full overflow-hidden shrink-0" style={{ border: '1px solid var(--border-default)' }}>
        <LcTooltip label={isStageAudience ? 'Raise hand to share video' : cameraOn ? 'Turn off camera' : 'Turn on camera'}>
          <button
            type="button"
            disabled={isStageAudience}
            onClick={onToggleCamera}
            aria-label={cameraOn ? 'Turn off camera' : 'Turn on camera'}
            className="lc-press h-9 w-10 flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            style={{
              backgroundColor: cameraOn ? 'var(--accent)' : 'var(--surface-3)',
              color: cameraOn ? 'var(--accent-ink)' : 'var(--text-primary)',
            }}
          >
            {cameraOn ? <Video size={17} strokeWidth={1.75} /> : <VideoOff size={17} strokeWidth={1.75} />}
          </button>
        </LcTooltip>
        <DropdownMenu.Root onOpenChange={(o) => { if (o) onRefreshDevices(); }}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label="Select camera"
              className="h-9 w-7 flex items-center justify-center cursor-pointer hover:bg-[var(--surface-4)]"
              style={{
                backgroundColor: 'var(--surface-3)',
                color: 'var(--text-secondary)',
                borderLeft: '1px solid var(--border-subtle)',
              }}
            >
              <ChevronDown size={13} strokeWidth={1.75} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content side="top" sideOffset={10} className="lc-pop-in z-[70] w-64 p-1.5 rounded-[10px]" style={deviceMenuContentStyle}>
              <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                Camera Device
              </div>
              {devices.cameras.length === 0 ? (
                <div className="px-2.5 py-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>Default camera</div>
              ) : (
                devices.cameras.map((d) => (
                  <DropdownMenu.Item
                    key={d.deviceId}
                    onSelect={() => onSelectCamera(d.deviceId)}
                    className="flex items-center justify-between gap-2 px-2.5 min-h-8 rounded-[6px] text-[12.5px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <span className="truncate">{d.label}</span>
                    {selectedCameraId === d.deviceId && <Check size={13} style={{ color: 'var(--accent)' }} />}
                  </DropdownMenu.Item>
                ))
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>

      {/* Share Screen — Radix DropdownMenu for FREE presets (480p–1080p60 + Source) */}
      {screenSharing ? (
        <LcTooltip label="Stop sharing screen">
          <button
            type="button"
            onClick={onToggleScreenShare}
            aria-label="Stop sharing screen"
            className="lc-press h-9 px-3 rounded-full flex items-center gap-1.5 text-[12.5px] font-medium cursor-pointer shrink-0"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-ink)',
              border: '1px solid var(--accent)',
            }}
          >
            <MonitorUp size={16} strokeWidth={1.75} />
            <span className="hidden lg:inline">Stop</span>
          </button>
        </LcTooltip>
      ) : (
        <LcTooltip label={isStageAudience ? 'Raise hand to share screen' : 'Share screen (Free)'}>
          <button
            type="button"
            disabled={isStageAudience}
            onClick={() => {
              const ev = new CustomEvent('lc:open-screen-modal');
              window.dispatchEvent(ev);
            }}
            aria-label="Share screen"
            className="lc-press h-9 px-2.5 lg:px-3 rounded-full flex items-center gap-1.5 text-[12.5px] font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0 hover:bg-[var(--surface-4)]"
            style={{
              backgroundColor: 'var(--surface-3)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-default)',
            }}
          >
            <MonitorUp size={16} strokeWidth={1.75} />
            <span className="hidden lg:inline">Share</span>
          </button>
        </LcTooltip>
      )}

      {/* Soundboard */}
      <LcTooltip label="Soundboard">
        <button
          type="button"
          onClick={onToggleSoundboard}
          aria-label="Toggle soundboard"
          aria-pressed={soundboardOpen}
          className="lc-press w-9 h-9 rounded-full flex items-center justify-center cursor-pointer shrink-0 hover:bg-[var(--surface-4)]"
          style={{
            backgroundColor: soundboardOpen ? 'var(--accent-soft)' : 'var(--surface-3)',
            color: soundboardOpen ? 'var(--accent)' : 'var(--text-primary)',
            border: `1px solid ${soundboardOpen ? 'var(--accent)' : 'var(--border-default)'}`,
          }}
        >
          <Music2 size={16} strokeWidth={1.75} />
        </button>
      </LcTooltip>

      {/* Krisp Noise Suppression Toggle */}
      <LcTooltip
        label={
          potatoMode
            ? 'Noise suppression paused in Lite Mode'
            : !krispEnabled
              ? 'Noise suppression off'
              : noiseSuppressionMode === 'krisp'
                ? 'Noise suppression on (Krisp AI)'
                : noiseSuppressionMode === 'webrtc'
                  ? 'Noise suppression on (WebRTC filter)'
                  : 'Noise suppression starting…'
        }
      >
        <button
          type="button"
          disabled={potatoMode}
          onClick={onToggleKrisp}
          aria-label="Toggle noise suppression"
          aria-pressed={krispEnabled && !potatoMode}
          className="lc-press w-9 h-9 rounded-full hidden sm:flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0 hover:bg-[var(--surface-4)]"
          style={{
            backgroundColor: krispEnabled && !potatoMode ? 'var(--accent-soft)' : 'var(--surface-3)',
            color: krispEnabled && !potatoMode ? 'var(--accent)' : 'var(--text-secondary)',
            border: `1px solid ${krispEnabled && !potatoMode ? 'var(--accent)' : 'var(--border-default)'}`,
          }}
        >
          <ShieldCheck size={16} strokeWidth={1.75} />
        </button>
      </LcTooltip>

      {/* Popout */}
      <LcTooltip label="Popout window">
        <button
          type="button"
          onClick={onOpenPopout}
          aria-label="Open call popout"
          className="lc-press w-9 h-9 rounded-full flex items-center justify-center cursor-pointer shrink-0 hover:bg-[var(--surface-4)]"
          style={{
            backgroundColor: 'var(--surface-3)',
            color: 'var(--text-secondary)',
            border: '1px solid var(--border-default)',
          }}
        >
          <PictureInPicture2 size={16} strokeWidth={1.75} />
        </button>
      </LcTooltip>

      {/* Disconnect Red Pill */}
      <LcTooltip label="Disconnect">
        <button
          type="button"
          onClick={onLeave}
          aria-label="Disconnect voice"
          className="lc-press h-9 px-3 rounded-full flex items-center gap-1.5 text-[12.5px] font-semibold text-white cursor-pointer shrink-0"
          style={{ backgroundColor: 'var(--status-dnd)' }}
        >
          <PhoneOff size={16} strokeWidth={1.75} />
          <span className="hidden lg:inline">Leave</span>
        </button>
      </LcTooltip>
    </div>
  );
});

export function VoiceStage({ channelId, channelName }: { channelId: string; channelName: string }) {
  const activeCall = useAppStore((s) => s.activeCall);
  const callPopoutOpen = useAppStore((s) => s.callPopoutOpen);
  const channels = useAppStore((s) => s.channels);
  const dms = useAppStore((s) => s.dms);
  const serverOwners = useAppStore((s) => s.serverOwners);
  const authUserId = useAppStore((s) => s.authUserId);
  const usersById = useAppStore((s) => s.usersById);
  const presenceByUserId = useAppStore((s) => s.presenceByUserId);
  const soundboardOpen = useAppStore((s) => s.soundboardOpen);
  const krispEnabled = useAppStore((s) => s.krispEnabled);
  const potatoMode = useAppStore((s) => s.potatoMode);
  const roomStartedAt = useAppStore((s) => s.voiceRoomStartedAtByChannel[channelId] ?? null);
  const noiseSuppressionMode = useVoiceStore((s) => s.noiseSuppressionMode);
  const messagesCount = useAppStore((s) => s.messagesByChannel[channelId]?.length ?? 0);
  const latestMsgId = useAppStore((s) => {
    const list = s.messagesByChannel[channelId];
    return list && list.length > 0 ? list[list.length - 1].id : null;
  });
  const latestMsgAuthorId = useAppStore((s) => {
    const list = s.messagesByChannel[channelId];
    return list && list.length > 0 ? list[list.length - 1].authorId : null;
  });

  const joinVoiceChannel = useAppStore((s) => s.joinVoiceChannel);
  const setStreamPreset = useAppStore((s) => s.setStreamPreset);
  const setKrispEnabled = useAppStore((s) => s.setKrispEnabled);
  const setSoundboardOpen = useAppStore((s) => s.setSoundboardOpen);
  const toggleMute = useAppStore((s) => s.toggleMute);
  const toggleDeafen = useAppStore((s) => s.toggleDeafen);
  const toggleCamera = useAppStore((s) => s.toggleCamera);
  const toggleScreenShare = useAppStore((s) => s.toggleScreenShare);
  const leaveCall = useAppStore((s) => s.leaveCall);
  const setCallPopoutOpen = useAppStore((s) => s.setCallPopoutOpen);
  const setProfilePopoverUserId = useAppStore((s) => s.setProfilePopoverUserId);
  const addToast = useAppStore((s) => s.addToast);
  const [ccOpen, setCcOpen] = useState(false);

  const connectionState = useVoiceStore((s) => s.connectionState);
  const errorMessage = useVoiceStore((s) => s.errorMessage);
  const micError = useVoiceStore((s) => s.micError);
  const channelKind = useVoiceStore((s) => s.channelKind);
  const stageRole = useVoiceStore((s) => s.stageRole);
  const serverDeafened = useVoiceStore((s) => s.serverDeafened);
  const participants = useVoiceStore((s) => s.participants);
  const spotlightIdentity = useVoiceStore((s) => s.spotlightIdentity);
  const sideChatOpen = useVoiceStore((s) => s.sideChatOpen);
  const sideChatUnread = useVoiceStore((s) => s.sideChatUnread);
  const layoutMode = useVoiceStore((s) => s.layoutMode);
  const streamVolume = useVoiceStore((s) => s.streamVolume);
  const streamQuality = useVoiceStore((s) => s.streamQuality);
  const vcStatus = useVoiceStore((s) => s.vcStatus);
  const selectedAudioInputId = useVoiceStore((s) => s.selectedAudioInputId);
  const selectedAudioOutputId = useVoiceStore((s) => s.selectedAudioOutputId);
  const selectedCameraId = useVoiceStore((s) => s.selectedCameraId);

  const setSpotlightIdentity = useVoiceStore((s) => s.setSpotlightIdentity);
  const setSideChatOpen = useVoiceStore((s) => s.setSideChatOpen);
  const incrementSideChatUnread = useVoiceStore((s) => s.incrementSideChatUnread);
  const clearSideChatUnread = useVoiceStore((s) => s.clearSideChatUnread);
  const setLayoutMode = useVoiceStore((s) => s.setLayoutMode);
  const setStreamVolume = useVoiceStore((s) => s.setStreamVolume);
  const setStreamQuality = useVoiceStore((s) => s.setStreamQuality);
  const setVcStatus = useVoiceStore((s) => s.setVcStatus);
  const setSelectedAudioInputId = useVoiceStore((s) => s.setSelectedAudioInputId);
  const setSelectedAudioOutputId = useVoiceStore((s) => s.setSelectedAudioOutputId);
  const setSelectedCameraId = useVoiceStore((s) => s.setSelectedCameraId);
  const triggerRetry = useVoiceStore((s) => s.triggerRetry);
  const triggerMicRetry = useVoiceStore((s) => s.triggerMicRetry);
  const setMicError = useVoiceStore((s) => s.setMicError);

  const aloneIllustrationUrl = useGeneratedAsset(ILLUSTRATION_ASSETS['alone-voice']);

  const [allowingMic, setAllowingMic] = useState(false);
  const [editingStatus, setEditingStatus] = useState(false);
  const [statusDraft, setStatusDraft] = useState('');
  const [videoErr, setVideoErr] = useState<string | null>(null);
  const [videoRetryKey, setVideoRetryKey] = useState(0);
  const [streamMeta, setStreamMeta] = useState<{ width: number; height: number; fps: number | null }>({
    width: 0,
    height: 0,
    fps: null,
  });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [streamHudPinned, setStreamHudPinned] = useState(false);
  const [focusedIdentity, setFocusedIdentity] = useState<string | null>(null);
  const [sideChatWidth, setSideChatWidth] = useState<number>(() => {
    try {
      const n = Number(localStorage.getItem('litecord.vcSideChatW.v1'));
      if (Number.isFinite(n) && n >= 320 && n <= 640) return n;
    } catch {}
    return 440;
  });
  const sideChatResizeRef = useRef<{ startX: number; startW: number } | null>(null);
  const [userLimit, setUserLimit] = useState<number>(0);
  const [remoteChannelKind, setRemoteChannelKind] = useState<string | null>(null);
  const [canModerate, setCanModerate] = useState(false);
  const [devices, setDevices] = useState<{
    inputs: MediaDeviceOption[];
    outputs: MediaDeviceOption[];
    cameras: MediaDeviceOption[];
  }>({ inputs: [], outputs: [], cameras: [] });

  const prevStreamVolRef = useRef(100);
  const lastMsgCountRef = useRef(messagesCount);
  const lastSeenTailRef = useRef<string | null>(null);
  const hydratedChannelRef = useRef<string | null>(null);
  const theatreRef = useRef<HTMLDivElement | null>(null);
  const statusInputRef = useRef<HTMLInputElement | null>(null);
  const devicesMountedRef = useRef(true);
  const deviceTimerRef = useRef<number | null>(null);

  const channel = useMemo(() => channels.find((c) => c.id === channelId), [channels, channelId]);
  const inThisCall = activeCall?.channelId === channelId;
  const isStage =
    (channel?.kind as string) === 'stage' ||
    remoteChannelKind === 'stage' ||
    (inThisCall && channelKind === 'stage');
  const isStageAudience = isStage && inThisCall && stageRole === 'audience' && !canModerate;

  useEffect(() => {
    setVcStatus(readSavedVcStatus(channelId));
  }, [channelId, setVcStatus]);

  // Reset side-chat unread tracking cleanly per channel & avoid treating history hydration
  // (e.g. 0 -> 17 messages when rejoining VC or reopening app) as false unread red badges!
  useEffect(() => {
    hydratedChannelRef.current = null;
    lastMsgCountRef.current = useAppStore.getState().messagesByChannel[channelId]?.length ?? 0;
    const savedLocal = readSavedVcLastReadId(channelId);
    lastSeenTailRef.current = savedLocal;
    clearSideChatUnread();

    let cancelled = false;
    const sb = getSupabase();
    if (sb && authUserId && isUuid(channelId)) {
      void sb
        .from('read_states')
        .select('last_read_message_id')
        .eq('user_id', authUserId)
        .eq('channel_id', channelId)
        .maybeSingle()
        .then(({ data }) => {
          if (cancelled) return;
          const remoteId = typeof data?.last_read_message_id === 'string' ? data.last_read_message_id : null;
          if (remoteId) {
            lastSeenTailRef.current = remoteId;
            saveVcLastReadId(channelId, remoteId);
            const list = useAppStore.getState().messagesByChannel[channelId] ?? [];
            const idx = list.findIndex((m) => m.id === remoteId);
            if (idx >= 0 && !useVoiceStore.getState().sideChatOpen) {
              const unreadCount = list.slice(idx + 1).filter((m) => m.authorId !== authUserId).length;
              clearSideChatUnread();
              if (unreadCount > 0) incrementSideChatUnread(unreadCount);
            } else if (idx >= 0) {
              clearSideChatUnread();
            }
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [channelId, authUserId, clearSideChatUnread, incrementSideChatUnread]);

  // Persist read state whenever side chat is open or a new message arrives while open;
  // only increment unread for brand-new single live messages from other users.
  useEffect(() => {
    const prevCount = lastMsgCountRef.current;
    lastMsgCountRef.current = messagesCount;

    if (!latestMsgId) return;

    if (sideChatOpen) {
      lastSeenTailRef.current = latestMsgId;
      hydratedChannelRef.current = channelId;
      saveVcLastReadId(channelId, latestMsgId);
      clearSideChatUnread();
      if (authUserId && isUuid(channelId) && isUuid(latestMsgId)) {
        void markChannelReadRemote(channelId, latestMsgId);
      }
      return;
    }

    // Batch history hydration (0 -> N or delta > 1) must NOT invent false unread badges!
    if (hydratedChannelRef.current !== channelId || messagesCount - prevCount > 1) {
      hydratedChannelRef.current = channelId;
      const saved = lastSeenTailRef.current;
      if (saved) {
        const list = useAppStore.getState().messagesByChannel[channelId] ?? [];
        const idx = list.findIndex((m) => m.id === saved);
        if (idx >= 0) {
          const unreadAfter = list.slice(idx + 1).filter((m) => m.authorId !== authUserId).length;
          clearSideChatUnread();
          if (unreadAfter > 0) incrementSideChatUnread(unreadAfter);
          return;
        }
      }
      // No matching saved cursor (already seen before restart or brand-new load): treat history as read.
      lastSeenTailRef.current = latestMsgId;
      clearSideChatUnread();
      return;
    }

    // Single brand-new live message arriving while side chat is closed
    if (
      messagesCount === prevCount + 1 &&
      latestMsgId !== lastSeenTailRef.current &&
      latestMsgAuthorId !== authUserId
    ) {
      incrementSideChatUnread(1);
    }
  }, [
    channelId,
    messagesCount,
    latestMsgId,
    latestMsgAuthorId,
    sideChatOpen,
    authUserId,
    clearSideChatUnread,
    incrementSideChatUnread,
  ]);

  useEffect(() => {
    let cancelled = false;
    setCanModerate(false);
    setUserLimit(0);
    setRemoteChannelKind(null);

    const loadMeta = async () => {
      const sb = getSupabase();
      if (!sb || !authUserId || !isUuid(channelId)) return;

      const { data: chRow } = await sb
        .from('channels')
        .select('server_id,kind,user_limit')
        .eq('id', channelId)
        .maybeSingle();

      if (cancelled || !chRow) return;
      setUserLimit(Number(chRow.user_limit ?? 0));
      setRemoteChannelKind(typeof chRow.kind === 'string' ? chRow.kind : null);

      const srvId = chRow.server_id as string | null;
      if (!srvId) return;

      if (serverOwners[srvId] === authUserId) {
        if (!cancelled) setCanModerate(true);
        return;
      }

      const [{ data: memberRoles }, { data: roles }] = await Promise.all([
        sb.from('member_roles').select('role_id').eq('server_id', srvId).eq('user_id', authUserId),
        sb.from('roles').select('id,permissions,is_default').eq('server_id', srvId),
      ]);

      if (cancelled || !roles) return;
      const assignedIds = new Set((memberRoles ?? []).map((mr) => mr.role_id as string));
      let combined = 0n;
      for (const r of roles) {
        if (r.is_default || assignedIds.has(r.id as string)) {
          try {
            combined |= BigInt(String(r.permissions ?? '0'));
          } catch {}
        }
      }
      if (!cancelled) setCanModerate((combined & MOD_PERM_MASK) !== 0n);
    };

    void loadMeta();
    return () => {
      cancelled = true;
    };
  }, [channelId, authUserId, serverOwners]);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      if (!devicesMountedRef.current) return;
      const inputs: MediaDeviceOption[] = [];
      const outputs: MediaDeviceOption[] = [];
      const cameras: MediaDeviceOption[] = [];
      list.forEach((d, idx) => {
        if (d.kind === 'audioinput') {
          inputs.push({ deviceId: d.deviceId, label: d.label || `Microphone ${inputs.length + 1 || idx + 1}` });
        } else if (d.kind === 'audiooutput') {
          outputs.push({ deviceId: d.deviceId, label: d.label || `Speaker ${outputs.length + 1 || idx + 1}` });
        } else if (d.kind === 'videoinput') {
          cameras.push({ deviceId: d.deviceId, label: d.label || `Camera ${cameras.length + 1 || idx + 1}` });
        }
      });
      setDevices({ inputs, outputs, cameras });
    } catch {}
  }, []);

  // Debounce USB audio driver devicechange bursts by 250ms.
  useEffect(() => {
    devicesMountedRef.current = true;
    void refreshDevices();
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    const onChangeDebounced = () => {
      if (deviceTimerRef.current !== null) window.clearTimeout(deviceTimerRef.current);
      deviceTimerRef.current = window.setTimeout(() => {
        deviceTimerRef.current = null;
        void refreshDevices();
      }, 250);
    };
    if (md?.addEventListener) md.addEventListener('devicechange', onChangeDebounced);
    window.addEventListener('lc:devices-refresh', onChangeDebounced);
    return () => {
      devicesMountedRef.current = false;
      if (deviceTimerRef.current !== null) {
        window.clearTimeout(deviceTimerRef.current);
        deviceTimerRef.current = null;
      }
      if (md?.removeEventListener) md.removeEventListener('devicechange', onChangeDebounced);
      window.removeEventListener('lc:devices-refresh', onChangeDebounced);
    };
  }, [refreshDevices]);

  const handleAllowMicAndRetry = async () => {
    setAllowingMic(true);
    try {
      await allowWebviewMediaPermissions();
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        const probe = await navigator.mediaDevices.getUserMedia({
          audio: selectedAudioInputId ? { deviceId: { ideal: selectedAudioInputId } } : true,
        });
        probe.getTracks().forEach((t) => t.stop());
      }
      await refreshDevices();
      setMicError(null);
      triggerMicRetry();
      addToast('Microphone enabled — connecting mic!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microphone access is still blocked.';
      setMicError(msg);
      addToast('Still blocked — open Windows Mic Settings to allow LiteCord.');
    } finally {
      setAllowingMic(false);
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    setVideoErr(null);
    setStreamMeta({ width: 0, height: 0, fps: null });
  }, [spotlightIdentity]);

  const activeStreams = useMemo(
    () => participants.filter((p) => p.isScreenSharing && p.screenTrack),
    [participants],
  );
  const screenSharer = useMemo(
    () => (spotlightIdentity ? participants.find((p) => p.identity === spotlightIdentity && p.screenTrack) : undefined),
    [participants, spotlightIdentity],
  );

  const streamViewers = useMemo(() => {
    if (!screenSharer) return [] as Array<{ id: string; name: string; initials: string; avatarUrl?: string | null; avatarColor: string }>;
    const list: Array<{ id: string; name: string; initials: string; avatarUrl?: string | null; avatarColor: string }> = [];
    const seen = new Set<string>();
    for (const p of Object.values(presenceByUserId)) {
      if (p.status === 'offline' || p.voiceChannelId !== channelId || p.watchingStreamOf !== screenSharer.identity) continue;
      if (seen.has(p.userId)) continue;
      seen.add(p.userId);
      const u = usersById[p.userId];
      const dn = u?.displayName || u?.username || 'Member';
      list.push({
        id: p.userId,
        name: dn,
        initials: u?.initials || dn.slice(0, 2).toUpperCase(),
        avatarUrl: u?.avatarUrl,
        avatarColor: u?.avatarColor || '#4F7DF3',
      });
    }
    if (authUserId && spotlightIdentity === screenSharer.identity && !seen.has(authUserId)) {
      const u = usersById[authUserId];
      const dn = u?.displayName || u?.username || 'You';
      list.push({
        id: authUserId,
        name: dn,
        initials: u?.initials || dn.slice(0, 2).toUpperCase(),
        avatarUrl: u?.avatarUrl,
        avatarColor: u?.avatarColor || '#4F7DF3',
      });
    }
    return list;
  }, [screenSharer, presenceByUserId, channelId, usersById, authUserId, spotlightIdentity]);

  const prevLocalStreamViewersRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!activeCall?.screenSharing || !authUserId) {
      prevLocalStreamViewersRef.current.clear();
      return;
    }
    const nextIds = new Set<string>();
    for (const p of Object.values(presenceByUserId)) {
      if (
        p.status !== 'offline' &&
        p.voiceChannelId === channelId &&
        p.watchingStreamOf === authUserId &&
        p.userId !== authUserId
      ) {
        nextIds.add(p.userId);
        if (!prevLocalStreamViewersRef.current.has(p.userId)) {
          playSfx('stream_viewer_joined');
        }
      }
    }
    prevLocalStreamViewersRef.current = nextIds;
  }, [activeCall?.screenSharing, authUserId, channelId, presenceByUserId]);

  const participantIds = useMemo(() => participants.map((p) => p.identity), [participants]);

  // Live participants already inside this VC (shown as profile cards BEFORE joining!)
  const preJoinMembers = useMemo(() => {
    if (inThisCall) return [] as Array<{
      id: string;
      name: string;
      initials: string;
      avatarUrl?: string | null;
      avatarColor: string;
      muted: boolean;
      deafened: boolean;
      streaming: boolean;
      camera: boolean;
      speaking: boolean;
    }>;
    const list: Array<{
      id: string;
      name: string;
      initials: string;
      avatarUrl?: string | null;
      avatarColor: string;
      muted: boolean;
      deafened: boolean;
      streaming: boolean;
      camera: boolean;
      speaking: boolean;
    }> = [];
    const seen = new Set<string>();
    for (const p of Object.values(presenceByUserId)) {
      if (p.status === 'offline' || p.voiceChannelId !== channelId || seen.has(p.userId)) continue;
      seen.add(p.userId);
      const u = usersById[p.userId];
      const name = u?.serverNickname || u?.displayName || u?.username || 'Member';
      list.push({
        id: p.userId,
        name,
        initials: u?.initials || name.slice(0, 2).toUpperCase(),
        avatarUrl: u?.avatarUrl,
        avatarColor: u?.avatarColor || '#4F7DF3',
        muted: Boolean(p.muted || u?.voiceStatus?.muted),
        deafened: Boolean(p.deafened || u?.voiceStatus?.deafened),
        streaming: Boolean(p.streaming || u?.voiceStatus?.streaming),
        camera: Boolean(p.camera || u?.voiceStatus?.camera),
        speaking: Boolean(!p.muted && !p.deafened && (p.speaking || u?.voiceStatus?.speaking)),
      });
    }
    return list;
  }, [inThisCall, presenceByUserId, channelId, usersById]);

  const activeDmForCall = useMemo(
    () => dms.find((d) => d.id === channelId) ?? null,
    [dms, channelId],
  );
  const callingPeerIds = useMemo(() => {
    if (!inThisCall || !activeDmForCall?.memberIds?.length) return [] as string[];
    const joined = new Set(participantIds);
    return activeDmForCall.memberIds.filter((uid) => uid && uid !== authUserId && !joined.has(uid));
  }, [inThisCall, activeDmForCall, participantIds, authUserId]);
  const totalStageCount = participantIds.length + callingPeerIds.length;

  const focusTargetId = useMemo(() => {
    if (layoutMode !== 'focus' || participants.length === 0) return null;
    return (
      participants.find((p) => p.identity === focusedIdentity)?.identity ??
      participants.find((p) => p.isSpeaking)?.identity ??
      participants.find((p) => !p.isLocal)?.identity ??
      participants[0].identity
    );
  }, [layoutMode, participants, focusedIdentity]);

  // Clicking any participant card in Grid or Focus expands/highlights it (never opens ProfilePopover).
  // Clicking the already-expanded main card toggles cleanly back to Grid mode.
  const handleFocusTile = useCallback(
    (id: string) => {
      if (layoutMode === 'focus' && focusTargetId === id) {
        setLayoutMode('grid');
        setFocusedIdentity(null);
      } else {
        setFocusedIdentity(id);
        setLayoutMode('focus');
      }
    },
    [layoutMode, focusTargetId, setLayoutMode],
  );

  const commitVcStatus = () => {
    const clean = statusDraft.trim().slice(0, 80);
    setVcStatus(clean);
    saveVcStatus(channelId, clean);
    setEditingStatus(false);
  };

  const toggleFullscreen = async () => {
    try {
      if (isTauri) {
        const next = await winToggleFullscreen();
        setIsFullscreen(next);
        return;
      }
      const el = theatreRef.current;
      if (!el) return;
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      try {
        const el = theatreRef.current;
        if (el && !document.fullscreenElement) await el.requestFullscreen();
        else if (document.fullscreenElement) await document.exitFullscreen();
      } catch {}
    }
  };

  const handleToggleStreamMute = () => {
    if (streamVolume > 0) {
      prevStreamVolRef.current = streamVolume;
      setStreamVolume(0);
    } else {
      setStreamVolume(prevStreamVolRef.current || 100);
    }
  };

  const handlePickStreamQuality = useCallback(
    (id: StreamQualityId) => {
      setStreamQuality(id);
      if (id !== 'source') {
        setStreamPreset(id as StreamPresetId);
      }
      toggleScreenShare();
    },
    [setStreamQuality, setStreamPreset, toggleScreenShare],
  );

  const [screenModalOpen, setScreenModalOpen] = useState(false);

  useEffect(() => {
    const onOpen = () => setScreenModalOpen(true);
    window.addEventListener('lc:open-screen-modal', onOpen);
    return () => window.removeEventListener('lc:open-screen-modal', onOpen);
  }, []);

  const handleToggleSoundboard = useCallback(() => {
    setSoundboardOpen(!soundboardOpen);
  }, [setSoundboardOpen, soundboardOpen]);

  const handleToggleKrisp = useCallback(() => {
    setKrispEnabled(!krispEnabled);
  }, [setKrispEnabled, krispEnabled]);

  const handleOpenPopout = useCallback(() => {
    setCallPopoutOpen(true);
  }, [setCallPopoutOpen]);

  const handleRefreshDevicesSync = useCallback(() => {
    void refreshDevices();
  }, [refreshDevices]);

  const streamSharerProfile = screenSharer ? usersById[screenSharer.identity] : undefined;
  const streamSharerName = screenSharer
    ? streamSharerProfile?.serverNickname || streamSharerProfile?.displayName || screenSharer.name
    : '';
  const streamResolutionLabel =
    streamMeta.width > 0 && streamMeta.height > 0
      ? `${streamMeta.height}p${streamMeta.fps ? ` · ${streamMeta.fps} fps` : ''}`
      : 'Live';

  const hasScreenSharer = Boolean(screenSharer);
  const showPopoutPlaceholder = Boolean(screenSharer && screenSharer.screenTrack && callPopoutOpen);

  return (
    <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden" style={{ backgroundColor: 'var(--surface-0)' }}>
      {/* Main Stage Column */}
      <div className="relative flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Compact 40px Stage Sub-Header (avoids double-header bloat & prevents clipping at 820px / 939px) */}
        <header
          className="h-10 px-2.5 flex items-center justify-between gap-2 shrink-0 min-w-0"
          style={{ backgroundColor: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
            {isStage ? (
              <Radio
                size={15}
                strokeWidth={1.75}
                className="shrink-0"
                style={{ color: connectionState === 'connected' ? 'var(--status-online)' : 'var(--text-secondary)' }}
              />
            ) : (
              <Volume2
                size={15}
                strokeWidth={1.75}
                className="shrink-0"
                style={{ color: connectionState === 'connected' ? 'var(--status-online)' : 'var(--text-secondary)' }}
              />
            )}
            <span
              className="text-[12.5px] font-semibold truncate"
              style={{ color: 'var(--text-primary)' }}
              title={channelName}
            >
              {inThisCall && connectionState === 'connected' ? 'Live Stage' : channelName}
            </span>

            {(roomStartedAt || (inThisCall && activeCall)) && (
              <StageDurationBadge joinedAt={roomStartedAt ?? activeCall!.joinedAt} />
            )}

            {/* Editable VC Status */}
            <div className="hidden lg:flex items-center min-w-0">
              {editingStatus ? (
                <input
                  ref={statusInputRef}
                  type="text"
                  value={statusDraft}
                  onChange={(e) => setStatusDraft(e.target.value)}
                  onBlur={commitVcStatus}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitVcStatus();
                    else if (e.key === 'Escape') setEditingStatus(false);
                  }}
                  placeholder="Set voice status…"
                  maxLength={80}
                  autoFocus
                  className="h-6 w-36 px-2 rounded-[5px] text-[11.5px] focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-default)',
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setStatusDraft(vcStatus);
                    setEditingStatus(true);
                  }}
                  className="group/st inline-flex items-center gap-1 h-6 px-1.5 rounded-[5px] text-[11.5px] hover:bg-[var(--surface-3)] cursor-pointer max-w-[160px] truncate"
                  style={{ color: vcStatus ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                >
                  <span className="truncate">{vcStatus || 'Set status'}</span>
                  <Pencil size={10} className="shrink-0 opacity-60 group-hover/st:opacity-100" />
                </button>
              )}
            </div>

            {userLimit > 0 && (
              <span
                className="inline-flex items-center gap-1 h-5 px-1.5 rounded-full text-[10.5px] font-medium tabular-nums shrink-0"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border-subtle)',
                }}
                title={`Channel limit: ${userLimit} users`}
              >
                <Users size={10} strokeWidth={1.75} />
                <span>
                  {participantIds.length}/{userLimit}
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="shrink-0">
              <ConnectionQualityPopover side="bottom" align="end" />
            </div>

            {!isStage && (
              <div
                className="flex items-center p-0.5 rounded-[7px]"
                style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
              >
                <LcTooltip label="Grid layout" side="bottom">
                  <button
                    type="button"
                    onClick={() => setLayoutMode('grid')}
                    aria-label="Grid layout"
                    aria-pressed={layoutMode === 'grid'}
                    className="w-6 h-6 rounded-[5px] flex items-center justify-center cursor-pointer"
                    style={{
                      backgroundColor: layoutMode === 'grid' ? 'var(--surface-4)' : 'transparent',
                      color: layoutMode === 'grid' ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    <LayoutGrid size={13} strokeWidth={1.75} />
                  </button>
                </LcTooltip>
                <LcTooltip label="Focus layout" side="bottom">
                  <button
                    type="button"
                    onClick={() => setLayoutMode('focus')}
                    aria-label="Focus layout"
                    aria-pressed={layoutMode === 'focus'}
                    className="w-6 h-6 rounded-[5px] flex items-center justify-center cursor-pointer"
                    style={{
                      backgroundColor: layoutMode === 'focus' ? 'var(--surface-4)' : 'transparent',
                      color: layoutMode === 'focus' ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    <Focus size={13} strokeWidth={1.75} />
                  </button>
                </LcTooltip>
              </div>
            )}

            {inThisCall && (
              <LcTooltip label="Floating popout" side="bottom">
                <button
                  type="button"
                  onClick={handleOpenPopout}
                  aria-label="Open call popout"
                  className="lc-press flex items-center justify-center w-7 h-7 rounded-[7px] hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <PictureInPicture2 size={13} strokeWidth={1.75} />
                </button>
              </LcTooltip>
            )}

            <span className="h-4 w-px mx-0.5 shrink-0" style={{ backgroundColor: 'var(--border-subtle)' }} />

            <button
              type="button"
              onClick={() => setSideChatOpen(!sideChatOpen)}
              aria-label={sideChatOpen ? 'Hide side chat' : 'Show side chat'}
              className="lc-press relative flex items-center gap-1.5 h-7 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer shrink-0"
              style={{
                backgroundColor: sideChatOpen ? 'var(--accent-soft)' : 'var(--surface-2)',
                color: sideChatOpen ? 'var(--accent)' : 'var(--text-primary)',
                border: `1px solid ${sideChatOpen ? 'var(--accent)' : 'var(--border-subtle)'}`,
              }}
            >
              <MessageSquare size={13} strokeWidth={1.75} />
              <span>Chat</span>
              {!sideChatOpen && sideChatUnread > 0 && (
                <span
                  className="min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center text-[10px] font-bold text-white tabular-nums"
                  style={{ backgroundColor: 'var(--status-dnd)' }}
                >
                  {sideChatUnread > 99 ? '99+' : sideChatUnread}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Actionable Microphone Permission / Device Recovery Banner */}
        {inThisCall && micError && (
          <div
            role="alert"
            className="mx-3 mt-2.5 px-3 py-2 rounded-[10px] flex flex-wrap items-center justify-between gap-2 text-[12px] shrink-0"
            style={{
              backgroundColor: 'rgba(218,55,60,0.12)',
              border: '1px solid rgba(218,55,60,0.34)',
              color: '#F59B9B',
            }}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <MicOff size={14} strokeWidth={1.75} className="shrink-0" />
              <span className="min-w-0">
                <strong className="text-white">Mic unavailable:</strong> {micError}
                {/denied|permission|notallowed/i.test(micError)
                  ? ' — Click "Allow Mic & Retry" or enable Microphone access in Windows Privacy Settings.'
                  : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {devices.inputs.length > 0 && (
                <select
                  aria-label="Choose microphone"
                  value={selectedAudioInputId ?? ''}
                  onChange={(e) => {
                    setSelectedAudioInputId(e.target.value || null);
                    triggerMicRetry();
                  }}
                  className="h-7 px-2 rounded-[6px] text-[11.5px] max-w-[152px]"
                  style={{
                    backgroundColor: 'var(--surface-0)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <option value="">Default Microphone</option>
                  {devices.inputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
                  ))}
                </select>
              )}
              <button
                type="button"
                disabled={allowingMic}
                onClick={() => void handleAllowMicAndRetry()}
                className="lc-press inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {allowingMic ? <Loader2 size={12} className="animate-spin" /> : <Mic size={12} />}
                <span>Allow Mic &amp; Retry</span>
              </button>
              <button
                type="button"
                onClick={() => void openWindowsMicSettings()}
                className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
                style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: '#FFFFFF' }}
              >
                <ExternalLink size={11} />
                <span>Windows Mic</span>
              </button>
              <button
                type="button"
                onClick={() => void openWindowsSoundSettings()}
                className="lc-press inline-flex items-center gap-1 h-7 px-2 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
                style={{ backgroundColor: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.9)' }}
              >
                <span>Sound</span>
              </button>
            </div>
          </div>
        )}

        {/* Connection Error Banner */}
        {errorMessage && (
          <div
            className="mx-3 mt-2.5 px-3 py-2 rounded-[10px] flex items-center justify-between gap-3 text-[12px] shrink-0"
            style={{
              backgroundColor: 'rgba(218,55,60,0.12)',
              border: '1px solid rgba(218,55,60,0.34)',
              color: '#F59B9B',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle size={14} strokeWidth={1.75} className="shrink-0" />
              <span className="truncate">{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={triggerRetry}
              className="lc-press flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer shrink-0"
              style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: '#FFFFFF' }}
            >
              <RefreshCw size={12} />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Watch Stream Spotlight / Theatre View (with Discord-style Right-Click Stream Menu) */}
        {screenSharer && screenSharer.screenTrack ? (
          <>
            <ContextMenu.Root>
              <ContextMenu.Trigger asChild>
                <div
                  ref={theatreRef}
                  onMouseEnter={() => setStreamHudPinned(true)}
                  onMouseLeave={() => setStreamHudPinned(false)}
                  className="group/theatre relative flex-1 min-h-[200px] mx-3 mt-2.5 rounded-[12px] overflow-hidden"
                  style={{
                    backgroundColor: showPopoutPlaceholder ? 'var(--surface-2)' : '#0B0D11',
                    border: '1px solid var(--border-default)',
                  }}
                >
              {showPopoutPlaceholder ? (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <div
                    className="w-12 h-12 rounded-full flex items-center justify-center"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <PictureInPicture2 size={22} strokeWidth={1.75} />
                  </div>
                  <div className="space-y-1">
                    <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Viewing stream in Popout window
                    </div>
                    <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                      Showing {streamSharerName}&apos;s screen in a single decoder to keep CPU usage low.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCallPopoutOpen(false)}
                    className="lc-press h-8 px-3.5 rounded-[8px] text-[12px] font-semibold cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    Show Here
                  </button>
                </div>
              ) : (
                <>
                  <VideoTrackView
                    key={`${screenSharer.identity}:${videoRetryKey}`}
                    track={screenSharer.screenTrack}
                    onError={setVideoErr}
                    onMeta={setStreamMeta}
                  />

                  {/* Honest Playback Error Overlay + Retry */}
                  {videoErr && (
                    <div
                      className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 p-6 text-center"
                      style={{ backgroundColor: 'rgba(13,15,19,0.92)' }}
                    >
                      <AlertTriangle size={26} style={{ color: 'var(--status-dnd)' }} />
                      <div className="space-y-1 max-w-sm">
                        <div className="text-[14px] font-semibold text-white">Stream playback failed</div>
                        <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                          {videoErr}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setVideoErr(null);
                          setVideoRetryKey((k) => k + 1);
                        }}
                        className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        <RefreshCw size={13} />
                        <span>Retry Playback</span>
                      </button>
                    </div>
                  )}

                  {/* Top Hover HUD */}
                  <div
                    className={`absolute top-0 left-0 right-0 z-10 p-3 flex flex-wrap items-center justify-between gap-2 transition-opacity duration-150 ${
                      streamHudPinned
                        ? 'opacity-100'
                        : 'opacity-0 group-hover/theatre:opacity-100 group-focus-within/theatre:opacity-100'
                    }`}
                    style={{ background: 'linear-gradient(to bottom, rgba(0,0,0,0.82), rgba(0,0,0,0))' }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar
                        initials={streamSharerProfile?.initials || streamSharerName.slice(0, 2).toUpperCase()}
                        imageUrl={streamSharerProfile?.avatarUrl}
                        color={streamSharerProfile?.avatarColor || '#4F6E9A'}
                        size={26}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12.5px] font-semibold text-white truncate">{streamSharerName}</span>
                          <span className="px-1.5 py-0.5 rounded-[4px] text-[9.5px] font-bold uppercase tracking-wider bg-[#D94F4F] text-white">
                            LIVE
                          </span>
                        </div>
                        <div
                          className="flex items-center gap-1.5 text-[10.5px] tabular-nums"
                          style={{ color: 'rgba(255,255,255,0.72)' }}
                        >
                          <span>{streamResolutionLabel}</span>
                          <span>·</span>
                          <span>{participantIds.length} in room</span>
                        </div>
                      </div>
                    </div>

                    {activeStreams.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeStreams.map((st) => {
                          const active = st.identity === screenSharer.identity;
                          return (
                            <button
                              key={st.identity}
                              type="button"
                              onClick={() => setSpotlightIdentity(st.identity)}
                              className="lc-press h-6 px-2.5 rounded-full text-[11px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: active ? 'var(--accent)' : 'rgba(255,255,255,0.16)',
                                color: active ? 'var(--accent-ink)' : '#FFFFFF',
                              }}
                            >
                              {usersById[st.identity]?.displayName || st.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Corner Viewer Avatar Chips */}
                  {streamViewers.length > 0 && (
                    <div
                      title={`Watching: ${streamViewers.map((v) => v.name).join(', ')}`}
                      className="pointer-events-none absolute top-3 right-3 z-20 flex items-center gap-1.5 px-2 py-1 rounded-full"
                      style={{
                        backgroundColor: 'rgba(13,15,19,0.78)',
                        border: '1px solid rgba(255,255,255,0.14)',
                      }}
                    >
                      <div className="flex items-center -space-x-1.5">
                        {streamViewers.slice(0, 4).map((v) => (
                          <div key={v.id} className="rounded-full ring-1 ring-[#0D0F13]">
                            <Avatar
                              initials={v.initials}
                              imageUrl={v.avatarUrl}
                              color={v.avatarColor}
                              size={20}
                              alt={v.name}
                            />
                          </div>
                        ))}
                      </div>
                      <span className="text-[10.5px] font-semibold text-white/90 tabular-nums pr-0.5">
                        {streamViewers.length > 4 ? `+${streamViewers.length - 4}` : `${streamViewers.length} watching`}
                      </span>
                    </div>
                  )}

                  {/* Bottom Hover HUD */}
                  <div
                    className={`absolute bottom-0 left-0 right-0 z-10 p-3 flex flex-wrap items-center justify-between gap-2.5 transition-opacity duration-150 ${
                      streamHudPinned
                        ? 'opacity-100'
                        : 'opacity-0 group-hover/theatre:opacity-100 group-focus-within/theatre:opacity-100'
                    }`}
                    style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.86), rgba(0,0,0,0))' }}
                  >
                    <div className="flex items-center gap-2 w-44">
                      <button
                        type="button"
                        onClick={handleToggleStreamMute}
                        aria-label={streamVolume === 0 ? 'Unmute stream' : 'Mute stream'}
                        className="w-7 h-7 rounded-[7px] flex items-center justify-center text-white hover:bg-white/15 cursor-pointer shrink-0"
                      >
                        {streamVolume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
                      </button>
                      <div className="flex-1">
                        <LcSlider
                          value={streamVolume}
                          min={0}
                          max={200}
                          step={5}
                          onValueChange={setStreamVolume}
                          ariaLabel="Stream volume"
                        />
                      </div>
                      <span className="mono-font text-[10.5px] tabular-nums text-white/85 w-9 text-right">
                        {streamVolume}%
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void toggleFullscreen()}
                        aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                        className="lc-press h-7 px-2.5 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-medium text-white cursor-pointer hover:bg-white/20"
                        style={{ backgroundColor: 'rgba(255,255,255,0.12)' }}
                      >
                        {isFullscreen ? <Minimize size={13} /> : <Maximize size={13} />}
                        <span>{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSpotlightIdentity(null)}
                        aria-label="Stop watching stream"
                        className="lc-press h-7 px-2.5 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-semibold text-white cursor-pointer"
                        style={{ backgroundColor: 'var(--status-dnd)' }}
                      >
                        <X size={13} />
                        <span>Stop Watching</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
                </div>
              </ContextMenu.Trigger>
              <ContextMenu.Portal>
                <ContextMenu.Content
                  className="lc-pop-in z-[90] w-56 p-1.5 rounded-[10px] focus:outline-none"
                  style={{
                    backgroundColor: 'var(--surface-3)',
                    border: '1px solid var(--border-strong)',
                    boxShadow: 'var(--shadow-popover)',
                  }}
                >
                  {activeCall?.screenSharing && (
                    <>
                      <ContextMenu.Item
                        onSelect={() => toggleScreenShare()}
                        className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] font-medium outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                        style={{ color: 'var(--status-dnd)' }}
                      >
                        <MonitorUp size={15} strokeWidth={1.75} />
                        <span>Stop Streaming</span>
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onSelect={() => {
                          toggleScreenShare();
                          window.setTimeout(() => {
                            if (!useAppStore.getState().activeCall?.screenSharing) {
                              useAppStore.getState().toggleScreenShare();
                            }
                          }, 220);
                        }}
                        className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <RefreshCw size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                        <span>Change Stream</span>
                      </ContextMenu.Item>
                      <ContextMenu.Sub>
                        <ContextMenu.SubTrigger
                          className="flex items-center justify-between gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <span>Stream Quality</span>
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </ContextMenu.SubTrigger>
                        <ContextMenu.Portal>
                          <ContextMenu.SubContent
                            sideOffset={6}
                            className="lc-pop-in z-[95] w-48 p-1.5 rounded-[10px] focus:outline-none"
                            style={{
                              backgroundColor: 'var(--surface-3)',
                              border: '1px solid var(--border-strong)',
                              boxShadow: 'var(--shadow-popover)',
                            }}
                          >
                            {STREAM_QUALITY_OPTIONS.map((opt) => (
                              <ContextMenu.Item
                                key={opt.id}
                                onSelect={() => {
                                  setStreamQuality(opt.id);
                                  if (opt.id !== 'source') setStreamPreset(opt.id as StreamPresetId);
                                  addToast(`Stream quality set to ${opt.label}`);
                                }}
                                className="flex items-center justify-between gap-2 px-2.5 h-8 rounded-[6px] text-[12.5px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                                style={{ color: streamQuality === opt.id ? 'var(--accent)' : 'var(--text-primary)' }}
                              >
                                <span>{opt.label}</span>
                                {streamQuality === opt.id && <Check size={13} />}
                              </ContextMenu.Item>
                            ))}
                          </ContextMenu.SubContent>
                        </ContextMenu.Portal>
                      </ContextMenu.Sub>
                      <ContextMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                    </>
                  )}
                  <ContextMenu.Item
                    onSelect={() => setCallPopoutOpen(true)}
                    className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <PictureInPicture2 size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                    <span>Pop Out Stream</span>
                  </ContextMenu.Item>
                  <ContextMenu.Item
                    onSelect={() => setSpotlightIdentity(null)}
                    className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <X size={14} strokeWidth={1.75} />
                    <span>Stop Watching</span>
                  </ContextMenu.Item>
                </ContextMenu.Content>
              </ContextMenu.Portal>
            </ContextMenu.Root>

            {/* Compact Participants Strip Below Theatre (+ bottom clearance for floating call bar) */}
            <div className={`shrink-0 overflow-x-auto overflow-y-hidden lc-scroll px-3 pt-2.5 ${inThisCall ? 'pb-[68px]' : 'pb-3'}`}>
              <div className="grid grid-flow-col auto-cols-[164px] gap-2">
                {participantIds.map((id) => (
                  <ParticipantTile
                    key={id}
                    identity={id}
                    channelId={channelId}
                    canModerate={canModerate}
                    compact
                    layoutMode={layoutMode}
                    hasScreenSharer={hasScreenSharer}
                    onFocusTile={handleFocusTile}
                    onVideoError={setVideoErr}
                  />
                ))}
              </div>
            </div>
          </>
        ) : isStage ? (
          <div className={`flex-1 flex flex-col min-h-0 overflow-y-auto lc-scroll ${inThisCall ? 'pb-[68px]' : ''}`}>
            <StageChannelView
              channelId={channelId}
              channelName={channelName}
              serverId={channel?.serverId ?? null}
              canModerate={canModerate}
              inThisCall={inThisCall}
              liveTiles={participants}
              onJoinCall={() => joinVoiceChannel(channelId, channelName)}
              onWatchStream={(id) => setSpotlightIdentity(id)}
            />
          </div>
        ) : (
          /* Standard Voice Channel Grid / Focus View */
          <div
            className={`flex-1 flex flex-col min-h-0 overflow-y-auto lc-scroll px-3.5 pt-3.5 gap-3 ${
              inThisCall ? 'pb-[72px]' : 'pb-4'
            }`}
          >
            {/* Active Streams Banner Strip */}
            {activeStreams.length > 0 && (
              <div className="flex flex-wrap gap-2 shrink-0">
                {activeStreams.map((st) => (
                  <div
                    key={`live-${st.identity}`}
                    className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-[10px]"
                    style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-[#D94F4F] text-white">
                        LIVE
                      </span>
                      <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        {usersById[st.identity]?.displayName || st.name} is streaming
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSpotlightIdentity(st.identity)}
                      className="lc-press h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      Watch Stream
                    </button>
                  </div>
                ))}
              </div>
            )}

            {!inThisCall ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-5 text-center p-6">
                {preJoinMembers.length > 0 ? (
                  <div className="w-full max-w-[680px] space-y-4">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11.5px] font-semibold"
                      style={{
                        backgroundColor: 'rgba(35,165,89,0.14)',
                        color: 'var(--status-online)',
                        border: '1px solid rgba(35,165,89,0.32)',
                      }}
                    >
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--status-online)' }} />
                      <span>
                        {preJoinMembers.length} {preJoinMembers.length === 1 ? 'person' : 'people'} currently in {channelName}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      {preJoinMembers.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setProfilePopoverUserId(m.id)}
                          className="lc-press group relative flex flex-col items-center gap-2.5 w-[150px] p-4 rounded-[14px] cursor-pointer text-center"
                          style={{
                            backgroundColor: 'var(--surface-2)',
                            border: `1.5px solid ${m.speaking ? 'var(--status-online)' : 'var(--border-default)'}`,
                            boxShadow: m.speaking ? '0 0 0 2px rgba(35,165,89,0.2)' : undefined,
                          }}
                        >
                          {m.streaming && (
                            <span
                              className="absolute top-2 right-2 px-1.5 py-0.5 rounded-[4px] text-[9.5px] font-bold uppercase tracking-wider text-white"
                              style={{ backgroundColor: '#D94F4F' }}
                            >
                              LIVE
                            </span>
                          )}
                          <Avatar
                            initials={m.initials}
                            imageUrl={m.avatarUrl}
                            color={m.avatarColor}
                            size={60}
                            alt={m.name}
                            speaking={m.speaking}
                          />
                          <div className="w-full min-w-0 space-y-1">
                            <div
                              className="text-[13px] font-semibold truncate"
                              style={{ color: 'var(--text-primary)' }}
                              title={m.name}
                            >
                              {m.name}
                            </div>
                            <div className="flex items-center justify-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {m.deafened ? (
                                <>
                                  <HeadphoneOff size={12} style={{ color: 'var(--status-dnd)' }} />
                                  <span>Deafened</span>
                                </>
                              ) : m.muted ? (
                                <>
                                  <MicOff size={12} style={{ color: 'var(--status-dnd)' }} />
                                  <span>Muted</span>
                                </>
                              ) : m.streaming ? (
                                <>
                                  <MonitorUp size={12} style={{ color: '#F28B8B' }} />
                                  <span>Streaming</span>
                                </>
                              ) : m.camera ? (
                                <>
                                  <Video size={12} style={{ color: 'var(--status-online)' }} />
                                  <span>Camera On</span>
                                </>
                              ) : (
                                <>
                                  <Mic size={12} style={{ color: 'var(--status-online)' }} />
                                  <span>{m.speaking ? 'Speaking' : 'In Voice'}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  aloneIllustrationUrl && (
                    <img
                      src={aloneIllustrationUrl}
                      alt=""
                      className="w-36 h-36 object-contain opacity-90 select-none"
                      loading="lazy"
                      decoding="async"
                    />
                  )
                )}
                <div className="space-y-1 max-w-sm">
                  <h3 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {channelName}
                  </h3>
                  <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {preJoinMembers.length > 0
                      ? 'Click a member card to view their profile, or join the voice channel.'
                      : 'Join this voice channel to talk, turn on your camera, or share your screen for free.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => joinVoiceChannel(channelId, channelName)}
                  className="lc-press h-9 px-5 rounded-[9px] text-[13px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {preJoinMembers.length > 0 ? 'Join Voice Call' : 'Join Voice'}
                </button>
              </div>
            ) : connectionState === 'connecting' && participantIds.length === 0 ? (
              <div
                className="flex-1 flex flex-col items-center justify-center gap-2 text-[12.5px]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Loader2 size={22} className="animate-spin" style={{ color: 'var(--accent)' }} />
                <span>Joining {channelName}…</span>
              </div>
            ) : layoutMode === 'focus' && focusTargetId ? (
              <div className="flex-1 flex flex-col min-h-0 gap-2.5">
                <div className="flex-1 min-h-[200px]">
                  <ParticipantTile
                    identity={focusTargetId}
                    channelId={channelId}
                    canModerate={canModerate}
                    isFocusMain
                    layoutMode={layoutMode}
                    hasScreenSharer={hasScreenSharer}
                    onFocusTile={handleFocusTile}
                    onVideoError={setVideoErr}
                  />
                </div>
                {participantIds.length > 1 && (
                  <div className="shrink-0 overflow-x-auto overflow-y-hidden lc-scroll">
                    <div className="grid grid-flow-col auto-cols-[164px] gap-2">
                      {participantIds
                        .filter((id) => id !== focusTargetId)
                        .map((id) => (
                          <ParticipantTile
                            key={id}
                            identity={id}
                            channelId={channelId}
                            canModerate={canModerate}
                            compact
                            layoutMode={layoutMode}
                            hasScreenSharer={hasScreenSharer}
                            onFocusTile={handleFocusTile}
                            onVideoError={setVideoErr}
                          />
                        ))}
                    </div>
                  </div>
                )}
              </div>
            ) : totalStageCount <= 1 ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-4 max-w-[780px] mx-auto w-full min-h-0">
                {participantIds[0] && (
                  <div className="w-full max-w-[680px] flex-1 max-h-[420px] min-h-[240px]">
                    <ParticipantTile
                      identity={participantIds[0]}
                      channelId={channelId}
                      canModerate={canModerate}
                      avatarSize={116}
                      layoutMode={layoutMode}
                      hasScreenSharer={hasScreenSharer}
                      onFocusTile={handleFocusTile}
                      onVideoError={setVideoErr}
                    />
                  </div>
                )}
                <div className="flex flex-col items-center gap-1 text-center shrink-0">
                  {aloneIllustrationUrl && (
                    <img
                      src={aloneIllustrationUrl}
                      alt=""
                      className="w-20 h-20 object-contain opacity-85 select-none"
                      loading="lazy"
                      decoding="async"
                    />
                  )}
                  <p className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    It&apos;s quiet in here
                  </p>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Invite a friend or wait for others to join {channelName}.
                  </p>
                </div>
              </div>
            ) : totalStageCount === 2 ? (
              /* Exact 2-user full-bleed vertical stack (top & bottom, matching desktop Discord) */
              <div className="flex-1 grid grid-cols-1 grid-rows-2 gap-2.5 w-full min-h-0 max-w-[1160px] mx-auto">
                {participantIds.map((id) => (
                  <ParticipantTile
                    key={id}
                    identity={id}
                    channelId={channelId}
                    canModerate={canModerate}
                    avatarSize={112}
                    layoutMode={layoutMode}
                    hasScreenSharer={hasScreenSharer}
                    onFocusTile={handleFocusTile}
                    onVideoError={setVideoErr}
                  />
                ))}
                {callingPeerIds.map((uid) => {
                  const u = usersById[uid];
                  const dn = u?.displayName || u?.username || 'Member';
                  const init = u?.initials || dn.slice(0, 2).toUpperCase();
                  return (
                    <div
                      key={`calling-${uid}`}
                      className="lc-calling-pulse relative rounded-[14px] flex flex-col items-center justify-center gap-3 min-h-[168px] overflow-hidden select-none"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px dashed var(--border-strong)',
                      }}
                    >
                      <Avatar
                        initials={init}
                        imageUrl={u?.avatarUrl}
                        color={u?.avatarColor || '#4F7DF3'}
                        size={96}
                        alt={dn}
                      />
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {dn}
                        </span>
                        <span
                          className="text-[11.5px] font-medium px-2.5 py-0.5 rounded-full"
                          style={{ backgroundColor: 'rgba(35,165,89,0.16)', color: 'var(--status-online)' }}
                        >
                          Calling…
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : totalStageCount === 3 ? (
              /* Exact 3-user layout: 2 tiles top row, 1 centered wide tile bottom row */
              <div className="flex-1 grid grid-cols-2 grid-rows-2 gap-2.5 w-full min-h-0 max-w-[1200px] mx-auto">
                {participantIds.map((id, idx) => (
                  <ParticipantTile
                    key={id}
                    identity={id}
                    channelId={channelId}
                    canModerate={canModerate}
                    avatarSize={100}
                    className={callingPeerIds.length === 0 && idx === 2 ? 'col-span-2 w-full sm:w-1/2 mx-auto' : ''}
                    layoutMode={layoutMode}
                    hasScreenSharer={hasScreenSharer}
                    onFocusTile={handleFocusTile}
                    onVideoError={setVideoErr}
                  />
                ))}
                {callingPeerIds.map((uid, cIdx) => {
                  const u = usersById[uid];
                  const dn = u?.displayName || u?.username || 'Member';
                  const init = u?.initials || dn.slice(0, 2).toUpperCase();
                  const isThird = participantIds.length + cIdx === 2;
                  return (
                    <div
                      key={`calling-${uid}`}
                      className={`lc-calling-pulse relative rounded-[14px] flex flex-col items-center justify-center gap-2.5 min-h-[168px] overflow-hidden select-none ${isThird ? 'col-span-2 w-full sm:w-1/2 mx-auto' : ''}`}
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px dashed var(--border-strong)',
                      }}
                    >
                      <Avatar initials={init} imageUrl={u?.avatarUrl} color={u?.avatarColor || '#4F7DF3'} size={86} alt={dn} />
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>{dn}</span>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(35,165,89,0.16)', color: 'var(--status-online)' }}>
                          Calling…
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : totalStageCount === 4 ? (
              /* Exact 4-user 2x2 full-bleed grid */
              <div className="flex-1 grid grid-cols-2 grid-rows-2 gap-2.5 w-full min-h-0 max-w-[1240px] mx-auto">
                {participantIds.map((id) => (
                  <ParticipantTile
                    key={id}
                    identity={id}
                    channelId={channelId}
                    canModerate={canModerate}
                    avatarSize={92}
                    layoutMode={layoutMode}
                    hasScreenSharer={hasScreenSharer}
                    onFocusTile={handleFocusTile}
                    onVideoError={setVideoErr}
                  />
                ))}
                {callingPeerIds.map((uid) => {
                  const u = usersById[uid];
                  const dn = u?.displayName || u?.username || 'Member';
                  const init = u?.initials || dn.slice(0, 2).toUpperCase();
                  return (
                    <div
                      key={`calling-${uid}`}
                      className="lc-calling-pulse relative rounded-[14px] flex flex-col items-center justify-center gap-2.5 min-h-[168px] overflow-hidden select-none"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px dashed var(--border-strong)',
                      }}
                    >
                      <Avatar initials={init} imageUrl={u?.avatarUrl} color={u?.avatarColor || '#4F7DF3'} size={80} alt={dn} />
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{dn}</span>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(35,165,89,0.16)', color: 'var(--status-online)' }}>
                          Calling…
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex-1 grid grid-cols-2 lg:grid-cols-3 gap-2.5 w-full min-h-0 auto-rows-fr">
                {participantIds.map((id) => (
                  <ParticipantTile
                    key={id}
                    identity={id}
                    channelId={channelId}
                    canModerate={canModerate}
                    avatarSize={76}
                    layoutMode={layoutMode}
                    hasScreenSharer={hasScreenSharer}
                    onFocusTile={handleFocusTile}
                    onVideoError={setVideoErr}
                  />
                ))}
                {callingPeerIds.map((uid) => {
                  const u = usersById[uid];
                  const dn = u?.displayName || u?.username || 'Member';
                  const init = u?.initials || dn.slice(0, 2).toUpperCase();
                  return (
                    <div
                      key={`calling-${uid}`}
                      className="lc-calling-pulse relative rounded-[14px] flex flex-col items-center justify-center gap-2 min-h-[156px] overflow-hidden select-none"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px dashed var(--border-strong)',
                      }}
                    >
                      <Avatar initials={init} imageUrl={u?.avatarUrl} color={u?.avatarColor || '#4F7DF3'} size={68} alt={dn} />
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>{dn}</span>
                        <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(35,165,89,0.16)', color: 'var(--status-online)' }}>
                          Calling…
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Sleek Centered Floating Call Control Bar */}
        {inThisCall && activeCall && ccOpen && (
          <LiveCaptionsOverlay onClose={() => setCcOpen(false)} />
        )}
        {inThisCall && activeCall && (
          <button
            type="button"
            onClick={() => setCcOpen((v) => !v)}
            aria-label="Toggle live voice captions"
            aria-pressed={ccOpen}
            title="Live Voice Captions (CC)"
            className="lc-press absolute bottom-4 right-4 z-[35] inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[11.5px] font-semibold cursor-pointer shadow-lg"
            style={{
              backgroundColor: ccOpen ? 'var(--accent)' : 'var(--surface-3)',
              color: ccOpen ? 'var(--accent-ink)' : 'var(--text-secondary)',
              border: '1px solid var(--border-default)',
            }}
          >
            <Subtitles size={13} /> CC
          </button>
        )}
        {inThisCall && activeCall && (
          <CallControlsBar
            muted={activeCall.muted}
            deafened={activeCall.deafened}
            cameraOn={activeCall.cameraOn}
            screenSharing={activeCall.screenSharing}
            serverDeafened={serverDeafened}
            isStageAudience={isStageAudience}
            soundboardOpen={soundboardOpen}
            krispEnabled={krispEnabled}
            noiseSuppressionMode={noiseSuppressionMode}
            potatoMode={potatoMode}
            devices={devices}
            selectedAudioInputId={selectedAudioInputId}
            selectedAudioOutputId={selectedAudioOutputId}
            selectedCameraId={selectedCameraId}
            streamQuality={streamQuality}
            onRefreshDevices={handleRefreshDevicesSync}
            onSelectAudioInput={setSelectedAudioInputId}
            onSelectAudioOutput={setSelectedAudioOutputId}
            onSelectCamera={setSelectedCameraId}
            onToggleMute={toggleMute}
            onToggleDeafen={toggleDeafen}
            onToggleCamera={toggleCamera}
            onToggleScreenShare={toggleScreenShare}
            onPickStreamQuality={handlePickStreamQuality}
            onToggleSoundboard={handleToggleSoundboard}
            onToggleKrisp={handleToggleKrisp}
            onOpenPopout={handleOpenPopout}
            onLeave={leaveCall}
          />
        )}
      </div>

      {/* Spacious Resizable Side Text Chat (exact Discord VC ergonomics) */}
      {sideChatOpen && (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize voice side chat"
            title="Drag to resize · Double-click to reset"
            onPointerDown={(e) => {
              sideChatResizeRef.current = { startX: e.clientX, startW: sideChatWidth };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const s = sideChatResizeRef.current;
              if (!s) return;
              const next = Math.min(640, Math.max(320, s.startW + (s.startX - e.clientX)));
              setSideChatWidth(next);
            }}
            onPointerUp={(e) => {
              if (!sideChatResizeRef.current) return;
              sideChatResizeRef.current = null;
              try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
              try { localStorage.setItem('litecord.vcSideChatW.v1', String(Math.round(sideChatWidth))); } catch {}
            }}
            onPointerCancel={(e) => {
              sideChatResizeRef.current = null;
              try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
            }}
            onLostPointerCapture={() => {
              sideChatResizeRef.current = null;
            }}
            onDoubleClick={() => {
              setSideChatWidth(420);
              try { localStorage.setItem('litecord.vcSideChatW.v1', '420'); } catch {}
            }}
            className="w-1.5 shrink-0 cursor-col-resize hover:bg-[var(--accent)]/40 transition-colors"
            style={{ backgroundColor: 'var(--border-subtle)' }}
          />
          <aside
            className="shrink-0 flex flex-col min-h-0 overflow-hidden max-w-[52%]"
            style={{ width: `${sideChatWidth}px`, backgroundColor: 'var(--surface-2)' }}
          >
            <div
              className="h-10 px-3.5 flex items-center justify-between shrink-0"
              style={{ borderBottom: '1px solid var(--border-subtle)' }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} className="shrink-0" />
                <span className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                  {channelName} Chat
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSideChatOpen(false)}
                aria-label="Close voice side chat"
                className="w-7 h-7 flex items-center justify-center rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={15} strokeWidth={1.75} />
              </button>
            </div>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <MessagePane channelId={channelId} compact />
            </div>
          </aside>
        </>
      )}

      <ScreenShareModal
        open={screenModalOpen}
        onOpenChange={setScreenModalOpen}
        quality={streamQuality}
        onSelectQuality={(q) => {
          setStreamQuality(q);
          if (q !== 'source') setStreamPreset(q as StreamPresetId);
        }}
        onStartShare={(mode, q) => {
          if (mode === 'camera') {
            if (!activeCall?.cameraOn) toggleCamera();
          } else {
            handlePickStreamQuality(q);
          }
        }}
      />
    </div>
  );
}
