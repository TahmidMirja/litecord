// Inline signed-URL voice message player with static waveform, seek bar & guaranteed teardown.
// Zero dangerouslySetInnerHTML, zero backdrop-filter blur.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Pause, Play, RotateCcw, Subtitles } from 'lucide-react';
import { sanitizeUrl } from '../../lib/markdown';
import { getSupabase } from '../../lib/supabase';
import { useOfflineStore } from '../../stores/useOfflineStore';

const SIGNED_URL_TTL_SEC = 300;
const SIGNED_URL_REFRESH_BUFFER_MS = 45_000;
const WAVEFORM_BARS = 28;

export interface VoiceMessagePlayerProps {
  storagePath?: string;
  bucket?: 'voice-messages' | 'attachments';
  directUrl?: string;
  filename?: string;
  durationSec?: number;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function buildStaticWaveform(seedText: string): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < WAVEFORM_BARS; i++) {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    const norm = ((hash >>> 0) % 1000) / 1000;
    const envelope = Math.sin((i / (WAVEFORM_BARS - 1)) * Math.PI) * 0.45 + 0.55;
    bars.push(Math.max(0.22, Math.min(1, (0.3 + norm * 0.7) * envelope)));
  }
  return bars;
}

function resolveSafeDirectUrl(raw?: string): string | null {
  if (!raw) return null;
  const safeHttp = sanitizeUrl(raw);
  if (safeHttp) return safeHttp;
  const trimmed = raw.trim();
  if (trimmed.startsWith('blob:')) return trimmed;
  return null;
}

