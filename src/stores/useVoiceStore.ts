// Dedicated voice runtime store for live LiveKit media tracks, WebRTC stats, stage state,
// and persisted user audio/device preferences.
// `reset()` strictly clears ephemeral session state while preserving persisted user volume & device prefs.
import { create } from 'zustand';
import type { LocalTrack, RemoteTrack } from 'livekit-client';
import type { StreamPresetId } from '../config/brand';

export type StreamQualityId = StreamPresetId | 'source';
export type VoiceLayoutMode = 'grid' | 'focus';
export type VoiceChannelKind = 'voice' | 'stage' | 'dm' | 'group_dm';
export type StageRole = 'speaker' | 'audience' | null;
export type NoiseSuppressionMode = 'krisp' | 'webrtc' | 'off';

export const USER_VOLUMES_STORAGE_KEY = 'litecord.userVolumes.v1';
export const VOICE_PREFS_STORAGE_KEY = 'litecord.voicePrefs.v1';

export interface RtcStatsSnapshot {
  rttMs: number | null;
  jitterMs: number | null;
  packetLossPct: number | null;
  codec: string | null;
  videoCodec: string | null;
}

export interface LiveParticipantTile {
  identity: string;
  name: string;
  isLocal: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
  isDeafened?: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
  cameraTrack: RemoteTrack | LocalTrack | null;
  screenTrack: RemoteTrack | LocalTrack | null;
  screenAudioTrack?: RemoteTrack | LocalTrack | null;
}

interface PersistedVoicePrefs {
  streamVolume: number;
  layoutMode: VoiceLayoutMode;
  streamQuality: StreamQualityId;
  selectedAudioInputId: string | null;
  selectedAudioOutputId: string | null;
  selectedCameraId: string | null;
  lowDataVoice: boolean;
  autoGameMode: boolean;
  manualGameMode: boolean;
  overlayEnabled: boolean;
  overlayOpacity: number;
  overlayClickThrough: boolean;
}

const DEFAULT_RTC_STATS: RtcStatsSnapshot = {
  rttMs: null,
  jitterMs: null,
  packetLossPct: null,
  codec: null,
  videoCodec: null,
};

const DEFAULT_VOICE_PREFS: PersistedVoicePrefs = {
  streamVolume: 100,
  layoutMode: 'grid',
  streamQuality: '720p30',
  selectedAudioInputId: null,
  selectedAudioOutputId: null,
  selectedCameraId: null,
  lowDataVoice: false,
  autoGameMode: true,
  manualGameMode: false,
  overlayEnabled: true,
  overlayOpacity: 0.9,
  overlayClickThrough: true,
};

function clampVolume200(value: unknown, fallback = 100): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(200, Math.round(value)));
}

