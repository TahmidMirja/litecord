// Studio-Grade Clean-Room Web Audio SFX Engine (0 KB bundled audio bloat).
// Single lazy AudioContext designed to work seamlessly under WebView2's
// --autoplay-policy=no-user-gesture-required (incoming calls & mentions ring
// even before a click or while minimized to tray), auto-suspended after an idle
// window (zero idle RAM/CPU, zero leaked contexts), with Tauri native beep
// fallback if AudioContext fails to reach 'running'.
// All cues use warm low-pass filtered sine/soft-triangle harmonics with smooth
// exponential attack/release envelopes — zero harsh clicks or clipping.

import { invoke } from '@tauri-apps/api/core';

export type SfxEvent =
  | 'vc_join'
  | 'vc_leave'
  | 'user_joined_vc'
  | 'user_left_vc'
  | 'mic_mute'
  | 'mic_unmute'
  | 'deafen'
  | 'undeafen'
  | 'message_ping'
  | 'message_sent'
  | 'mention_ping'
  | 'stream_start'
  | 'stream_stop'
  | 'stream_viewer_joined'
  | 'idle_chime'
  | 'incoming_call_ring'
  | 'outgoing_call_ring';

export const SFX_EVENTS: readonly SfxEvent[] = [
  'vc_join',
  'vc_leave',
  'user_joined_vc',
  'user_left_vc',
  'mic_mute',
  'mic_unmute',
  'deafen',
  'undeafen',
  'message_ping',
  'message_sent',
  'mention_ping',
  'stream_start',
  'stream_stop',
  'stream_viewer_joined',
  'idle_chime',
  'incoming_call_ring',
  'outgoing_call_ring',
] as const;

export const SFX_LABELS: Record<SfxEvent, string> = {
  vc_join: 'Join voice channel',
  vc_leave: 'Leave voice channel',
  user_joined_vc: 'User joined voice',
  user_left_vc: 'User left voice',
  mic_mute: 'Mute microphone',
  mic_unmute: 'Unmute microphone',
  deafen: 'Deafen audio',
  undeafen: 'Undeafen audio',
  message_ping: 'Incoming message',
  message_sent: 'Message sent tick',
  mention_ping: 'Mention ping',
  stream_start: 'Stream started',
  stream_stop: 'Stream ended',
  stream_viewer_joined: 'Viewer joined stream',
  idle_chime: 'Idle status chime',
  incoming_call_ring: 'Incoming call ringtone',
  outgoing_call_ring: 'Outgoing call ring',
};

export const SFX_STORAGE_KEY = 'litecord.sfx.v1';
export const SFX_EVENTS_STORAGE_KEY = 'litecord.sfxEvents.v1';

export type SfxCategory = 'calls' | 'messages' | 'voice' | 'streams';

export interface SfxEventMeta {
  id: SfxEvent;
  label: string;
  description: string;
  category: SfxCategory;
  ringtone?: boolean;
}

export const SFX_EVENT_META: Record<SfxEvent, SfxEventMeta> = {
  incoming_call_ring: {
    id: 'incoming_call_ring',
    label: 'Incoming call ringtone',
    description: 'Warm marimba arpeggio played for incoming DM and group calls',
    category: 'calls',
    ringtone: true,
  },
  outgoing_call_ring: {
    id: 'outgoing_call_ring',
    label: 'Outgoing call ringtone',
    description: 'Gentle chime ringback while waiting for a friend to answer',
    category: 'calls',
    ringtone: true,
  },
  vc_join: {
    id: 'vc_join',
    label: 'Join voice channel',
    description: 'Rising two-note chime when you enter voice',
    category: 'voice',
  },
  vc_leave: {
    id: 'vc_leave',
    label: 'Leave voice channel',
    description: 'Soft descending tone when you disconnect from voice',
    category: 'voice',
  },
  user_joined_vc: {
    id: 'user_joined_vc',
    label: 'User joined voice',
    description: 'Gentle wood-tap cue when someone joins your room',
    category: 'voice',
  },
  user_left_vc: {
    id: 'user_left_vc',
    label: 'User left voice',
    description: 'Airy muted cue when someone leaves your room',
    category: 'voice',
  },
  mic_mute: {
    id: 'mic_mute',
    label: 'Mute microphone',
    description: 'Subtle downward thump when muting',
    category: 'voice',
  },
  mic_unmute: {
    id: 'mic_unmute',
    label: 'Unmute microphone',
    description: 'Light upward pop when unmuting',
    category: 'voice',
  },
  deafen: {
    id: 'deafen',
    label: 'Deafen audio',
    description: 'Deep dual-pulse when deafening',
    category: 'voice',
  },
  undeafen: {
    id: 'undeafen',
    label: 'Undeafen audio',
    description: 'Bright dual-pulse when undeafening',
    category: 'voice',
  },
  message_ping: {
    id: 'message_ping',
    label: 'Incoming message',
    description: 'Warm drop cue for new direct or unmuted messages',
    category: 'messages',
  },
  message_sent: {
    id: 'message_sent',
    label: 'Message sent tick',
    description: 'Soft tactile tick when sending a message',
    category: 'messages',
  },
  mention_ping: {
    id: 'mention_ping',
    label: 'Mention ping',
    description: 'Richer dual chime when someone @mentions you',
    category: 'messages',
  },
  stream_start: {
    id: 'stream_start',
    label: 'Stream started',
    description: 'Airy shimmer chord when a screen share starts',
    category: 'streams',
  },
  stream_stop: {
    id: 'stream_stop',
    label: 'Stream ended',
    description: 'Soft descending cue when a screen share ends',
    category: 'streams',
  },
  stream_viewer_joined: {
    id: 'stream_viewer_joined',
    label: 'Viewer joined stream',
    description: 'Subtle dual-pop chime when someone starts watching your screen',
    category: 'streams',
  },
  idle_chime: {
    id: 'idle_chime',
    label: 'Idle status chime',
    description: 'Calm subtle reminder chime',
    category: 'streams',
  },
};

