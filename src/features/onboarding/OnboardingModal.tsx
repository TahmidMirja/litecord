// 3-Step First-Launch Onboarding Wizard (100% Free Forever, Skippable on Every Step)
// Step 1: Avatar & Bio (onboarding-welcome.webp + 5 default avatars + 6 studio banners + WebP upload)
// Step 2: Theme & Rich/Potato Mode (4 free themes + Lite/Rich toggle + frame quick-pick)
// Step 3: Mic Check + quick actions (Add Friends / Join Server / Create Server / Skip for now)
import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Mic,
  MicOff,
  Palette,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  User,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import {
  BANNER_ASSETS,
  DEFAULT_AVATAR_ASSETS,
  FRAME_ASSETS,
  ILLUSTRATION_ASSETS,
  type BannerAssetKey,
  type DefaultAvatarAssetKey,
  type FrameAssetKey,
  loadGeneratedAsset,
  useGeneratedAsset,
} from '../../config/assets';
import { AVATAR_FRAMES, THEMES, type AvatarFrame, type BannerStyle } from '../../config/brand';
import { ProfileBannerEffect } from '../../components/effects/MotionEffects';
import { Avatar } from '../../components/ui/Avatar';
import { LcSwitch } from '../../components/ui/primitives';
import { COMPRESS_TARGETS, formatBytes, prepareFileForUpload } from '../../lib/compressImage';
import { updateMyProfilePatch, uploadProfileMedia } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

export const ONBOARDED_STORAGE_KEY = 'lc.onboarded.v1';
export const PROFILE_STORAGE_KEY = 'lc.profile.v1';

interface SavedProfileDraft {
  displayName: string;
  pronouns: string;
  bio: string;
  avatarDataUrl: string | null;
  avatarNote: string | null;
  defaultAvatarKey: DefaultAvatarAssetKey | null;
  studioBannerKey: BannerAssetKey | null;
}

export interface OnboardingModalProps {
  open?: boolean;
  onClose?: () => void;
}

type StepId = 1 | 2 | 3;

const STEPS: { id: StepId; label: string; icon: typeof User }[] = [
  { id: 1, label: 'Avatar & Bio', icon: User },
  { id: 2, label: 'Theme & Mode', icon: Palette },
  { id: 3, label: 'Mic Check', icon: Mic },
];

const DEFAULT_AVATARS: { key: DefaultAvatarAssetKey; label: string }[] = [
  { key: 'default-1', label: 'Slate' },
  { key: 'default-2', label: 'Tide' },
  { key: 'default-3', label: 'Ember' },
  { key: 'default-4', label: 'Steel' },
  { key: 'default-5', label: 'Dusk' },
];

const STUDIO_BANNERS: {
  key: BannerAssetKey;
  label: string;
  style: BannerStyle;
  baseColor: string;
}[] = [
  { key: 'water-caustics', label: 'Water Caustics', style: 'water-flow', baseColor: '#19324A' },
  { key: 'matte-ember', label: 'Matte Ember', style: 'ember-drift', baseColor: '#3D231A' },
  { key: 'aurora-horizon', label: 'Aurora Horizon', style: 'aurora-mist', baseColor: '#1E2E4A' },
  { key: 'midnight-rain', label: 'Midnight Rain', style: 'midnight-rain', baseColor: '#161D2B' },
  { key: 'obsidian-waves', label: 'Obsidian Waves', style: 'calm-stardust', baseColor: '#1C202B' },
  { key: 'calm-dusk', label: 'Calm Dusk', style: 'static-matte', baseColor: '#2A2533' },
];

const FRAME_ASSET_MAP: Partial<Record<AvatarFrame, FrameAssetKey>> = {
  'water-shimmer': 'water-ring',
  'ember-glow': 'ember-ring',
  'aurora-halo': 'aurora-ring',
  'minimal-ring': 'obsidian-geo-ring',
};

