// Modular Settings → Profile & Effects Section (100% Free Forever — zero locks, zero paywalls)
// Real Supabase Storage uploads (avatars 1:1 & banners 5:2, <= 5 MB, WebP compression),
// 5 default avatars, 6 studio banners paired with ProfileBannerEffect, 4 transparent WebP frame rings,
// 3 nameplate accent textures, custom status + expiry, and per-server profile editor (public.server_profiles).
import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Loader2,
  RotateCcw,
  Save,
  Server,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BANNER_ASSETS,
  DEFAULT_AVATAR_ASSETS,
  FRAME_ASSETS,
  NAMEPLATE_ASSETS,
  type BannerAssetKey,
  type DefaultAvatarAssetKey,
  type FrameAssetKey,
  type NameplateAssetKey,
  loadGeneratedAsset,
  useGeneratedAsset,
} from '../../config/assets';
import type { AvatarFrame, BannerStyle } from '../../config/brand';
import { COMPRESS_TARGETS, formatBytes, prepareFileForUpload } from '../../lib/compressImage';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import { ProfileBannerEffect } from '../../components/effects/MotionEffects';
import { Avatar } from '../../components/ui/Avatar';
import { ImageCropModal } from '../../components/ui/ImageCropModal';

const MAX_PROFILE_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB bucket limit
const NAMEPLATE_STORAGE_KEY = 'lc.nameplate.v1';

interface DefaultAvatarOption {
  key: DefaultAvatarAssetKey;
  label: string;
}

const DEFAULT_AVATAR_OPTIONS: DefaultAvatarOption[] = [
  { key: 'default-1', label: 'Slate Pulse' },
  { key: 'default-2', label: 'Deep Tide' },
  { key: 'default-3', label: 'Warm Ember' },
  { key: 'default-4', label: 'Steel Crest' },
  { key: 'default-5', label: 'Quiet Dusk' },
];

interface StudioBannerOption {
  key: BannerAssetKey;
  label: string;
  desc: string;
  style: BannerStyle;
  baseColor: string;
}

const STUDIO_BANNER_OPTIONS: StudioBannerOption[] = [
  { key: 'water-caustics', label: 'Water Caustics', desc: 'Calm ripple shimmer', style: 'water-flow', baseColor: '#19324A' },
  { key: 'matte-ember', label: 'Matte Ember', desc: 'Subtle warm drift', style: 'ember-drift', baseColor: '#3D231A' },
  { key: 'aurora-horizon', label: 'Aurora Horizon', desc: 'Dual-tone slow mist', style: 'aurora-mist', baseColor: '#1E2E4A' },
  { key: 'midnight-rain', label: 'Midnight Rain', desc: 'Minimal slate rain', style: 'midnight-rain', baseColor: '#161D2B' },
  { key: 'obsidian-waves', label: 'Obsidian Waves', desc: 'Quiet layered depth', style: 'calm-stardust', baseColor: '#1C202B' },
  { key: 'calm-dusk', label: 'Calm Dusk', desc: 'Zero-motion finish', style: 'static-matte', baseColor: '#2A2533' },
];

interface FrameOption {
  id: AvatarFrame;
  assetKey: FrameAssetKey | null;
  label: string;
}

const FRAME_OPTIONS: FrameOption[] = [
  { id: 'none', assetKey: null, label: 'None' },
  { id: 'water-shimmer', assetKey: 'water-ring', label: 'Water Ring' },
  { id: 'ember-glow', assetKey: 'ember-ring', label: 'Ember Ring' },
  { id: 'aurora-halo', assetKey: 'aurora-ring', label: 'Aurora Ring' },
  { id: 'minimal-ring', assetKey: 'obsidian-geo-ring', label: 'Obsidian Geo' },
];

interface NameplateOption {
  key: NameplateAssetKey | 'none';
  label: string;
}

const NAMEPLATE_OPTIONS: NameplateOption[] = [
  { key: 'none', label: 'None' },
  { key: 'slate-drift', label: 'Slate Drift' },
  { key: 'ember-glow', label: 'Ember Glow' },
  { key: 'steel-lines', label: 'Steel Lines' },
];

type StatusExpiryChoice = 'never' | '30m' | '1h' | '4h' | 'today' | '7d';

const EXPIRY_OPTIONS: { id: StatusExpiryChoice; label: string }[] = [
  { id: 'never', label: "Don't clear" },
  { id: '30m', label: '30 minutes' },
  { id: '1h', label: '1 hour' },
  { id: '4h', label: '4 hours' },
  { id: 'today', label: 'End of today' },
  { id: '7d', label: '7 days' },
];

function computeExpiryIso(choice: StatusExpiryChoice): string | null {
  const now = new Date();
  switch (choice) {
    case '30m':
      return new Date(now.getTime() + 30 * 60 * 1000).toISOString();
    case '1h':
      return new Date(now.getTime() + 60 * 60 * 1000).toISOString();
    case '4h':
      return new Date(now.getTime() + 4 * 60 * 60 * 1000).toISOString();
    case 'today': {
      const end = new Date(now);
      end.setHours(23, 59, 59, 999);
      return end.toISOString();
    }
    case '7d':
      return new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    case 'never':
    default:
      return null;
  }
}

function readStoredNameplate(): NameplateAssetKey | 'none' {
  try {
    const v = localStorage.getItem(NAMEPLATE_STORAGE_KEY);
    if (v === 'slate-drift' || v === 'ember-glow' || v === 'steel-lines') return v;
    return 'none';
  } catch {
    return 'none';
  }
}

function writeStoredNameplate(value: NameplateAssetKey | 'none') {
  try {
    if (value === 'none') localStorage.removeItem(NAMEPLATE_STORAGE_KEY);
    else localStorage.setItem(NAMEPLATE_STORAGE_KEY, value);
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new CustomEvent('lc:nameplate-change', { detail: value === 'none' ? null : value }));
}

async function uploadToBucketWithError(
  bucket: 'avatars' | 'banners',
  path: string,
  blob: Blob,
): Promise<{ publicUrl: string | null; error: string | null }> {
  const sb = getSupabase();
  if (!sb) return { publicUrl: null, error: 'Supabase is not configured.' };
  const { error } = await sb.storage.from(bucket).upload(path, blob, {
    contentType: blob.type || 'image/webp',
    upsert: true,
  });
  if (error) return { publicUrl: null, error: error.message || `Upload to ${bucket} failed.` };
  const { data } = sb.storage.from(bucket).getPublicUrl(path);
  return { publicUrl: data.publicUrl, error: null };
}