export interface SfxSettings {
  masterVolume: number;
  globalMuted: boolean;
  enabledEvents: Record<SfxEvent, boolean>;
}

export interface PlaySfxOptions {
  /** Optional volume override in [0, 1] instead of persisted masterVolume. */
  volume?: number;
  /** Play even when globalMuted is true (used for interactive previews). */
  ignoreMuted?: boolean;
  /** Play even when the event is toggled off (used for interactive previews). */
  ignoreEventToggle?: boolean;
  /** Play even when Do Not Disturb or Streamer Mode silences popups/rings. */
  ignoreDnd?: boolean;
}

export interface RingOptions {
  /** Optional volume override in [0, 1] instead of persisted masterVolume. */
  volume?: number;
  /** Repeat interval in milliseconds (defaults to 2400 ms incoming / 3000 ms outgoing). */
  intervalMs?: number;
}

type SettingsListener = (settings: SfxSettings) => void;
type RingtoneMode = 'incoming' | 'outgoing' | null;

interface VoiceSpec {
  freq: number;
  endFreq?: number;
  type?: OscillatorType;
  gain: number;
  offsetSec?: number;
  attackSec?: number;
  durationSec: number;
  filterHz: number;
  filterEndHz?: number;
  q?: number;
}

interface ActiveVoice {
  osc: OscillatorNode;
  gain: GainNode;
  filter: BiquadFilterNode;
}

const IDLE_SUSPEND_MS = 12_000;
const DEFAULT_INCOMING_RING_INTERVAL_MS = 2_200;
const DEFAULT_OUTGOING_RING_INTERVAL_MS = 3_000;
const DEFAULT_MASTER_VOLUME = 0.78;
const MIN_GAIN = 0.0001;
const NATIVE_BEEP_COOLDOWN_MS = 1_200;
const RESUME_VERIFY_TIMEOUT_MS = 220;

const NATIVE_BEEP_EVENTS: ReadonlySet<SfxEvent> = new Set<SfxEvent>([
  'mention_ping',
  'message_ping',
  'incoming_call_ring',
]);

let lastNativeBeepAt = 0;

function triggerNativeAttentionBeep(): void {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;
  const now = Date.now();
  if (now - lastNativeBeepAt < NATIVE_BEEP_COOLDOWN_MS) return;
  lastNativeBeepAt = now;
  void invoke('native_attention_beep').catch(() => {});
}

// Events silenced when userStatus === 'dnd' (direct self-feedback like mute/unmute stays responsive).
const DND_SILENCED_EVENTS: ReadonlySet<SfxEvent> = new Set<SfxEvent>([
  'incoming_call_ring',
  'outgoing_call_ring',
  'message_ping',
  'mention_ping',
  'user_joined_vc',
  'user_left_vc',
  'stream_start',
  'stream_stop',
  'stream_viewer_joined',
  'idle_chime',
]);

let dndActive = false;
let streamerModeActive = false;

export function setSfxDndActive(active: boolean): void {
  dndActive = Boolean(active);
  if (dndActive && ringMode === 'incoming') {
    stopRingtone();
  }
}

export function isSfxDndActive(): boolean {
  return dndActive;
}

export function setSfxStreamerMode(active: boolean): void {
  streamerModeActive = Boolean(active);
  if (streamerModeActive && ringMode !== null) {
    stopRingtone();
  }
}

export function isSfxStreamerModeActive(): boolean {
  return streamerModeActive;
}

// ---------- Settings state & persistence ----------