function loadUserVolumes(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(USER_VOLUMES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [uid, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (uid && typeof val === 'number' && Number.isFinite(val)) {
        out[uid] = clampVolume200(val, 100);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function persistUserVolumes(volumes: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(USER_VOLUMES_STORAGE_KEY, JSON.stringify(volumes));
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}

function isValidStreamQuality(v: unknown): v is StreamQualityId {
  return v === '480p' || v === '720p30' || v === '1080p30' || v === '1080p60' || v === 'source';
}

function loadVoicePrefs(): PersistedVoicePrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_VOICE_PREFS };
  try {
    const raw = window.localStorage.getItem(VOICE_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VOICE_PREFS };
    const obj = JSON.parse(raw) as Record<string, unknown>;
    return {
      streamVolume: clampVolume200(obj.streamVolume, 100),
      layoutMode: obj.layoutMode === 'focus' ? 'focus' : 'grid',
      streamQuality: isValidStreamQuality(obj.streamQuality) ? obj.streamQuality : '720p30',
      selectedAudioInputId: typeof obj.selectedAudioInputId === 'string' && obj.selectedAudioInputId ? obj.selectedAudioInputId : null,
      selectedAudioOutputId: typeof obj.selectedAudioOutputId === 'string' && obj.selectedAudioOutputId ? obj.selectedAudioOutputId : null,
      selectedCameraId: typeof obj.selectedCameraId === 'string' && obj.selectedCameraId ? obj.selectedCameraId : null,
      lowDataVoice: Boolean(obj.lowDataVoice),
      autoGameMode: obj.autoGameMode !== false,
      manualGameMode: Boolean(obj.manualGameMode),
      overlayEnabled: obj.overlayEnabled !== false,
      overlayOpacity: typeof obj.overlayOpacity === 'number' && Number.isFinite(obj.overlayOpacity)
        ? Math.max(0.35, Math.min(1, obj.overlayOpacity))
        : 0.9,
      overlayClickThrough: obj.overlayClickThrough !== false,
    };
  } catch {
    return { ...DEFAULT_VOICE_PREFS };
  }
}

function persistVoicePrefs(prefs: PersistedVoicePrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOICE_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}

function extractPrefs(s: VoiceRuntimeState): PersistedVoicePrefs {
  return {
    streamVolume: s.streamVolume,
    layoutMode: s.layoutMode,
    streamQuality: s.streamQuality,
    selectedAudioInputId: s.selectedAudioInputId,
    selectedAudioOutputId: s.selectedAudioOutputId,
    selectedCameraId: s.selectedCameraId,
    lowDataVoice: s.lowDataVoice,
    autoGameMode: s.autoGameMode,
    manualGameMode: s.manualGameMode,
    overlayEnabled: s.overlayEnabled,
    overlayOpacity: s.overlayOpacity,
    overlayClickThrough: s.overlayClickThrough,
  };
}

interface VoiceRuntimeState {
  // Ephemeral session state (cleared on reset)
  connectionState: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  errorMessage: string | null;
  micError: string | null;
  micRetryNonce: number;
  roomName: string | null;
  channelKind: VoiceChannelKind | null;
  stageRole: StageRole;
  canSpeak: boolean;
  canStream: boolean;
  vcStatus: string;
  serverDeafened: boolean;
  noiseSuppressionMode: NoiseSuppressionMode;
  participants: LiveParticipantTile[];
  spotlightIdentity: string | null;
  sideChatOpen: boolean;
  sideChatUnread: number;
  localMutedUsers: Record<string, boolean>;
  rtcStats: RtcStatsSnapshot;
  retryNonce: number;

  // Persisted user volume & device preferences (preserved across reset)
  perUserVolume: Record<string, number>;
  streamVolume: number;
  layoutMode: VoiceLayoutMode;
  streamQuality: StreamQualityId;
  selectedAudioInputId: string | null;
  selectedAudioOutputId: string | null;
  selectedCameraId: string | null;
  lowDataVoice: boolean;
  autoGameMode: boolean;
  manualGameMode: boolean;
  gameModeActive: boolean;
  overlayEnabled: boolean;
  overlayOpacity: number;
  overlayClickThrough: boolean;

  // Actions
  setConnectionState: (st: VoiceRuntimeState['connectionState'], errorMessage?: string | null) => void;
  setMicError: (msg: string | null) => void;
  triggerMicRetry: () => void;
  setRoomName: (name: string | null) => void;
  setChannelKind: (kind: VoiceChannelKind | null) => void;
  setStageRole: (role: StageRole) => void;
  setPermissions: (canSpeak: boolean, canStream: boolean) => void;
  setVcStatus: (status: string) => void;
  setServerDeafened: (deafened: boolean) => void;
  setNoiseSuppressionMode: (mode: NoiseSuppressionMode) => void;
  setParticipants: (list: LiveParticipantTile[]) => void;
  setSpotlightIdentity: (id: string | null) => void;
  setSideChatOpen: (open: boolean) => void;
  incrementSideChatUnread: (delta?: number) => void;
  clearSideChatUnread: () => void;
  setUserVolume: (userId: string, volume: number) => void;
  setLocalMuted: (userId: string, muted: boolean) => void;
  toggleLocalMuted: (userId: string) => void;
  setStreamVolume: (volume: number) => void;
  setLayoutMode: (mode: VoiceLayoutMode) => void;
  setStreamQuality: (quality: StreamQualityId) => void;
  setSelectedAudioInputId: (deviceId: string | null) => void;
  setSelectedAudioOutputId: (deviceId: string | null) => void;
  setSelectedCameraId: (deviceId: string | null) => void;
  setLowDataVoice: (enabled: boolean) => void;
  setAutoGameMode: (enabled: boolean) => void;
  setManualGameMode: (enabled: boolean) => void;
  setGameModeActive: (active: boolean) => void;
  setOverlayEnabledPref: (enabled: boolean) => void;
  setOverlayOpacity: (opacity: number) => void;
  setOverlayClickThrough: (enabled: boolean) => void;
  setRtcStats: (stats: RtcStatsSnapshot) => void;
  triggerRetry: () => void;
  reset: () => void;
}

const initialPrefs = loadVoicePrefs();
const initialVolumes = loadUserVolumes();

export const useVoiceStore = create<VoiceRuntimeState>((set, get) => ({
  connectionState: 'idle',
  errorMessage: null,
  micError: null,
  micRetryNonce: 0,
  roomName: null,
  channelKind: null,
  stageRole: null,
  canSpeak: true,
  canStream: true,
  vcStatus: '',
  serverDeafened: false,
  noiseSuppressionMode: 'off',
  participants: [],
  spotlightIdentity: null,
  sideChatOpen: false,
  sideChatUnread: 0,
  localMutedUsers: {},
  rtcStats: { ...DEFAULT_RTC_STATS },
  retryNonce: 0,

  perUserVolume: initialVolumes,
  streamVolume: initialPrefs.streamVolume,
  layoutMode: initialPrefs.layoutMode,
  streamQuality: initialPrefs.streamQuality,
  selectedAudioInputId: initialPrefs.selectedAudioInputId,
  selectedAudioOutputId: initialPrefs.selectedAudioOutputId,
  selectedCameraId: initialPrefs.selectedCameraId,
  lowDataVoice: initialPrefs.lowDataVoice,
  autoGameMode: initialPrefs.autoGameMode,
  manualGameMode: initialPrefs.manualGameMode,
  gameModeActive: initialPrefs.manualGameMode,
  overlayEnabled: initialPrefs.overlayEnabled,
  overlayOpacity: initialPrefs.overlayOpacity,
  overlayClickThrough: initialPrefs.overlayClickThrough,

  setConnectionState: (connectionState, errorMessage = null) => set({ connectionState, errorMessage }),
  setMicError: (micError) => set({ micError }),
  triggerMicRetry: () => set((s) => ({ micRetryNonce: s.micRetryNonce + 1, micError: null })),
  setRoomName: (roomName) => set({ roomName }),
  setChannelKind: (channelKind) => set({ channelKind }),
  setStageRole: (stageRole) => set({ stageRole }),
  setPermissions: (canSpeak, canStream) => set({ canSpeak, canStream }),
  setVcStatus: (vcStatus) => set({ vcStatus: vcStatus.slice(0, 80) }),
  setServerDeafened: (serverDeafened) => set({ serverDeafened }),
  setNoiseSuppressionMode: (noiseSuppressionMode) => set({ noiseSuppressionMode }),
  setParticipants: (participants) => set({ participants }),
  setSpotlightIdentity: (spotlightIdentity) => {
    set({ spotlightIdentity });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('lc:watching-stream-change', { detail: spotlightIdentity }));
    }
  },
  setSideChatOpen: (sideChatOpen) =>
    set((s) => ({
      sideChatOpen,
      sideChatUnread: sideChatOpen ? 0 : s.sideChatUnread,
    })),
  incrementSideChatUnread: (delta = 1) =>
    set((s) => ({ sideChatUnread: s.sideChatOpen ? 0 : Math.max(0, s.sideChatUnread + delta) })),
  clearSideChatUnread: () => set({ sideChatUnread: 0 }),

  setUserVolume: (userId, volume) => {
    const clamped = clampVolume200(volume, 100);
    const next = { ...get().perUserVolume, [userId]: clamped };
    set({ perUserVolume: next });
    persistUserVolumes(next);
  },

  setLocalMuted: (userId, muted) =>
    set((s) => ({ localMutedUsers: { ...s.localMutedUsers, [userId]: muted } })),

  toggleLocalMuted: (userId) =>
    set((s) => ({
      localMutedUsers: {
        ...s.localMutedUsers,
        [userId]: !s.localMutedUsers[userId],
      },
    })),

  setStreamVolume: (volume) => {
    const clamped = clampVolume200(volume, 100);
    set({ streamVolume: clamped });
    persistVoicePrefs({ ...extractPrefs(get()), streamVolume: clamped });
  },

  setLayoutMode: (layoutMode) => {
    set({ layoutMode });
    persistVoicePrefs({ ...extractPrefs(get()), layoutMode });
  },

  setStreamQuality: (streamQuality) => {
    set({ streamQuality });
    persistVoicePrefs({ ...extractPrefs(get()), streamQuality });
  },

  setSelectedAudioInputId: (selectedAudioInputId) => {
    set({ selectedAudioInputId });
    persistVoicePrefs({ ...extractPrefs(get()), selectedAudioInputId });
  },

  setSelectedAudioOutputId: (selectedAudioOutputId) => {
    set({ selectedAudioOutputId });
    persistVoicePrefs({ ...extractPrefs(get()), selectedAudioOutputId });
  },

  setSelectedCameraId: (selectedCameraId) => {
    set({ selectedCameraId });
    persistVoicePrefs({ ...extractPrefs(get()), selectedCameraId });
  },

  setLowDataVoice: (lowDataVoice) => {
    set({ lowDataVoice });
    persistVoicePrefs({ ...extractPrefs(get()), lowDataVoice });
  },

  setAutoGameMode: (autoGameMode) => {
    set({ autoGameMode });
    persistVoicePrefs({ ...extractPrefs(get()), autoGameMode });
  },

  setManualGameMode: (manualGameMode) => {
    set({ manualGameMode, gameModeActive: manualGameMode });
    persistVoicePrefs({ ...extractPrefs(get()), manualGameMode });
  },

  setGameModeActive: (gameModeActive) => set({ gameModeActive }),

  setOverlayEnabledPref: (overlayEnabled) => {
    set({ overlayEnabled });
    persistVoicePrefs({ ...extractPrefs(get()), overlayEnabled });
  },

  setOverlayOpacity: (overlayOpacity) => {
    const clamped = Math.max(0.35, Math.min(1, overlayOpacity));
    set({ overlayOpacity: clamped });
    persistVoicePrefs({ ...extractPrefs(get()), overlayOpacity: clamped });
  },

  setOverlayClickThrough: (overlayClickThrough) => {
    set({ overlayClickThrough });
    persistVoicePrefs({ ...extractPrefs(get()), overlayClickThrough });
  },

  setRtcStats: (rtcStats) => set({ rtcStats }),

  triggerRetry: () => set((s) => ({ retryNonce: s.retryNonce + 1, errorMessage: null })),

  reset: () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('lc:watching-stream-change', { detail: null }));
    }
    set({
      connectionState: 'idle',
      errorMessage: null,
      micError: null,
      roomName: null,
      channelKind: null,
      stageRole: null,
      canSpeak: true,
      canStream: true,
      vcStatus: '',
      serverDeafened: false,
      noiseSuppressionMode: 'off',
      participants: [],
      spotlightIdentity: null,
      sideChatOpen: false,
      sideChatUnread: 0,
      localMutedUsers: {},
      rtcStats: { ...DEFAULT_RTC_STATS },
    });
  },
}));
