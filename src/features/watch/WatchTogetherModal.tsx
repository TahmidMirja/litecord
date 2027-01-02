// Lightweight Synced Watch Together Modal (zero screen-share CPU cost!)
// Supports YouTube (watch/youtu.be/shorts/live), Vimeo, TikTok, Facebook, Instagram,
// direct HTTPS video/audio (.mp4/.webm/.mov/.mp3/.wav/.ogg), and local Upload File synced via Supabase Storage!
import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { ExternalLink, Lock, Minus, Music, Pause, Play, Plus, Trash2, Unlock, Upload, X } from 'lucide-react';
import { MorphingMiniPill } from '../../components/ui/MorphingMiniPill';
import { getSupabase, uploadAttachment } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import { openSafeUrl } from '../../lib/tauri';
import { useAppStore } from '../../stores/useAppStore';

export interface WatchItem {
  id: string;
  url: string;
  title: string;
  kind: 'youtube' | 'vimeo' | 'tiktok' | 'social' | 'video' | 'audio';
  embedUrl: string;
  platform?: string;
}

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB (Supabase attachments bucket limit)
const ALLOWED_UPLOAD_MIME = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
]);

export function parseSafeWatchUrl(raw: string): WatchItem | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');

  // YouTube (watch?v=, /shorts/, /live/, /embed/, youtu.be/)
  if (host === 'youtube.com' || host === 'm.youtube.com') {
    const queryV = u.searchParams.get('v');
    const pathMatch = u.pathname.match(/^\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{6,15})/);
    const v = queryV || pathMatch?.[1] || '';
    if (v && /^[a-zA-Z0-9_-]{6,15}$/.test(v)) {
      const label = u.pathname.startsWith('/shorts/')
        ? 'YouTube Shorts'
        : u.pathname.startsWith('/live/')
          ? 'YouTube Live'
          : 'YouTube';
      return {
        id: `yt_${v}_${Date.now()}`,
        url: u.toString(),
        title: `${label} (${v})`,
        kind: 'youtube',
        embedUrl: `https://www.youtube-nocookie.com/embed/${v}?rel=0&modestbranding=1&playsinline=1`,
        platform: label,
      };
    }
  }
  if (host === 'youtu.be') {
    const v = u.pathname.replace(/^\//, '').split('/')[0];
    if (v && /^[a-zA-Z0-9_-]{6,15}$/.test(v)) {
      return {
        id: `yt_${v}_${Date.now()}`,
        url: u.toString(),
        title: `YouTube (${v})`,
        kind: 'youtube',
        embedUrl: `https://www.youtube-nocookie.com/embed/${v}?rel=0&modestbranding=1&playsinline=1`,
        platform: 'YouTube',
      };
    }
  }
  // Vimeo
  if (host === 'vimeo.com') {
    const id = u.pathname.replace(/^\//, '').split('/')[0];
    if (/^\d{4,14}$/.test(id)) {
      return {
        id: `vm_${id}_${Date.now()}`,
        url: u.toString(),
        title: `Vimeo (${id})`,
        kind: 'vimeo',
        embedUrl: `https://player.vimeo.com/video/${id}`,
        platform: 'Vimeo',
      };
    }
  }
  // TikTok
  if (host === 'tiktok.com' || host === 'm.tiktok.com' || host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
    const tk = u.pathname.match(/\/(?:@[^/]+\/video\/|v\/)(\d+)/i);
    return {
      id: `tk_${Date.now()}`,
      url: u.toString(),
      title: tk ? `TikTok (${tk[1].slice(-6)})` : 'TikTok Video',
      kind: tk ? 'tiktok' : 'social',
      embedUrl: tk ? `https://www.tiktok.com/embed/v2/${tk[1]}` : '',
      platform: 'TikTok',
    };
  }
  // Facebook Videos & Reels (frequently block iframes — clean fallback + Open in Browser)
  if (host === 'facebook.com' || host === 'm.facebook.com' || host === 'web.facebook.com' || host === 'fb.watch') {
    const isReel = /\/reel\//i.test(u.pathname);
    return {
      id: `fb_${Date.now()}`,
      url: u.toString(),
      title: isReel ? 'Facebook Reel' : 'Facebook Video',
      kind: 'social',
      embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(u.toString())}&show_text=false`,
      platform: 'Facebook',
    };
  }
  // Instagram Reels & Posts
  if (host === 'instagram.com' || host === 'm.instagram.com') {
    const ig = u.pathname.match(/^\/(reel|p|tv)\/([A-Za-z0-9_-]+)/i);
    if (ig) {
      return {
        id: `ig_${Date.now()}`,
        url: u.toString(),
        title: `Instagram ${ig[1] === 'reel' ? 'Reel' : 'Post'}`,
        kind: 'social',
        embedUrl: `https://www.instagram.com/${ig[1]}/${ig[2]}/embed`,
        platform: 'Instagram',
      };
    }
  }
  // Direct HTTPS audio (.mp3 / .wav / .ogg / .m4a)
  if (/\.(mp3|wav|ogg|m4a)(\?.*)?$/i.test(u.pathname + u.search)) {
    return {
      id: `aud_${Date.now()}`,
      url: u.toString(),
      title: decodeURIComponent(u.pathname.split('/').pop() || 'Audio Track'),
      kind: 'audio',
      embedUrl: u.toString(),
      platform: 'Audio',
    };
  }
  // Direct HTTPS video (.mp4 / .webm / .mov / .m4v)
  if (/\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(u.pathname + u.search)) {
    return {
      id: `vid_${Date.now()}`,
      url: u.toString(),
      title: decodeURIComponent(u.pathname.split('/').pop() || 'Direct Video'),
      kind: 'video',
      embedUrl: u.toString(),
      platform: 'Video',
    };
  }
  return null;
}

