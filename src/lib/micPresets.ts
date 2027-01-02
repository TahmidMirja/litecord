// Voice Warmth & Mic Preset WebAudio DSP Profiles + Auto Audio Ducking math.
// Lightweight native WebAudio nodes only (zero WASM / external software, 4 GB RAM safe).

export type MicPresetId = 'natural' | 'studio-warmth' | 'crisp-podcast' | 'low-mic-boost' | 'midnight-whisper';

export interface MicPresetMeta {
  id: MicPresetId;
  label: string;
  description: string;
  highpassHz: number;
  lowGainDb: number;
  midGainDb: number;
  highGainDb: number;
  gainBoost: number;
  compressorThresholdDb: number;
  compressorRatio: number;
}

export const MIC_PRESETS: Record<MicPresetId, MicPresetMeta> = {
  natural: {
    id: 'natural',
    label: 'Natural',
    description: 'Clean transparent voice with gentle rumble cut.',
    highpassHz: 70,
    lowGainDb: 0,
    midGainDb: 0,
    highGainDb: 0,
    gainBoost: 1.0,
    compressorThresholdDb: -18,
    compressorRatio: 1.8,
  },
  'studio-warmth': {
    id: 'studio-warmth',
    label: 'Studio Warmth',
    description: 'Full radio low-end body with smooth highs.',
    highpassHz: 65,
    lowGainDb: 4.5,
    midGainDb: -1.5,
    highGainDb: 2.0,
    gainBoost: 1.15,
    compressorThresholdDb: -24,
    compressorRatio: 3.5,
  },
  'crisp-podcast': {
    id: 'crisp-podcast',
    label: 'Crisp Podcast',
    description: 'Clear vocal presence that cuts through game audio.',
    highpassHz: 95,
    lowGainDb: 1.5,
    midGainDb: 3.5,
    highGainDb: 4.0,
    gainBoost: 1.2,
    compressorThresholdDb: -26,
    compressorRatio: 4.0,
  },
  'low-mic-boost': {
    id: 'low-mic-boost',
    label: 'Low-Mic Boost',
    description: 'Lifts quiet headset or laptop mics cleanly without clipping.',
    highpassHz: 110,
    lowGainDb: 2.0,
    midGainDb: 3.0,
    highGainDb: 2.5,
    gainBoost: 1.85,
    compressorThresholdDb: -30,
    compressorRatio: 5.0,
  },
  'midnight-whisper': {
    id: 'midnight-whisper',
    label: 'Midnight Whisper',
    description: 'Soft-talk clarity boost with aggressive limiting for late nights.',
    highpassHz: 120,
    lowGainDb: -1.0,
    midGainDb: 4.5,
    highGainDb: 3.5,
    gainBoost: 2.1,
    compressorThresholdDb: -34,
    compressorRatio: 6.0,
  },
};

const MIC_PRESET_KEY = 'lc.micPreset.v1';
const DUCKING_KEY = 'lc.audioDuckingPct.v1';

export function loadMicPreset(): MicPresetId {
  try {
    const raw = localStorage.getItem(MIC_PRESET_KEY) as MicPresetId | null;
    if (raw && raw in MIC_PRESETS) return raw;
  } catch {}
  return 'natural';
}

export function saveMicPreset(preset: MicPresetId): void {
  try { localStorage.setItem(MIC_PRESET_KEY, preset); } catch {}
}

/** 0% to 80% Auto Audio Ducking amount */
export function loadAudioDuckingPct(): number {
  try {
    const v = Number(localStorage.getItem(DUCKING_KEY));
    if (Number.isFinite(v)) return Math.max(0, Math.min(80, Math.round(v)));
  } catch {}
  return 0;
}

export function saveAudioDuckingPct(pct: number): void {
  const clamped = Math.max(0, Math.min(80, Math.round(pct)));
  try { localStorage.setItem(DUCKING_KEY, String(clamped)); } catch {}
}

/** Returns target volume multiplier (0.2–1.0) when ducking is active. */
export function computeDuckedVolume(baseVolume: number, duckingPct: number, someoneSpeaking: boolean): number {
  const safeBase = Math.max(0, Math.min(1, baseVolume));
  if (!someoneSpeaking || duckingPct <= 0) return safeBase;
  const clamped = Math.max(0, Math.min(80, duckingPct));
  return Number((safeBase * (1 - clamped / 100)).toFixed(4));
}

export function createMicPresetChain(
  ctx: AudioContext,
  sourceNode: AudioNode,
  presetId: MicPresetId,
): { output: AudioNode; updatePreset: (next: MicPresetId) => void; dispose: () => void } {
  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  const low = ctx.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = 180;
  const mid = ctx.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = 2400;
  mid.Q.value = 1.1;
  const high = ctx.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = 6500;
  const comp = ctx.createDynamicsCompressor();
  comp.knee.value = 18;
  comp.attack.value = 0.004;
  comp.release.value = 0.14;
  const gain = ctx.createGain();

  const apply = (id: MicPresetId) => {
    const p = MIC_PRESETS[id];
    hpf.frequency.value = p.highpassHz;
    low.gain.value = p.lowGainDb;
    mid.gain.value = p.midGainDb;
    high.gain.value = p.highGainDb;
    comp.threshold.value = p.compressorThresholdDb;
    comp.ratio.value = p.compressorRatio;
    gain.gain.value = p.gainBoost;
  };
  apply(presetId);

  sourceNode.connect(hpf);
  hpf.connect(low);
  low.connect(mid);
  mid.connect(high);
  high.connect(comp);
  comp.connect(gain);

  return {
    output: gain,
    updatePreset: apply,
    dispose: () => {
      try {
        hpf.disconnect();
        low.disconnect();
        mid.disconnect();
        high.disconnect();
        comp.disconnect();
        gain.disconnect();
      } catch {}
    },
  };
}
