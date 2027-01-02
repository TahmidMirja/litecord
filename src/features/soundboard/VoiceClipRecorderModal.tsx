// Instant Voice Clip / Sound Bite Recorder (<= 15s, trim start/end, Send to Chat or Save to Soundboard)
import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Send, Square, Volume2, X } from 'lucide-react';
import { getSupabase, uploadAttachment } from '../../lib/supabase';
import { getActiveAuthUserId, insertRemoteMessage, isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

export default function VoiceClipRecorderModal({
  channelId,
  serverId,
  onClose,
}: {
  channelId: string;
  serverId?: string | null;
  onClose: () => void;
}) {
  const addToast = useAppStore((s) => s.addToast);
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [rawBlob, setRawBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(15);
  const [clipName, setClipName] = useState('Sound Bite');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const stopRec = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recRef.current && recRef.current.state !== 'inactive') {
      recRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setRecording(false);
  };

  const startRec = async () => {
    setErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mr = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : undefined });
      mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        const url = URL.createObjectURL(blob);
        setRawBlob(blob);
        setPreviewUrl(url);
        const probe = new Audio(url);
        probe.onloadedmetadata = () => {
          const d = Number.isFinite(probe.duration) ? Math.min(15, probe.duration) : Math.max(1, elapsedSec);
          setDurationSec(d);
          setTrimStart(0);
          setTrimEnd(Number(d.toFixed(1)));
        };
      };
      recRef.current = mr;
      mr.start(100);
      setElapsedSec(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => {
          if (prev + 0.1 >= 15) {
            stopRec();
            return 15;
          }
          return Number((prev + 0.1).toFixed(1));
        });
      }, 100);
    } catch {
      setErr('Microphone access denied or unavailable.');
    }
  };

  const handleSaveToSoundboard = async () => {
    if (!rawBlob || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const sb = getSupabase();
      const uid = await getActiveAuthUserId();
      if (!sb || !uid) throw new Error('Sign in to save to Soundboard.');
      const safeName = clipName.trim().slice(0, 32) || 'Sound Bite';
      const path = serverId && isUuid(serverId)
        ? `${serverId}/bite_${Date.now()}.webm`
        : `${uid}/bite_${Date.now()}.webm`;
      const bucket = serverId && isUuid(serverId) ? 'custom-assets' : 'soundboard';
      const { error: upErr } = await sb.storage.from(bucket).upload(path, rawBlob, { contentType: 'audio/webm' });
      if (upErr) throw upErr;
      const storedPath = bucket === 'custom-assets' ? `custom-assets/${path}` : path;
      const durMs = Math.max(100, Math.min(60000, Math.round((trimEnd - trimStart || durationSec || 2) * 1000)));
      const { error: dbErr } = await sb.from('soundboard_clips').insert({
        server_id: serverId && isUuid(serverId) ? serverId : null,
        owner_id: uid,
        name: safeName,
        storage_path: storedPath,
        duration_ms: durMs,
      });
      if (dbErr) throw dbErr;
      addToast(`Saved "${safeName}" to Soundboard!`);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save sound bite.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendToChat = async () => {
    if (!rawBlob || busy || !isUuid(channelId)) return;
    setBusy(true);
    setErr(null);
    try {
      const filename = `${clipName.trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'sound_bite'}.webm`;
      const path = await uploadAttachment(channelId, rawBlob, filename, 'audio/webm');
      const saved = await insertRemoteMessage(channelId, `🎙️ ${clipName.trim() || 'Voice Clip'}`, {
        attachments: [{ path, name: filename, mime: 'audio/webm' }],
      });
      if (saved) useAppStore.getState().appendRemoteMessage(saved);
      addToast('Voice clip sent to chat!');
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to send clip.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[94] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(10,12,16,0.72)' }}>
      <div
        role="dialog"
        aria-label="Voice Clip Recorder"
        className="lc-pop-in w-full max-w-[420px] rounded-[14px] p-5 space-y-4"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Mic size={16} style={{ color: 'var(--accent)' }} />
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Instant Sound Bite (≤15s)</h2>
          </div>
          <button type="button" onClick={onClose} className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"><X size={15} /></button>
        </div>

        <input
          type="text"
          maxLength={32}
          value={clipName}
          onChange={(e) => setClipName(e.target.value)}
          placeholder="Clip name"
          className="w-full h-9 px-3 rounded-[8px] text-[13px]"
          style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
        />

        <div className="flex flex-col items-center gap-3 p-4 rounded-[10px]" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
          <div className="mono-font text-[22px] font-bold tabular-nums" style={{ color: recording ? 'var(--status-dnd)' : 'var(--text-primary)' }}>
            {elapsedSec.toFixed(1)}s / 15.0s
          </div>
          {recording ? (
            <button type="button" onClick={stopRec} className="lc-press inline-flex items-center gap-2 h-9 px-4 rounded-full text-[13px] font-semibold text-white cursor-pointer" style={{ backgroundColor: 'var(--status-dnd)' }}>
              <Square size={13} fill="currentColor" /> Stop
            </button>
          ) : (
            <button type="button" onClick={() => void startRec()} className="lc-press inline-flex items-center gap-2 h-9 px-4 rounded-full text-[13px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
              <Mic size={14} /> {rawBlob ? 'Re-record' : 'Start Recording'}
            </button>
          )}
        </div>

        {previewUrl && (
          <div className="space-y-2.5">
            <audio src={previewUrl} controls className="w-full h-9" />
            {durationSec > 0 && (
              <div className="grid grid-cols-2 gap-2 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                <label className="space-y-1">
                  <span>Trim Start: {trimStart.toFixed(1)}s</span>
                  <input type="range" min={0} max={Math.max(0, trimEnd - 0.5)} step={0.1} value={trimStart} onChange={(e) => setTrimStart(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
                </label>
                <label className="space-y-1">
                  <span>Trim End: {trimEnd.toFixed(1)}s</span>
                  <input type="range" min={Math.min(durationSec, trimStart + 0.5)} max={durationSec} step={0.1} value={trimEnd} onChange={(e) => setTrimEnd(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
                </label>
              </div>
            )}
          </div>
        )}

        {err && <div className="text-[12px] px-3 py-1.5 rounded-[7px]" style={{ backgroundColor: 'rgba(218,55,60,0.12)', color: '#F59B9B' }}>{err}</div>}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button type="button" onClick={onClose} className="h-9 px-3.5 rounded-[8px] text-[12.5px] font-medium cursor-pointer" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}>Cancel</button>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!rawBlob || busy}
              onClick={() => void handleSaveToSoundboard()}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--border-default)' }}
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Volume2 size={13} />} Soundboard
            </button>
            <button
              type="button"
              disabled={!rawBlob || busy || !isUuid(channelId)}
              onClick={() => void handleSendToChat()}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Send size={13} /> Send
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