export default function WatchTogetherModal({
  channelId,
  onClose,
}: {
  channelId: string;
  onClose: () => void;
}) {
  const authUserId = useAppStore((s) => s.authUserId) ?? 'local';
  const addToast = useAppStore((s) => s.addToast);
  const [urlInput, setUrlInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [queue, setQueue] = useState<WatchItem[]>([]);
  const [active, setActive] = useState<WatchItem | null>(null);
  const [playing, setPlaying] = useState(false);
  const [trySocialInline, setTrySocialInline] = useState(false);
  const [hostOnly, setHostOnly] = useState(false);
  const [hostId, setHostId] = useState<string>(authUserId);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [minimized, setMinimized] = useState(false);
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const chRef = useRef<RealtimeChannel | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const applyingRemoteRef = useRef(false);

  useEffect(() => {
    setTrySocialInline(false);
  }, [active?.id]);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    const ch = sb.channel(`wt:${channelId}`, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'wt' }, ({ payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const p = payload as {
        action?: string;
        item?: WatchItem;
        queue?: WatchItem[];
        time?: number;
        playing?: boolean;
        hostOnly?: boolean;
        hostId?: string;
      };
      if (p.action === 'queue' && Array.isArray(p.queue)) setQueue(p.queue);
      if (p.action === 'select' && p.item && (!p.item.embedUrl || p.item.embedUrl.startsWith('https://'))) {
        setActive(p.item);
        setPlaying(Boolean(p.playing));
      }
      if (p.action === 'seek' && mediaRef.current && typeof p.time === 'number') {
        applyingRemoteRef.current = true;
        mediaRef.current.currentTime = p.time;
        window.setTimeout(() => { applyingRemoteRef.current = false; }, 120);
      }
      if (p.action === 'play') {
        setPlaying(true);
        if (mediaRef.current) {
          applyingRemoteRef.current = true;
          if (typeof p.time === 'number') mediaRef.current.currentTime = p.time;
          void mediaRef.current.play().catch(() => {});
          window.setTimeout(() => { applyingRemoteRef.current = false; }, 120);
        }
      }
      if (p.action === 'pause') {
        setPlaying(false);
        if (mediaRef.current) {
          applyingRemoteRef.current = true;
          if (typeof p.time === 'number') mediaRef.current.currentTime = p.time;
          mediaRef.current.pause();
          window.setTimeout(() => { applyingRemoteRef.current = false; }, 120);
        }
      }
      if (p.action === 'hostOnly' && typeof p.hostOnly === 'boolean') {
        setHostOnly(p.hostOnly);
        if (p.hostId) setHostId(p.hostId);
      }
    }).subscribe();
    chRef.current = ch;
    return () => {
      chRef.current = null;
      void sb.removeChannel(ch);
    };
  }, [channelId]);

  const canControl = !hostOnly || hostId === authUserId;
  const broadcast = (payload: Record<string, unknown>) => {
    if (chRef.current) void chRef.current.send({ type: 'broadcast', event: 'wt', payload });
  };

  const pushQueueItem = (item: WatchItem) => {
    setQueue((prev) => {
      const next = [...prev, item];
      broadcast({ action: 'queue', queue: next });
      return next;
    });
    if (!active) {
      setActive(item);
      broadcast({ action: 'select', item, playing: false });
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = parseSafeWatchUrl(urlInput);
    if (!parsed) {
      setError('Paste a valid HTTPS YouTube, Shorts, Vimeo, TikTok, Facebook, Instagram, MP4, or MP3 link.');
      return;
    }
    pushQueueItem(parsed);
    setUrlInput('');
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const inferredMime =
      file.type ||
      (ext === 'mp4'
        ? 'video/mp4'
        : ext === 'webm'
          ? 'video/webm'
          : ext === 'mov'
            ? 'video/quicktime'
            : ext === 'mp3'
              ? 'audio/mpeg'
              : ext === 'wav'
                ? 'audio/wav'
                : ext === 'ogg'
                  ? 'audio/ogg'
                  : ext === 'm4a'
                    ? 'audio/mp4'
                    : '');

    if (!ALLOWED_UPLOAD_MIME.has(inferredMime.toLowerCase())) {
      setError('Unsupported file type. Upload MP4, WebM, MOV, MP3, WAV, OGG, or M4A.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('File must be 50 MB or smaller for Watch Together uploads.');
      return;
    }

    const isAudio = inferredMime.startsWith('audio/');
    const sb = getSupabase();
    if (!sb || !isUuid(channelId)) {
      const localUrl = URL.createObjectURL(file);
      pushQueueItem({
        id: `local_${Date.now()}`,
        url: localUrl,
        title: file.name,
        kind: isAudio ? 'audio' : 'video',
        embedUrl: localUrl,
        platform: isAudio ? 'Local Audio' : 'Local Video',
      });
      addToast('Playing locally — open a live server/DM channel to sync uploads with friends.');
      return;
    }

    setUploading(true);
    setUploadStatus(`Uploading ${file.name} (${(file.size / 1_048_576).toFixed(1)} MB)…`);
    try {
      const path = await uploadAttachment(channelId, file, file.name, inferredMime);
      const { data: signed, error: signErr } = await sb.storage
        .from('attachments')
        .createSignedUrl(path, 60 * 60 * 4);
      if (signErr || !signed?.signedUrl) {
        throw new Error(signErr?.message || 'Could not create playback URL.');
      }
      pushQueueItem({
        id: `up_${Date.now()}`,
        url: signed.signedUrl,
        title: file.name,
        kind: isAudio ? 'audio' : 'video',
        embedUrl: signed.signedUrl,
        platform: isAudio ? 'Audio' : 'Video',
      });
      setUploadStatus(null);
      addToast(`Added ${file.name} to Watch Together!`);
    } catch (err) {
      setUploadStatus(null);
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  if (minimized) {
    return (
      <MorphingMiniPill
        ariaLabel="Watch Together"
        icon={active?.kind === 'audio' ? <Music size={17} /> : <Play size={17} />}
        title={active ? active.title : 'Watch Together'}
        detail={playing ? 'Synced · Playing' : 'Synced · Paused'}
        onExpand={() => setMinimized(false)}
        onClose={onClose}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-[92] flex items-center justify-center p-4 pt-[36px]" style={{ backgroundColor: 'rgba(10,12,16,0.75)' }}>
      <div
        role="dialog"
        aria-label="Watch Together"
        className="lc-pop-in w-full max-w-[840px] max-h-[calc(100vh-52px)] rounded-[14px] flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
      >
        <div className="px-4 py-3 flex items-center justify-between gap-2 shrink-0" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center gap-2 min-w-0">
            <Play size={16} style={{ color: 'var(--accent)' }} />
            <h2 className="text-[15px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>Watch Together</h2>
            <span className="text-[11px] px-2 py-0.5 rounded-full shrink-0" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>Synced</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {active && active.url.startsWith('https://') && (
              <button
                type="button"
                onClick={() => void openSafeUrl(active.url)}
                className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] text-[11.5px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
              >
                <ExternalLink size={12} />
                <span>Open</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const next = !hostOnly;
                setHostOnly(next);
                setHostId(authUserId);
                broadcast({ action: 'hostOnly', hostOnly: next, hostId: authUserId });
              }}
              className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] text-[11.5px] font-medium cursor-pointer"
              style={{
                backgroundColor: hostOnly ? 'rgba(240,178,50,0.16)' : 'var(--surface-3)',
                color: hostOnly ? '#F0B232' : 'var(--text-secondary)',
              }}
            >
              {hostOnly ? <Lock size={12} /> : <Unlock size={12} />}
              <span>{hostOnly ? 'Host Only' : 'Anyone Controls'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMinimized(true)}
              aria-label="Minimize Watch Together"
              title="Minimize to pill"
              className="w-8 h-8 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
            >
              <Minus size={15} />
            </button>
            <button type="button" onClick={onClose} aria-label="Close Watch Together" className="w-8 h-8 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto lc-scroll min-h-0">
          <div className="flex flex-wrap gap-2">
            <form onSubmit={handleAdd} className="flex-1 min-w-[260px] flex gap-2">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Paste YouTube, Shorts, Vimeo, TikTok, Facebook, MP4 or MP3 link…"
                className="flex-1 h-9 px-3 rounded-[8px] text-[13px] min-w-0"
                style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
              />
              <button
                type="submit"
                className="lc-press inline-flex items-center gap-1 h-9 px-3.5 rounded-[8px] text-[12.5px] font-semibold cursor-pointer shrink-0"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <Plus size={14} />
                <span>Add</span>
              </button>
            </form>

            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/ogg,audio/mp4,.mp4,.webm,.mov,.mp3,.wav,.ogg,.m4a"
              className="hidden"
              onChange={(e) => void handleUploadFile(e)}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer shrink-0 disabled:opacity-55 hover:bg-[var(--surface-4)]"
              style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            >
              <Upload size={14} />
              <span>{uploading ? 'Uploading…' : 'Upload File'}</span>
            </button>
          </div>

          {uploadStatus && (
            <div className="text-[12px] px-3 py-1.5 rounded-[7px]" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              {uploadStatus}
            </div>
          )}
          {error && <div className="text-[12px] px-3 py-1.5 rounded-[7px]" style={{ backgroundColor: 'rgba(218,55,60,0.12)', color: '#F59B9B' }}>{error}</div>}

          <div className="aspect-video w-full rounded-[10px] overflow-hidden flex items-center justify-center relative" style={{ backgroundColor: '#0B0D11', border: '1px solid var(--border-subtle)' }}>
            {active ? (
              active.kind === 'video' ? (
                <video
                  ref={(el) => { mediaRef.current = el; }}
                  src={active.embedUrl}
                  controls={canControl}
                  onPlay={() => {
                    if (!applyingRemoteRef.current) {
                      setPlaying(true);
                      broadcast({ action: 'play', time: mediaRef.current?.currentTime ?? 0 });
                    }
                  }}
                  onPause={() => {
                    if (!applyingRemoteRef.current) {
                      setPlaying(false);
                      broadcast({ action: 'pause', time: mediaRef.current?.currentTime ?? 0 });
                    }
                  }}
                  onSeeked={() => {
                    if (!applyingRemoteRef.current) {
                      broadcast({ action: 'seek', time: mediaRef.current?.currentTime ?? 0 });
                    }
                  }}
                  className="w-full h-full object-contain"
                />
              ) : active.kind === 'audio' ? (
                <div className="flex flex-col items-center justify-center gap-4 p-6 w-full max-w-[460px]">
                  <div className="w-16 h-16 rounded-[18px] flex items-center justify-center" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                    <Music size={30} />
                  </div>
                  <div className="text-center space-y-1">
                    <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>{active.title}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>Synced Audio Playback</div>
                  </div>
                  <audio
                    ref={(el) => { mediaRef.current = el; }}
                    src={active.embedUrl}
                    controls={canControl}
                    onPlay={() => {
                      if (!applyingRemoteRef.current) {
                        setPlaying(true);
                        broadcast({ action: 'play', time: mediaRef.current?.currentTime ?? 0 });
                      }
                    }}
                    onPause={() => {
                      if (!applyingRemoteRef.current) {
                        setPlaying(false);
                        broadcast({ action: 'pause', time: mediaRef.current?.currentTime ?? 0 });
                      }
                    }}
                    onSeeked={() => {
                      if (!applyingRemoteRef.current) {
                        broadcast({ action: 'seek', time: mediaRef.current?.currentTime ?? 0 });
                      }
                    }}
                    className="w-full"
                  />
                </div>
              ) : active.kind === 'social' && !trySocialInline ? (
                <div className="flex flex-col items-center justify-center gap-3 p-6 text-center max-w-[440px]">
                  <div className="text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                    {active.platform ?? 'Social Media'}
                  </div>
                  <div className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {active.title}
                  </div>
                  <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                    {active.platform} often restricts in-app video embedding. Open it directly in your browser or try inline playback below.
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    {active.embedUrl && (
                      <button
                        type="button"
                        onClick={() => setTrySocialInline(true)}
                        className="lc-press h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer"
                        style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)' }}
                      >
                        Try Inline
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void openSafeUrl(active.url)}
                      className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[12px] font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      <ExternalLink size={13} />
                      <span>Open in Browser</span>
                    </button>
                  </div>
                </div>
              ) : (
                <iframe
                  src={active.embedUrl}
                  title={active.title}
                  referrerPolicy="origin"
                  allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              )
            ) : (
              <div className="text-[13px] text-center px-6 space-y-1.5" style={{ color: 'var(--text-muted)' }}>
                <div>Paste a YouTube, Shorts, Vimeo, TikTok, Facebook, MP4, or MP3 link above</div>
                <div className="text-[11.5px] opacity-80">Or click <strong>Upload File</strong> to play a local video/audio clip together in sync.</div>
              </div>
            )}
          </div>

          {active && canControl && (active.kind === 'video' || active.kind === 'audio') && (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = !playing;
                  setPlaying(next);
                  if (mediaRef.current) {
                    if (next) void mediaRef.current.play().catch(() => {});
                    else mediaRef.current.pause();
                  }
                  broadcast({ action: next ? 'play' : 'pause', time: mediaRef.current?.currentTime ?? 0 });
                }}
                className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)' }}
              >
                {playing ? <Pause size={13} /> : <Play size={13} />}
                <span>{playing ? 'Sync Pause' : 'Sync Play'}</span>
              </button>
            </div>
          )}

          {queue.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Playlist Queue ({queue.length})</div>
              {queue.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-[8px]" style={{ backgroundColor: active?.id === item.id ? 'var(--accent-soft)' : 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
                  <button
                    type="button"
                    disabled={!canControl}
                    onClick={() => { setActive(item); broadcast({ action: 'select', item, playing: false }); }}
                    className="flex-1 min-w-0 text-left truncate text-[12.5px] font-medium cursor-pointer"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <span className="opacity-60 text-[11px] mr-1.5">{item.platform ?? item.kind}</span>
                    {item.title}
                  </button>
                  {canControl && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = queue.filter((q) => q.id !== item.id);
                        setQueue(next);
                        broadcast({ action: 'queue', queue: next });
                      }}
                      className="w-6 h-6 rounded flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
