// Voice message recorder using MediaRecorder with guaranteed MediaStream/timer cleanup.
// Zero dangerouslySetInnerHTML, zero backdrop-filter blur.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Mic, Send, Square, Trash2 } from 'lucide-react';
import { formatBytes } from '../../lib/compressImage';
import { allowWebviewMediaPermissions, openWindowsMicSettings } from '../../lib/tauri';

export const VOICE_MESSAGE_MAX_SECONDS = 120;
export const VOICE_MESSAGE_MAX_BYTES = 10 * 1024 * 1024; // Matches voice-messages bucket limit (10 MB)

const ALLOWED_STORAGE_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
]);

const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
  'audio/mp4',
];

export interface RecordedVoiceMessage {
  blob: Blob;
  mimeType: string; // Normalized MIME matching storage allowed_mime_types (no ;codecs suffix)
  fileName: string;
  durationSec: number;
  sizeBytes: number;
}

export interface VoiceMessageRecorderProps {
  channelId: string;
  maxDurationSec?: number;
  disabled?: boolean;
  onSend: (recording: RecordedVoiceMessage) => Promise<boolean | void> | boolean | void;
  onCancel: () => void;
}

type RecorderPhase = 'initializing' | 'recording' | 'ready' | 'uploading' | 'error';

function formatElapsed(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(clamped / 60)).padStart(2, '0');
  const ss = String(clamped % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  for (const candidate of PREFERRED_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return '';
}

function normalizeStorageMime(rawMime: string): { mimeType: string; ext: string } {
  const base = (rawMime || '').split(';')[0].trim().toLowerCase();
  const safeMime = ALLOWED_STORAGE_MIMES.has(base) ? base : 'audio/webm';
  const ext =
    safeMime === 'audio/ogg'
      ? 'ogg'
      : safeMime === 'audio/wav' || safeMime === 'audio/x-wav'
        ? 'wav'
        : safeMime === 'audio/mpeg' || safeMime === 'audio/mp3'
          ? 'mp3'
          : safeMime === 'audio/mp4' || safeMime === 'audio/x-m4a'
            ? 'm4a'
            : safeMime === 'audio/aac'
              ? 'aac'
              : 'webm';
  return { mimeType: safeMime, ext };
}

function describeMicError(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name || '');
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      return 'Microphone permission denied. Allow microphone access in your browser or system settings to record a voice message.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'No microphone detected. Connect a microphone and try again.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Microphone is busy in another application. Close the other app or pick a different device.';
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Could not start microphone recording.';
}

const PULSE_BARS = [0.45, 0.72, 1.0, 0.62, 0.88, 0.54, 0.78, 0.4];