function clamp01(value: unknown, fallback = DEFAULT_MASTER_VOLUME): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function createDefaultEnabledEvents(): Record<SfxEvent, boolean> {
  return {
    vc_join: true,
    vc_leave: true,
    user_joined_vc: true,
    user_left_vc: true,
    mic_mute: true,
    mic_unmute: true,
    deafen: true,
    undeafen: true,
    message_ping: true,
    message_sent: true,
    mention_ping: true,
    stream_start: true,
    stream_stop: true,
    stream_viewer_joined: true,
    idle_chime: true,
    incoming_call_ring: true,
    outgoing_call_ring: true,
  };
}

function createDefaultSettings(): SfxSettings {
  return {
    masterVolume: DEFAULT_MASTER_VOLUME,
    globalMuted: false,
    enabledEvents: createDefaultEnabledEvents(),
  };
}

function normalizeSettings(raw: unknown): SfxSettings {
  const defaults = createDefaultSettings();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const enabledEvents = createDefaultEnabledEvents();
  if (obj.enabledEvents && typeof obj.enabledEvents === 'object') {
    const incoming = obj.enabledEvents as Record<string, unknown>;
    for (const evt of SFX_EVENTS) {
      if (typeof incoming[evt] === 'boolean') {
        enabledEvents[evt] = incoming[evt];
      }
    }
  }
  return {
    masterVolume: clamp01(obj.masterVolume, defaults.masterVolume),
    globalMuted: typeof obj.globalMuted === 'boolean' ? obj.globalMuted : defaults.globalMuted,
    enabledEvents,
  };
}

function loadEventFlagsOverlay(base: Record<SfxEvent, boolean>): Record<SfxEvent, boolean> {
  if (typeof window === 'undefined') return base;
  try {
    const raw = window.localStorage.getItem(SFX_EVENTS_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return base;
    const obj = parsed as Record<string, unknown>;
    const merged = { ...base };
    for (const evt of SFX_EVENTS) {
      if (typeof obj[evt] === 'boolean') {
        merged[evt] = obj[evt];
      }
    }
    return merged;
  } catch {
    return base;
  }
}

function loadSettings(): SfxSettings {
  if (typeof window === 'undefined') return createDefaultSettings();
  let base = createDefaultSettings();
  try {
    const raw = window.localStorage.getItem(SFX_STORAGE_KEY);
    if (raw) {
      base = normalizeSettings(JSON.parse(raw));
    }
  } catch {
    base = createDefaultSettings();
  }
  return {
    ...base,
    enabledEvents: loadEventFlagsOverlay(base.enabledEvents),
  };
}

function persistSettings(next: SfxSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SFX_STORAGE_KEY, JSON.stringify(next));
    window.localStorage.setItem(SFX_EVENTS_STORAGE_KEY, JSON.stringify(next.enabledEvents));
  } catch {
    // Ignore quota / privacy mode storage failures.
  }
}

let currentSettings: SfxSettings = loadSettings();
const settingsListeners = new Set<SettingsListener>();

function cloneSettings(s: SfxSettings): SfxSettings {
  return {
    masterVolume: s.masterVolume,
    globalMuted: s.globalMuted,
    enabledEvents: { ...s.enabledEvents },
  };
}

function emitSettings(): void {
  const snapshot = cloneSettings(currentSettings);
  for (const listener of settingsListeners) {
    try {
      listener(snapshot);
    } catch {
      // Isolate broken listeners.
    }
  }
}

export function getSfxSettings(): SfxSettings {
  return cloneSettings(currentSettings);
}

export function updateSfxSettings(
  patch: Partial<Omit<SfxSettings, 'enabledEvents'>> & {
    enabledEvents?: Partial<Record<SfxEvent, boolean>>;
  },
): SfxSettings {
  const nextEvents = { ...currentSettings.enabledEvents };
  if (patch.enabledEvents) {
    for (const evt of SFX_EVENTS) {
      if (typeof patch.enabledEvents[evt] === 'boolean') {
        nextEvents[evt] = patch.enabledEvents[evt];
      }
    }
  }
  currentSettings = {
    masterVolume:
      patch.masterVolume !== undefined
        ? clamp01(patch.masterVolume, currentSettings.masterVolume)
        : currentSettings.masterVolume,
    globalMuted:
      typeof patch.globalMuted === 'boolean' ? patch.globalMuted : currentSettings.globalMuted,
    enabledEvents: nextEvents,
  };
  persistSettings(currentSettings);
  emitSettings();

  if (currentSettings.globalMuted) {
    silenceActiveRingVoices();
  } else if (ringMode === 'incoming' && !currentSettings.enabledEvents.incoming_call_ring) {
    silenceActiveRingVoices();
  } else if (ringMode === 'outgoing' && !currentSettings.enabledEvents.outgoing_call_ring) {
    silenceActiveRingVoices();
  }
  return cloneSettings(currentSettings);
}

export function setSfxEventEnabled(event: SfxEvent, enabled: boolean): SfxSettings {
  return updateSfxSettings({ enabledEvents: { [event]: enabled } });
}

