// Features 3 & 4: Voice Warmth & Mic Preset Profiles + Live Mic Test + Auto Audio Ducking (0%-80%)
import { useEffect, useRef, useState } from 'react';
import { Headphones, Mic, Square, Volume2 } from 'lucide-react';
import {
  createMicPresetChain,
  loadAudioDuckingPct,
  loadMicPreset,
  MIC_PRESETS,
  saveAudioDuckingPct,
  saveMicPreset,
  type MicPresetId,
} from '../../lib/micPresets';
import { useAppStore } from '../../stores/useAppStore';

const PRESET_LIST: MicPresetId[] = ['natural', 'studio-warmth', 'crisp-podcast', 'low-mic-boost', 'midnight-whisper'];

export function MicPresetsAndDuckingCard() {
  const addToast = useAppStore((s) => s.addToast);
  const [preset, setPreset] = useState<MicPresetId>(() => loadMicPreset());
  const [ducking, setDucking] = useState<number>(() => loadAudioDuckingPct());
  const [testing, setTesting] = useState(false);

  const testCtxRef = useRef<AudioContext | null>(null);
  const testStreamRef = useRef<MediaStream | null>(null);
  const chainRef = useRef<{ updatePreset: (next: MicPresetId) => void; dispose: () => void } | null>(null);

  const stopTest = () => {
    chainRef.current?.dispose();
    chainRef.current = null;
    if (testStreamRef.current) {
      testStreamRef.current.getTracks().forEach((t) => t.stop());
      testStreamRef.current = null;
    }
    if (testCtxRef.current) {
      void testCtxRef.current.close().catch(() => {});
      testCtxRef.current = null;
    }
    setTesting(false);
  };

  useEffect(() => () => stopTest(), []);

  const selectPreset = (next: MicPresetId) => {
    setPreset(next);
    saveMicPreset(next);
    chainRef.current?.updatePreset(next);
    window.dispatchEvent(new CustomEvent('lc:mic-preset', { detail: next }));
  };

  const toggleLiveMicTest = async () => {
    if (testing) { stopTest(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const chain = createMicPresetChain(ctx, src, preset);
      chain.output.connect(ctx.destination);
      testStreamRef.current = stream;
      testCtxRef.current = ctx;
      chainRef.current = chain;
      setTesting(true);
    } catch {
      addToast('Could not start live mic test. Check mic permission.');
    }
  };

  const handleDucking = (val: number) => {
    setDucking(val);
    saveAudioDuckingPct(val);
    window.dispatchEvent(new CustomEvent('lc:audio-ducking', { detail: val }));
  };

  return (
    <div className="space-y-3 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
      {/* Voice Warmth & Mic Presets */}
      <div className="p-4 rounded-[10px] space-y-3" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Mic size={15} style={{ color: 'var(--accent)' }} />
            <div>
              <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>Voice Warmth & Mic Presets</div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>Lightweight native WebAudio EQ + compressor + high-pass filter.</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void toggleLiveMicTest()}
            className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer"
            style={{
              backgroundColor: testing ? 'rgba(218,55,60,0.18)' : 'var(--surface-3)',
              color: testing ? '#F28B8B' : 'var(--text-primary)',
            }}
          >
            {testing ? <><Square size={10} fill="currentColor" /> Stop Mic Test</> : <><Headphones size={12} /> Live Mic Test</>}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {PRESET_LIST.map((id) => {
            const meta = MIC_PRESETS[id];
            const active = preset === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => selectPreset(id)}
                className="lc-press p-2.5 rounded-[8px] text-left cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                  border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                }}
              >
                <div className="text-[12.5px] font-semibold" style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}>{meta.label}</div>
                <div className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--text-muted)' }}>{meta.description}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Auto Audio Ducking */}
      <div className="p-4 rounded-[10px] space-y-2" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Volume2 size={15} style={{ color: 'var(--accent)' }} />
            <div>
              <div className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>Auto Audio Ducking</div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>Lowers soundboard, Watch Together & streams while people talk.</div>
            </div>
          </div>
          <span className="mono-font text-[12px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{ducking}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={80}
          step={5}
          value={ducking}
          onChange={(e) => handleDucking(Number(e.target.value))}
          aria-label="Auto audio ducking percentage"
          className="w-full"
        />
        <div className="flex justify-between text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          <span>Off (0%)</span>
          <span>Balanced (40%)</span>
          <span>Max (80%)</span>
        </div>
      </div>
    </div>
  );
}