export function VoiceMessageRecorder({
  channelId,
  maxDurationSec = VOICE_MESSAGE_MAX_SECONDS,
  disabled = false,
  onSend,
  onCancel,
}: VoiceMessageRecorderProps) {
  const [phase, setPhase] = useState<RecorderPhase>('initializing');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedMime, setRecordedMime] = useState('audio/webm');
  const [recordedDuration, setRecordedDuration] = useState(0);

  const mountedRef = useRef(true);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startedAtRef = useRef<number>(0);
  const discardingRef = useRef(false);
  const sendOnStopRef = useRef(false);
  const inFlightSendRef = useRef(false);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopStreamTracks = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore already-stopped track errors
        }
      }
    }
  }, []);

  const cleanupHardware = useCallback(
    (discard: boolean) => {
      discardingRef.current = discard;
      stopTimer();
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder) {
        if (discard) {
          recorder.ondataavailable = null;
          recorder.onstop = null;
          recorder.onerror = null;
        }
        try {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        } catch {
          // Ignore recorder teardown race errors
        }
      }
      stopStreamTracks();
    },
    [stopStreamTracks, stopTimer],
  );

  const deliverRecording = useCallback(
    async (blob: Blob, rawMime: string, durationSec: number) => {
      if (inFlightSendRef.current) return;
      if (blob.size < 500) {
        if (mountedRef.current) {
          setErrorMsg('Microphone recorded empty/silent audio (<500 bytes). Check your mic input and try again.');
          setPhase('error');
        }
        return;
      }
      if (blob.size > VOICE_MESSAGE_MAX_BYTES) {
        if (mountedRef.current) {
          setErrorMsg(`Voice message exceeds the ${formatBytes(VOICE_MESSAGE_MAX_BYTES)} limit.`);
          setPhase('error');
        }
        return;
      }

      const { mimeType, ext } = normalizeStorageMime(rawMime || blob.type);
      const normalizedBlob = blob.type === mimeType ? blob : new Blob([blob], { type: mimeType });
      const fileName = `voice-${Date.now()}.${ext}`;

      inFlightSendRef.current = true;
      if (mountedRef.current) {
        setPhase('uploading');
        setErrorMsg(null);
      }

      try {
        const result = await onSend({
          blob: normalizedBlob,
          mimeType,
          fileName,
          durationSec: Math.max(1, Math.min(maxDurationSec, Math.round(durationSec))),
          sizeBytes: normalizedBlob.size,
        });
        if (result === false && mountedRef.current) {
          setRecordedBlob(normalizedBlob);
          setRecordedMime(mimeType);
          setRecordedDuration(durationSec);
          setErrorMsg('Could not upload voice message. Please try again.');
          setPhase('ready');
        }
      } catch (err) {
        if (mountedRef.current) {
          setRecordedBlob(normalizedBlob);
          setRecordedMime(mimeType);
          setRecordedDuration(durationSec);
          setErrorMsg(err instanceof Error ? err.message : 'Could not send voice message.');
          setPhase('ready');
        }
      } finally {
        inFlightSendRef.current = false;
      }
    },
    [maxDurationSec, onSend],
  );

  const startRecording = useCallback(async () => {
    cleanupHardware(true);
    chunksRef.current = [];
    sendOnStopRef.current = false;
    discardingRef.current = false;
    setRecordedBlob(null);
    setElapsedSec(0);
    setRecordedDuration(0);
    setErrorMsg(null);
    setPhase('initializing');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      if (mountedRef.current) {
        setErrorMsg('Voice recording is not supported in this browser or environment.');
        setPhase('error');
      }
      return;
    }

    let stream: MediaStream;
    try {
      const savedMicId = (await import('../../stores/useVoiceStore')).useVoiceStore.getState()
        .selectedAudioInputId;
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
        channelCount: 1,
        sampleRate: 48000,
        ...(savedMicId ? { deviceId: { ideal: savedMicId } } : {}),
      };
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      } catch {
        // Graceful fallback if specific mic/sampleRate constraint is unsupported
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
        });
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorMsg(describeMicError(err));
        setPhase('error');
      }
      return;
    }

    // StrictMode / fast-unmount protection: stop tracks immediately if unmounted while awaiting permission
    if (!mountedRef.current) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // noop
        }
      }
      return;
    }

    streamRef.current = stream;

    try {
      const preferredMime = pickSupportedMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 64_000 })
        : new MediaRecorder(stream, { audioBitsPerSecond: 64_000 });

      recorderRef.current = recorder;
      const effectiveMime = recorder.mimeType || preferredMime || 'audio/webm';
      setRecordedMime(effectiveMime);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        cleanupHardware(true);
        if (mountedRef.current) {
          setErrorMsg('Recording stopped unexpectedly. Please try again.');
          setPhase('error');
        }
      };

      recorder.onstop = () => {
        stopTimer();
        stopStreamTracks();
        recorderRef.current = null;
        if (discardingRef.current || !mountedRef.current) {
          chunksRef.current = [];
          return;
        }
        const finalDuration = Math.min(
          maxDurationSec,
          Math.max(1, (Date.now() - startedAtRef.current) / 1000),
        );
        const blob = new Blob(chunksRef.current, { type: effectiveMime });
        chunksRef.current = [];

        if (sendOnStopRef.current) {
          sendOnStopRef.current = false;
          void deliverRecording(blob, effectiveMime, finalDuration);
          return;
        }
        setRecordedBlob(blob);
        setRecordedDuration(finalDuration);
        setElapsedSec(Math.floor(finalDuration));
        setPhase('ready');
      };

      startedAtRef.current = Date.now();
      recorder.start(250);
      setPhase('recording');

      timerRef.current = window.setInterval(() => {
        if (!mountedRef.current) {
          cleanupHardware(true);
          return;
        }
        const nextElapsed = (Date.now() - startedAtRef.current) / 1000;
        if (nextElapsed >= maxDurationSec) {
          setElapsedSec(maxDurationSec);
          stopTimer();
          const active = recorderRef.current;
          if (active && active.state !== 'inactive') {
            try {
              active.stop();
            } catch {
              stopStreamTracks();
              recorderRef.current = null;
            }
          }
          return;
        }
        setElapsedSec(nextElapsed);
      }, 250);
    } catch (err) {
      cleanupHardware(true);
      if (mountedRef.current) {
        setErrorMsg(describeMicError(err));
        setPhase('error');
      }
    }
  }, [cleanupHardware, deliverRecording, maxDurationSec, stopStreamTracks, stopTimer]);

  useEffect(() => {
    mountedRef.current = true;
    void startRecording();
    return () => {
      mountedRef.current = false;
      cleanupHardware(true);
      chunksRef.current = [];
    };
  }, [channelId, cleanupHardware, startRecording]);

  const handleStopToPreview = () => {
    stopTimer();
    sendOnStopRef.current = false;
    discardingRef.current = false;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        stopStreamTracks();
        recorderRef.current = null;
      }
    } else {
      stopStreamTracks();
      recorderRef.current = null;
    }
  };

  const handleCancel = () => {
    cleanupHardware(true);
    chunksRef.current = [];
    setRecordedBlob(null);
    onCancel();
  };

  const handleSend = () => {
    if (disabled || inFlightSendRef.current || phase === 'uploading' || phase === 'initializing') return;
    if (phase === 'ready' && recordedBlob) {
      void deliverRecording(recordedBlob, recordedMime, recordedDuration || elapsedSec || 1);
      return;
    }
    if (phase === 'recording') {
      sendOnStopRef.current = true;
      discardingRef.current = false;
      stopTimer();
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          sendOnStopRef.current = false;
          cleanupHardware(true);
          setErrorMsg('Could not finalize audio recording.');
          setPhase('error');
        }
      }
    }
  };

  if (phase === 'error') {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 rounded-[12px]"
        style={{
          backgroundColor: 'var(--surface-3)',
          border: '1px solid rgba(218, 55, 60, 0.35)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1 text-[12.5px]" style={{ color: 'var(--text-primary)' }}>
          <AlertCircle size={15} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--status-dnd)' }} />
          <span className="leading-snug break-words">{errorMsg || 'Microphone unavailable.'}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={async () => {
              await allowWebviewMediaPermissions();
              void startRecording();
            }}
            className="lc-press h-8 px-2.5 rounded-[7px] text-[12px] font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-ink)',
            }}
          >
            Allow Mic &amp; Retry
          </button>
          <button
            type="button"
            onClick={() => void openWindowsMicSettings()}
            className="lc-press h-8 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-primary)',
            }}
          >
            Windows Mic
          </button>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Cancel voice message"
            className="lc-press h-8 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Voice message recorder"
      className="flex items-center gap-2.5 px-3 h-12 rounded-[12px]"
      style={{
        backgroundColor: 'var(--surface-3)',
        border: `1px solid ${phase === 'recording' ? 'var(--status-dnd)' : 'var(--accent)'}`,
      }}
    >
      <button
        type="button"
        onClick={handleCancel}
        disabled={phase === 'uploading'}
        aria-label="Cancel voice message"
        className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer shrink-0 disabled:opacity-45"
        style={{ color: 'var(--text-secondary)' }}
      >
        <Trash2 size={16} strokeWidth={1.75} />
      </button>

      <div className="flex items-center gap-2 min-w-0 flex-1">
        {phase === 'initializing' ? (
          <>
            <Loader2 size={15} className="animate-spin shrink-0" style={{ color: 'var(--text-muted)' }} />
            <span className="text-[12.5px] truncate" style={{ color: 'var(--text-secondary)' }}>
              Requesting microphone…
            </span>
          </>
        ) : phase === 'uploading' ? (
          <>
            <Loader2 size={15} className="animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
            <span className="text-[12.5px] truncate" style={{ color: 'var(--text-primary)' }}>
              Uploading voice message…
            </span>
          </>
        ) : (
          <>
            <span
              aria-hidden="true"
              className={phase === 'recording' ? 'w-2.5 h-2.5 rounded-full shrink-0 animate-pulse' : 'w-2.5 h-2.5 rounded-full shrink-0'}
              style={{ backgroundColor: phase === 'recording' ? 'var(--status-dnd)' : 'var(--accent)' }}
            />
            <span
              className="tabular-nums text-[12.5px] font-semibold shrink-0"
              style={{ color: 'var(--text-primary)' }}
            >
              {formatElapsed(phase === 'ready' ? recordedDuration : elapsedSec)}
            </span>
            <span className="tabular-nums text-[11.5px] shrink-0" style={{ color: 'var(--text-muted)' }}>
              / {formatElapsed(maxDurationSec)}
            </span>

            <div className="hidden sm:flex items-center gap-1 ml-1 min-w-0 flex-1" aria-hidden="true">
              {PULSE_BARS.map((ratio, idx) => (
                <span
                  key={idx}
                  className={phase === 'recording' ? 'w-1 rounded-full animate-pulse' : 'w-1 rounded-full'}
                  style={{
                    height: `${Math.round(ratio * 18)}px`,
                    backgroundColor: phase === 'recording' ? 'var(--status-dnd)' : 'var(--accent)',
                    opacity: phase === 'recording' ? 0.8 : 0.45,
                    animationDelay: `${idx * 90}ms`,
                  }}
                />
              ))}
              {phase === 'ready' && recordedBlob && (
                <span className="ml-2 text-[11.5px] truncate" style={{ color: 'var(--text-secondary)' }}>
                  Ready · {formatBytes(recordedBlob.size)}
                </span>
              )}
              {errorMsg && phase === 'ready' && (
                <span className="ml-2 text-[11.5px] truncate" style={{ color: 'var(--status-dnd)' }}>
                  {errorMsg}
                </span>
              )}
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {phase === 'recording' && (
          <button
            type="button"
            onClick={handleStopToPreview}
            aria-label="Stop recording"
            className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <Square size={14} fill="currentColor" strokeWidth={1.75} />
          </button>
        )}

        <button
          type="button"
          onClick={handleSend}
          disabled={disabled || phase === 'initializing' || phase === 'uploading'}
          aria-label="Send voice message"
          className="lc-press flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          {phase === 'uploading' ? (
            <Loader2 size={14} className="animate-spin" />
          ) : phase === 'initializing' ? (
            <Mic size={14} strokeWidth={1.75} />
          ) : (
            <Send size={14} strokeWidth={1.75} />
          )}
          <span className="hidden sm:inline">Send</span>
        </button>
      </div>
    </div>
  );
}