export function resetSfxSettings(): SfxSettings {
  const defaults = createDefaultSettings();
  return updateSfxSettings({
    masterVolume: defaults.masterVolume,
    globalMuted: defaults.globalMuted,
    enabledEvents: defaults.enabledEvents,
  });
}

export function subscribeSfxSettings(listener: SettingsListener): () => void {
  settingsListeners.add(listener);
  return () => {
    settingsListeners.delete(listener);
  };
}

// ---------- Single lazy AudioContext & lifecycle ----------

let audioCtx: AudioContext | null = null;
let masterBus: GainNode | null = null;
let compressor: DynamicsCompressorNode | null = null;
let gestureListenersInstalled = false;
let idleSuspendTimer: number | null = null;
let lastScheduledEndTime = 0;

let ringMode: RingtoneMode = null;
let ringTimer: number | null = null;
let ringVolumeOverride: number | undefined;
let ringIntervalMs = DEFAULT_INCOMING_RING_INTERVAL_MS;
const activeRingVoices = new Set<ActiveVoice>();

function clearIdleSuspendTimer(): void {
  if (idleSuspendTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(idleSuspendTimer);
    idleSuspendTimer = null;
  }
}

function scheduleIdleSuspend(extraWaitMs = 0): void {
  if (typeof window === 'undefined' || !audioCtx || ringMode !== null) return;
  clearIdleSuspendTimer();
  const waitMs = Math.max(IDLE_SUSPEND_MS, extraWaitMs + 1500);
  idleSuspendTimer = window.setTimeout(() => {
    idleSuspendTimer = null;
    if (ringMode !== null || !audioCtx) return;
    if (audioCtx.state === 'running' && audioCtx.currentTime >= lastScheduledEndTime) {
      void audioCtx.suspend().catch(() => {});
    } else if (audioCtx.state === 'running') {
      scheduleIdleSuspend(Math.max(0, (lastScheduledEndTime - audioCtx.currentTime) * 1000));
    }
  }, waitMs);
}

function installGlobalListeners(): void {
  if (gestureListenersInstalled || typeof window === 'undefined') return;
  gestureListenersInstalled = true;

  const onGesture = () => {
    if (audioCtx && audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
  };
  const opts: AddEventListenerOptions = { once: true, capture: true, passive: true };
  window.addEventListener('pointerdown', onGesture, opts);
  window.addEventListener('keydown', onGesture, opts);
  window.addEventListener('touchstart', onGesture, opts);
  window.addEventListener('click', onGesture, opts);

  window.addEventListener('storage', (event) => {
    if (event.key !== SFX_STORAGE_KEY && event.key !== SFX_EVENTS_STORAGE_KEY) return;
    currentSettings = loadSettings();
    emitSettings();
    if (currentSettings.globalMuted) {
      silenceActiveRingVoices();
    } else if (ringMode === 'incoming' && !currentSettings.enabledEvents.incoming_call_ring) {
      silenceActiveRingVoices();
    } else if (ringMode === 'outgoing' && !currentSettings.enabledEvents.outgoing_call_ring) {
      silenceActiveRingVoices();
    }
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && ringMode === null && audioCtx && audioCtx.state === 'running') {
        const remainingMs = Math.max(0, (lastScheduledEndTime - audioCtx.currentTime) * 1000);
        if (remainingMs <= 10) {
          clearIdleSuspendTimer();
          void audioCtx.suspend().catch(() => {});
        } else {
          scheduleIdleSuspend(remainingMs);
        }
      }
    });
  }

  window.addEventListener('pagehide', () => {
    stopRingtone();
    clearIdleSuspendTimer();
    if (audioCtx) {
      const ctx = audioCtx;
      audioCtx = null;
      masterBus = null;
      compressor = null;
      void ctx.close().catch(() => {});
    }
  });
}

installGlobalListeners();

function getAudioGraph(): { ctx: AudioContext; destination: AudioNode; resumePromise: Promise<void> | null } | null {
  if (typeof window === 'undefined') return null;

  try {
    if (!audioCtx || audioCtx.state === 'closed') {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;

      audioCtx = new Ctor();
      masterBus = audioCtx.createGain();
      masterBus.gain.setValueAtTime(1.0, audioCtx.currentTime);

      // Studio soft-knee limiter gives unmistakable loudness while preventing clipping.
      compressor = audioCtx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-6, audioCtx.currentTime);
      compressor.knee.setValueAtTime(12, audioCtx.currentTime);
      compressor.ratio.setValueAtTime(6, audioCtx.currentTime);
      compressor.attack.setValueAtTime(0.003, audioCtx.currentTime);
      compressor.release.setValueAtTime(0.12, audioCtx.currentTime);

      masterBus.connect(compressor);
      compressor.connect(audioCtx.destination);
      lastScheduledEndTime = 0;
    }

    let resumePromise: Promise<void> | null = null;
    if (audioCtx.state === 'suspended') {
      resumePromise = audioCtx.resume().catch(() => {});
    }

    if (!masterBus) return null;
    return { ctx: audioCtx, destination: masterBus, resumePromise };
  } catch {
    return null;
  }
}