export function VoiceMessagePlayer({
  storagePath,
  bucket = 'voice-messages',
  directUrl,
  filename = 'Voice message',
  durationSec,
}: VoiceMessagePlayerProps) {
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(durationSec && durationSec > 0 ? durationSec : 0);
  const isOffline = useOfflineStore((s) => s.isOffline);
  const transcriptCacheKey = `litecord.transcript.v1.${storagePath || filename}`;
  const [transcript, setTranscript] = useState<string | null>(() => {
    try { return localStorage.getItem(`litecord.transcript.v1.${storagePath || filename}`); } catch { return null; }
  });
  const [transcriptLang, setTranscriptLang] = useState<'bn-BD' | 'en-US'>('bn-BD');
  const [transcribing, setTranscribing] = useState(false);

  const handleTranscribe = async () => {
    if (transcribing || isOffline) return;
    setErrorMsg(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const RecCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!RecCtor) {
      setTranscript('Live transcription requires Web Speech API (available in Chromium/Edge WebView2). No audio was sent anywhere.');
      return;
    }
    setTranscribing(true);
    try {
      const rec = new RecCtor();
      rec.lang = transcriptLang;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      const chunks: string[] = [];
      rec.onresult = (ev) => {
        for (let i = 0; i < ev.results.length; i++) {
          const t = ev.results[i]?.[0]?.transcript;
          if (t) chunks.push(t);
        }
      };
      const done = new Promise<void>((res) => {
        rec.onerror = () => res();
        rec.onend = () => res();
      });
      // Play audio so user hears it while browser SpeechRecognition listens
      if (!playing) void handleTogglePlay();
      rec.start();
      window.setTimeout(() => {
        try { rec.stop(); } catch {}
      }, Math.min(20_000, Math.max(4_000, Math.ceil((duration || 5) * 1000) + 1500)));
      await done;
      const result = chunks.join(' ').trim();
      if (result) {
        setTranscript(result);
        try { localStorage.setItem(transcriptCacheKey, result); } catch {}
      } else {
        setTranscript('Could not detect clear speech — try switching language (BN / EN) and retry.');
      }
    } catch {
      setTranscript('Transcription unavailable on this device.');
    } finally {
      setTranscribing(false);
    }
  };

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cachedUrlRef = useRef<{ url: string; expiresAt: number } | null>(null);
  const mountedRef = useRef(true);

  const waveform = useMemo(
    () => buildStaticWaveform(`${bucket}:${storagePath ?? ''}:${directUrl ?? ''}:${filename}`),
    [bucket, storagePath, directUrl, filename],
  );

  // Sync optional external duration fallback when metadata hasn't loaded yet
  useEffect(() => {
    if (durationSec && durationSec > 0 && duration === 0) {
      setDuration(durationSec);
    }
  }, [durationSec, duration]);

  // Guaranteed teardown on unmount or audio source change
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const audio = audioRef.current;
      if (audio) {
        try {
          audio.pause();
          audio.removeAttribute('src');
          audio.src = '';
          audio.load();
        } catch {
          // Ignore media teardown errors in headless environments
        }
      }
      cachedUrlRef.current = null;
    };
  }, [storagePath, bucket, directUrl]);

  const ensureAudioSource = useCallback(async (): Promise<string | null> => {
    const safeDirect = resolveSafeDirectUrl(directUrl);
    if (safeDirect) return safeDirect;

    if (!storagePath) return null;

    const cached = cachedUrlRef.current;
    if (cached && cached.expiresAt > Date.now() + SIGNED_URL_REFRESH_BUFFER_MS) {
      return cached.url;
    }

    const sb = getSupabase();
    if (!sb) {
      throw new Error('Sign in to play voice messages.');
    }

    const { data, error } = await sb.storage
      .from(bucket)
      .createSignedUrl(storagePath, SIGNED_URL_TTL_SEC);

    if (error || !data?.signedUrl) {
      throw new Error(error?.message || 'Could not load voice message audio.');
    }

    const safeSigned = sanitizeUrl(data.signedUrl);
    if (!safeSigned) {
      throw new Error('Blocked unsafe audio URL.');
    }

    cachedUrlRef.current = {
      url: safeSigned,
      expiresAt: Date.now() + SIGNED_URL_TTL_SEC * 1000,
    };
    return safeSigned;
  }, [bucket, directUrl, storagePath]);

  const handleTogglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }

    setErrorMsg(null);
    setLoading(true);
    try {
      const src = await ensureAudioSource();
      if (!mountedRef.current) return;
      if (!src) {
        setErrorMsg('Audio source unavailable.');
        setLoading(false);
        return;
      }

      if (audio.src !== src) {
        audio.src = src;
        audio.load();
      }
      audio.muted = false;
      audio.volume = 1;
      if (currentTime > 0 && Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = Math.min(currentTime, audio.duration);
      }
      await audio.play();
      if (mountedRef.current) {
        setPlaying(true);
      }
    } catch (err) {
      if (mountedRef.current) {
        cachedUrlRef.current = null;
        setPlaying(false);
        setErrorMsg(err instanceof Error ? err.message : 'Playback failed.');
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };

  const handleSeek = (ratio: number) => {
    const audio = audioRef.current;
    const clamped = Math.max(0, Math.min(1, ratio));
    const effectiveDuration = (audio && Number.isFinite(audio.duration) && audio.duration > 0)
      ? audio.duration
      : duration;
    if (!effectiveDuration || effectiveDuration <= 0) return;
    const target = clamped * effectiveDuration;
    setCurrentTime(target);
    if (audio && audio.src) {
      try {
        audio.currentTime = target;
      } catch {
        // Ignore seek before metadata ready
      }
    }
  };

  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;

  return (
    <div
      className="mt-1.5 inline-flex flex-col gap-1 px-3 py-2 rounded-[10px] w-full max-w-[320px]"
      style={{
        backgroundColor: 'var(--surface-1)',
        border: '1px solid var(--border-default)',
      }}
    >
      <audio
        ref={audioRef}
        preload="none"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onPause={() => {
          setPlaying(false);
        }}
        onError={() => {
          if (!mountedRef.current) return;
          setPlaying(false);
          setLoading(false);
          if (audioRef.current?.src) {
            setErrorMsg('Audio could not be decoded or link expired.');
          }
        }}
      />

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => void handleTogglePlay()}
          aria-label={playing ? `Pause ${filename}` : `Play ${filename}`}
          className="lc-press flex items-center justify-center w-8 h-8 rounded-full shrink-0 cursor-pointer"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-ink)',
          }}
        >
          {loading ? (
            <Loader2 size={14} className="animate-spin" />
          ) : playing ? (
            <Pause size={14} fill="currentColor" strokeWidth={1.75} />
          ) : errorMsg ? (
            <RotateCcw size={13} strokeWidth={2} />
          ) : (
            <Play size={14} fill="currentColor" strokeWidth={1.75} className="ml-0.5" />
          )}
        </button>

        <div className="relative flex-1 min-w-0 h-7 flex items-center">
          <div className="flex items-center justify-between w-full h-full gap-[2px] pointer-events-none" aria-hidden="true">
            {waveform.map((amp, idx) => {
              const barRatio = (idx + 0.5) / waveform.length;
              const filled = barRatio <= progress;
              return (
                <span
                  key={idx}
                  className="flex-1 rounded-full"
                  style={{
                    height: `${Math.round(amp * 22)}px`,
                    backgroundColor: filled ? 'var(--accent)' : 'var(--border-strong)',
                    opacity: filled ? 1 : 0.72,
                  }}
                />
              );
            })}
          </div>
          <input
            type="range"
            min={0}
            max={1000}
            step={1}
            value={Math.round(progress * 1000)}
            onChange={(e) => handleSeek(Number(e.target.value) / 1000)}
            aria-label={`Seek ${filename}`}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </div>

        <span
          className="tabular-nums text-[11.5px] font-medium shrink-0 min-w-[36px] text-right"
          style={{ color: 'var(--text-secondary)' }}
        >
          {formatDuration(playing || currentTime > 0 ? currentTime : duration)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={transcribing || isOffline}
            title={isOffline ? 'Requires internet' : 'Transcribe voice message'}
            onClick={() => void handleTranscribe()}
            className="lc-press inline-flex items-center gap-1 h-5 px-1.5 rounded-[5px] text-[10.5px] font-medium hover:bg-[var(--surface-3)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ color: 'var(--text-muted)' }}
          >
            {transcribing ? <Loader2 size={10} className="animate-spin" /> : <Subtitles size={10} />}
            <span>{transcribing ? 'Transcribing…' : isOffline ? 'Requires internet' : transcript ? 'Re-transcribe' : 'Transcribe'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTranscriptLang((l) => (l === 'bn-BD' ? 'en-US' : 'bn-BD'))}
            title="Switch transcript language (Bangla / English)"
            className="h-5 px-1 rounded-[4px] text-[9.5px] font-semibold uppercase hover:bg-[var(--surface-3)] cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            {transcriptLang === 'bn-BD' ? 'BN' : 'EN'}
          </button>
        </div>
      </div>

      {transcript && (
        <div
          className="text-[11.5px] leading-snug px-2 py-1.5 rounded-[6px] break-words"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
        >
          {transcript}
        </div>
      )}

      {errorMsg && (
        <div className="text-[11px] leading-snug" style={{ color: 'var(--status-dnd)' }}>
          {errorMsg}
        </div>
      )}
    </div>
  );
}
