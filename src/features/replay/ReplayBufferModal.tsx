// Feature 1: Instant Replay / Last-30s Highlight Clip (opt-in bounded rolling buffer, Potato-PC safe)
import { useEffect, useRef, useState } from 'react';
import { Download, Film, Loader2, Radio, Send, Square, X } from 'lucide-react';
import { uploadAttachment } from '../../lib/supabase';
import { insertRemoteMessage, isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

const MAX_CHUNKS = 30; // 30 x 1s chunks = bounded last 30 seconds
const MAX_BUFFER_BYTES = 18 * 1024 * 1024; // Hard 18 MB cap for 4 GB RAM safety

export default function ReplayBufferModal({
  channelId,
  onClose,
}: {
  channelId: string;
  onClose: () => void;
}) {
  const potatoMode = useAppStore((s) => s.potatoMode);
  const addToast = useAppStore((s) => s.addToast);
  const [buffering, setBuffering] = useState(false);
  const [bufferedSec, setBufferedSec] = useState(0);
  const [bufferBytes, setBufferBytes] = useState(0);
  const [clipBlob, setClipBlob] = useState<Blob | null>(null);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [clipTitle, setClipTitle] = useState('Highlight Clip');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const chunksRef = useRef<Blob[]>([]);
  const headerRef = useRef<Blob | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mimeRef = useRef<string>('video/webm');

  const stopBuffer = () => {
    try { recRef.current?.stop(); } catch {}
    recRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setBuffering(false);
  };

  useEffect(() => {
    return () => {
      stopBuffer();
      if (clipUrl) URL.revokeObjectURL(clipUrl);
    };
  }, [clipUrl]);

  const startBuffer = async () => {
    setErr(null);
    chunksRef.current = [];
    headerRef.current = null;
    setBufferedSec(0);
    setBufferBytes(0);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setErr('Screen capture is unavailable in this environment.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: potatoMode ? 854 : 1280 }, height: { ideal: potatoMode ? 480 : 720 }, frameRate: { ideal: potatoMode ? 15 : 30 } },
        audio: true,
      });
      streamRef.current = stream;
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
      mimeRef.current = mime || 'video/webm';
      const rec = new MediaRecorder(stream, {
        mimeType: mime || undefined,
        videoBitsPerSecond: potatoMode ? 650_000 : 1_400_000,
      });
      recRef.current = rec;

      stream.getVideoTracks()[0]?.addEventListener('ended', () => stopBuffer());

      rec.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0) return;
        if (!headerRef.current) {
          headerRef.current = ev.data;
        } else {
          chunksRef.current.push(ev.data);
        }
        // Enforce bounded 30s & hard 18 MB RAM cap
        while (chunksRef.current.length > MAX_CHUNKS) chunksRef.current.shift();
        let total = (headerRef.current?.size ?? 0) + chunksRef.current.reduce((s, b) => s + b.size, 0);
        while (total > MAX_BUFFER_BYTES && chunksRef.current.length > 2) {
          const dropped = chunksRef.current.shift();
          total -= dropped?.size ?? 0;
        }
        setBufferedSec(Math.min(MAX_CHUNKS, chunksRef.current.length + (headerRef.current ? 1 : 0)));
        setBufferBytes(total);
      };

      rec.start(1000);
      setBuffering(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not start replay buffer.');
    }
  };

  const handleSaveClip = () => {
    const parts: Blob[] = [];
    if (headerRef.current) parts.push(headerRef.current);
    parts.push(...chunksRef.current);
    if (parts.length === 0) {
      setErr('Buffer is still empty — wait a couple seconds first.');
      return;
    }
    const blob = new Blob(parts, { type: mimeRef.current });
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    setClipBlob(blob);
    setClipUrl(URL.createObjectURL(blob));
    addToast(`Captured last ${bufferedSec}s highlight!`);
  };

  const handleDownload = () => {
    if (!clipUrl) return;
    const a = document.createElement('a');
    a.href = clipUrl;
    a.download = `${(clipTitle.trim() || 'litecord-clip').replace(/[^a-zA-Z0-9_-]/g, '_')}.webm`;
    a.click();
  };

  const handleSendToChat = async () => {
    if (!clipBlob || !isUuid(channelId)) {
      addToast('Open a live channel to share clips.');
      return;
    }
    setBusy(true);
    try {
      const filename = `replay-${Date.now()}.webm`;
      const path = await uploadAttachment(channelId, clipBlob, filename, 'video/webm');
      const saved = await insertRemoteMessage(channelId, `🎬 **${clipTitle.trim() || 'Highlight Clip'}** (${bufferedSec}s replay)`, {
        attachments: [{ path, name: filename, mime: 'video/webm' }],
      });
      if (saved) useAppStore.getState().appendRemoteMessage(saved);
      addToast('Replay clip sent to chat!');
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[92] flex items-center justify-center p-4" style={{ backgroundColor: 'var(--backdrop-modal)' }} onClick={onClose}>
      <div
        className="w-full max-w-[460px] rounded-[14px] p-5 space-y-4 shadow-2xl"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[8px] flex items-center justify-center" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <Film size={16} />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Instant Replay (Last 30s)</h2>
              <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Opt-in rolling buffer · hard 18 MB RAM cap{potatoMode ? ' · Potato Mode: OFF by default' : ''}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close replay buffer" className="w-7 h-7 rounded-[6px] flex items-center justify-center cursor-pointer" style={{ color: 'var(--text-muted)' }}>
            <X size={15} />
          </button>
        </div>

        <div className="p-3.5 rounded-[10px] flex items-center justify-between gap-3" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center gap-2">
            <Radio size={15} style={{ color: buffering ? '#23A559' : 'var(--text-muted)' }} />
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                {buffering ? `Buffering · ${bufferedSec}s / 30s` : 'Replay Buffer Idle'}
              </div>
              <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {(bufferBytes / (1024 * 1024)).toFixed(2)} MB / 18 MB memory used
              </div>
            </div>
          </div>
          {buffering ? (
            <button type="button" onClick={handleSaveClip} className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
              Save Clip
            </button>
          ) : (
            <button type="button" onClick={() => void startBuffer()} className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer" style={{ backgroundColor: '#23A559', color: '#fff' }}>
              Start Buffer
            </button>
          )}
        </div>

        {clipUrl && (
          <div className="space-y-2.5">
            <video src={clipUrl} controls className="w-full max-h-[220px] rounded-[10px] bg-black" />
            <input
              type="text"
              value={clipTitle}
              onChange={(e) => setClipTitle(e.target.value)}
              maxLength={60}
              placeholder="Clip title…"
              className="w-full h-8 px-3 rounded-[7px] text-[12.5px]"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            />
          </div>
        )}

        {err && <div className="text-[12px] px-3 py-2 rounded-[8px]" style={{ backgroundColor: 'rgba(218,55,60,0.14)', color: '#F28B8B' }}>{err}</div>}

        <div className="flex items-center justify-between gap-2 pt-1">
          {/* LEFT: Stop / Close */}
          <div className="flex items-center gap-2">
            {buffering && (
              <button type="button" onClick={stopBuffer} className="lc-press inline-flex items-center gap-1 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer" style={{ backgroundColor: 'rgba(218,55,60,0.16)', color: '#F28B8B' }}>
                <Square size={11} fill="currentColor" /> Stop
              </button>
            )}
            <button type="button" onClick={onClose} className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}>
              Close
            </button>
          </div>
          {/* RIGHT: Download / Send */}
          <div className="flex items-center gap-2">
            {clipBlob && (
              <>
                <button type="button" onClick={handleDownload} className="lc-press inline-flex items-center gap-1 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)' }}>
                  <Download size={12} /> Save File
                </button>
                <button type="button" disabled={busy} onClick={() => void handleSendToChat()} className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[7px] text-[12px] font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
                  {busy ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Send to Chat
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