function scheduleNativeBeepIfSuspended(
  ctx: AudioContext,
  resumePromise: Promise<void> | null,
): void {
  if (ctx.state === 'running') return;
  let settled = false;
  const checkState = () => {
    if (settled) return;
    settled = true;
    if (ctx.state !== 'running') {
      triggerNativeAttentionBeep();
    }
  };
  if (resumePromise) {
    void resumePromise.then(checkState, checkState);
  }
  window.setTimeout(checkState, RESUME_VERIFY_TIMEOUT_MS);
}

function scheduleVoices(
  voices: readonly VoiceSpec[],
  volume: number,
  trackAsRing = false,
  allowNativeBeepFallback = false,
): boolean {
  const safeVolume = clamp01(volume, 0);
  if (safeVolume <= 0.001) return false;

  const graph = getAudioGraph();
  if (!graph) {
    if (allowNativeBeepFallback) triggerNativeAttentionBeep();
    return false;
  }

  const { ctx, destination, resumePromise } = graph;
  if (allowNativeBeepFallback && ctx.state !== 'running') {
    scheduleNativeBeepIfSuspended(ctx, resumePromise);
  }

  const now = ctx.currentTime;
  let maxEnd = lastScheduledEndTime;

  clearIdleSuspendTimer();

  for (const spec of voices) {
    try {
      const start = now + Math.max(0, spec.offsetSec ?? 0);
      const attack = Math.max(0.004, spec.attackSec ?? 0.01);
      const dur = Math.max(attack + 0.015, spec.durationSec);
      const end = start + dur;
      const peak = Math.max(MIN_GAIN, Math.min(spec.gain * safeVolume, 0.55));

      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = spec.type ?? 'sine';
      osc.frequency.setValueAtTime(Math.max(40, spec.freq), start);
      if (spec.endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, spec.endFreq), end);
      }

      filter.type = 'lowpass';
      filter.Q.setValueAtTime(spec.q ?? 0.72, start);
      filter.frequency.setValueAtTime(Math.max(120, spec.filterHz), start);
      if (spec.filterEndHz !== undefined) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(120, spec.filterEndHz), end);
      }

      gain.gain.setValueAtTime(MIN_GAIN, start);
      gain.gain.linearRampToValueAtTime(peak, start + attack);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN, end);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(destination);

      const handle: ActiveVoice = { osc, gain, filter };
      if (trackAsRing) activeRingVoices.add(handle);

      osc.onended = () => {
        if (trackAsRing) activeRingVoices.delete(handle);
        try {
          osc.disconnect();
          filter.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected.
        }
      };

      osc.start(start);
      osc.stop(end + 0.03);
      if (end + 0.04 > maxEnd) maxEnd = end + 0.04;
    } catch {
      // Skip any failed voice gracefully without breaking remaining notes.
    }
  }

  lastScheduledEndTime = maxEnd;
  if (ringMode === null) {
    scheduleIdleSuspend(Math.max(0, (maxEnd - now) * 1000));
  }
  return true;
}

function silenceActiveRingVoices(): void {
  if (activeRingVoices.size === 0 || !audioCtx) {
    activeRingVoices.clear();
    return;
  }
  const now = audioCtx.currentTime;
  const voices = Array.from(activeRingVoices);
  activeRingVoices.clear();

  for (const v of voices) {
    try {
      v.gain.gain.cancelScheduledValues(now);
      const current = Math.max(MIN_GAIN, v.gain.gain.value || MIN_GAIN);
      v.gain.gain.setValueAtTime(current, now);
      v.gain.gain.exponentialRampToValueAtTime(MIN_GAIN, now + 0.018);
      v.osc.stop(now + 0.025);
    } catch {
      // Oscillator may already have finished.
    }
  }
}

// ---------- Studio-grade harmonic recipes (clean-room synthesis) ----------

