// Lazy-Loaded Soundboard Drawer (0 KB idle RAM, zero bundled audio files!)
// Uses src/lib/sfx.ts clean-room Web Audio synthesis + optional Supabase custom clips
// from public.soundboard_clips (private `soundboard` bucket or public `custom-assets` bucket).

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader2,
  Play,
  RefreshCw,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { EmptyState, ErrorRetryCard, LcSlider } from '../../components/ui/primitives';
import { broadcastSoundboardTrigger } from '../../lib/realtime';
import {
  SFX_EVENTS,
  SFX_LABELS,
  getSfxSettings,
  previewSfx,
  subscribeSfxSettings,
  updateSfxSettings,
  type SfxEvent,
  type SfxSettings,
} from '../../lib/sfx';
import { getSupabase } from '../../lib/supabase';
import { getActiveAuthUserId, isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import { useVoiceStore } from '../../stores/useVoiceStore';

interface SoundboardClipRow {
  id: string;
  server_id: string | null;
  owner_id: string;
  name: string;
  storage_path: string;
  duration_ms: number;
  created_at: string;
}

const MAX_CLIP_BYTES = 5_242_880; // 5 MB max for all custom clips (matches Supabase buckets)
const MAX_CLIP_DURATION_MS = 60_000; // Full 1 minute (60s) max duration

const SUPPORTED_AUDIO_MIME_BY_EXT: ReadonlyArray<{ re: RegExp; mime: string }> = [
  { re: /\.mp3$/i, mime: 'audio/mpeg' },
  { re: /\.wav$/i, mime: 'audio/wav' },
  { re: /\.m4a$/i, mime: 'audio/mp4' },
  { re: /\.aac$/i, mime: 'audio/aac' },
  { re: /\.flac$/i, mime: 'audio/flac' },
  { re: /\.webm$/i, mime: 'audio/webm' },
  { re: /\.ogg$/i, mime: 'audio/ogg' },
];

function resolveAudioMime(file: File): string | null {
  const name = file.name.trim();
  const rawType = (file.type || '').trim().toLowerCase();
  for (const entry of SUPPORTED_AUDIO_MIME_BY_EXT) {
    if (entry.re.test(name)) return entry.mime;
  }
  if (rawType === 'audio/mpeg' || rawType === 'audio/mp3' || rawType === 'audio/x-mpeg') return 'audio/mpeg';
  if (rawType === 'audio/wav' || rawType === 'audio/x-wav' || rawType === 'audio/wave') return 'audio/wav';
  if (rawType === 'audio/mp4' || rawType === 'audio/x-m4a') return 'audio/mp4';
  if (rawType === 'audio/aac') return 'audio/aac';
  if (rawType === 'audio/flac' || rawType === 'audio/x-flac') return 'audio/flac';
  if (rawType.startsWith('audio/webm')) return 'audio/webm';
  if (rawType.startsWith('audio/ogg')) return 'audio/ogg';
  return null;
}

function measureAudioDurationMs(file: File): Promise<number> {
  return new Promise((resolve) => {
    let settled = false;
    const url = URL.createObjectURL(file);
    const probe = new Audio();
    probe.preload = 'metadata';
    const done = (ms: number) => {
      if (settled) return;
      settled = true;
      probe.onloadedmetadata = null;
      probe.onerror = null;
      probe.src = '';
      URL.revokeObjectURL(url);
      resolve(ms);
    };
    const timer = window.setTimeout(() => done(3000), 4000);
    probe.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(probe.duration) && probe.duration > 0 ? Math.round(probe.duration * 1000) : 3000;
      done(dur);
    };
    probe.onerror = () => {
      window.clearTimeout(timer);
      done(3000);
    };
    probe.src = url;
  });
}

async function applyAudioOutputSink(el: HTMLAudioElement, deviceId: string | null | undefined) {
  if (!deviceId) return;
  try {
    const sinkable = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (typeof sinkable.setSinkId === 'function') {
      await sinkable.setSinkId(deviceId);
    }
  } catch {
    // Browser/WebView2 falls back to default output gracefully
  }
}