function loadProfileDraft(fallbackName: string): SavedProfileDraft {
  const fallback: SavedProfileDraft = {
    displayName: fallbackName || 'New User',
    pronouns: '',
    bio: '',
    avatarDataUrl: null,
    avatarNote: null,
    defaultAvatarKey: null,
    studioBannerKey: null,
  };
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SavedProfileDraft>;
    return {
      displayName:
        typeof parsed.displayName === 'string' && parsed.displayName.trim()
          ? parsed.displayName
          : fallback.displayName,
      pronouns: typeof parsed.pronouns === 'string' ? parsed.pronouns : '',
      bio: typeof parsed.bio === 'string' ? parsed.bio : '',
      avatarDataUrl: typeof parsed.avatarDataUrl === 'string' ? parsed.avatarDataUrl : null,
      avatarNote: typeof parsed.avatarNote === 'string' ? parsed.avatarNote : null,
      defaultAvatarKey:
        typeof parsed.defaultAvatarKey === 'string' && parsed.defaultAvatarKey in DEFAULT_AVATAR_ASSETS
          ? (parsed.defaultAvatarKey as DefaultAvatarAssetKey)
          : null,
      studioBannerKey:
        typeof parsed.studioBannerKey === 'string' && parsed.studioBannerKey in BANNER_ASSETS
          ? (parsed.studioBannerKey as BannerAssetKey)
          : null,
    };
  } catch {
    return fallback;
  }
}

function saveProfileDraft(draft: SavedProfileDraft): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ ...draft, avatarDataUrl: null }));
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }
}

function markOnboarded(): void {
  try {
    localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
  } catch {
    // Ignore storage failures
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read preview'));
    };
    reader.onerror = () => reject(new Error('Could not read preview'));
    reader.readAsDataURL(blob);
  });
}

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function DefaultAvatarBtn({
  assetKey,
  label,
  selected,
  onSelect,
}: {
  assetKey: DefaultAvatarAssetKey;
  label: string;
  selected: boolean;
  onSelect: (key: DefaultAvatarAssetKey) => void;
}) {
  const url = useGeneratedAsset(DEFAULT_AVATAR_ASSETS[assetKey]);
  return (
    <button
      type="button"
      onClick={() => onSelect(assetKey)}
      className="lc-press p-1.5 rounded-[10px] flex flex-col items-center gap-1 cursor-pointer"
      style={{
        backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-2)',
        border: `1.5px solid ${selected ? 'var(--accent)' : 'var(--border-subtle)'}`,
      }}
    >
      <div className="w-10 h-10 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-4)' }}>
        {url && <img src={url} alt={label} className="w-full h-full object-cover" loading="lazy" decoding="async" />}
      </div>
      <span className="text-[10.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </span>
    </button>
  );
}

function StudioBannerBtn({
  item,
  selected,
  onSelect,
}: {
  item: (typeof STUDIO_BANNERS)[number];
  selected: boolean;
  onSelect: (item: (typeof STUDIO_BANNERS)[number]) => void;
}) {
  const url = useGeneratedAsset(BANNER_ASSETS[item.key]);
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className="lc-press rounded-[9px] overflow-hidden text-left cursor-pointer"
      style={{
        backgroundColor: 'var(--surface-2)',
        border: `1.5px solid ${selected ? 'var(--accent)' : 'var(--border-subtle)'}`,
      }}
    >
      <ProfileBannerEffect style={item.style} baseColor={item.baseColor} imageUrl={url} heightClass="aspect-[5/2]" />
      <div className="px-2 py-1.5 flex items-center justify-between gap-1">
        <span className="text-[11px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
          {item.label}
        </span>
        {selected && <Check size={12} strokeWidth={2} className="shrink-0" style={{ color: 'var(--accent)' }} />}
      </div>
    </button>
  );
}

function FramePickerBtn({
  frameId,
  label,
  initials,
  avatarUrl,
  selected,
  onSelect,
}: {
  frameId: AvatarFrame;
  label: string;
  initials: string;
  avatarUrl: string | null;
  selected: boolean;
  onSelect: (id: AvatarFrame) => void;
}) {
  const fk = FRAME_ASSET_MAP[frameId];
  const overlayUrl = useGeneratedAsset(fk ? FRAME_ASSETS[fk] : null);
  return (
    <button
      type="button"
      onClick={() => onSelect(frameId)}
      className="lc-press p-2 rounded-[9px] flex flex-col items-center gap-1.5 cursor-pointer"
      style={{
        backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-2)',
        border: `1.5px solid ${selected ? 'var(--accent)' : 'var(--border-subtle)'}`,
      }}
    >
      <div className="relative w-9 h-9 flex items-center justify-center">
        <Avatar
          initials={initials}
          imageUrl={avatarUrl}
          color="#4F7DF3"
          size={30}
          frame={overlayUrl ? 'none' : frameId}
          ringBg="var(--surface-2)"
        />
        {overlayUrl && (
          <img
            src={overlayUrl}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute -inset-[2px] w-[calc(100%+4px)] h-[calc(100%+4px)] object-contain select-none"
          />
        )}
      </div>
      <span className="text-[10.5px] font-medium text-center leading-tight" style={{ color: 'var(--text-primary)' }}>
        {label}
      </span>
    </button>
  );
}