function DefaultAvatarTile({
  option,
  selected,
  disabled,
  onPick,
}: {
  option: DefaultAvatarOption;
  selected: boolean;
  disabled: boolean;
  onPick: (key: DefaultAvatarAssetKey) => void;
}) {
  const url = useGeneratedAsset(DEFAULT_AVATAR_ASSETS[option.key]);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onPick(option.key)}
      className="lc-press p-2 rounded-[10px] flex flex-col items-center gap-1.5 cursor-pointer disabled:opacity-50"
      style={{
        backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-2)',
        border: `1.5px solid ${selected ? 'var(--accent)' : 'var(--border-subtle)'}`,
      }}
    >
      <div className="relative w-11 h-11 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-4)' }}>
        {url && (
          <img
            src={url}
            alt={option.label}
            className="w-full h-full object-cover"
            loading="lazy"
            decoding="async"
          />
        )}
      </div>
      <span className="text-[10.5px] font-medium text-center leading-tight truncate w-full" style={{ color: 'var(--text-secondary)' }}>
        {option.label}
      </span>
    </button>
  );
}

function StudioBannerTile({
  option,
  selected,
  disabled,
  onPick,
}: {
  option: StudioBannerOption;
  selected: boolean;
  disabled: boolean;
  onPick: (opt: StudioBannerOption) => void;
}) {
  const url = useGeneratedAsset(BANNER_ASSETS[option.key]);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onPick(option)}
      className="lc-press rounded-[10px] overflow-hidden text-left cursor-pointer disabled:opacity-50"
      style={{
        backgroundColor: 'var(--surface-2)',
        border: `1.5px solid ${selected ? 'var(--accent)' : 'var(--border-subtle)'}`,
      }}
    >
      <ProfileBannerEffect style={option.style} baseColor={option.baseColor} imageUrl={url} heightClass="aspect-[5/2]" />
      <div className="px-2.5 py-2 flex items-center justify-between gap-1.5">
        <div className="min-w-0">
          <div className="text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
            {option.label}
          </div>
          <div className="text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>
            {option.desc}
          </div>
        </div>
        {selected && <Check size={13} strokeWidth={2} className="shrink-0" style={{ color: 'var(--accent)' }} />}
      </div>
    </button>
  );
}

function FrameRingTile({
  option,
  initials,
  avatarUrl,
  selected,
  onPick,
}: {
  option: FrameOption;
  initials: string;
  avatarUrl: string | null;
  selected: boolean;
  onPick: (id: AvatarFrame) => void;
}) {
  const url = useGeneratedAsset(option.assetKey ? FRAME_ASSETS[option.assetKey] : null);
  return (
    <button
      type="button"
      onClick={() => onPick(option.id)}
      className="lc-press p-2.5 rounded-[10px] flex flex-col items-center gap-2 cursor-pointer"
      style={{
        backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-2)',
        border: `1.5px solid ${selected ? 'var(--accent)' : 'var(--border-subtle)'}`,
      }}
    >
      <div className="relative w-10 h-10 flex items-center justify-center">
        <Avatar
          initials={initials}
          imageUrl={avatarUrl}
          color="#4F7DF3"
          size={34}
          frame="none"
          ringBg="var(--surface-2)"
        />
        {url && (
          <img
            src={url}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute -inset-[2px] w-[calc(100%+4px)] h-[calc(100%+4px)] object-contain select-none"
          />
        )}
      </div>
      <span className="text-[11px] font-medium text-center leading-tight" style={{ color: 'var(--text-primary)' }}>
        {option.label}
      </span>
    </button>
  );
}

function NameplateTile({
  option,
  previewName,
  selected,
  onPick,
}: {
  option: NameplateOption;
  previewName: string;
  selected: boolean;
  onPick: (key: NameplateAssetKey | 'none') => void;
}) {
  const url = useGeneratedAsset(option.key === 'none' ? null : NAMEPLATE_ASSETS[option.key]);
  return (
    <button
      type="button"
      onClick={() => onPick(option.key)}
      className="lc-press relative h-11 rounded-[9px] px-3 flex items-center justify-between gap-2 overflow-hidden text-left cursor-pointer"
      style={{
        backgroundColor: 'var(--surface-2)',
        border: `1.5px solid ${selected ? 'var(--accent)' : 'var(--border-subtle)'}`,
      }}
    >
      {url && (
        <img
          src={url}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-40 select-none"
        />
      )}
      <span className="relative z-10 text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
        {option.key === 'none' ? 'Clean (None)' : `${option.label} · ${previewName}`}
      </span>
      {selected && <Check size={13} strokeWidth={2} className="relative z-10 shrink-0" style={{ color: 'var(--accent)' }} />}
    </button>
  );
}

export interface ProfileEffectsSectionProps {
  compact?: boolean;
}