const SFX_RECIPES: Record<SfxEvent, readonly VoiceSpec[]> = {
  // 1. Warm rising 2-note marimba/glass chime (D4 -> A4 + gentle glass overtone)
  vc_join: [
    { freq: 293.66, type: 'sine', gain: 0.34, offsetSec: 0, attackSec: 0.01, durationSec: 0.3, filterHz: 1950 },
    { freq: 293.66, type: 'triangle', gain: 0.075, offsetSec: 0, attackSec: 0.01, durationSec: 0.2, filterHz: 1200 },
    { freq: 440.0, type: 'sine', gain: 0.35, offsetSec: 0.095, attackSec: 0.012, durationSec: 0.4, filterHz: 2550 },
    { freq: 880.0, type: 'sine', gain: 0.07, offsetSec: 0.098, attackSec: 0.01, durationSec: 0.28, filterHz: 3000 },
  ],

  // 2. Soft descending 2-note tone (F#4 -> D4)
  vc_leave: [
    { freq: 369.99, type: 'sine', gain: 0.31, offsetSec: 0, attackSec: 0.012, durationSec: 0.25, filterHz: 1550 },
    { freq: 293.66, type: 'sine', gain: 0.3, offsetSec: 0.09, attackSec: 0.014, durationSec: 0.35, filterHz: 1200 },
    { freq: 293.66, type: 'triangle', gain: 0.065, offsetSec: 0.09, attackSec: 0.012, durationSec: 0.24, filterHz: 920 },
  ],

  // 3. Gentle warm wood-tap chime (E4 -> G#4)
  user_joined_vc: [
    { freq: 329.63, type: 'sine', gain: 0.27, offsetSec: 0, attackSec: 0.008, durationSec: 0.18, filterHz: 1700 },
    { freq: 329.63, type: 'triangle', gain: 0.065, offsetSec: 0, attackSec: 0.006, durationSec: 0.1, filterHz: 1050 },
    { freq: 415.3, type: 'sine', gain: 0.25, offsetSec: 0.062, attackSec: 0.009, durationSec: 0.24, filterHz: 2050 },
  ],

  // 4. Soft airy muted chime (E4 -> B3)
  user_left_vc: [
    { freq: 329.63, type: 'sine', gain: 0.24, offsetSec: 0, attackSec: 0.01, durationSec: 0.17, filterHz: 1300 },
    { freq: 246.94, type: 'sine', gain: 0.22, offsetSec: 0.065, attackSec: 0.012, durationSec: 0.23, filterHz: 1050 },
  ],

  // 5. Subtle soft downward thump
  mic_mute: [
    { freq: 310, endFreq: 172, type: 'sine', gain: 0.28, offsetSec: 0, attackSec: 0.008, durationSec: 0.13, filterHz: 1150, filterEndHz: 580 },
    { freq: 155, endFreq: 112, type: 'triangle', gain: 0.09, offsetSec: 0, attackSec: 0.007, durationSec: 0.11, filterHz: 600 },
  ],

  // 6. Crisp light upward pop
  mic_unmute: [
    { freq: 225, endFreq: 388, type: 'sine', gain: 0.27, offsetSec: 0, attackSec: 0.007, durationSec: 0.12, filterHz: 1400, filterEndHz: 2400 },
    { freq: 587.33, type: 'sine', gain: 0.075, offsetSec: 0.026, attackSec: 0.008, durationSec: 0.13, filterHz: 2800 },
  ],

  // 7. Deep muted dual-pulse
  deafen: [
    { freq: 246.94, endFreq: 205, type: 'sine', gain: 0.29, offsetSec: 0, attackSec: 0.01, durationSec: 0.14, filterHz: 920 },
    { freq: 246.94, type: 'triangle', gain: 0.075, offsetSec: 0, attackSec: 0.01, durationSec: 0.12, filterHz: 650 },
    { freq: 196.0, endFreq: 154, type: 'sine', gain: 0.31, offsetSec: 0.088, attackSec: 0.01, durationSec: 0.21, filterHz: 740 },
    { freq: 196.0, type: 'triangle', gain: 0.08, offsetSec: 0.088, attackSec: 0.01, durationSec: 0.17, filterHz: 560 },
  ],

  // 8. Bright gentle dual-pulse
  undeafen: [
    { freq: 293.66, type: 'sine', gain: 0.27, offsetSec: 0, attackSec: 0.009, durationSec: 0.14, filterHz: 1900 },
    { freq: 440.0, type: 'sine', gain: 0.28, offsetSec: 0.082, attackSec: 0.009, durationSec: 0.23, filterHz: 2650 },
    { freq: 659.25, type: 'sine', gain: 0.075, offsetSec: 0.086, attackSec: 0.009, durationSec: 0.2, filterHz: 2900 },
  ],

  // 9. Crisp warm incoming message drop (C5 -> G5 soft pop)
  message_ping: [
    { freq: 523.25, type: 'sine', gain: 0.3, offsetSec: 0, attackSec: 0.006, durationSec: 0.2, filterHz: 2600 },
    { freq: 523.25, type: 'triangle', gain: 0.055, offsetSec: 0, attackSec: 0.006, durationSec: 0.12, filterHz: 1650 },
    { freq: 783.99, type: 'sine', gain: 0.16, offsetSec: 0.048, attackSec: 0.007, durationSec: 0.22, filterHz: 3100 },
  ],

  // 10. Soft tactile sent tick
  message_sent: [
    { freq: 340, endFreq: 490, type: 'sine', gain: 0.13, offsetSec: 0, attackSec: 0.005, durationSec: 0.075, filterHz: 1850 },
  ],

  // 11. Unmistakable bright 2-note harmonic chime (E5 -> B5 + warm bell overtones)
  mention_ping: [
    { freq: 659.25, type: 'sine', gain: 0.42, offsetSec: 0, attackSec: 0.006, durationSec: 0.24, filterHz: 3800 },
    { freq: 659.25, type: 'triangle', gain: 0.1, offsetSec: 0, attackSec: 0.005, durationSec: 0.16, filterHz: 2100 },
    { freq: 1318.51, type: 'sine', gain: 0.13, offsetSec: 0.004, attackSec: 0.006, durationSec: 0.22, filterHz: 4600 },
    { freq: 987.77, type: 'sine', gain: 0.46, offsetSec: 0.085, attackSec: 0.006, durationSec: 0.42, filterHz: 4400 },
    { freq: 987.77, type: 'triangle', gain: 0.085, offsetSec: 0.085, attackSec: 0.006, durationSec: 0.22, filterHz: 2500 },
    { freq: 1975.53, type: 'sine', gain: 0.12, offsetSec: 0.088, attackSec: 0.008, durationSec: 0.34, filterHz: 5200 },
  ],

  // 12. Airy shimmer chord (warm Cmaj9 arpeggiated swell)
  stream_start: [
    { freq: 261.63, type: 'sine', gain: 0.25, offsetSec: 0, attackSec: 0.02, durationSec: 0.52, filterHz: 1350, filterEndHz: 2300 },
    { freq: 392.0, type: 'sine', gain: 0.23, offsetSec: 0.048, attackSec: 0.02, durationSec: 0.5, filterHz: 1650, filterEndHz: 2600 },
    { freq: 493.88, type: 'sine', gain: 0.2, offsetSec: 0.098, attackSec: 0.022, durationSec: 0.47, filterHz: 1950, filterEndHz: 2900 },
    { freq: 587.33, type: 'sine', gain: 0.16, offsetSec: 0.148, attackSec: 0.024, durationSec: 0.44, filterHz: 2250, filterEndHz: 3300 },
  ],

  // 13. Soft descending stream end cue
  stream_stop: [
    { freq: 493.88, type: 'sine', gain: 0.24, offsetSec: 0, attackSec: 0.012, durationSec: 0.23, filterHz: 1700 },
    { freq: 329.63, type: 'sine', gain: 0.23, offsetSec: 0.08, attackSec: 0.014, durationSec: 0.31, filterHz: 1200 },
  ],

  // 13b. Subtle viewer joined stream cue
  stream_viewer_joined: [
    { freq: 523.25, type: 'sine', gain: 0.22, offsetSec: 0, attackSec: 0.008, durationSec: 0.16, filterHz: 2200 },
    { freq: 659.25, type: 'sine', gain: 0.2, offsetSec: 0.07, attackSec: 0.008, durationSec: 0.22, filterHz: 2600 },
  ],

  // 14. Calm subtle idle reminder chime
  idle_chime: [
    { freq: 329.63, type: 'sine', gain: 0.16, offsetSec: 0, attackSec: 0.028, durationSec: 0.35, filterHz: 1250 },
    { freq: 261.63, type: 'sine', gain: 0.14, offsetSec: 0.15, attackSec: 0.032, durationSec: 0.42, filterHz: 1020 },
  ],

  // 15. Warm, catchy, unmistakable melodic marimba incoming ringtone (clean-room Dmaj phrase)
  incoming_call_ring: [
    { freq: 587.33, type: 'sine', gain: 0.38, offsetSec: 0, attackSec: 0.008, durationSec: 0.22, filterHz: 2900 },
    { freq: 293.66, type: 'triangle', gain: 0.11, offsetSec: 0, attackSec: 0.008, durationSec: 0.19, filterHz: 1150 },
    { freq: 739.99, type: 'sine', gain: 0.4, offsetSec: 0.125, attackSec: 0.008, durationSec: 0.22, filterHz: 3200 },
    { freq: 880.0, type: 'sine', gain: 0.44, offsetSec: 0.25, attackSec: 0.008, durationSec: 0.26, filterHz: 3500 },
    { freq: 440.0, type: 'triangle', gain: 0.1, offsetSec: 0.25, attackSec: 0.009, durationSec: 0.22, filterHz: 1400 },
    { freq: 739.99, type: 'sine', gain: 0.38, offsetSec: 0.39, attackSec: 0.009, durationSec: 0.24, filterHz: 3150 },
    { freq: 1174.66, type: 'sine', gain: 0.42, offsetSec: 0.52, attackSec: 0.01, durationSec: 0.52, filterHz: 4200 },
    { freq: 587.33, type: 'triangle', gain: 0.11, offsetSec: 0.52, attackSec: 0.012, durationSec: 0.44, filterHz: 1750 },
    { freq: 880.0, type: 'sine', gain: 0.16, offsetSec: 0.525, attackSec: 0.012, durationSec: 0.42, filterHz: 3200 },
  ],

  // 16. Warm, calm rhythmic dialing pulse (clearly distinct from incoming marimba phrase)
  outgoing_call_ring: [
    { freq: 440.0, type: 'sine', gain: 0.26, offsetSec: 0, attackSec: 0.032, durationSec: 0.46, filterHz: 1450 },
    { freq: 329.63, type: 'sine', gain: 0.2, offsetSec: 0, attackSec: 0.034, durationSec: 0.46, filterHz: 1200 },
    { freq: 440.0, type: 'sine', gain: 0.24, offsetSec: 0.58, attackSec: 0.032, durationSec: 0.44, filterHz: 1400 },
    { freq: 329.63, type: 'sine', gain: 0.18, offsetSec: 0.58, attackSec: 0.034, durationSec: 0.44, filterHz: 1180 },
  ],
};