export default function OnboardingModal({ open = true, onClose }: OnboardingModalProps) {
  const remoteProfile = useAppStore((s) => s.remoteProfile);
  const theme = useAppStore((s) => s.theme);
  const potatoMode = useAppStore((s) => s.potatoMode);
  const bannerStyle = useAppStore((s) => s.bannerStyle);
  const avatarFrame = useAppStore((s) => s.avatarFrame);
  const voiceMode = useAppStore((s) => s.voiceMode);
  const setTheme = useAppStore((s) => s.setTheme);
  const setPotatoMode = useAppStore((s) => s.setPotatoMode);
  const setBannerStyle = useAppStore((s) => s.setBannerStyle);
  const setAvatarFrame = useAppStore((s) => s.setAvatarFrame);
  const setVoiceMode = useAppStore((s) => s.setVoiceMode);
  const addToast = useAppStore((s) => s.addToast);

  const [dismissed, setDismissed] = useState(false);
  const [step, setStep] = useState<StepId>(1);

  const initial = loadProfileDraft(remoteProfile?.display_name || remoteProfile?.username || 'New User');
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [pronouns, setPronouns] = useState(initial.pronouns || remoteProfile?.pronouns || '');
  const [bio, setBio] = useState(initial.bio || remoteProfile?.bio || '');
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(initial.avatarDataUrl);
  const [avatarNote, setAvatarNote] = useState<string | null>(initial.avatarNote);
  const [defaultAvatarKey, setDefaultAvatarKey] = useState<DefaultAvatarAssetKey | null>(initial.defaultAvatarKey);
  const [studioBannerKey, setStudioBannerKey] = useState<BannerAssetKey | null>(initial.studioBannerKey);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);

  // Lazy generated WebP URLs
  const welcomeIllustrationUrl = useGeneratedAsset(ILLUSTRATION_ASSETS['onboarding-welcome']);
  const selectedDefaultAvatarUrl = useGeneratedAsset(
    defaultAvatarKey ? DEFAULT_AVATAR_ASSETS[defaultAvatarKey] : null,
  );
  const selectedStudioBannerUrl = useGeneratedAsset(
    studioBannerKey ? BANNER_ASSETS[studioBannerKey] : null,
  );
  const frameKey = FRAME_ASSET_MAP[avatarFrame];
  const frameOverlayUrl = useGeneratedAsset(frameKey ? FRAME_ASSETS[frameKey] : null);

  // Step 3: Live Mic Test (zero timers/loops when idle)
  const [micTesting, setMicTesting] = useState(false);
  const [micLevel, setMicLevel] = useState(0.04);
  const [micStatus, setMicStatus] = useState<'idle' | 'live' | 'preview'>('idle');
  const [micNote, setMicNote] = useState<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const simTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const micSeqRef = useRef(0);

  const stopMicTest = () => {
    micSeqRef.current += 1;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (simTimerRef.current !== null) {
      window.clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    try { sourceRef.current?.disconnect(); } catch {}
    try { analyserRef.current?.disconnect(); } catch {}
    sourceRef.current = null;
    analyserRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (mountedRef.current) {
      setMicTesting(false);
      setMicStatus('idle');
      setMicLevel(0.04);
    }
  };

  useEffect(() => {
    if (step !== 3 && micTesting) stopMicTest();
  }, [step, micTesting]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopMicTest();
    };
  }, []);

  const toggleMicTest = async () => {
    if (micTesting) {
      stopMicTest();
      setMicNote(null);
      return;
    }

    const seq = ++micSeqRef.current;
    setMicNote(null);
    setMicTesting(true);

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!mountedRef.current || micSeqRef.current !== seq) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);

        const data = new Uint8Array(analyser.frequencyBinCount);
        streamRef.current = stream;
        audioCtxRef.current = ctx;
        sourceRef.current = source;
        analyserRef.current = analyser;
        setMicStatus('live');
        setMicNote('Listening to your default microphone.');

        const tick = () => {
          if (!mountedRef.current || micSeqRef.current !== seq) return;
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const norm = (data[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / data.length);
          setMicLevel(Math.min(1, Math.max(0.04, rms * 3.8)));
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
        return;
      } catch {
        if (!mountedRef.current || micSeqRef.current !== seq) return;
        setMicTesting(false);
        setMicStatus('idle');
        setMicLevel(0.04);
        setMicNote('Microphone unavailable or denied — check OS privacy settings and retry.');
        return;
      }
    }
    if (!mountedRef.current || micSeqRef.current !== seq) return;
    setMicTesting(false);
    setMicStatus('idle');
    setMicLevel(0.04);
    setMicNote('Audio capture is unavailable in this environment.');
  };

  const handleAvatarUpload = async (file: File) => {
    setAvatarError(null);
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      setAvatarError('Please choose a PNG, JPG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAvatarError('Avatar must be 5 MB or smaller.');
      return;
    }
    setCompressing(true);
    try {
      const prepared = await prepareFileForUpload(file, COMPRESS_TARGETS.avatar);
      const dataUrl = await blobToDataUrl(prepared.blob);
      const pct =
        prepared.originalBytes > 0
          ? Math.max(0, Math.round((1 - prepared.finalBytes / prepared.originalBytes) * 100))
          : 0;
      const dims = prepared.width && prepared.height ? ` · ${prepared.width}×${prepared.height}` : '';
      const note = prepared.wasCompressed
        ? `WebP: ${formatBytes(prepared.originalBytes)} → ${formatBytes(prepared.finalBytes)} (-${pct}%)${dims}`
        : `${formatBytes(prepared.finalBytes)}${dims}`;
      setDefaultAvatarKey(null);
      setAvatarDataUrl(dataUrl);
      setAvatarNote(note);
      saveProfileDraft({
        displayName,
        pronouns,
        bio,
        avatarDataUrl: dataUrl,
        avatarNote: note,
        defaultAvatarKey: null,
        studioBannerKey,
      });
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      setCompressing(false);
    }
  };

  const persistProfileRemote = async (nextName: string) => {
    const st = useAppStore.getState();
    if (!st.authUserId) return;

    let avatarUrl: string | undefined;
    let bannerUrl: string | undefined;

    if (avatarDataUrl?.startsWith('data:')) {
      try {
        const resp = await fetch(avatarDataUrl);
        const blob = await resp.blob();
        const uploaded = await uploadProfileMedia('avatars', blob, 'webp');
        if (uploaded) avatarUrl = uploaded;
        else st.addToast('Could not upload avatar image — saved other details.');
      } catch {
        st.addToast('Could not upload avatar image — saved other details.');
      }
    } else if (defaultAvatarKey) {
      try {
        const url = await loadGeneratedAsset(DEFAULT_AVATAR_ASSETS[defaultAvatarKey]);
        if (url) {
          const resp = await fetch(url);
          const blob = await resp.blob();
          const uploaded = await uploadProfileMedia('avatars', blob, 'webp');
          if (uploaded) avatarUrl = uploaded;
        }
      } catch {
        st.addToast('Could not upload starter avatar — saved other details.');
      }
    }

    if (studioBannerKey) {
      try {
        const url = await loadGeneratedAsset(BANNER_ASSETS[studioBannerKey]);
        if (url) {
          const resp = await fetch(url);
          const blob = await resp.blob();
          const uploaded = await uploadProfileMedia('banners', blob, 'webp');
          if (uploaded) bannerUrl = uploaded;
        }
      } catch {
        st.addToast('Could not upload studio banner — saved other details.');
      }
    }

    const ok = await updateMyProfilePatch({
      display_name: nextName.slice(0, 40),
      pronouns: pronouns.trim().slice(0, 32),
      bio: bio.trim().slice(0, 300),
      theme_id: st.theme,
      banner_style: st.bannerStyle,
      avatar_frame: st.avatarFrame,
      ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
      ...(bannerUrl ? { banner_url: bannerUrl } : {}),
    });
    if (ok) {
      await st.syncAuthSession(st.authUserId);
    } else {
      st.addToast('Profile saved locally; cloud sync will retry later.');
    }
  };

  const finishOnboarding = (skipped: boolean, nextAction?: 'friends' | 'join-server' | 'create-server') => {
    stopMicTest();
    if (!skipped) {
      const nextName = displayName.trim() || 'Member';
      saveProfileDraft({
        displayName: nextName,
        pronouns: pronouns.trim(),
        bio: bio.trim(),
        avatarDataUrl,
        avatarNote,
        defaultAvatarKey,
        studioBannerKey,
      });
      void persistProfileRemote(nextName);
    }
    markOnboarded();

    const st = useAppStore.getState();
    if (nextAction === 'friends') {
      st.setViewMode('dms');
      st.selectDm(null);
      st.setFriendsTab('all');
    } else if (nextAction === 'join-server' || nextAction === 'create-server') {
      st.setViewMode('servers');
      st.setServerAdminOpen(true);
    } else {
      addToast(skipped ? 'Onboarding skipped — customize anytime in Settings.' : 'Welcome to LiteCord!');
    }

    setDismissed(true);
    onClose?.();
  };

  if (!open || dismissed) return null;

  const trimmedName = displayName.trim() || 'Member';
  const initials = computeInitials(trimmedName);
  const activeThemeMeta = THEMES.find((t) => t.id === theme) ?? THEMES[0];
  const activeBannerMeta = STUDIO_BANNERS.find((b) => b.key === studioBannerKey) ??
    STUDIO_BANNERS.find((b) => b.style === bannerStyle) ??
    STUDIO_BANNERS[0];
  const previewAvatarUrl = avatarDataUrl ?? selectedDefaultAvatarUrl ?? remoteProfile?.avatar_url ?? null;

  const ProfilePreviewCard = ({ compact = false }: { compact?: boolean }) => (
    <div
      className="rounded-[12px] overflow-hidden"
      style={{
        backgroundColor: 'var(--surface-2)',
        border: '1px solid var(--border-default)',
      }}
    >
      <ProfileBannerEffect
        style={bannerStyle}
        baseColor={activeBannerMeta.baseColor}
        imageUrl={selectedStudioBannerUrl ?? remoteProfile?.banner_url ?? null}
        heightClass={compact ? 'h-16' : 'aspect-[5/2] max-h-[116px]'}
      />
      <div className="relative z-10 px-4 pb-3.5 flex items-start gap-3">
        <div
          className={`${compact ? '-mt-7' : '-mt-8'} relative p-1 rounded-full shrink-0`}
          style={{ backgroundColor: 'var(--surface-2)' }}
        >
          <Avatar
            initials={initials}
            imageUrl={previewAvatarUrl}
            alt={`${trimmedName} avatar preview`}
            color="#4F7DF3"
            size={compact ? 48 : 60}
            status="online"
            frame={frameOverlayUrl ? 'none' : avatarFrame}
            ringBg="var(--surface-2)"
          />
          {frameOverlayUrl && (
            <img
              src={frameOverlayUrl}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute -inset-[4px] w-[calc(100%+8px)] h-[calc(100%+8px)] object-contain select-none"
            />
          )}
        </div>
        <div className="pt-2 min-w-0 flex-1">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-[15px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
              {trimmedName}
            </span>
            {pronouns.trim() && (
              <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
                {pronouns.trim()}
              </span>
            )}
          </div>
          <p className="text-[12px] truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            {bio.trim() || 'Ready for low-latency chat and voice.'}
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <Dialog.Root open onOpenChange={(next) => { if (!next) finishOnboarding(true); }}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-50"
          style={{ backgroundColor: 'rgba(0, 0, 0, 0.66)' }}
        />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(690px,calc(100vw-24px))] max-h-[88vh] flex flex-col rounded-[14px] overflow-hidden focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          {/* Top Header & Stepper */}
          <div
            className="px-5 py-3.5 shrink-0 space-y-3"
            style={{
              backgroundColor: 'var(--surface-1)',
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <Sparkles size={16} strokeWidth={1.75} />
                </div>
                <div className="min-w-0">
                  <Dialog.Title className="text-[15px] font-semibold leading-tight" style={{ color: 'var(--text-primary)' }}>
                    Welcome to LiteCord
                  </Dialog.Title>
                  <p className="text-[11.5px] leading-tight mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    100% Free Forever · Quick 3-step setup
                  </p>
                </div>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close onboarding"
                  className="lc-press w-8 h-8 rounded-[8px] flex items-center justify-center cursor-pointer hover:bg-[var(--surface-4)]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X size={16} strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>

            <nav aria-label="Onboarding steps" className="grid grid-cols-3 gap-2">
              {STEPS.map((s) => {
                const Icon = s.icon;
                const active = step === s.id;
                const done = step > s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStep(s.id)}
                    className="lc-press h-9 px-2.5 rounded-[8px] flex items-center justify-center gap-2 text-[12px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                      border: `1px solid ${active ? 'var(--accent)' : done ? 'var(--border-default)' : 'var(--border-subtle)'}`,
                      color: active || done ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <span
                      className="w-5 h-5 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: active ? 'var(--accent)' : done ? 'var(--status-online)' : 'var(--surface-4)',
                        color: active || done ? '#FFFFFF' : 'var(--text-secondary)',
                      }}
                    >
                      {done ? <Check size={12} strokeWidth={2} /> : s.id}
                    </span>
                    <Icon
                      size={14}
                      strokeWidth={1.75}
                      className="hidden sm:block shrink-0"
                      style={{ color: active ? 'var(--accent)' : undefined }}
                    />
                    <span className="truncate">{s.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Step Body */}
          <div className="flex-1 overflow-y-auto lc-scroll p-5 space-y-4">
            {/* STEP 1: AVATAR & BIO */}
            {step === 1 && (
              <div className="space-y-4">
                {/* Welcome Illustration Strip */}
                {welcomeIllustrationUrl && (
                  <div
                    className="rounded-[12px] overflow-hidden flex items-center gap-4 px-4 py-2.5"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <img
                      src={welcomeIllustrationUrl}
                      alt="Welcome to LiteCord"
                      className="w-24 h-14 object-cover rounded-[8px] shrink-0"
                      loading="lazy"
                      decoding="async"
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Make your profile yours — completely free
                      </div>
                      <p className="text-[11.5px] leading-relaxed mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        Pick a starter avatar &amp; studio banner below, or upload your own image (compressed to tiny WebP).
                      </p>
                    </div>
                  </div>
                )}

                <ProfilePreviewCard />

                {/* 5 Free Default Avatars */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    Starter avatars (free)
                  </span>
                  <div className="grid grid-cols-5 gap-2">
                    {DEFAULT_AVATARS.map((av) => (
                      <DefaultAvatarBtn
                        key={av.key}
                        assetKey={av.key}
                        label={av.label}
                        selected={defaultAvatarKey === av.key && !avatarDataUrl}
                        onSelect={(key) => {
                          setAvatarDataUrl(null);
                          setAvatarNote(`Selected ${av.label} starter avatar`);
                          setAvatarError(null);
                          setDefaultAvatarKey(key);
                        }}
                      />
                    ))}
                  </div>
                </div>

                {/* Upload Custom Avatar */}
                <div
                  className="p-3 rounded-[10px] flex items-center justify-between gap-3 flex-wrap"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                      Or upload your own avatar (1:1 · max 5 MB)
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {avatarError ? (
                        <span style={{ color: 'var(--status-dnd)' }}>{avatarError}</span>
                      ) : (
                        avatarNote || 'Compressed to lightweight WebP on your device.'
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label
                      className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-4)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <Upload size={13} strokeWidth={1.75} />
                      <span>{compressing ? 'Compressing…' : avatarDataUrl ? 'Replace' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) void handleAvatarUpload(file);
                        }}
                      />
                    </label>
                    {(avatarDataUrl || defaultAvatarKey) && (
                      <button
                        type="button"
                        onClick={() => {
                          setAvatarDataUrl(null);
                          setDefaultAvatarKey(null);
                          setAvatarNote(null);
                          setAvatarError(null);
                        }}
                        aria-label="Clear selected avatar"
                        className="lc-press w-8 h-8 rounded-[8px] flex items-center justify-center cursor-pointer"
                        style={{
                          backgroundColor: 'var(--surface-3)',
                          border: '1px solid var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <Trash2 size={13} strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Display Name, Pronouns, Bio */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="sm:col-span-2 block space-y-1.5 text-[12px]">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Display name
                    </span>
                    <input
                      type="text"
                      value={displayName}
                      maxLength={40}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="How friends see you"
                      className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                      style={{
                        backgroundColor: 'var(--surface-0)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>
                  <label className="block space-y-1.5 text-[12px]">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Pronouns
                    </span>
                    <input
                      type="text"
                      value={pronouns}
                      maxLength={32}
                      onChange={(e) => setPronouns(e.target.value)}
                      placeholder="e.g. they/them"
                      className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                      style={{
                        backgroundColor: 'var(--surface-0)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>
                </div>

                <label className="block space-y-1.5 text-[12px]">
                  <div className="flex items-center justify-between">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Bio</span>
                    <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {bio.length}/300
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    maxLength={300}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Short intro for your profile card"
                    className="w-full p-3 rounded-[8px] text-[13px] resize-none"
                    style={{
                      backgroundColor: 'var(--surface-0)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>

                {/* 6 Free Studio Banner Quick-Picks */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    Studio banners (free)
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {STUDIO_BANNERS.map((b) => (
                      <StudioBannerBtn
                        key={b.key}
                        item={b}
                        selected={studioBannerKey === b.key}
                        onSelect={(item) => {
                          setStudioBannerKey(item.key);
                          setBannerStyle(item.style);
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2: THEME & RICH / POTATO MODE */}
            {step === 2 && (
              <div className="space-y-4">
                <ProfilePreviewCard compact />

                {/* 4 Free Themes */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                      Theme (all 4 free)
                    </span>
                    <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                      {activeThemeMeta.name}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {THEMES.map((t) => {
                      const active = theme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTheme(t.id)}
                          className="lc-press min-h-[72px] p-2.5 rounded-[10px] text-left cursor-pointer flex flex-col justify-between gap-2"
                          style={{
                            backgroundColor: 'var(--surface-2)',
                            border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                          }}
                        >
                          <div className="flex items-center justify-between w-full">
                            <div className="flex items-center gap-1">
                              {t.preview.map((c) => (
                                <span
                                  key={c}
                                  className="w-3.5 h-3.5 rounded-full"
                                  style={{ backgroundColor: c, border: '1px solid rgba(255,255,255,0.18)' }}
                                />
                              ))}
                            </div>
                            {active && <Check size={14} strokeWidth={2} style={{ color: 'var(--accent)' }} />}
                          </div>
                          <div className="text-[12px] font-semibold leading-tight" style={{ color: 'var(--text-primary)' }}>
                            {t.name}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Rich Mode vs Potato/Lite Mode */}
                <div
                  className="p-3.5 rounded-[10px] flex items-center justify-between gap-4"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 mt-0.5"
                      style={{
                        backgroundColor: potatoMode ? 'var(--accent-warm-soft)' : 'var(--accent-soft)',
                        color: potatoMode ? 'var(--accent-warm)' : 'var(--accent)',
                      }}
                    >
                      <Zap size={15} strokeWidth={1.75} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        {potatoMode ? 'Potato / Lite Mode active' : 'Rich Mode active'}
                      </div>
                      <div className="text-[11.5px] leading-relaxed mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {potatoMode
                          ? 'Zero ambient banner loops, ≤80ms transitions, lowest RAM & CPU usage.'
                          : 'Smooth GPU-composited banner presets and frame rings. Toggle on for 4 GB RAM PCs.'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      Lite
                    </span>
                    <LcSwitch
                      checked={potatoMode}
                      onCheckedChange={setPotatoMode}
                      ariaLabel="Toggle Potato Lite Mode"
                    />
                  </div>
                </div>

                {/* Avatar Frame Quick Pick */}
                <div className="space-y-2">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    Avatar frame ring (free)
                  </span>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {AVATAR_FRAMES.map((af) => (
                      <FramePickerBtn
                        key={af.id}
                        frameId={af.id}
                        label={af.label}
                        initials={initials}
                        avatarUrl={previewAvatarUrl}
                        selected={avatarFrame === af.id}
                        onSelect={setAvatarFrame}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3: MIC CHECK & QUICK ACTIONS */}
            {step === 3 && (
              <div className="space-y-4">
                <div
                  className="p-4 rounded-[12px] space-y-3.5"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Live microphone check
                      </div>
                      <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        No audio leaves your device. Zero background loops run while idle.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleMicTest()}
                      className="lc-press h-9 px-3.5 rounded-[8px] inline-flex items-center gap-2 text-[12.5px] font-medium cursor-pointer shrink-0"
                      style={{
                        backgroundColor: micTesting ? 'var(--status-dnd)' : 'var(--accent)',
                        color: '#FFFFFF',
                      }}
                    >
                      {micTesting ? <MicOff size={15} strokeWidth={1.75} /> : <Mic size={15} strokeWidth={1.75} />}
                      <span>{micTesting ? 'Stop test' : 'Test mic'}</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div
                      className="h-3.5 w-full rounded-full overflow-hidden p-0.5"
                      style={{
                        backgroundColor: 'var(--surface-0)',
                        border: '1px solid var(--border-subtle)',
                      }}
                      role="meter"
                      aria-label="Microphone input level"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(micLevel * 100)}
                    >
                      <div
                        className="h-full w-full origin-left rounded-full"
                        style={{
                          transform: `scaleX(${micLevel.toFixed(3)})`,
                          backgroundColor:
                            micStatus === 'idle'
                              ? 'var(--surface-4)'
                              : micLevel > 0.82
                                ? 'var(--status-idle)'
                                : 'var(--status-online)',
                          transition:
                            micStatus === 'idle'
                              ? 'transform 140ms var(--ease-out-calm)'
                              : 'transform 90ms linear',
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span style={{ color: micStatus === 'live' ? 'var(--status-online)' : 'var(--text-muted)' }}>
                        {micNote ?? (micStatus === 'idle' ? 'Idle — click Test mic to check input levels.' : '')}
                      </span>
                      <span className="mono-font tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {micStatus === 'idle' ? 'IDLE' : `${Math.round(micLevel * 100)}%`}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Voice Mode */}
                <div
                  className="p-3.5 rounded-[10px] flex items-center justify-between gap-3 flex-wrap"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                      Voice input mode
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                      Switch between automatic detection or Push-to-Talk anytime.
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    {([
                      { id: 'vad', label: 'Voice Activity' },
                      { id: 'ptt', label: 'Push-to-Talk' },
                    ] as const).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setVoiceMode(mode.id)}
                        className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer"
                        style={{
                          backgroundColor: voiceMode === mode.id ? 'var(--accent-soft)' : 'var(--surface-3)',
                          border: `1px solid ${voiceMode === mode.id ? 'var(--accent)' : 'var(--border-subtle)'}`,
                          color: voiceMode === mode.id ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Setup Summary */}
                <div
                  className="p-3.5 rounded-[10px] grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[12px]"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Display name</div>
                    <div className="font-medium truncate mt-0.5" style={{ color: 'var(--text-primary)' }}>
                      {trimmedName}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Theme</div>
                    <div className="font-medium truncate mt-0.5" style={{ color: 'var(--text-primary)' }}>
                      {activeThemeMeta.name}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Speed mode</div>
                    <div className="font-medium truncate mt-0.5" style={{ color: 'var(--text-primary)' }}>
                      {potatoMode ? 'Potato / Lite' : 'Rich Mode'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Banner</div>
                    <div className="font-medium truncate mt-0.5" style={{ color: 'var(--text-primary)' }}>
                      {activeBannerMeta.label}
                    </div>
                  </div>
                </div>

                {/* Quick Jump Actions */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    Quick start actions
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => finishOnboarding(false, 'friends')}
                      className="lc-press h-10 px-3 rounded-[9px] inline-flex items-center justify-center gap-2 text-[12.5px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <UserPlus size={14} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
                      <span>Add Friends</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => finishOnboarding(false, 'join-server')}
                      className="lc-press h-10 px-3 rounded-[9px] inline-flex items-center justify-center gap-2 text-[12.5px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <Compass size={14} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
                      <span>Join Server</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => finishOnboarding(false, 'create-server')}
                      className="lc-press h-10 px-3 rounded-[9px] inline-flex items-center justify-center gap-2 text-[12.5px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <Plus size={14} strokeWidth={1.75} style={{ color: 'var(--status-online)' }} />
                      <span>Create Server</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Persistent Footer — Prominent "Skip for now" on EVERY step */}
          <div
            className="px-5 py-3.5 shrink-0 flex items-center justify-between gap-2 flex-wrap"
            style={{
              backgroundColor: 'var(--surface-1)',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => finishOnboarding(true)}
              className="lc-press h-9 px-3.5 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--surface-3)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              Skip for now
            </button>

            <span className="text-[11.5px] tabular-nums hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
              Step {step} of 3
            </span>

            <div className="flex items-center gap-2">
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s > 1 ? ((s - 1) as StepId) : s))}
                  className="lc-press h-9 px-3 rounded-[8px] inline-flex items-center gap-1 text-[12.5px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <ChevronLeft size={15} strokeWidth={1.75} />
                  <span>Back</span>
                </button>
              )}

              {step < 3 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s < 3 ? ((s + 1) as StepId) : s))}
                  className="lc-press h-9 px-4 rounded-[8px] inline-flex items-center gap-1 text-[12.5px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-ink)',
                  }}
                >
                  <span>Next</span>
                  <ChevronRight size={15} strokeWidth={1.75} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => finishOnboarding(false)}
                  className="lc-press h-9 px-4 rounded-[8px] inline-flex items-center gap-1.5 text-[12.5px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: 'var(--status-online)',
                    color: '#FFFFFF',
                  }}
                >
                  <Check size={15} strokeWidth={2} />
                  <span>Finish</span>
                </button>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