export default function SoundboardDrawer({
  onClose,
  serverId,
}: {
  onClose: () => void;
  serverId?: string;
}) {
  const activeServerId = useAppStore((s) => s.activeServerId);
  const authUserId = useAppStore((s) => s.authUserId);
  const activeCall = useAppStore((s) => s.activeCall);
  const remoteProfile = useAppStore((s) => s.remoteProfile);
  const selectedAudioOutputId = useVoiceStore((s) => s.selectedAudioOutputId);
  const targetServerId = serverId ?? activeServerId;

  const [sfxSettings, setSfxSettings] = useState<SfxSettings>(() => getSfxSettings());
  const [activePad, setActivePad] = useState<string | null>(null);
  const [tab, setTab] = useState<'builtin' | 'custom'>('builtin');
  const [search, setSearch] = useState('');

  const [clips, setClips] = useState<SoundboardClipRow[]>([]);
  const [loadingClips, setLoadingClips] = useState(false);
  const [clipsError, setClipsError] = useState<string | null>(null);
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const padTimerRef = useRef<number | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const playSeqRef = useRef(0);

  useEffect(() => subscribeSfxSettings(setSfxSettings), []);

  // Keep live volume/mute synced for an already-playing custom clip
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = sfxSettings.globalMuted
        ? 0
        : Math.min(1, Math.max(0, sfxSettings.masterVolume));
    }
  }, [sfxSettings.masterVolume, sfxSettings.globalMuted]);

  // Escape & outside-click dismissal (previously missing!)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (drawerRef.current && target && !drawerRef.current.contains(target)) {
        const el = target as HTMLElement;
        if (el.closest?.('[aria-label="Toggle soundboard"]')) return;
        if (el.closest?.('[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]')) return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, false);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, false);
    };
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (padTimerRef.current !== null) window.clearTimeout(padTimerRef.current);
      // Let playing soundboard clips finish cleanly in the background after closing the drawer!
      if (audioRef.current) {
        const el = audioRef.current;
        if (!el.paused && !el.ended) {
          const cleanup = () => {
            el.src = '';
            el.removeEventListener('ended', cleanup);
            el.removeEventListener('error', cleanup);
          };
          el.addEventListener('ended', cleanup, { once: true });
          el.addEventListener('error', cleanup, { once: true });
        } else {
          el.src = '';
        }
        audioRef.current = null;
      }
    };
  }, []);

  const flashPad = (id: string) => {
    setActivePad(id);
    if (padTimerRef.current !== null) window.clearTimeout(padTimerRef.current);
    padTimerRef.current = window.setTimeout(() => setActivePad((cur) => (cur === id ? null : cur)), 320);
  };

  const handleStopClip = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlayingClipId(null);
    setActivePad(null);
  };

  const handleTriggerSfx = (evt: SfxEvent) => {
    previewSfx(evt);
    flashPad(evt);
    if (activeCall?.channelId && authUserId) {
      broadcastSoundboardTrigger({
        channelId: activeCall.channelId,
        senderId: authUserId,
        senderName: remoteProfile?.display_name || remoteProfile?.username || 'Member',
        kind: 'builtin',
        sfxEvent: evt,
      });
    }
  };

  const loadClips = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) {
      setClipsError('Sign in with Supabase to access custom soundboard clips.');
      return;
    }

    setLoadingClips(true);
    setClipsError(null);
    try {
      let query = sb
        .from('soundboard_clips')
        .select('id,server_id,owner_id,name,storage_path,duration_ms,created_at')
        .order('created_at', { ascending: false })
        .limit(60);

      if (targetServerId && isUuid(targetServerId)) {
        query = query.or(`server_id.eq.${targetServerId},server_id.is.null`);
      }

      const { data, error } = await query;
      if (error) throw new Error(error.message);
      setClips((data ?? []) as SoundboardClipRow[]);
    } catch (err) {
      setClipsError(err instanceof Error ? err.message : 'Failed to load custom clips.');
    } finally {
      setLoadingClips(false);
    }
  }, [targetServerId]);

  useEffect(() => {
    if (tab === 'custom') {
      void loadClips();
    }
  }, [tab, loadClips]);

  const handlePlayClip = async (clip: SoundboardClipRow) => {
    const seq = ++playSeqRef.current;
    const sb = getSupabase();
    setUploadError(null);

    let playUrl: string | null = null;
    if (/^https?:\/\//i.test(clip.storage_path)) {
      playUrl = clip.storage_path;
    } else if (sb) {
      if (clip.storage_path.startsWith('custom-assets/')) {
        playUrl = sb.storage.from('custom-assets').getPublicUrl(clip.storage_path.slice('custom-assets/'.length)).data.publicUrl;
      } else {
        const clean = clip.storage_path.startsWith('soundboard/')
          ? clip.storage_path.slice('soundboard/'.length)
          : clip.storage_path;
        const { data, error } = await sb.storage.from('soundboard').createSignedUrl(clean, 120);
        if (error || !data?.signedUrl) {
          setUploadError(error?.message || 'Could not sign audio clip URL.');
          return;
        }
        playUrl = data.signedUrl;
      }
    }

    if (!playUrl || seq !== playSeqRef.current) return;

    try {
      if (!audioRef.current) audioRef.current = new Audio();
      const audio = audioRef.current;
      audio.pause();
      audio.src = playUrl;
      await applyAudioOutputSink(audio, selectedAudioOutputId);
      if (seq !== playSeqRef.current) return;
      audio.volume = sfxSettings.globalMuted ? 0 : Math.min(1, Math.max(0, sfxSettings.masterVolume));
      setPlayingClipId(clip.id);
      flashPad(clip.id);
      audio.onended = () => setPlayingClipId((cur) => (cur === clip.id ? null : cur));
      audio.onerror = () => {
        setPlayingClipId((cur) => (cur === clip.id ? null : cur));
        setUploadError('Audio format could not be played.');
      };
      await audio.play();
      if (activeCall?.channelId && authUserId) {
        broadcastSoundboardTrigger({
          channelId: activeCall.channelId,
          senderId: authUserId,
          senderName: remoteProfile?.display_name || remoteProfile?.username || 'Member',
          kind: 'custom',
          storagePath: clip.storage_path,
          clipName: clip.name,
        });
      }
    } catch {
      setPlayingClipId(null);
      setUploadError('Playback blocked — try clicking again.');
    }
  };

  const handleUploadClip = async (file: File) => {
    const sb = getSupabase();
    const uid = await getActiveAuthUserId();
    if (!sb || !uid) {
      setUploadError('Sign in to upload custom soundboard clips.');
      return;
    }
    const normalizedMime = resolveAudioMime(file);
    if (!normalizedMime) {
      setUploadError('Supported audio formats: .mp3, .wav, .m4a, .aac, .flac, .webm, .ogg');
      return;
    }
    if (file.size > MAX_CLIP_BYTES) {
      setUploadError('Audio clip must be 5 MB or smaller (up to 1 minute).');
      return;
    }

    setUploading(true);
    setUploadError(null);
    try {
      const measuredMs = await measureAudioDurationMs(file);
      if (measuredMs > MAX_CLIP_DURATION_MS) {
        setUploadError(`Clip is ${(measuredMs / 1000).toFixed(1)}s long — max allowed is 60s (1 minute).`);
        return;
      }
      const clampedDurationMs = Math.max(100, Math.min(MAX_CLIP_DURATION_MS, measuredMs));
      const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9 _-]/g, '').trim().slice(0, 32) || 'Clip';
      const safeFile = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');

      let storedPath = '';
      if (targetServerId && isUuid(targetServerId)) {
        const objectPath = `${targetServerId}/sfx_${Date.now()}_${safeFile}`;
        const { error: upErr } = await sb.storage.from('custom-assets').upload(objectPath, file, {
          contentType: normalizedMime,
          upsert: false,
        });
        if (upErr) throw new Error(upErr.message);
        storedPath = `custom-assets/${objectPath}`;
      } else {
        const path = `${uid}/${Date.now()}_${safeFile}`;
        const { error: upErr } = await sb.storage.from('soundboard').upload(path, file, {
          contentType: normalizedMime,
          upsert: false,
        });
        if (upErr) throw new Error(upErr.message);
        storedPath = path;
      }

      const { data: inserted, error: dbErr } = await sb
        .from('soundboard_clips')
        .insert({
          server_id: targetServerId && isUuid(targetServerId) ? targetServerId : null,
          owner_id: uid,
          name: baseName,
          storage_path: storedPath,
          duration_ms: clampedDurationMs,
        })
        .select('id,server_id,owner_id,name,storage_path,duration_ms,created_at')
        .single();
      if (dbErr) throw new Error(dbErr.message);

      setClips((prev) => [inserted as SoundboardClipRow, ...prev]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to upload clip.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteClip = async (clip: SoundboardClipRow) => {
    const sb = getSupabase();
    if (!sb) return;
    setUploadError(null);
    const { error } = await sb.from('soundboard_clips').delete().eq('id', clip.id);
    if (error) {
      setUploadError(error.message);
      return;
    }
    if (clip.storage_path && !/^https?:\/\//i.test(clip.storage_path) && !clip.storage_path.startsWith('custom-assets/')) {
      const clean = clip.storage_path.startsWith('soundboard/') ? clip.storage_path.slice('soundboard/'.length) : clip.storage_path;
      void sb.storage.from('soundboard').remove([clean]);
    }
    setClips((prev) => prev.filter((item) => item.id !== clip.id));
    setConfirmDeleteId(null);
  };

  return (
    <div
      ref={drawerRef}
      role="dialog"
      aria-label="Soundboard"
      className="lc-pop-in fixed bottom-20 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-5 w-[440px] max-w-[calc(100vw-24px)] rounded-[14px] overflow-hidden z-[82] flex flex-col"
      style={{
        backgroundColor: 'var(--surface-3)',
        border: '1px solid var(--border-strong)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      {/* Discord-style Search Header */}
      <div
        className="flex items-center gap-2 px-3 py-2.5"
        style={{ backgroundColor: 'var(--surface-2)', borderBottom: '1px solid var(--border-subtle)' }}
      >
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Find the perfect sound"
          aria-label="Search sounds"
          className="flex-1 min-w-0 h-8 px-3 rounded-[8px] text-[12.5px] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
          style={{
            backgroundColor: 'var(--surface-0)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        />
        <button
          type="button"
          onClick={() => updateSfxSettings({ globalMuted: !sfxSettings.globalMuted })}
          aria-label={sfxSettings.globalMuted ? 'Unmute soundboard' : 'Mute soundboard'}
          className="w-8 h-8 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
          style={{ color: sfxSettings.globalMuted ? 'var(--status-dnd)' : 'var(--text-secondary)' }}
        >
          {sfxSettings.globalMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close soundboard"
          className="w-8 h-8 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
          style={{ color: 'var(--text-muted)' }}
        >
          <X size={15} />
        </button>
      </div>

      {/* Volume + Mute Bar */}
      <div
        className="flex items-center gap-2.5 px-3.5 py-2"
        style={{ backgroundColor: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}
      >
        <button
          type="button"
          onClick={() => updateSfxSettings({ globalMuted: !sfxSettings.globalMuted })}
          aria-label={sfxSettings.globalMuted ? 'Unmute soundboard' : 'Mute soundboard'}
          className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
          style={{ color: sfxSettings.globalMuted ? 'var(--status-dnd)' : 'var(--text-secondary)' }}
        >
          {sfxSettings.globalMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
        </button>
        <div className="flex-1">
          <LcSlider
            value={Math.round(sfxSettings.masterVolume * 100)}
            min={0}
            max={100}
            step={1}
            ariaLabel="Soundboard volume"
            onValueChange={(v) => updateSfxSettings({ masterVolume: v / 100, globalMuted: v === 0 })}
          />
        </div>
        <span className="text-[11px] mono-font w-8 text-right" style={{ color: 'var(--text-muted)' }}>
          {sfxSettings.globalMuted ? '0%' : `${Math.round(sfxSettings.masterVolume * 100)}%`}
        </span>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 px-3 pt-2.5">
        {([
          { id: 'builtin', label: `Studio SFX (${SFX_EVENTS.length})` },
          { id: 'custom', label: 'Custom Clips' },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className="lc-press flex-1 h-7 rounded-[7px] text-[12px] font-medium cursor-pointer"
            style={{
              backgroundColor: tab === t.id ? 'var(--accent)' : 'var(--surface-1)',
              color: tab === t.id ? 'var(--accent-ink)' : 'var(--text-secondary)',
              border: `1px solid ${tab === t.id ? 'transparent' : 'var(--border-subtle)'}`,
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="p-3 overflow-y-auto lc-scroll max-h-[300px] space-y-2.5">
        {tab === 'builtin' ? (
          <div className="grid grid-cols-3 gap-1.5">
            {SFX_EVENTS.filter((evt) => {
              const q = search.trim().toLowerCase();
              return !q || SFX_LABELS[evt].toLowerCase().includes(q) || evt.toLowerCase().includes(q);
            }).map((evt) => {
              const active = activePad === evt;
              return (
                <button
                  key={evt}
                  type="button"
                  onClick={() => handleTriggerSfx(evt)}
                  className="lc-press flex items-center gap-1.5 px-2.5 py-2.5 rounded-[8px] text-left hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                  }}
                >
                  <Play size={11} className="shrink-0" style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }} />
                  <span className="text-[11.5px] font-medium leading-tight truncate" style={{ color: 'var(--text-primary)' }}>
                    {SFX_LABELS[evt]}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {activeCall ? 'Broadcasts live to VC · ' : ''}.mp3/.wav/.m4a/.ogg/.webm (≤ 1 min, 5 MB)
              </span>
              <div className="flex items-center gap-1">
                {playingClipId && (
                  <button
                    type="button"
                    onClick={handleStopClip}
                    aria-label="Stop soundboard clip"
                    title="Stop clip"
                    className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{ color: 'var(--status-dnd)' }}
                  >
                    <Square size={12} fill="currentColor" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void loadClips()}
                  disabled={loadingClips}
                  aria-label="Refresh custom clips"
                  className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-45"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <RefreshCw size={12} className={loadingClips ? 'animate-spin' : undefined} />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mp3,.wav,.m4a,.aac,.flac,.webm,.ogg,audio/mpeg,audio/mp3,audio/wav,audio/mp4,audio/aac,audio/flac,audio/webm,audio/ogg"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void handleUploadClip(file);
                  }}
                />
                <button
                  type="button"
                  disabled={uploading || !authUserId}
                  onClick={() => fileInputRef.current?.click()}
                  className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {uploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                  <span>Upload</span>
                </button>
              </div>
            </div>

            {uploadError && (
              <div
                role="alert"
                className="text-[11.5px] px-2.5 py-1.5 rounded-[7px]"
                style={{ backgroundColor: 'rgba(218, 55, 60, 0.12)', color: 'var(--status-dnd)' }}
              >
                {uploadError}
              </div>
            )}

            {loadingClips ? (
              <div className="py-6 flex justify-center">
                <Loader2 size={16} className="animate-spin" style={{ color: 'var(--text-muted)' }} />
              </div>
            ) : clipsError ? (
              <ErrorRetryCard
                title="Could not load clips"
                message={clipsError}
                onRetry={() => void loadClips()}
                retrying={loadingClips}
              />
            ) : clips.length === 0 ? (
              <EmptyState
                compact
                icon={<Volume2 size={16} />}
                title="No custom clips yet"
                description="Upload any .mp3, .wav, .m4a, .ogg, or .webm clip (up to 1 minute, 5 MB) to share it on the soundboard."
              />
            ) : (
              <div className="space-y-1.5">
                {clips
                  .filter((clip) => {
                    const q = search.trim().toLowerCase();
                    return !q || clip.name.toLowerCase().includes(q);
                  })
                  .map((clip) => {
                  const isPlaying = playingClipId === clip.id || activePad === clip.id;
                  const canDelete = authUserId === clip.owner_id;
                  const confirming = confirmDeleteId === clip.id;
                  return (
                    <div
                      key={clip.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px]"
                      style={{
                        backgroundColor: isPlaying ? 'var(--accent-soft)' : 'var(--surface-1)',
                        border: `1px solid ${isPlaying ? 'var(--accent)' : 'var(--border-subtle)'}`,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void handlePlayClip(clip)}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <Play size={12} className="shrink-0" style={{ color: isPlaying ? 'var(--accent)' : 'var(--text-muted)' }} />
                        <div className="min-w-0">
                          <div className="text-[12px] font-medium truncate">{clip.name}</div>
                          <div className="text-[10px] mono-font" style={{ color: 'var(--text-muted)' }}>
                            {(clip.duration_ms / 1000).toFixed(1)}s
                          </div>
                        </div>
                      </button>

                      {canDelete && (
                        confirming ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleDeleteClip(clip)}
                              className="h-6 px-2 rounded-[5px] text-[10.5px] font-semibold cursor-pointer"
                              style={{ backgroundColor: 'var(--status-dnd)', color: '#fff' }}
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="h-6 px-1.5 rounded-[5px] text-[10.5px] cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(clip.id)}
                            aria-label={`Delete clip ${clip.name}`}
                            className="w-6 h-6 rounded-[5px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