// ---------- Public playback API ----------

export function playSfx(event: SfxEvent, opts?: PlaySfxOptions): boolean {
  const recipe = SFX_RECIPES[event];
  if (!recipe) return false;

  if (!opts?.ignoreMuted && (currentSettings.globalMuted || streamerModeActive)) return false;
  if (!opts?.ignoreDnd && dndActive && DND_SILENCED_EVENTS.has(event)) return false;
  if (!opts?.ignoreEventToggle && !currentSettings.enabledEvents[event]) return false;

  const volume = opts?.volume !== undefined ? clamp01(opts.volume, 0) : currentSettings.masterVolume;
  if (volume <= 0.001) return false;

  return scheduleVoices(recipe, volume, false, NATIVE_BEEP_EVENTS.has(event));
}

export function previewSfx(event: SfxEvent): boolean {
  return playSfx(event, { ignoreMuted: true, ignoreEventToggle: true, ignoreDnd: true });
}

function triggerRingCycle(mode: Exclude<RingtoneMode, null>): void {
  if (ringMode !== mode) return;
  const eventName: SfxEvent = mode === 'incoming' ? 'incoming_call_ring' : 'outgoing_call_ring';
  if (currentSettings.globalMuted || streamerModeActive) return;
  if (dndActive && mode === 'incoming') return;
  if (!currentSettings.enabledEvents[eventName]) return;

  const volume =
    ringVolumeOverride !== undefined
      ? clamp01(ringVolumeOverride, 0)
      : currentSettings.masterVolume;
  if (volume <= 0.001) return;

  scheduleVoices(SFX_RECIPES[eventName], volume, true, mode === 'incoming');
}