export function ProfileEffectsSection({ compact = false }: ProfileEffectsSectionProps) {
  const authUserId = useAppStore((s) => s.authUserId);
  const remoteProfile = useAppStore((s) => s.remoteProfile);
  const userStatus = useAppStore((s) => s.userStatus);
  const bannerStyle = useAppStore((s) => s.bannerStyle);
  const avatarFrame = useAppStore((s) => s.avatarFrame);
  const customStatusText = useAppStore((s) => s.customStatusText);
  const servers = useAppStore((s) => s.servers);
  const activeServerId = useAppStore((s) => s.activeServerId);

  const setBannerStyle = useAppStore((s) => s.setBannerStyle);
  const setAvatarFrame = useAppStore((s) => s.setAvatarFrame);
  const setCustomStatusText = useAppStore((s) => s.setCustomStatusText);
  const syncAuthSession = useAppStore((s) => s.syncAuthSession);
  const refreshWorkspace = useAppStore((s) => s.refreshWorkspace);
  const addToast = useAppStore((s) => s.addToast);

  const meName = remoteProfile?.display_name || remoteProfile?.username || 'Member';
  const meUsername = remoteProfile?.username || 'user';
  const meInitials = meName.trim().slice(0, 2).toUpperCase() || 'LC';
  const meAvatarUrl = remoteProfile?.avatar_url ?? null;
  const meBannerUrl = remoteProfile?.banner_url ?? null;

  // Global profile form drafts
  const [displayName, setDisplayName] = useState(meName);
  const [usernameDraft, setUsernameDraft] = useState(meUsername);
  const [usernameState, setUsernameState] = useState<'same' | 'checking' | 'available' | 'taken' | 'invalid'>('same');
  const [pronouns, setPronouns] = useState(remoteProfile?.pronouns || '');
  const [customStatus, setCustomStatus] = useState(customStatusText || remoteProfile?.custom_status || '');
  const [statusExpiry, setStatusExpiry] = useState<StatusExpiryChoice>('never');
  const [bio, setBio] = useState(remoteProfile?.bio || '');
  const [bannerColor, setBannerColor] = useState(remoteProfile?.banner_color || '#252A36');
  const [selectedNameplate, setSelectedNameplate] = useState<NameplateAssetKey | 'none'>(() => readStoredNameplate());
  const [selectedStudioBanner, setSelectedStudioBanner] = useState<BannerAssetKey | null>(null);
  const [selectedDefaultAvatar, setSelectedDefaultAvatar] = useState<DefaultAvatarAssetKey | null>(null);

  // Upload & save states (inline progress + honest errors)
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState<{ kind: 'info' | 'ok' | 'error'; text: string } | null>(null);
  const [bannerBusy, setBannerBusy] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<{ kind: 'info' | 'ok' | 'error'; text: string } | null>(null);
  const [cropTarget, setCropTarget] = useState<{
    file: File;
    kind: 'avatar' | 'banner' | 'server-avatar';
  } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Per-server profile editor state
  const initialServerId = useMemo(() => {
    if (activeServerId && isUuid(activeServerId) && servers.some((s) => s.id === activeServerId)) {
      return activeServerId;
    }
    return servers.find((s) => isUuid(s.id))?.id ?? '';
  }, [activeServerId, servers]);

  const [selectedServerId, setSelectedServerId] = useState(initialServerId);
  const [srvLoading, setSrvLoading] = useState(false);
  const [srvNickname, setSrvNickname] = useState('');
  const [srvBio, setSrvBio] = useState('');
  const [srvAvatarUrl, setSrvAvatarUrl] = useState<string | null>(null);
  const [srvBannerColor, setSrvBannerColor] = useState<string>('');
  const [srvAvatarBusy, setSrvAvatarBusy] = useState(false);
  const [srvSaving, setSrvSaving] = useState(false);
  const [srvMsg, setSrvMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!remoteProfile) return;
    setDisplayName(remoteProfile.display_name || remoteProfile.username || 'Member');
    setUsernameDraft(remoteProfile.username || 'user');
    setUsernameState('same');
    setPronouns(remoteProfile.pronouns || '');
    setBio(remoteProfile.bio || '');
    setCustomStatus(remoteProfile.custom_status || '');
    setBannerColor(remoteProfile.banner_color || '#252A36');
  }, [remoteProfile]);

  // Live debounced @username availability check
  useEffect(() => {
    const clean = usernameDraft.trim().replace(/^@/, '').toLowerCase();
    if (!remoteProfile || clean === (remoteProfile.username || '').toLowerCase()) {
      setUsernameState('same');
      return;
    }
    if (!/^[a-z0-9_.]{3,24}$/.test(clean)) {
      setUsernameState('invalid');
      return;
    }
    const sb = getSupabase();
    if (!sb) return;
    let cancelled = false;
    setUsernameState('checking');
    const timer = window.setTimeout(() => {
      void sb.rpc('is_username_available', { p_username: clean }).then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setUsernameState('same');
          return;
        }
        setUsernameState(data === true ? 'available' : 'taken');
      }, () => {
        if (!cancelled) setUsernameState('same');
      });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [usernameDraft, remoteProfile]);

  useEffect(() => {
    if (!selectedServerId && initialServerId) {
      setSelectedServerId(initialServerId);
    }
  }, [initialServerId, selectedServerId]);

  useEffect(() => {
    if (!authUserId || !selectedServerId || !isUuid(selectedServerId)) {
      setSrvNickname('');
      setSrvBio('');
      setSrvAvatarUrl(null);
      setSrvBannerColor('');
      return;
    }
    const sb = getSupabase();
    if (!sb) return;
    let cancelled = false;
    setSrvLoading(true);
    setSrvMsg(null);
    void sb
      .from('server_profiles')
      .select('nickname,bio,avatar_url,banner_color')
      .eq('server_id', selectedServerId)
      .eq('user_id', authUserId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        setSrvLoading(false);
        if (error) {
          setSrvMsg({ kind: 'error', text: error.message || 'Could not load server profile.' });
          return;
        }
        setSrvNickname(typeof data?.nickname === 'string' ? data.nickname : '');
        setSrvBio(typeof data?.bio === 'string' ? data.bio : '');
        setSrvAvatarUrl(typeof data?.avatar_url === 'string' ? data.avatar_url : null);
        setSrvBannerColor(typeof data?.banner_color === 'string' ? data.banner_color : '');
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId, selectedServerId]);

  const activeFrameOpt = FRAME_OPTIONS.find((f) => f.id === avatarFrame);
  const activeFrameUrl = useGeneratedAsset(activeFrameOpt?.assetKey ? FRAME_ASSETS[activeFrameOpt.assetKey] : null);
  const activeNameplateUrl = useGeneratedAsset(
    selectedNameplate === 'none' ? null : NAMEPLATE_ASSETS[selectedNameplate],
  );
  const previewStudioBannerUrl = useGeneratedAsset(
    selectedStudioBanner ? BANNER_ASSETS[selectedStudioBanner] : null,
  );

  const inferImageMime = (file: File): string => {
    if (/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      return file.type === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase();
    }
    if (/\.png$/i.test(file.name)) return 'image/png';
    if (/\.webp$/i.test(file.name)) return 'image/webp';
    if (/\.gif$/i.test(file.name)) return 'image/gif';
    if (/\.jpe?g$/i.test(file.name)) return 'image/jpeg';
    return '';
  };

  const openProfileCrop = (file: File, kind: 'avatar' | 'banner') => {
    const setMsg = kind === 'avatar' ? setAvatarMsg : setBannerMsg;
    setMsg(null);
    const mime = inferImageMime(file);
    if (!mime) {
      const text = 'Please choose a PNG, JPG, WebP, or GIF image.';
      setMsg({ kind: 'error', text });
      addToast(text);
      return;
    }
    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      const label = kind === 'avatar' ? 'Avatar' : 'Banner';
      const text = `${label} must be 5 MB or smaller (${formatBytes(file.size)} selected).`;
      setMsg({ kind: 'error', text });
      addToast(text);
      return;
    }
    setCropTarget({ file, kind });
  };

  const openServerAvatarCrop = (file: File) => {
    setSrvMsg(null);
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      setSrvMsg({ kind: 'error', text: 'Please choose a PNG, JPG, or WebP image.' });
      return;
    }
    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      setSrvMsg({ kind: 'error', text: 'Server avatar must be 5 MB or smaller.' });
      return;
    }
    setCropTarget({ file, kind: 'server-avatar' });
  };

  const handleUploadAvatarFile = async (file: File) => {
    setAvatarMsg(null);
    const mime = inferImageMime(file);
    if (!mime) {
      const text = 'Please choose a PNG, JPG, WebP, or GIF image.';
      setAvatarMsg({ kind: 'error', text });
      addToast(text);
      return;
    }
    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      const text = `Avatar must be 5 MB or smaller (${formatBytes(file.size)} selected).`;
      setAvatarMsg({ kind: 'error', text });
      addToast(text);
      return;
    }
    const sb = getSupabase();
    if (!sb || !authUserId) {
      setAvatarMsg({ kind: 'error', text: 'Sign in first to upload an avatar.' });
      return;
    }
    setAvatarBusy(true);
    setAvatarMsg({ kind: 'info', text: 'Processing image…' });
    try {
      const prep = await prepareFileForUpload(file, COMPRESS_TARGETS.avatar, mime === 'image/gif');
      setAvatarMsg({ kind: 'info', text: `Uploading ${formatBytes(prep.finalBytes)}…` });
      const effectiveMime = prep.mimeType.startsWith('image/') ? prep.mimeType : mime;
      const ext = effectiveMime === 'image/png' ? 'png' : effectiveMime === 'image/jpeg' ? 'jpg' : effectiveMime === 'image/gif' ? 'gif' : 'webp';
      const uploadBlob = prep.blob.type ? prep.blob : new Blob([prep.blob], { type: effectiveMime });
      const { publicUrl, error } = await uploadToBucketWithError('avatars', `${authUserId}/${Date.now()}.${ext}`, uploadBlob);
      if (error || !publicUrl) {
        setAvatarMsg({ kind: 'error', text: error || 'Avatar upload failed.' });
        addToast(error || 'Avatar upload failed.');
        return;
      }
      const { error: dbErr } = await sb.from('profiles').update({ avatar_url: publicUrl }).eq('id', authUserId);
      if (dbErr) {
        setAvatarMsg({ kind: 'error', text: dbErr.message || 'Uploaded image but failed to save profile.' });
        addToast(dbErr.message || 'Failed to save avatar.');
        return;
      }
      setSelectedDefaultAvatar(null);
      await syncAuthSession(authUserId);
      void refreshWorkspace();
      const savedNote = prep.wasCompressed
        ? `Saved WebP (${formatBytes(prep.originalBytes)} → ${formatBytes(prep.finalBytes)})`
        : `Saved (${formatBytes(prep.finalBytes)})`;
      setAvatarMsg({ kind: 'ok', text: savedNote });
      addToast('Avatar updated!');
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Could not process image.';
      setAvatarMsg({ kind: 'error', text });
      addToast(text);
    } finally {
      setAvatarBusy(false);
    }
  };

  const handlePickDefaultAvatar = async (key: DefaultAvatarAssetKey) => {
    setAvatarMsg(null);
    setSelectedDefaultAvatar(key);
    const sb = getSupabase();
    if (!sb || !authUserId) {
      setAvatarMsg({ kind: 'error', text: 'Sign in to apply a default avatar.' });
      return;
    }
    setAvatarBusy(true);
    setAvatarMsg({ kind: 'info', text: 'Applying default avatar…' });
    try {
      const assetUrl = await loadGeneratedAsset(DEFAULT_AVATAR_ASSETS[key]);
      if (!assetUrl) throw new Error('Default avatar asset unavailable.');
      const res = await fetch(assetUrl);
      const blob = await res.blob();
      const { publicUrl, error } = await uploadToBucketWithError(
        'avatars',
        `${authUserId}/default_${key}.webp`,
        blob,
      );
      if (error || !publicUrl) {
        setAvatarMsg({ kind: 'error', text: error || 'Could not save default avatar.' });
        return;
      }
      const { error: dbErr } = await sb.from('profiles').update({ avatar_url: publicUrl }).eq('id', authUserId);
      if (dbErr) {
        setAvatarMsg({ kind: 'error', text: dbErr.message || 'Failed to update profile.' });
        return;
      }
      await syncAuthSession(authUserId);
      setAvatarMsg({ kind: 'ok', text: `Applied ${DEFAULT_AVATAR_OPTIONS.find((a) => a.key === key)?.label ?? key}` });
    } catch (err) {
      setAvatarMsg({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to apply default avatar.' });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    const sb = getSupabase();
    if (!sb || !authUserId) return;
    setAvatarBusy(true);
    setAvatarMsg(null);
    try {
      const { error } = await sb.from('profiles').update({ avatar_url: null }).eq('id', authUserId);
      if (error) {
        setAvatarMsg({ kind: 'error', text: error.message || 'Could not remove avatar.' });
        return;
      }
      setSelectedDefaultAvatar(null);
      await syncAuthSession(authUserId);
      setAvatarMsg({ kind: 'ok', text: 'Reverted to initials avatar.' });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleUploadBannerFile = async (file: File) => {
    setBannerMsg(null);
    const mime = inferImageMime(file);
    if (!mime) {
      const text = 'Please choose a PNG, JPG, WebP, or GIF image.';
      setBannerMsg({ kind: 'error', text });
      addToast(text);
      return;
    }
    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      const text = `Banner must be 5 MB or smaller (${formatBytes(file.size)} selected).`;
      setBannerMsg({ kind: 'error', text });
      addToast(text);
      return;
    }
    const sb = getSupabase();
    if (!sb || !authUserId) {
      setBannerMsg({ kind: 'error', text: 'Sign in first to upload a banner.' });
      return;
    }
    setBannerBusy(true);
    setBannerMsg({ kind: 'info', text: 'Processing banner (5:2)…' });
    try {
      const prep = await prepareFileForUpload(file, COMPRESS_TARGETS.banner, mime === 'image/gif');
      setBannerMsg({ kind: 'info', text: `Uploading ${formatBytes(prep.finalBytes)}…` });
      const effectiveMime = prep.mimeType.startsWith('image/') ? prep.mimeType : mime;
      const ext = effectiveMime === 'image/png' ? 'png' : effectiveMime === 'image/jpeg' ? 'jpg' : effectiveMime === 'image/gif' ? 'gif' : 'webp';
      const uploadBlob = prep.blob.type ? prep.blob : new Blob([prep.blob], { type: effectiveMime });
      const { publicUrl, error } = await uploadToBucketWithError('banners', `${authUserId}/${Date.now()}.${ext}`, uploadBlob);
      if (error || !publicUrl) {
        setBannerMsg({ kind: 'error', text: error || 'Banner upload failed.' });
        addToast(error || 'Banner upload failed.');
        return;
      }
      const { error: dbErr } = await sb.from('profiles').update({ banner_url: publicUrl }).eq('id', authUserId);
      if (dbErr) {
        setBannerMsg({ kind: 'error', text: dbErr.message || 'Uploaded banner but failed to save profile.' });
        addToast(dbErr.message || 'Failed to save banner.');
        return;
      }
      setSelectedStudioBanner(null);
      await syncAuthSession(authUserId);
      void refreshWorkspace();
      const savedNote = prep.wasCompressed
        ? `Saved WebP (${formatBytes(prep.originalBytes)} → ${formatBytes(prep.finalBytes)})`
        : `Saved (${formatBytes(prep.finalBytes)})`;
      setBannerMsg({ kind: 'ok', text: savedNote });
      addToast('Banner updated!');
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Could not process banner.';
      setBannerMsg({ kind: 'error', text });
      addToast(text);
    } finally {
      setBannerBusy(false);
    }
  };

  const handlePickStudioBanner = async (opt: StudioBannerOption) => {
    setBannerMsg(null);
    setSelectedStudioBanner(opt.key);
    setBannerColor(opt.baseColor);
    setBannerStyle(opt.style);
    const sb = getSupabase();
    if (!sb || !authUserId) {
      setBannerMsg({ kind: 'ok', text: `Selected ${opt.label} preset (local preview).` });
      return;
    }
    setBannerBusy(true);
    setBannerMsg({ kind: 'info', text: `Applying ${opt.label} banner…` });
    try {
      const assetUrl = await loadGeneratedAsset(BANNER_ASSETS[opt.key]);
      if (!assetUrl) throw new Error('Studio banner asset unavailable.');
      const res = await fetch(assetUrl);
      const blob = await res.blob();
      const { publicUrl, error } = await uploadToBucketWithError(
        'banners',
        `${authUserId}/studio_${opt.key}.webp`,
        blob,
      );
      if (error || !publicUrl) {
        setBannerMsg({ kind: 'error', text: error || 'Could not upload studio banner.' });
        return;
      }
      const { error: dbErr } = await sb
        .from('profiles')
        .update({
          banner_url: publicUrl,
          banner_style: opt.style,
          banner_color: opt.baseColor,
        })
        .eq('id', authUserId);
      if (dbErr) {
        setBannerMsg({ kind: 'error', text: dbErr.message || 'Failed to update banner.' });
        return;
      }
      await syncAuthSession(authUserId);
      setBannerMsg({ kind: 'ok', text: `Applied ${opt.label}` });
    } catch (err) {
      setBannerMsg({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to apply studio banner.' });
    } finally {
      setBannerBusy(false);
    }
  };

  const handleRemoveBanner = async () => {
    const sb = getSupabase();
    if (!sb || !authUserId) return;
    setBannerBusy(true);
    setBannerMsg(null);
    try {
      const { error } = await sb.from('profiles').update({ banner_url: null }).eq('id', authUserId);
      if (error) {
        setBannerMsg({ kind: 'error', text: error.message || 'Could not remove banner.' });
        return;
      }
      setSelectedStudioBanner(null);
      await syncAuthSession(authUserId);
      setBannerMsg({ kind: 'ok', text: 'Reverted to GPU preset banner.' });
    } finally {
      setBannerBusy(false);
    }
  };

  const handlePickNameplate = (key: NameplateAssetKey | 'none') => {
    setSelectedNameplate(key);
    writeStoredNameplate(key);
    addToast(key === 'none' ? 'Nameplate cleared' : 'Nameplate updated');
  };

  const handleSaveGlobalProfile = async () => {
    setProfileError(null);
    const sb = getSupabase();
    if (!sb || !authUserId) {
      setProfileError('Sign in to save profile changes.');
      return;
    }
    const cleanName = (displayName.trim() || meName).slice(0, 40);
    const cleanUsername = usernameDraft.trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_.]{3,24}$/.test(cleanUsername)) {
      setProfileError('Username must be 3–24 characters using lowercase letters, numbers, dots, or underscores.');
      return;
    }
    if (usernameState === 'taken') {
      setProfileError(`@${cleanUsername} is already taken. Choose another username.`);
      return;
    }
    const cleanStatus = customStatus.trim().slice(0, 128);
    const expiresAt = cleanStatus ? computeExpiryIso(statusExpiry) : null;
    setSavingProfile(true);
    try {
      const { error } = await sb
        .from('profiles')
        .update({
          display_name: cleanName,
          username: cleanUsername,
          pronouns: pronouns.trim().slice(0, 32),
          bio: bio.trim().slice(0, 300),
          custom_status: cleanStatus,
          custom_status_expires_at: expiresAt,
          banner_color: /^#[0-9a-fA-F]{6}$/.test(bannerColor) ? bannerColor : '#252A36',
          banner_style: bannerStyle,
          avatar_frame: avatarFrame,
        })
        .eq('id', authUserId);
      if (error) {
        const msg = /unique|duplicate/i.test(error.message)
          ? `@${cleanUsername} is already taken. Choose another username.`
          : error.message || 'Could not save profile.';
        setProfileError(msg);
        addToast(msg);
        return;
      }
      setCustomStatusText(cleanStatus);
      await syncAuthSession(authUserId);
      void refreshWorkspace();
      addToast('Profile & @username saved!');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUploadServerAvatar = async (file: File) => {
    setSrvMsg(null);
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      setSrvMsg({ kind: 'error', text: 'Please choose a PNG, JPG, or WebP image.' });
      return;
    }
    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      setSrvMsg({ kind: 'error', text: 'Server avatar must be 5 MB or smaller.' });
      return;
    }
    if (!authUserId || !selectedServerId || !isUuid(selectedServerId)) return;
    setSrvAvatarBusy(true);
    try {
      const prep = await prepareFileForUpload(file, COMPRESS_TARGETS.avatar);
      const ext = prep.mimeType === 'image/png' ? 'png' : prep.mimeType === 'image/jpeg' ? 'jpg' : 'webp';
      const { publicUrl, error } = await uploadToBucketWithError(
        'avatars',
        `${authUserId}/srv_${selectedServerId}_${Date.now()}.${ext}`,
        prep.blob,
      );
      if (error || !publicUrl) {
        setSrvMsg({ kind: 'error', text: error || 'Server avatar upload failed.' });
        return;
      }
      setSrvAvatarUrl(publicUrl);
      setSrvMsg({ kind: 'ok', text: `Uploaded (${formatBytes(prep.finalBytes)}). Click Save Server Profile to apply.` });
    } catch (err) {
      setSrvMsg({ kind: 'error', text: err instanceof Error ? err.message : 'Could not process image.' });
    } finally {
      setSrvAvatarBusy(false);
    }
  };

  const handleSaveServerProfile = async () => {
    const sb = getSupabase();
    if (!sb || !authUserId || !selectedServerId || !isUuid(selectedServerId)) return;
    setSrvSaving(true);
    setSrvMsg(null);
    try {
      const { error } = await sb.from('server_profiles').upsert(
        {
          server_id: selectedServerId,
          user_id: authUserId,
          nickname: srvNickname.trim().slice(0, 40) || null,
          bio: srvBio.trim().slice(0, 200),
          avatar_url: srvAvatarUrl,
          banner_color: /^#[0-9a-fA-F]{6}$/.test(srvBannerColor) ? srvBannerColor : null,
        },
        { onConflict: 'server_id,user_id' },
      );
      if (error) {
        setSrvMsg({ kind: 'error', text: error.message || 'Could not save server profile.' });
        return;
      }
      await refreshWorkspace();
      setSrvMsg({ kind: 'ok', text: 'Per-server profile saved.' });
      addToast('Server profile updated');
    } finally {
      setSrvSaving(false);
    }
  };

  const handleResetServerProfile = async () => {
    const sb = getSupabase();
    if (!sb || !authUserId || !selectedServerId || !isUuid(selectedServerId)) return;
    setSrvSaving(true);
    setSrvMsg(null);
    try {
      const { error } = await sb
        .from('server_profiles')
        .delete()
        .eq('server_id', selectedServerId)
        .eq('user_id', authUserId);
      if (error) {
        setSrvMsg({ kind: 'error', text: error.message || 'Could not reset server profile.' });
        return;
      }
      setSrvNickname('');
      setSrvBio('');
      setSrvAvatarUrl(null);
      setSrvBannerColor('');
      await refreshWorkspace();
      setSrvMsg({ kind: 'ok', text: 'Reset to your global profile.' });
    } finally {
      setSrvSaving(false);
    }
  };

  const effectiveBannerUrl = meBannerUrl ?? previewStudioBannerUrl;
  const selectedServerName = servers.find((s) => s.id === selectedServerId)?.name ?? 'Server';

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {/* Free Forever Assurance Header */}
      <div
        className="px-3.5 py-2.5 rounded-[10px] flex items-center justify-between gap-2 flex-wrap"
        style={{
          backgroundColor: 'var(--surface-2)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-2 text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
          <Sparkles size={14} strokeWidth={1.75} style={{ color: 'var(--status-online)' }} />
          <span>All avatars, banners, frame rings, nameplates &amp; per-server profiles are 100% Free Forever.</span>
        </div>
      </div>

      {/* Live Preview Card */}
      <section
        aria-label="Live profile preview"
        className="rounded-[12px] overflow-hidden"
        style={{
          backgroundColor: 'var(--surface-2)',
          border: '1px solid var(--border-default)',
        }}
      >
        <label className="group/banner relative block cursor-pointer" title="Click to change banner">
          <ProfileBannerEffect
            style={bannerStyle}
            baseColor={bannerColor}
            imageUrl={effectiveBannerUrl}
            heightClass="h-[132px]"
          />
          <span
            className="opacity-0 group-hover/banner:opacity-100 transition-opacity absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 h-7 rounded-[7px] text-[11.5px] font-medium text-white"
            style={{ backgroundColor: 'rgba(13,15,19,0.72)', border: '1px solid rgba(255,255,255,0.2)' }}
          >
            <Upload size={12} /> Change Banner
          </span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) openProfileCrop(f, 'banner');
            }}
          />
        </label>
        <div className="relative z-10 px-5 pb-4">
          <div className="flex items-end justify-between gap-3 -mt-10 mb-3">
            <label
              className="group/av relative p-1 rounded-full shrink-0 cursor-pointer"
              style={{ backgroundColor: 'var(--surface-2)' }}
              title="Click to change avatar"
            >
              <Avatar
                initials={meInitials}
                imageUrl={meAvatarUrl}
                alt={`${displayName || meName} avatar`}
                color="#4F7DF3"
                size={72}
                status={userStatus}
                frame={activeFrameUrl ? 'none' : avatarFrame}
                ringBg="var(--surface-2)"
              />
              {activeFrameUrl && (
                <img
                  src={activeFrameUrl}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-[5px] w-[calc(100%+10px)] h-[calc(100%+10px)] object-contain select-none"
                />
              )}
              <span
                className="opacity-0 group-hover/av:opacity-100 transition-opacity absolute inset-1 rounded-full flex items-center justify-center text-[10.5px] font-semibold text-white"
                style={{ backgroundColor: 'rgba(13,15,19,0.68)' }}
              >
                Change
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) openProfileCrop(f, 'avatar');
                }}
              />
            </label>
            <span
              className="text-[11px] font-medium px-2.5 py-1 rounded-[6px] shrink-0"
              style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-muted)' }}
            >
              Live preview
            </span>
          </div>

          <div
            className="relative rounded-[9px] overflow-hidden px-3 py-1.5 -mx-3"
            style={
              activeNameplateUrl
                ? {
                    backgroundColor: 'var(--surface-3)',
                    border: '1px solid var(--border-subtle)',
                  }
                : undefined
            }
          >
            {activeNameplateUrl && (
              <img
                src={activeNameplateUrl}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-35 select-none"
              />
            )}
            <div className="relative z-10 flex items-baseline gap-2 flex-wrap">
              <span className="text-[17px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                {displayName.trim() || meName}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(`@${meUsername}`);
                  addToast(`Copied @${meUsername}`);
                }}
                title="Copy @username"
                className="mono-font inline-flex items-center gap-1 text-[12px] hover:underline cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>@{meUsername}</span>
                <Copy size={11} />
              </button>
              {pronouns.trim() && (
                <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  · {pronouns.trim()}
                </span>
              )}
            </div>
          </div>

          {customStatus.trim() && (
            <div className="mt-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              {customStatus.trim()}
            </div>
          )}
          <div className="mt-1.5 text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {bio.trim() || 'No bio set yet.'}
          </div>
        </div>

        {/* Upload Actions Bar */}
        <div
          className="px-5 py-3 flex flex-wrap items-center gap-2"
          style={{ borderTop: '1px solid var(--border-subtle)', backgroundColor: 'var(--surface-1)' }}
        >
          <label
            className={`lc-press inline-flex items-center gap-1.5 px-3 h-8 rounded-[8px] text-[12px] font-medium cursor-pointer ${avatarBusy ? 'opacity-60 pointer-events-none' : ''}`}
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-primary)',
            }}
          >
            {avatarBusy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} strokeWidth={1.75} />}
            <span>Upload Avatar (1:1 · max 5 MB)</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) openProfileCrop(f, 'avatar');
              }}
            />
          </label>
          {meAvatarUrl && (
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => void handleRemoveAvatar()}
              aria-label="Remove uploaded avatar"
              className="lc-press inline-flex items-center gap-1 px-2.5 h-8 rounded-[8px] text-[12px] cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--surface-2)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <Trash2 size={12} strokeWidth={1.75} />
              <span>Remove</span>
            </button>
          )}

          <label
            className={`lc-press inline-flex items-center gap-1.5 px-3 h-8 rounded-[8px] text-[12px] font-medium cursor-pointer ${bannerBusy ? 'opacity-60 pointer-events-none' : ''}`}
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-primary)',
            }}
          >
            {bannerBusy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} strokeWidth={1.75} />}
            <span>Upload Banner (5:2 · max 5 MB)</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) openProfileCrop(f, 'banner');
              }}
            />
          </label>
          {meBannerUrl && (
            <button
              type="button"
              disabled={bannerBusy}
              onClick={() => void handleRemoveBanner()}
              aria-label="Remove uploaded banner"
              className="lc-press inline-flex items-center gap-1 px-2.5 h-8 rounded-[8px] text-[12px] cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--surface-2)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <RotateCcw size={12} strokeWidth={1.75} />
              <span>Use Preset</span>
            </button>
          )}
        </div>

        {(avatarMsg || bannerMsg) && (
          <div className="px-5 py-2 space-y-1 text-[11.5px]" style={{ backgroundColor: 'var(--surface-1)', borderTop: '1px solid var(--border-subtle)' }}>
            {avatarMsg && (
              <div
                style={{
                  color:
                    avatarMsg.kind === 'error'
                      ? 'var(--status-dnd)'
                      : avatarMsg.kind === 'ok'
                        ? 'var(--status-online)'
                        : 'var(--text-secondary)',
                }}
              >
                Avatar: {avatarMsg.text}
              </div>
            )}
            {bannerMsg && (
              <div
                style={{
                  color:
                    bannerMsg.kind === 'error'
                      ? 'var(--status-dnd)'
                      : bannerMsg.kind === 'ok'
                        ? 'var(--status-online)'
                        : 'var(--text-secondary)',
                }}
              >
                Banner: {bannerMsg.text}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 5 Free Default Avatars */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
          5 Free Default Avatars
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {DEFAULT_AVATAR_OPTIONS.map((opt) => (
            <DefaultAvatarTile
              key={opt.key}
              option={opt}
              selected={selectedDefaultAvatar === opt.key}
              disabled={avatarBusy}
              onPick={(key) => void handlePickDefaultAvatar(key)}
            />
          ))}
        </div>
      </div>

      {/* 6 Free Studio Profile Banners */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
          6 Free Studio Profile Banners
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {STUDIO_BANNER_OPTIONS.map((opt) => (
            <StudioBannerTile
              key={opt.key}
              option={opt}
              selected={selectedStudioBanner === opt.key || (!selectedStudioBanner && bannerStyle === opt.style && !meBannerUrl)}
              disabled={bannerBusy}
              onPick={(o) => void handlePickStudioBanner(o)}
            />
          ))}
        </div>
      </div>

      {/* 4 Free Avatar Frame Rings */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
          4 Free Avatar Frame Rings
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {FRAME_OPTIONS.map((opt) => (
            <FrameRingTile
              key={opt.id}
              option={opt}
              initials={meInitials}
              avatarUrl={meAvatarUrl}
              selected={avatarFrame === opt.id}
              onPick={setAvatarFrame}
            />
          ))}
        </div>
      </div>

      {/* 3 Free Nameplate Accent Textures */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
            3 Free Nameplate Accent Textures
          </span>
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Shown behind your name on profile cards
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {NAMEPLATE_OPTIONS.map((opt) => (
            <NameplateTile
              key={opt.key}
              option={opt}
              previewName={displayName.trim() || meName}
              selected={selectedNameplate === opt.key}
              onPick={handlePickNameplate}
            />
          ))}
        </div>
      </div>

      {/* Identity Fields: Display Name, Pronouns, Custom Status + Expiry, Banner Tint, Bio */}
      <div
        className="p-4 rounded-[12px] space-y-3.5"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
          Profile Details
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1.5 text-[12px]">
            <div className="flex items-center justify-between gap-2">
              <span style={{ color: 'var(--text-secondary)' }}>Unique @username</span>
              {usernameState === 'checking' && <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Checking…</span>}
              {usernameState === 'available' && <span className="text-[11px] font-medium" style={{ color: 'var(--status-online)' }}>Available</span>}
              {usernameState === 'taken' && <span className="text-[11px] font-medium" style={{ color: 'var(--status-dnd)' }}>Already taken</span>}
              {usernameState === 'invalid' && <span className="text-[11px]" style={{ color: 'var(--status-idle)' }}>3–24 a-z, 0-9, _ .</span>}
            </div>
            <input
              type="text"
              maxLength={24}
              value={usernameDraft}
              onChange={(e) => setUsernameDraft(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
              placeholder="your.username"
              className="mono-font w-full h-9 px-3 rounded-[8px] text-[13px]"
              style={{
                backgroundColor: 'var(--surface-0)',
                border: `1px solid ${usernameState === 'taken' ? 'var(--status-dnd)' : usernameState === 'available' ? 'var(--status-online)' : 'var(--border-default)'}`,
                color: 'var(--text-primary)',
              }}
            />
          </label>
          <label className="space-y-1.5 text-[12px]">
            <span style={{ color: 'var(--text-secondary)' }}>Display name</span>
            <input
              type="text"
              maxLength={40}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full h-9 px-3 rounded-[8px] text-[13px]"
              style={{
                backgroundColor: 'var(--surface-0)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
          <label className="space-y-1.5 text-[12px]">
            <span style={{ color: 'var(--text-secondary)' }}>Pronouns</span>
            <input
              type="text"
              maxLength={32}
              value={pronouns}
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

          <label className="space-y-1.5 text-[12px]">
            <span style={{ color: 'var(--text-secondary)' }}>Custom status</span>
            <input
              type="text"
              maxLength={128}
              value={customStatus}
              onChange={(e) => setCustomStatus(e.target.value)}
              placeholder="What are you up to?"
              className="w-full h-9 px-3 rounded-[8px] text-[13px]"
              style={{
                backgroundColor: 'var(--surface-0)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
          <label className="space-y-1.5 text-[12px]">
            <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
              <Clock size={12} strokeWidth={1.75} />
              <span>Clear status after</span>
            </span>
            <select
              value={statusExpiry}
              onChange={(e) => setStatusExpiry(e.target.value as StatusExpiryChoice)}
              className="w-full h-9 px-2.5 rounded-[8px] text-[13px] cursor-pointer"
              style={{
                backgroundColor: 'var(--surface-0)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              {EXPIRY_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block space-y-1.5 text-[12px]">
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-secondary)' }}>Bio / About Me</span>
            <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {bio.length}/300
            </span>
          </div>
          <textarea
            rows={3}
            maxLength={300}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Share a short intro for your profile card"
            className="w-full p-3 rounded-[8px] text-[13px] resize-none"
            style={{
              backgroundColor: 'var(--surface-0)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-primary)',
            }}
          />
        </label>

        <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
          <label className="inline-flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            <span>Banner tint</span>
            <span
              className="inline-flex items-center gap-2 h-8 px-2.5 rounded-[7px]"
              style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)' }}
            >
              <input
                type="color"
                value={bannerColor}
                onChange={(e) => setBannerColor(e.target.value)}
                className="w-4 h-4 border-0 bg-transparent cursor-pointer"
              />
              <span className="mono-font text-[11.5px]">{bannerColor}</span>
            </span>
          </label>

          <button
            type="button"
            disabled={savingProfile}
            onClick={() => void handleSaveGlobalProfile()}
            className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {savingProfile ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} strokeWidth={1.75} />}
            <span>{savingProfile ? 'Saving…' : 'Save Profile'}</span>
          </button>
        </div>

        {profileError && (
          <div role="alert" className="text-[12px]" style={{ color: 'var(--status-dnd)' }}>
            {profileError}
          </div>
        )}
      </div>

      {/* Per-Server Profile Editor (writes public.server_profiles) */}
      <section
        aria-label="Per-server profile editor"
        className="p-4 rounded-[12px] space-y-3.5"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Server size={15} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
            <div>
              <div className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Per-Server Profile
              </div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Customize your nickname, avatar &amp; bio per server — free forever.
              </div>
            </div>
          </div>

          {servers.length > 0 && (
            <select
              aria-label="Select server for per-server profile"
              value={selectedServerId}
              onChange={(e) => setSelectedServerId(e.target.value)}
              className="h-8 px-2.5 rounded-[7px] text-[12px] cursor-pointer max-w-[210px]"
              style={{
                backgroundColor: 'var(--surface-0)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {servers.length === 0 ? (
          <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            Join or create a server to set a custom per-server nickname, bio, and avatar.
          </p>
        ) : srvLoading ? (
          <div className="flex items-center gap-2 text-[12px] py-2" style={{ color: 'var(--text-muted)' }}>
            <Loader2 size={14} className="animate-spin" />
            <span>Loading {selectedServerName} profile…</span>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-3 flex-wrap">
              <Avatar
                initials={(srvNickname.trim() || displayName || meName).slice(0, 2).toUpperCase()}
                imageUrl={srvAvatarUrl || meAvatarUrl}
                color="#4F7DF3"
                size={48}
                ringBg="var(--surface-2)"
              />
              <div className="flex items-center gap-2 flex-wrap">
                <label
                  className={`lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer ${srvAvatarBusy ? 'opacity-60 pointer-events-none' : ''}`}
                  style={{
                    backgroundColor: 'var(--surface-3)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {srvAvatarBusy ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} strokeWidth={1.75} />}
                  <span>Server Avatar</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) openServerAvatarCrop(f);
                    }}
                  />
                </label>
                {srvAvatarUrl && (
                  <button
                    type="button"
                    onClick={() => setSrvAvatarUrl(null)}
                    className="lc-press inline-flex items-center gap-1 h-8 px-2.5 rounded-[8px] text-[12px] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface-3)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Trash2 size={12} strokeWidth={1.75} />
                    <span>Use global</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1.5 text-[12px]">
                <span style={{ color: 'var(--text-secondary)' }}>Nickname in {selectedServerName}</span>
                <input
                  type="text"
                  maxLength={40}
                  value={srvNickname}
                  onChange={(e) => setSrvNickname(e.target.value)}
                  placeholder={displayName.trim() || meName}
                  className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                  style={{
                    backgroundColor: 'var(--surface-0)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
              <label className="space-y-1.5 text-[12px]">
                <span style={{ color: 'var(--text-secondary)' }}>Server banner tint (optional)</span>
                <div
                  className="flex items-center gap-2 h-9 px-3 rounded-[8px]"
                  style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)' }}
                >
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(srvBannerColor) ? srvBannerColor : bannerColor}
                    onChange={(e) => setSrvBannerColor(e.target.value)}
                    className="w-4 h-4 border-0 bg-transparent cursor-pointer"
                  />
                  <span className="mono-font text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                    {srvBannerColor || 'Inherit global'}
                  </span>
                  {srvBannerColor && (
                    <button
                      type="button"
                      onClick={() => setSrvBannerColor('')}
                      className="ml-auto text-[11px] cursor-pointer hover:underline"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </label>
            </div>

            <label className="block space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between">
                <span style={{ color: 'var(--text-secondary)' }}>Bio for {selectedServerName}</span>
                <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {srvBio.length}/200
                </span>
              </div>
              <textarea
                rows={2}
                maxLength={200}
                value={srvBio}
                onChange={(e) => setSrvBio(e.target.value)}
                placeholder="Leave blank to show your global bio"
                className="w-full p-3 rounded-[8px] text-[13px] resize-none"
                style={{
                  backgroundColor: 'var(--surface-0)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                disabled={srvSaving}
                onClick={() => void handleResetServerProfile()}
                className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--surface-3)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RotateCcw size={12} strokeWidth={1.75} />
                <span>Reset to global</span>
              </button>

              <button
                type="button"
                disabled={srvSaving}
                onClick={() => void handleSaveServerProfile()}
                className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[12px] font-semibold cursor-pointer disabled:opacity-55"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {srvSaving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} strokeWidth={1.75} />}
                <span>Save Server Profile</span>
              </button>
            </div>

            {srvMsg && (
              <div
                role={srvMsg.kind === 'error' ? 'alert' : 'status'}
                className="text-[12px]"
                style={{ color: srvMsg.kind === 'error' ? 'var(--status-dnd)' : 'var(--status-online)' }}
              >
                {srvMsg.text}
              </div>
            )}
          </div>
        )}
      </section>

      <ImageCropModal
        file={cropTarget?.file ?? null}
        shape={cropTarget?.kind === 'banner' ? 'banner' : 'circle'}
        title={
          cropTarget?.kind === 'banner'
            ? 'Crop Profile Banner'
            : cropTarget?.kind === 'server-avatar'
              ? 'Crop Server Avatar'
              : 'Crop Profile Avatar'
        }
        aspect={cropTarget?.kind === 'banner' ? 2.5 : 1}
        outputWidth={cropTarget?.kind === 'banner' ? 1000 : 512}
        outputHeight={cropTarget?.kind === 'banner' ? 400 : 512}
        onCancel={() => setCropTarget(null)}
        onConfirm={async (croppedFile) => {
          const target = cropTarget;
          if (!target) return;
          setCropTarget(null);
          if (target.kind === 'banner') await handleUploadBannerFile(croppedFile);
          else if (target.kind === 'server-avatar') await handleUploadServerAvatar(croppedFile);
          else await handleUploadAvatarFile(croppedFile);
        }}
      />
    </div>
  );
}

export default ProfileEffectsSection;
