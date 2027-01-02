// Feature 9: Live Voice Captions (CC) — accessible subtitles with font-size, opacity, BN/EN toggle & graceful fallback
import { useEffect, useRef, useState } from 'react';
import { Subtitles, X } from 'lucide-react';
import { useOfflineStore } from '../../stores/useOfflineStore';

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function LiveCaptionsOverlay({ onClose }: { onClose: () => void }) {
  const isOffline = useOfflineStore((s) => s.isOffline);
  const [lang, setLang] = useState<'en-US' | 'bn-BD'>('en-US');
  const [fontSize, setFontSize] = useState(14);
  const [opacity, setOpacity] = useState(0.88);
  const [line, setLine] = useState('Listening for speech…');
  const [unsupported, setUnsupported] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    if (isOffline) {
      setUnsupported(true);
      setLine('Live speech captions require an internet connection.');
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Ctor) {
      setUnsupported(true);
      setLine('Live speech captions are unavailable in this WebView runtime / offline mode.');
      return;
    }
    setUnsupported(false);
    let stopped = false;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = lang;
    rec.onresult = (ev) => {
      const idx = ev.results.length - 1;
      const text = idx >= 0 ? ev.results[idx]?.[0]?.transcript?.trim() : '';
      if (text) setLine(text);
    };
    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed') setLine('Microphone permission required for captions.');
      else if (ev.error === 'network') setLine('Offline — speech recognition service unreachable.');
    };
    rec.onend = () => {
      if (!stopped) {
        try { rec.start(); } catch {}
      }
    };
    recRef.current = rec;
    try { rec.start(); } catch { setUnsupported(true); }
    return () => {
      stopped = true;
      try { rec.stop(); } catch {}
      recRef.current = null;
    };
  }, [lang, isOffline]);

  return (
    <div
      title={isOffline ? 'Requires internet' : undefined}
      className="absolute bottom-20 left-1/2 -translate-x-1/2 z-[45] max-w-[720px] w-[92%] rounded-[12px] px-4 py-2.5 shadow-xl" style={{ backgroundColor: `rgba(11, 13, 18, ${opacity})`, border: '1px solid rgba(255,255,255,0.12)' }}>
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: isOffline ? '#FBBF24' : '#93C5FD' }}>
          <Subtitles size={13} /> CC Live Captions{isOffline ? ' · Requires internet' : ''}
        </div>
        <div className="flex items-center gap-2 text-[11px]" style={{ color: 'rgba(255,255,255,0.75)' }}>
          {!unsupported && (
            <>
              <button type="button" onClick={() => setLang((l) => (l === 'en-US' ? 'bn-BD' : 'en-US'))} className="px-1.5 py-0.5 rounded bg-white/10 cursor-pointer">
                {lang === 'en-US' ? 'EN' : 'বাংলা'}
              </button>
              <button type="button" onClick={() => setFontSize((s) => Math.max(12, s - 2))} className="px-1.5 rounded bg-white/10 cursor-pointer">A-</button>
              <button type="button" onClick={() => setFontSize((s) => Math.min(24, s + 2))} className="px-1.5 rounded bg-white/10 cursor-pointer">A+</button>
              <input type="range" min={0.4} max={0.98} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} aria-label="Caption opacity" className="w-16" />
            </>
          )}
          <button type="button" onClick={onClose} aria-label="Close live captions" className="p-0.5 rounded hover:bg-white/10 cursor-pointer"><X size={13} /></button>
        </div>
      </div>
      <div style={{ fontSize, color: '#F8FAFC', fontFamily: "'Inter', 'Noto Sans Bengali', sans-serif" }} className="leading-snug text-center min-h-[1.4em]">
        {line}
      </div>
    </div>
  );
}