function startRingtoneMode(mode: Exclude<RingtoneMode, null>, opts?: RingOptions): void {
  if (typeof window === 'undefined') return;
  if (streamerModeActive) return;
  if (dndActive && mode === 'incoming') return;

  const defaultInterval =
    mode === 'incoming' ? DEFAULT_INCOMING_RING_INTERVAL_MS : DEFAULT_OUTGOING_RING_INTERVAL_MS;
  const nextVolume = opts?.volume !== undefined ? clamp01(opts.volume, 0) : undefined;
  const nextInterval = Math.max(1200, Math.min(6000, opts?.intervalMs ?? defaultInterval));

  // Idempotent when already playing the same mode.
  if (ringMode === mode) {
    ringVolumeOverride = nextVolume;
    return;
  }

  // Stop any previous ringtone mode immediately so timers/oscillators never leak or overlap.
  stopRingtone();

  ringMode = mode;
  ringVolumeOverride = nextVolume;
  ringIntervalMs = nextInterval;
  clearIdleSuspendTimer();
  triggerRingCycle(mode);
  ringTimer = window.setInterval(() => triggerRingCycle(mode), ringIntervalMs);
}

export function startIncomingRingtone(opts?: RingOptions): void {
  startRingtoneMode('incoming', opts);
}

export function startOutgoingRingtone(opts?: RingOptions): void {
  startRingtoneMode('outgoing', opts);
}

export function stopRingtone(): void {
  ringMode = null;
  ringVolumeOverride = undefined;

  if (ringTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(ringTimer);
    ringTimer = null;
  }

  silenceActiveRingVoices();
  scheduleIdleSuspend();
}

export function getActiveRingtoneMode(): RingtoneMode {
  return ringMode;
}

export function isRingtonePlaying(): boolean {
  return ringMode !== null;
}

// Backward-compatible aliases
export function startIncomingRing(opts?: RingOptions): void {
  startIncomingRingtone(opts);
}

export function stopIncomingRing(): void {
  stopRingtone();
}

export function isIncomingRinging(): boolean {
  return ringMode === 'incoming';
}
