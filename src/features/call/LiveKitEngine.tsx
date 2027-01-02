// Headless Lazy-Loaded LiveKit Call Engine (0 KB idle RAM until joining a voice channel or DM call).
// - Dynamic echoCancellation & stereoMusicMode updates WITHOUT reconnecting the Room (KILL-01)
// - Windows WebView2 low-CPU profile: H.264 + VP8 REGRESSION backup, adaptiveStream, dynacast, singlePeerConnection
// - Zero hidden decoders: pub.setEnabled(false) + detach for unwatched ScreenShare video & ScreenShareAudio
// - Per-SSRC RTP stats Map compatible with singlePeerConnection: true & paused when window is hidden
// - Serialized Krisp WASM lifecycle (attached on LocalTrackPublished too), one-shot gesture unlock, serialized mic ops
// - Real 0–200% per-user & stream volume via single shared lazy AudioContext + GainNode (0.0–2.5) + DynamicsCompressorNode
// - Benign cancel handling for screen-share picker, strict teardown on disconnect/error/unmount
// - Handles litecord:move, litecord:server_deafen, mic recovery fallback, and studio-grade SFX

import { useEffect, useRef } from 'react';
import {
  AudioPresets,
  BackupCodecPolicy,
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  type LocalAudioTrack,
  type LocalTrack,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
  type TrackPublishOptions,
} from 'livekit-client';
import { broadcastCallInvite } from '../../lib/realtime';
import {
  getActiveRingtoneMode,
  playSfx,
  startOutgoingRingtone,
  stopRingtone,
} from '../../lib/sfx';
import { fetchLiveKitToken, isSupabaseConfigured, type LiveKitTokenResponse } from '../../lib/supabase';
import { useAppStore } from '../../stores/useAppStore';
import {
  useVoiceStore,
  type LiveParticipantTile,
  type StreamQualityId,
  type VoiceChannelKind,
} from '../../stores/useVoiceStore';

type ExtendedLiveKitTokenResponse = LiveKitTokenResponse & {
  channelKind?: VoiceChannelKind;
  stageRole?: 'speaker' | 'audience' | null;
};

interface AudioNodeEntry {
  key: string;
  participantIdentity: string;
  isScreenAudio: boolean;
  track: RemoteTrack;
  el: HTMLMediaElement;
  source: MediaStreamAudioSourceNode | null;
  gainNode: GainNode | null;
}

interface KrispLikeProcessor {
  setEnabled: (enabled: boolean) => Promise<unknown>;
  destroy: () => Promise<void>;
}

interface RtpDeltaSample {
  packetsReceived: number;
  packetsLost: number;
  bytesReceived: number;
  timestampMs: number;
}

interface StreamPresetConfig {
  resolution?: { width: number; height: number; frameRate: number };
  maxBitrate: number;
  maxFramerate?: number;
  contentHint: 'motion' | 'detail';
  degradationPreference: RTCDegradationPreference;
}

function encodingForQuality(id: StreamQualityId): StreamPresetConfig {
  switch (id) {
    case '480p':
      return {
        resolution: { width: 854, height: 480, frameRate: 30 },
        maxBitrate: 1_200_000,
        maxFramerate: 30,
        contentHint: 'detail',
        degradationPreference: 'maintain-resolution',
      };
    case '720p30':
      return {
        resolution: { width: 1280, height: 720, frameRate: 30 },
        maxBitrate: 2_800_000,
        maxFramerate: 30,
        contentHint: 'detail',
        degradationPreference: 'maintain-resolution',
      };
    case '1080p30':
      return {
        resolution: { width: 1920, height: 1080, frameRate: 30 },
        maxBitrate: 5_000_000,
        maxFramerate: 30,
        contentHint: 'detail',
        degradationPreference: 'maintain-resolution',
      };
    case '1080p60':
      return {
        resolution: { width: 1920, height: 1080, frameRate: 60 },
        maxBitrate: 8_000_000,
        maxFramerate: 60,
        contentHint: 'motion',
        degradationPreference: 'maintain-resolution',
      };
    case 'source':
      return {
        resolution: undefined,
        maxBitrate: 10_000_000,
        maxFramerate: 60,
        contentHint: 'detail',
        degradationPreference: 'maintain-resolution',
      };
  }
}

function prefersHardwareH264(): boolean {
  if (typeof navigator === 'undefined') return true;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || navigator.platform || '';
  const ua = navigator.userAgent || '';
  const isLinux = /linux/i.test(platform) || (/linux/i.test(ua) && !/android/i.test(ua));
  return !isLinux;
}

function readAutoGainPreference(): boolean {
  if (typeof window === 'undefined') return true;
  const v = window.localStorage.getItem('lc.agc');
  return v !== '0' && v !== 'false';
}

function shouldUseBrowserNs(): boolean {
  const s = useAppStore.getState();
  // Never stack browser WebRTC NS on top of active Krisp (causes robotic buzzing/"ghor ghor").
  if (s.krispEnabled && !s.potatoMode) return false;
  return !s.potatoMode;
}

function micPublishOptions(stereoMusicMode: boolean): TrackPublishOptions {
  const lowData = useVoiceStore.getState().lowDataVoice;
  return {
    // Low-Data Voice Mode enables 24 kbps mono Opus + DTX for weak Wi-Fi / mobile data.
    dtx: lowData,
    red: true,
    forceStereo: lowData ? false : stereoMusicMode,
    audioPreset: lowData
      ? { maxBitrate: 24_000, priority: 'high' }
      : stereoMusicMode
        ? AudioPresets.musicStereo
        : { maxBitrate: 48_000, priority: 'high' },
  };
}

function clampGain200(percent: number): number {
  if (!Number.isFinite(percent)) return 1.0;
  const clampedPct = Math.max(0, Math.min(200, percent));
  // Clean linear 0.0 -> 2.0 gain (no aggressive over-boost causing static/distortion).
  return clampedPct / 100;
}

function formatCodecLabel(mimeType: string | undefined, kbps?: number | null): string | null {
  if (!mimeType) return null;
  const slashIdx = mimeType.indexOf('/');
  const short = (slashIdx >= 0 ? mimeType.slice(slashIdx + 1) : mimeType).trim();
  const normalized = short.toLowerCase() === 'opus' ? 'Opus' : short.toUpperCase();
  if (kbps && kbps > 0 && Number.isFinite(kbps)) {
    return `${normalized} ${Math.round(kbps)} kbps`;
  }
  return normalized;
}

function sameStringArray(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function isBenignScreenShareCancel(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'AbortError') return true;
  if (name === 'NotAllowedError') {
    return !/system|policy|disallowed/i.test(msg);
  }
  return /permission denied by user|cancelled|canceled|aborted by user/i.test(msg);
}

function syncParticipantsFromRoom(room: Room) {
  const tiles: LiveParticipantTile[] = [];
  const lp = room.localParticipant;
  const lpCam = lp.getTrackPublication(Track.Source.Camera);
  const lpScreen = lp.getTrackPublication(Track.Source.ScreenShare);
  const lpScreenAudio = lp.getTrackPublication(Track.Source.ScreenShareAudio);
  const lpMic = lp.getTrackPublication(Track.Source.Microphone);
  const appState = useAppStore.getState();
  const activeCall = appState.activeCall;
  const voiceState = useVoiceStore.getState();

  tiles.push({
    identity: lp.identity,
    name: lp.name || 'You',
    isLocal: true,
    isSpeaking: lp.isSpeaking,
    isMuted: !lpMic || lpMic.isMuted || !lp.isMicrophoneEnabled,
    isDeafened: Boolean(activeCall?.deafened || voiceState.serverDeafened),
    isCameraOn: Boolean(lpCam?.track && !lpCam.isMuted),
    isScreenSharing: Boolean(lpScreen?.track && !lpScreen.isMuted),
    cameraTrack: (lpCam?.track as LocalTrack | undefined) ?? null,
    screenTrack: (lpScreen?.track as LocalTrack | undefined) ?? null,
    screenAudioTrack: (lpScreenAudio?.track as LocalTrack | undefined) ?? null,
  });

  room.remoteParticipants.forEach((p: RemoteParticipant) => {
    const cam = p.getTrackPublication(Track.Source.Camera);
    const scr = p.getTrackPublication(Track.Source.ScreenShare);
    const scrAud = p.getTrackPublication(Track.Source.ScreenShareAudio);
    const mic = p.getTrackPublication(Track.Source.Microphone);
    const pres = appState.presenceByUserId[p.identity];
    tiles.push({
      identity: p.identity,
      name: p.name || p.identity.slice(0, 8),
      isLocal: false,
      isSpeaking: p.isSpeaking,
      isMuted: !mic || mic.isMuted,
      isDeafened: Boolean(pres?.deafened),
      isCameraOn: Boolean(cam?.track && !cam.isMuted),
      isScreenSharing: Boolean(scr?.track && !scr.isMuted),
      cameraTrack: (cam?.track as RemoteTrack | undefined) ?? null,
      screenTrack: (scr?.track as RemoteTrack | undefined) ?? null,
      screenAudioTrack: (scrAud?.track as RemoteTrack | undefined) ?? null,
    });
  });

  useVoiceStore.getState().setParticipants(tiles);
}

async function setElementSinkId(target: AudioContext | HTMLMediaElement, deviceId: string | null): Promise<void> {
  if (!deviceId) return;
  const sinkable = target as { setSinkId?: (id: string) => Promise<void> };
  if (typeof sinkable.setSinkId === 'function') {
    try {
      await sinkable.setSinkId(deviceId);
    } catch {
      // Ignore unsupported sink errors gracefully.
    }
  }
}

export default function LiveKitEngine() {
  const activeCallChannelId = useAppStore((s) => s.activeCall?.channelId ?? null);
  const activeCallMuted = useAppStore((s) => Boolean(s.activeCall?.muted));
  const activeCallDeafened = useAppStore((s) => Boolean(s.activeCall?.deafened));
  const activeCallCameraOn = useAppStore((s) => Boolean(s.activeCall?.cameraOn));
  const activeCallScreenSharing = useAppStore((s) => Boolean(s.activeCall?.screenSharing));
  const krispEnabled = useAppStore((s) => s.krispEnabled);
  const echoCancellation = useAppStore((s) => s.echoCancellation);
  const potatoMode = useAppStore((s) => s.potatoMode);
  const stereoMusicMode = useAppStore((s) => s.stereoMusicMode);
  const voiceMode = useAppStore((s) => s.voiceMode);
  const pttActive = useAppStore((s) => s.pttActive);

  const retryNonce = useVoiceStore((s) => s.retryNonce);
  const micRetryNonce = useVoiceStore((s) => s.micRetryNonce);
  const connectionState = useVoiceStore((s) => s.connectionState);
  const perUserVolume = useVoiceStore((s) => s.perUserVolume);
  const localMutedUsers = useVoiceStore((s) => s.localMutedUsers);
  const streamVolume = useVoiceStore((s) => s.streamVolume);
  const spotlightIdentity = useVoiceStore((s) => s.spotlightIdentity);
  const streamQuality = useVoiceStore((s) => s.streamQuality);
  const serverDeafened = useVoiceStore((s) => s.serverDeafened);
  const canSpeak = useVoiceStore((s) => s.canSpeak);
  const selectedAudioInputId = useVoiceStore((s) => s.selectedAudioInputId);
  const selectedAudioOutputId = useVoiceStore((s) => s.selectedAudioOutputId);
  const selectedCameraId = useVoiceStore((s) => s.selectedCameraId);

  const roomRef = useRef<Room | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const compressorNodeRef = useRef<DynamicsCompressorNode | null>(null);
  const audioCtxStateListenerRef = useRef<(() => void) | null>(null);
  const audioNodesRef = useRef<Map<string, AudioNodeEntry>>(new Map());
  const krispRef = useRef<KrispLikeProcessor | null>(null);
  const krispTrackRef = useRef<LocalAudioTrack | null>(null);
  const krispGenRef = useRef(0);
  const krispQueueRef = useRef<Promise<void>>(Promise.resolve());
  const webrtcFallbackToastShownRef = useRef(false);
  const micOpQueueRef = useRef<Promise<void>>(Promise.resolve());
  const localScreenActiveRef = useRef(false);
  const localScreenInFlightRef = useRef(false);
  const prevScreenSharingRef = useRef(false);
  const rtpPrevRef = useRef<Map<string, RtpDeltaSample>>(new Map());
  const connectedOnceRef = useRef(false);
  const lastAppliedEchoRef = useRef<{ channelId: string | null; value: boolean }>({
    channelId: null,
    value: echoCancellation,
  });
  const lastAppliedStereoRef = useRef<{ channelId: string | null; value: boolean }>({
    channelId: null,
    value: stereoMusicMode,
  });
  const lastSpeakerIdsRef = useRef<string[]>([]);
  const outgoingRingActiveRef = useRef(false);
  const outgoingRingTimerRef = useRef<number | null>(null);
  const callInviteSentForRef = useRef<string | null>(null);
  const hadRemoteParticipantRef = useRef(false);
  const callInviteMetaRef = useRef<{
    channelId: string;
    isGroup: boolean;
    callerId: string;
    callerName: string;
    callerInitials: string;
    callerColor: string;
    memberIds?: string[];
  } | null>(null);

  const stopOutgoingRingIfActive = () => {
    if (outgoingRingTimerRef.current !== null) {
      window.clearTimeout(outgoingRingTimerRef.current);
      outgoingRingTimerRef.current = null;
    }
    if (outgoingRingActiveRef.current) {
      outgoingRingActiveRef.current = false;
      if (getActiveRingtoneMode() === 'outgoing') {
        stopRingtone();
      }
    }
  };

  const emitCallLeaveSignal = () => {
    const meta = callInviteMetaRef.current;
    if (!meta) return;
    callInviteMetaRef.current = null;
    const sentForThis = callInviteSentForRef.current === meta.channelId;
    callInviteSentForRef.current = null;
    const roomNow = roomRef.current;
    const remoteRemaining = roomNow ? roomNow.remoteParticipants.size : 0;

    if (sentForThis && !hadRemoteParticipantRef.current) {
      broadcastCallInvite({ type: 'cancel', ...meta, ended: true });
    } else {
      const ended = !hadRemoteParticipantRef.current || remoteRemaining === 0;
      broadcastCallInvite({ type: 'end', ...meta, ended });
    }

    const appNow = useAppStore.getState();
    const existing = appNow.ongoingCallsByChannel[meta.channelId];
    if (existing) {
      const nextParts = existing.participants.filter((id) => id !== meta.callerId);
      appNow.setOngoingCallForChannel(
        meta.channelId,
        nextParts.length === 0 ? null : { ...existing, participants: nextParts },
      );
    }
  };

  const enqueueMicOp = (fn: () => Promise<void>) => {
    micOpQueueRef.current = micOpQueueRef.current.then(fn, fn).catch(() => {});
  };

  const getOrCreateAudioContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        const Ctor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return null;
        const ctx = new Ctor();
        audioCtxRef.current = ctx;

        // Single shared safety limiter/compressor so 0–200% (up to 2.5x gain) stays clean without harsh clipping.
        try {
          const comp = ctx.createDynamicsCompressor();
          // Transparent peak limiter only — avoids pumping / "gher gher" static distortion.
          comp.threshold.value = -1.5;
          comp.knee.value = 6;
          comp.ratio.value = 12;
          comp.attack.value = 0.005;
          comp.release.value = 0.15;
          comp.connect(ctx.destination);
          compressorNodeRef.current = comp;
        } catch {
          compressorNodeRef.current = null;
        }

        const onStateChange = () => {
          applyAllAudioGains();
        };
        audioCtxStateListenerRef.current = onStateChange;
        ctx.addEventListener('statechange', onStateChange);

        const sinkId = useVoiceStore.getState().selectedAudioOutputId;
        if (sinkId) {
          void setElementSinkId(ctx, sinkId);
        }
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  const closeAudioContext = () => {
    if (!audioCtxRef.current) return;
    const ctx = audioCtxRef.current;
    const listener = audioCtxStateListenerRef.current;
    const comp = compressorNodeRef.current;
    audioCtxRef.current = null;
    audioCtxStateListenerRef.current = null;
    compressorNodeRef.current = null;
    if (listener) {
      try { ctx.removeEventListener('statechange', listener); } catch {}
    }
    if (comp) {
      try { comp.disconnect(); } catch {}
    }
    void ctx.close().catch(() => {});
  };

  const applyAllAudioGains = () => {
    const appState = useAppStore.getState();
    const vs = useVoiceStore.getState();
    const globallyDeafened = Boolean(appState.activeCall?.deafened || vs.serverDeafened);
    const ctx = audioCtxRef.current;

    audioNodesRef.current.forEach((entry) => {
      let targetGain: number;
      if (globallyDeafened) {
        targetGain = 0;
      } else if (entry.isScreenAudio) {
        const watchingThis =
          vs.spotlightIdentity === null || vs.spotlightIdentity === entry.participantIdentity;
        targetGain = watchingThis ? clampGain200(vs.streamVolume) : 0;
      } else {
        const isLocallyMuted = Boolean(vs.localMutedUsers[entry.participantIdentity]);
        if (isLocallyMuted) {
          targetGain = 0;
        } else {
          const pct = vs.perUserVolume[entry.participantIdentity] ?? 100;
          targetGain = clampGain200(pct);
        }
      }

      // STRICT single active output path (prevents double/triple audio overlap & echo):
      // - Normal volume (<= 100%): native <audio> element only (gainNode hard-zeroed).
      // - Boost volume (> 100%): Web Audio GainNode only (<audio> hard-muted).
      const needsBoost = targetGain > 1.001;
      if (needsBoost && entry.gainNode && ctx && ctx.state === 'running') {
        entry.el.muted = true;
        entry.el.volume = 0;
        try {
          entry.gainNode.gain.cancelScheduledValues(ctx.currentTime);
          entry.gainNode.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.012);
        } catch {
          entry.gainNode.gain.value = targetGain;
        }
      } else {
        if (entry.gainNode && ctx && ctx.state !== 'closed') {
          try {
            entry.gainNode.gain.cancelScheduledValues(ctx.currentTime);
            entry.gainNode.gain.setValueAtTime(0, ctx.currentTime);
          } catch {
            entry.gainNode.gain.value = 0;
          }
        }
        entry.el.muted = targetGain <= 0.0001;
        entry.el.volume = Math.max(0, Math.min(1, targetGain));
      }
    });
  };

  const detachAudioEntry = (key: string) => {
    const entry = audioNodesRef.current.get(key);
    if (!entry) return;
    audioNodesRef.current.delete(key);

    try { entry.source?.disconnect(); } catch {}
    try { entry.gainNode?.disconnect(); } catch {}
    entry.source = null;
    entry.gainNode = null;
    try { entry.el.pause(); } catch {}
    try { entry.track.detach(entry.el); } catch {}
    try {
      entry.el.srcObject = null;
      entry.el.load();
    } catch {}
    try { entry.el.remove(); } catch {}
  };

  const cleanupAllAudioEntries = () => {
    Array.from(audioNodesRef.current.keys()).forEach((k) => detachAudioEntry(k));
    audioNodesRef.current.clear();
  };

  const cleanupParticipantAudio = (identity: string, screenAudioOnly = false) => {
    const keys: string[] = [];
    audioNodesRef.current.forEach((entry, key) => {
      if (entry.participantIdentity === identity && (!screenAudioOnly || entry.isScreenAudio)) {
        keys.push(key);
      }
    });
    keys.forEach((k) => detachAudioEntry(k));
  };

  const attachRemoteAudioTrack = (
    track: RemoteTrack,
    pub: RemoteTrackPublication,
    participant: RemoteParticipant,
  ) => {
    const isScreenAudio = pub.source === Track.Source.ScreenShareAudio;
    const key = `${participant.identity}:${isScreenAudio ? 'screen_audio' : 'mic'}:${track.sid || pub.trackSid || 'default'}`;
    if (audioNodesRef.current.has(key)) return;

    // Detach any prior track under the exact same logical slot (avoid duplicate audio).
    const existingKeys: string[] = [];
    audioNodesRef.current.forEach((entry, k) => {
      if (entry.participantIdentity === participant.identity && entry.isScreenAudio === isScreenAudio) {
        existingKeys.push(k);
      }
    });
    existingKeys.forEach((k) => detachAudioEntry(k));

    const el = track.attach();
    el.style.display = 'none';
    el.autoplay = true;
    el.muted = false;
    el.volume = 1;
    el.setAttribute('playsinline', 'true');
    document.body.appendChild(el);

    let source: MediaStreamAudioSourceNode | null = null;
    let gainNode: GainNode | null = null;
    const ctx = getOrCreateAudioContext();
    const mst = track.mediaStreamTrack;

    if (ctx && mst) {
      try {
        const stream = new MediaStream([mst]);
        source = ctx.createMediaStreamSource(stream);
        gainNode = ctx.createGain();
        // Start silent on Web Audio bus so <audio> & Web Audio NEVER play simultaneously.
        gainNode.gain.value = 0;
        source.connect(gainNode);
        gainNode.connect(compressorNodeRef.current ?? ctx.destination);
      } catch {
        // Graceful fallback to element volume (0..1) if Web Audio graph is blocked.
        source = null;
        gainNode = null;
      }
    }

    // Always route <audio> element to the selected output device (<= 100% uses native <audio>).
    const outDevice = useVoiceStore.getState().selectedAudioOutputId;
    if (outDevice) void setElementSinkId(el, outDevice);

    el.play().catch(() => {});
    console.info('[LiteCord Voice] attached remote audio track', {
      participant: participant.identity,
      isScreenAudio,
      trackSid: track.sid || pub.trackSid || null,
    });

    audioNodesRef.current.set(key, {
      key,
      participantIdentity: participant.identity,
      isScreenAudio,
      track,
      el,
      source,
      gainNode,
    });
    applyAllAudioGains();
  };

  // Zero hidden decoders: disable unwatched ScreenShare video & ScreenShareAudio (no SDP renegotiation!).
  const syncRemotePublicationEnabling = (room: Room) => {
    const appState = useAppStore.getState();
    const vs = useVoiceStore.getState();
    const globallyDeafened = Boolean(appState.activeCall?.deafened || vs.serverDeafened);
    const docHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';

    room.remoteParticipants.forEach((participant: RemoteParticipant) => {
      const watchingThis = vs.spotlightIdentity === participant.identity;

      const scrPub = participant.getTrackPublication(Track.Source.ScreenShare) as RemoteTrackPublication | undefined;
      if (scrPub && typeof scrPub.setEnabled === 'function') {
        const wantVideo = watchingThis && !docHidden;
        if (scrPub.isEnabled !== wantVideo) {
          scrPub.setEnabled(wantVideo);
        }
      }

      const scrAudPub = participant.getTrackPublication(Track.Source.ScreenShareAudio) as RemoteTrackPublication | undefined;
      if (scrAudPub && typeof scrAudPub.setEnabled === 'function') {
        const wantAudio =
          !globallyDeafened && (vs.spotlightIdentity === null || watchingThis);
        if (scrAudPub.isEnabled !== wantAudio) {
          scrAudPub.setEnabled(wantAudio);
        }
        if (wantAudio && scrAudPub.track) {
          attachRemoteAudioTrack(scrAudPub.track as RemoteTrack, scrAudPub, participant);
        } else if (!wantAudio) {
          cleanupParticipantAudio(participant.identity, true);
        }
      }

      // Pause remote camera decode cleanly while window/tab is hidden; adaptiveStream handles visible sizing.
      const camPub = participant.getTrackPublication(Track.Source.Camera) as RemoteTrackPublication | undefined;
      if (camPub && typeof camPub.setEnabled === 'function') {
        const wantCam = !docHidden;
        if (camPub.isEnabled !== wantCam) {
          camPub.setEnabled(wantCam);
        }
      }
    });
  };

  const destroyKrispNow = async () => {
    const proc = krispRef.current;
    const track = krispTrackRef.current;
    krispRef.current = null;
    krispTrackRef.current = null;
    if (proc) {
      try { await proc.setEnabled(false); } catch {}
    }
    if (track) {
      try { await track.stopProcessor(); } catch {}
    }
    if (proc) {
      try { await proc.destroy(); } catch {}
    }
  };

  const enqueueDestroyKrisp = () => {
    krispGenRef.current += 1;
    krispQueueRef.current = krispQueueRef.current
      .then(destroyKrispNow, destroyKrispNow)
      .catch(() => {});
    return krispQueueRef.current;
  };

  const syncKrisp = (room: Room | null) => {
    const appState = useAppStore.getState();
    const vs = useVoiceStore.getState();
    const hasActiveSession =
      Boolean(room) &&
      vs.connectionState === 'connected' &&
      Boolean(appState.activeCall?.channelId);
    const shouldEnable =
      hasActiveSession &&
      appState.krispEnabled &&
      !appState.potatoMode;

    if (!shouldEnable || !room) {
      const myGen = ++krispGenRef.current;
      krispQueueRef.current = krispQueueRef.current
        .then(async () => {
          await destroyKrispNow();
          if (myGen !== krispGenRef.current) return;
          if (room && hasActiveSession) {
            const latestApp = useAppStore.getState();
            const pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
            const track = pub?.track as LocalAudioTrack | undefined;
            if (track?.mediaStreamTrack?.applyConstraints) {
              await track.mediaStreamTrack
                .applyConstraints({
                  noiseSuppression: false,
                  echoCancellation: latestApp.echoCancellation,
                  autoGainControl: readAutoGainPreference(),
                })
                .catch(() => {});
            }
          }
          if (myGen !== krispGenRef.current) return;
          useVoiceStore.getState().setNoiseSuppressionMode('off');
        })
        .catch(() => {});
      return;
    }

    const pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
    const track = pub?.track as LocalAudioTrack | undefined;
    if (!track) {
      return;
    }
    if (krispRef.current && krispTrackRef.current === track) {
      if (vs.noiseSuppressionMode !== 'krisp') {
        useVoiceStore.getState().setNoiseSuppressionMode('krisp');
      }
      return;
    }

    const myGen = ++krispGenRef.current;
    const activateWebRtcFallback = async (fallbackTrack: LocalAudioTrack) => {
      await destroyKrispNow();
      if (myGen !== krispGenRef.current) return;
      const latestPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
      const latestTrack = (latestPub?.track as LocalAudioTrack | undefined) ?? fallbackTrack;
      if (latestTrack?.mediaStreamTrack?.applyConstraints) {
        await latestTrack.mediaStreamTrack
          .applyConstraints({
            noiseSuppression: !useAppStore.getState().potatoMode,
            echoCancellation: useAppStore.getState().echoCancellation,
            autoGainControl: readAutoGainPreference(),
          })
          .catch(() => {});
      }
      if (myGen !== krispGenRef.current) return;
      useVoiceStore.getState().setNoiseSuppressionMode('webrtc');
      if (!webrtcFallbackToastShownRef.current) {
        webrtcFallbackToastShownRef.current = true;
        useAppStore.getState().addToast('Noise suppression active (built-in WebRTC filter)');
      }
    };

    krispQueueRef.current = krispQueueRef.current
      .then(async () => {
        try {
          await destroyKrispNow();
          if (myGen !== krispGenRef.current) return;
          const mod = await import('@livekit/krisp-noise-filter');
          if (myGen !== krispGenRef.current) return;
          if (!mod.isKrispNoiseFilterSupported()) {
            await activateWebRtcFallback(track);
            return;
          }

          const latestPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
          const latestTrack = latestPub?.track as LocalAudioTrack | undefined;
          if (!latestTrack || myGen !== krispGenRef.current) return;

          // Disable browser noiseSuppression before activating Krisp to prevent double-suppression robotic buzz.
          if (latestTrack.mediaStreamTrack?.applyConstraints) {
            await latestTrack.mediaStreamTrack
              .applyConstraints({
                noiseSuppression: false,
                echoCancellation: useAppStore.getState().echoCancellation,
                autoGainControl: readAutoGainPreference(),
              })
              .catch(() => {});
          }

          const proc = mod.KrispNoiseFilter({
            quality: 'medium',
          }) as unknown as KrispLikeProcessor;

          if (myGen !== krispGenRef.current) {
            await proc.destroy().catch(() => {});
            return;
          }
          krispRef.current = proc;
          krispTrackRef.current = latestTrack;
          await (latestTrack as unknown as { setProcessor: (p: unknown) => Promise<void> }).setProcessor(proc);
          if (myGen !== krispGenRef.current) {
            await destroyKrispNow();
            return;
          }
          const enabledRes = await proc.setEnabled(true);
          if (enabledRes === false) {
            throw new Error('Krisp noise filter could not be enabled');
          }
          if (myGen !== krispGenRef.current) {
            await destroyKrispNow();
            return;
          }
          useVoiceStore.getState().setNoiseSuppressionMode('krisp');
        } catch (err) {
          console.warn('[LiteCord] Krisp noise filter unavailable, falling back to WebRTC DSP:', err);
          if (myGen === krispGenRef.current) {
            await activateWebRtcFallback(track);
          }
        }
      })
      .catch(() => {});
  };

  const tryEnableMic = async (room: Room, notifyToast = false): Promise<boolean> => {
    const vs = useVoiceStore.getState();
    const appState = useAppStore.getState();
    const publishOpts = micPublishOptions(appState.stereoMusicMode);

    const attemptEnable = async (withSavedDevice: boolean) => {
      const savedId = withSavedDevice ? vs.selectedAudioInputId : null;
      const latestApp = useAppStore.getState();
      await room.localParticipant.setMicrophoneEnabled(
        true,
        {
          deviceId: savedId || undefined,
          echoCancellation: latestApp.echoCancellation,
          noiseSuppression: shouldUseBrowserNs(),
          autoGainControl: readAutoGainPreference(),
        },
        publishOpts,
      );
      const micPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
      console.info('[LiteCord Voice] local microphone published', {
        trackSid: micPub?.trackSid ?? null,
        muted: Boolean(micPub?.isMuted),
      });
    };

    try {
      await attemptEnable(Boolean(vs.selectedAudioInputId));
    } catch (firstErr) {
      const errName = firstErr instanceof Error ? firstErr.name : '';
      const errMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      const isMissingDevice =
        errName === 'NotFoundError' ||
        errName === 'OverconstrainedError' ||
        /requested device not found|notfound|constraint/i.test(errMsg);

      if (isMissingDevice && vs.selectedAudioInputId) {
        vs.setSelectedAudioInputId(null);
        try {
          await attemptEnable(false);
        } catch (fallbackErr) {
          const msg = fallbackErr instanceof Error ? fallbackErr.message : 'Microphone unavailable.';
          useVoiceStore.getState().setMicError(msg);
          if (notifyToast) useAppStore.getState().addToast(`Mic warning: ${msg}`);
          return false;
        }
      } else {
        useVoiceStore.getState().setMicError(errMsg || 'Microphone permission denied.');
        if (notifyToast) useAppStore.getState().addToast(`Mic warning: ${errMsg}`);
        return false;
      }
    }

    useVoiceStore.getState().setMicError(null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('lc:devices-refresh'));
    }
    syncKrisp(room);
    syncParticipantsFromRoom(room);
    return true;
  };

  // Connect & manage LiveKit Room lifecycle — strictly scoped to [activeCallChannelId, retryNonce]!
  useEffect(() => {
    if (!activeCallChannelId) return;
    let cancelled = false;
    connectedOnceRef.current = false;
    rtpPrevRef.current.clear();
    lastSpeakerIdsRef.current = [];

    const appStoreInit = useAppStore.getState();
    lastAppliedEchoRef.current = { channelId: activeCallChannelId, value: appStoreInit.echoCancellation };
    lastAppliedStereoRef.current = { channelId: activeCallChannelId, value: appStoreInit.stereoMusicMode };

    let gestureRemoved = false;
    const removeGestureListeners = () => {
      if (gestureRemoved) return;
      gestureRemoved = true;
      window.removeEventListener('pointerdown', resumeAudioCtxOnGesture);
      window.removeEventListener('keydown', resumeAudioCtxOnGesture);
    };

    const resumeAudioCtxOnGesture = () => {
      const ctx = audioCtxRef.current;
      const room = roomRef.current;
      let resumedFromSuspended = false;

      if (ctx && ctx.state === 'suspended') {
        resumedFromSuspended = true;
        void ctx
          .resume()
          .then(() => {
            applyAllAudioGains();
            const curCtx = audioCtxRef.current;
            const curRoom = roomRef.current;
            if ((!curCtx || curCtx.state === 'running') && (!curRoom || curRoom.canPlaybackAudio)) {
              removeGestureListeners();
            }
          })
          .catch(() => {});
      }

      if (room && !room.canPlaybackAudio) {
        void room
          .startAudio()
          .then(() => {
            const curCtx = audioCtxRef.current;
            if (!curCtx || curCtx.state === 'running') {
              removeGestureListeners();
            }
          })
          .catch(() => {});
      }

      if (resumedFromSuspended) {
        applyAllAudioGains();
      } else if ((!ctx || ctx.state === 'running') && (!room || room.canPlaybackAudio)) {
        removeGestureListeners();
      }
    };

    window.addEventListener('pointerdown', resumeAudioCtxOnGesture, { passive: true });
    window.addEventListener('keydown', resumeAudioCtxOnGesture, { passive: true });

    const onVisibilityChange = () => {
      const room = roomRef.current;
      if (room && !cancelled) {
        syncRemotePublicationEnabling(room);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const teardownSession = () => {
      stopOutgoingRingIfActive();
      cleanupAllAudioEntries();
      void enqueueDestroyKrisp();
      closeAudioContext();
      rtpPrevRef.current.clear();
    };

    const onPageHide = () => {
      stopOutgoingRingIfActive();
      emitCallLeaveSignal();
    };
    window.addEventListener('pagehide', onPageHide, true);

    const connect = async () => {
      if (!isSupabaseConfigured()) {
        useVoiceStore.getState().setConnectionState('error', 'Supabase backend is not configured.');
        useAppStore.getState().setCallConnectionLabel('Error');
        return;
      }

      try {
        useVoiceStore.getState().setConnectionState('connecting', null);
        useAppStore.getState().setCallConnectionLabel('Connecting…');

        // Start warming AudioContext immediately in parallel with token fetch for faster join.
        getOrCreateAudioContext();
        const tok = (await fetchLiveKitToken(activeCallChannelId)) as ExtendedLiveKitTokenResponse;
        if (cancelled) return;

        const curPrefs = useVoiceStore.getState();
        const curApp = useAppStore.getState();
        const useH264 = prefersHardwareH264();
        const initialStreamCfg = encodingForQuality(curPrefs.streamQuality);

        const room = new Room({
          adaptiveStream: {
            pixelDensity: curApp.potatoMode ? 1 : 'screen',
            pauseVideoInBackground: true,
          },
          dynacast: true,
          singlePeerConnection: true,
          stopLocalTrackOnUnpublish: true,
          audioCaptureDefaults: {
            echoCancellation: curApp.echoCancellation,
            noiseSuppression: !(curApp.krispEnabled && !curApp.potatoMode) && !curApp.potatoMode,
            autoGainControl: readAutoGainPreference(),
            deviceId: curPrefs.selectedAudioInputId || undefined,
          },
          videoCaptureDefaults: {
            resolution: curApp.potatoMode ? VideoPresets.h360.resolution : VideoPresets.h720.resolution,
            deviceId: curPrefs.selectedCameraId || undefined,
          },
          publishDefaults: {
            ...micPublishOptions(curApp.stereoMusicMode),
            videoCodec: useH264 ? 'h264' : 'vp8',
            backupCodec: useH264 ? { codec: 'vp8' } : false,
            ...(useH264 ? { backupCodecPolicy: BackupCodecPolicy.REGRESSION } : {}),
            degradationPreference: initialStreamCfg.degradationPreference,
            screenShareEncoding: {
              maxBitrate: initialStreamCfg.maxBitrate,
              maxFramerate: initialStreamCfg.maxFramerate,
            },
          },
        });

        const refresh = () => {
          if (!cancelled) syncParticipantsFromRoom(room);
        };

        room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
          if (cancelled) return;
          const nextIds = speakers.map((p) => p.identity);
          if (!sameStringArray(lastSpeakerIdsRef.current, nextIds)) {
            lastSpeakerIdsRef.current = nextIds;
            useAppStore.getState().setActiveSpeakers(nextIds);
          }
          refresh();
        });

        room.on(RoomEvent.ParticipantConnected, () => {
          hadRemoteParticipantRef.current = true;
          stopOutgoingRingIfActive();
          playSfx('user_joined_vc');
          refresh();
        });

        room.on(RoomEvent.ParticipantDisconnected, (p) => {
          cleanupParticipantAudio(p.identity);
          if (useVoiceStore.getState().spotlightIdentity === p.identity) {
            useVoiceStore.getState().setSpotlightIdentity(null);
          }
          playSfx('user_left_vc');
          refresh();
        });

        room.on(RoomEvent.LocalTrackPublished, (pub) => {
          if (pub.source === Track.Source.Microphone) {
            syncKrisp(room);
          }
          refresh();
        });

        room.on(RoomEvent.LocalTrackUnpublished, (pub) => {
          if (pub.source === Track.Source.Microphone && krispTrackRef.current === pub.track) {
            void enqueueDestroyKrisp();
            useVoiceStore.getState().setNoiseSuppressionMode('off');
          }
          refresh();
        });

        room.on(RoomEvent.TrackMuted, refresh);
        room.on(RoomEvent.TrackUnmuted, refresh);
        room.on(RoomEvent.TrackPublished, (pub, participant) => {
          if (pub.source === Track.Source.ScreenShare && participant.identity !== room.localParticipant.identity) {
            playSfx('stream_start');
            // Disable immediately until the user clicks "Watch Stream" (zero hidden decode CPU).
            syncRemotePublicationEnabling(room);
          }
          refresh();
        });

        room.on(RoomEvent.Reconnecting, () => {
          useVoiceStore.getState().setConnectionState('reconnecting', 'Reconnecting to voice server…');
          useAppStore.getState().setCallConnectionLabel('Reconnecting…');
        });

        room.on(RoomEvent.Reconnected, () => {
          useVoiceStore.getState().setConnectionState('connected', null);
          useAppStore.getState().setCallConnectionLabel('Voice Connected');
          syncRemotePublicationEnabling(room);
          syncKrisp(room);
          refresh();
        });

        room.on(RoomEvent.Disconnected, (reason) => {
          stopOutgoingRingIfActive();
          emitCallLeaveSignal();
          teardownSession();
          if (!cancelled) {
            useVoiceStore.getState().setConnectionState('idle', null);
            useAppStore.getState().setCallConnectionLabel('Disconnected');
            useAppStore.getState().leaveCall();
            if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
              useAppStore.getState().addToast('You were disconnected from voice by a moderator.');
            }
          }
        });

        room.on(RoomEvent.DataReceived, (payload, _participant, _kind, topic) => {
          try {
            const text = new TextDecoder().decode(payload);
            const msg = JSON.parse(text) as {
              type?: unknown;
              targetChannelId?: unknown;
              targetUserId?: unknown;
              deafened?: unknown;
            };
            if (!msg || typeof msg !== 'object') return;
            if (topic !== 'litecord:mod') {
              return;
            }

            if (msg.type === 'litecord:disconnect') {
              if (typeof msg.targetUserId === 'string' && msg.targetUserId !== room.localParticipant.identity) {
                return;
              }
              useAppStore.getState().leaveCall();
              useAppStore.getState().addToast('You were disconnected from voice by a moderator.');
              return;
            }

            if (msg.type === 'litecord:move' && typeof msg.targetChannelId === 'string') {
              const cur = useAppStore.getState();
              const targetId = msg.targetChannelId.trim();
              if (!targetId || targetId === cur.activeCall?.channelId) return;
              const targetCh = cur.channels.find((c) => c.id === targetId);
              const targetName = targetCh?.name || 'Voice Channel';
              cur.addToast(`Moved to ${targetName} by a moderator`);
              cur.joinVoiceChannel(targetId, targetName);
              return;
            }

            if (msg.type === 'litecord:server_deafen') {
              if (typeof msg.targetUserId === 'string' && msg.targetUserId !== room.localParticipant.identity) {
                return;
              }
              const nextDeaf = Boolean(msg.deafened);
              useVoiceStore.getState().setServerDeafened(nextDeaf);
              applyAllAudioGains();
              syncRemotePublicationEnabling(room);
              if (nextDeaf) {
                enqueueMicOp(async () => {
                  await room.localParticipant.setMicrophoneEnabled(false);
                });
                useAppStore.getState().addToast('You were server deafened by a moderator');
              } else {
                useAppStore.getState().addToast('Server deafen removed');
              }
              refresh();
            }
          } catch {
            // Ignore malformed data packets.
          }
        });

        room.on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
          if (track.kind === Track.Kind.Audio) {
            const isScreenAudio = pub.source === Track.Source.ScreenShareAudio;
            if (isScreenAudio) {
              const vs = useVoiceStore.getState();
              const appNow = useAppStore.getState();
              const globallyDeafened = Boolean(appNow.activeCall?.deafened || vs.serverDeafened);
              const wantStreamAudio =
                !globallyDeafened &&
                (vs.spotlightIdentity === null || vs.spotlightIdentity === participant.identity);
              if (typeof pub.setEnabled === 'function') pub.setEnabled(wantStreamAudio);
              if (wantStreamAudio) {
                attachRemoteAudioTrack(track as RemoteTrack, pub, participant);
              }
            } else {
              attachRemoteAudioTrack(track as RemoteTrack, pub, participant);
            }
          } else if (pub.source === Track.Source.ScreenShare) {
            playSfx('stream_start');
            const watchingThis = useVoiceStore.getState().spotlightIdentity === participant.identity;
            if (typeof pub.setEnabled === 'function') {
              pub.setEnabled(watchingThis && document.visibilityState !== 'hidden');
            }
          } else if (pub.source === Track.Source.Camera && typeof pub.setEnabled === 'function') {
            pub.setEnabled(document.visibilityState !== 'hidden');
          }
          refresh();
        });

        room.on(RoomEvent.TrackUnsubscribed, (track, pub, participant) => {
          if (track.kind === Track.Kind.Audio) {
            const keys: string[] = [];
            audioNodesRef.current.forEach((entry, k) => {
              if (
                entry.track === track ||
                (entry.participantIdentity === participant.identity &&
                  entry.isScreenAudio === (pub.source === Track.Source.ScreenShareAudio))
              ) {
                keys.push(k);
              }
            });
            keys.forEach((k) => detachAudioEntry(k));
          }
          try {
            track.detach().forEach((el) => {
              try { el.pause(); } catch {}
              try {
                el.srcObject = null;
                el.load();
              } catch {}
              try { el.remove(); } catch {}
            });
          } catch {}
          if (
            pub.source === Track.Source.ScreenShare &&
            useVoiceStore.getState().spotlightIdentity === participant.identity
          ) {
            useVoiceStore.getState().setSpotlightIdentity(null);
          }
          refresh();
        });

        await room.connect(tok.wsUrl, tok.token, {
          autoSubscribe: true,
          peerConnectionTimeout: 10_000,
        });
        if (cancelled) {
          room.removeAllListeners();
          await room.disconnect();
          return;
        }

        roomRef.current = room;
        connectedOnceRef.current = true;

        const inferredKind: VoiceChannelKind =
          tok.channelKind ??
          ((useAppStore.getState().channels.find((c) => c.id === activeCallChannelId)?.kind as string) === 'stage'
            ? 'stage'
            : 'voice');

        useVoiceStore.getState().setRoomName(tok.roomName);
        useVoiceStore.getState().setChannelKind(inferredKind);
        useVoiceStore
          .getState()
          .setStageRole(tok.stageRole ?? (inferredKind === 'stage' ? (tok.canSpeak ? 'speaker' : 'audience') : null));
        useVoiceStore.getState().setPermissions(Boolean(tok.canSpeak), Boolean(tok.canStream));
        useVoiceStore.getState().setConnectionState('connected', null);
        useAppStore.getState().setCallConnectionLabel('Voice Connected');

        // Render participant tiles instantaneously right after connect & unlock remote audio playback.
        void room.startAudio().catch(() => {});
        syncParticipantsFromRoom(room);

        // Kick off microphone activation immediately without waiting on invites, SFX, or output device switching.
        const liveApp = useAppStore.getState();
        const shouldMicOn =
          Boolean(tok.canSpeak) &&
          !liveApp.activeCall?.muted &&
          !liveApp.activeCall?.deafened &&
          !useVoiceStore.getState().serverDeafened &&
          (liveApp.voiceMode === 'vad' || liveApp.pttActive);

        if (shouldMicOn) {
          enqueueMicOp(async () => {
            if (!cancelled && roomRef.current === room) {
              await tryEnableMic(room, true);
            }
          });
        }

        if (curPrefs.selectedAudioOutputId) {
          void room.switchActiveDevice('audiooutput', curPrefs.selectedAudioOutputId).catch(() => {});
        }

        syncRemotePublicationEnabling(room);
        playSfx('vc_join');

        // Start outgoing ringtone & broadcast call invite for DM / Group DM calls (non-blocking, post-connect!)
        const dmItem = liveApp.dms.find((d) => d.id === activeCallChannelId) ?? null;
        const hasRemoteNow = room.remoteParticipants.size > 0;
        hadRemoteParticipantRef.current = hasRemoteNow;

        if (dmItem) {
          const selfId = liveApp.authUserId || room.localParticipant.identity;
          const selfProf = selfId ? liveApp.usersById[selfId] : undefined;
          const callerName =
            selfProf?.displayName ||
            liveApp.remoteProfile?.display_name ||
            liveApp.remoteProfile?.username ||
            room.localParticipant.name ||
            'Someone';
          const meta = {
            channelId: activeCallChannelId,
            isGroup: dmItem.isGroup,
            callerId: selfId,
            callerName,
            callerInitials:
              selfProf?.initials || callerName.trim().slice(0, 2).toUpperCase() || '?',
            callerColor: selfProf?.avatarColor || '#4F7DF3',
            memberIds: dmItem.memberIds,
          };
          callInviteMetaRef.current = meta;

          if (!hasRemoteNow) {
            callInviteSentForRef.current = activeCallChannelId;
            broadcastCallInvite({ type: 'ring', ...meta });
            liveApp.setOngoingCallForChannel(activeCallChannelId, {
              channelId: activeCallChannelId,
              participants: [selfId],
              startedAt: Date.now(),
            });
            if (!dmItem.isGroup && liveApp.viewMode === 'dms') {
              outgoingRingActiveRef.current = true;
              startOutgoingRingtone();
              outgoingRingTimerRef.current = window.setTimeout(() => {
                stopOutgoingRingIfActive();
              }, 45_000);
            }
          }
        }
      } catch (err) {
        teardownSession();
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Failed to connect to LiveKit voice server.';
          useVoiceStore.getState().setConnectionState('error', msg);
          useAppStore.getState().setCallConnectionLabel('Connection Failed');
        }
      }
    };

    void connect();

    // Poll real WebRTC stats every 4 seconds (per-SSRC Map, singlePeerConnection-safe, paused when hidden)
    const statsTimer = window.setInterval(async () => {
      const room = roomRef.current;
      if (!room || cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      try {
        const pcMgr = (
          room.engine as unknown as {
            pcManager?: {
              subscriber?: { getStats?: () => Promise<RTCStatsReport> };
              publisher?: { getStats?: () => Promise<RTCStatsReport> };
            };
          }
        )?.pcManager;

        let rttMs: number | null = null;
        let maxJitterMs: number | null = null;
        let totalDRecv = 0;
        let totalDLost = 0;
        let totalDBytes = 0;
        let maxDSec = 0;
        let fallbackRecv = 0;
        let fallbackLost = 0;
        let sawDelta = false;
        let audioCodecMime: string | null = null;
        let videoCodec: string | null = null;
        const seenKeys = new Set<string>();

        const inspectReport = (report: RTCStatsReport, prefix: string) => {
          const codecMimeById = new Map<string, string>();
          report.forEach((stat) => {
            if (stat.type === 'codec' && typeof stat.id === 'string' && typeof stat.mimeType === 'string') {
              codecMimeById.set(stat.id, stat.mimeType);
            }
          });

          report.forEach((stat) => {
            if (
              rttMs === null &&
              stat.type === 'candidate-pair' &&
              stat.state === 'succeeded' &&
              stat.nominated !== false &&
              typeof stat.currentRoundTripTime === 'number'
            ) {
              rttMs = Math.round(stat.currentRoundTripTime * 1000);
            }

            if (stat.type === 'inbound-rtp' && (stat.kind === 'audio' || stat.mediaType === 'audio')) {
              if (typeof stat.jitter === 'number') {
                const j = Math.round(stat.jitter * 1000 * 10) / 10;
                maxJitterMs = maxJitterMs === null ? j : Math.max(maxJitterMs, j);
              }
              const statKey = `${prefix}:${typeof stat.id === 'string' ? stat.id : String(stat.ssrc ?? 'audio')}`;
              seenKeys.add(statKey);

              const recv = typeof stat.packetsReceived === 'number' ? stat.packetsReceived : 0;
              const lost = typeof stat.packetsLost === 'number' ? stat.packetsLost : 0;
              const bytes = typeof stat.bytesReceived === 'number' ? stat.bytesReceived : 0;
              const ts = typeof stat.timestamp === 'number' ? stat.timestamp : Date.now();

              const prev = rtpPrevRef.current.get(statKey);
              if (prev && ts > prev.timestampMs) {
                const dRecv = Math.max(0, recv - prev.packetsReceived);
                const dLost = Math.max(0, lost - prev.packetsLost);
                const dBytes = Math.max(0, bytes - prev.bytesReceived);
                const dSec = (ts - prev.timestampMs) / 1000;
                totalDRecv += dRecv;
                totalDLost += dLost;
                totalDBytes += dBytes;
                if (dSec > maxDSec) maxDSec = dSec;
                sawDelta = true;
              } else {
                fallbackRecv += recv;
                fallbackLost += Math.max(0, lost);
              }
              rtpPrevRef.current.set(statKey, {
                packetsReceived: recv,
                packetsLost: lost,
                bytesReceived: bytes,
                timestampMs: ts,
              });

              if (!audioCodecMime && typeof stat.codecId === 'string' && codecMimeById.has(stat.codecId)) {
                audioCodecMime = codecMimeById.get(stat.codecId) ?? null;
              }
            }

            if (
              !audioCodecMime &&
              stat.type === 'outbound-rtp' &&
              (stat.kind === 'audio' || stat.mediaType === 'audio')
            ) {
              if (typeof stat.codecId === 'string' && codecMimeById.has(stat.codecId)) {
                audioCodecMime = codecMimeById.get(stat.codecId) ?? null;
              }
            }

            if (
              !videoCodec &&
              (stat.type === 'inbound-rtp' || stat.type === 'outbound-rtp') &&
              (stat.kind === 'video' || stat.mediaType === 'video')
            ) {
              if (typeof stat.codecId === 'string' && codecMimeById.has(stat.codecId)) {
                videoCodec = formatCodecLabel(codecMimeById.get(stat.codecId));
              }
            }
          });
        };

        if (pcMgr?.subscriber?.getStats) {
          const subReport = await pcMgr.subscriber.getStats();
          inspectReport(subReport, 'sub');
        }
        // Under singlePeerConnection: true, subscriber can be undefined or stats live on publisher.
        if (pcMgr?.publisher?.getStats && (!pcMgr.subscriber || rttMs === null || !audioCodecMime || !videoCodec || seenKeys.size === 0)) {
          const pubReport = await pcMgr.publisher.getStats();
          inspectReport(pubReport, 'pub');
        }

        // Prune gone SSRCs so the Map stays tiny.
        rtpPrevRef.current.forEach((_v, key) => {
          if (!seenKeys.has(key)) rtpPrevRef.current.delete(key);
        });

        let packetLossPct: number | null = null;
        if (sawDelta) {
          const denom = totalDRecv + totalDLost;
          packetLossPct = denom > 0 ? Math.round((totalDLost / denom) * 1000) / 10 : 0;
        } else if (fallbackRecv + fallbackLost > 0) {
          packetLossPct = Math.round((fallbackLost / (fallbackRecv + fallbackLost)) * 1000) / 10;
        }
        const totalAudioKbps = sawDelta && maxDSec > 0 && totalDBytes > 0 ? (totalDBytes * 8) / 1000 / maxDSec : null;
        const audioCodec = formatCodecLabel(audioCodecMime ?? undefined, totalAudioKbps);

        if (!cancelled) {
          useVoiceStore.getState().setRtcStats({
            rttMs,
            jitterMs: maxJitterMs,
            packetLossPct,
            codec: audioCodec,
            videoCodec,
          });
          if (rttMs !== null) {
            useAppStore.getState().setPingSample(rttMs, maxJitterMs ?? 0, packetLossPct ?? 0);
          }
        }
      } catch {
        // Ignore transient getStats errors during reconnect/disconnect.
      }
    }, 4000);

    return () => {
      cancelled = true;
      window.clearInterval(statsTimer);
      window.removeEventListener('pagehide', onPageHide, true);
      removeGestureListeners();
      document.removeEventListener('visibilitychange', onVisibilityChange);

      stopOutgoingRingIfActive();
      emitCallLeaveSignal();

      const room = roomRef.current;
      roomRef.current = null;
      if (room) {
        room.removeAllListeners();
        try {
          room.localParticipant.trackPublications.forEach((pub) => {
            if (pub.track) {
              try { pub.track.stop(); } catch {}
            }
          });
        } catch {}
        void room.disconnect();
      }

      teardownSession();

      if (connectedOnceRef.current) {
        connectedOnceRef.current = false;
        playSfx('vc_leave');
      }

      lastSpeakerIdsRef.current = [];
      useAppStore.getState().setActiveSpeakers([]);
      localScreenActiveRef.current = false;
      localScreenInFlightRef.current = false;
      prevScreenSharingRef.current = false;
      useVoiceStore.getState().reset();
    };
  }, [activeCallChannelId, retryNonce]);

  // Dynamic echoCancellation update — zero Room reconnect! (KILL-01)
  useEffect(() => {
    const room = roomRef.current;
    if (!room || !activeCallChannelId) return;
    if (
      lastAppliedEchoRef.current.channelId === activeCallChannelId &&
      lastAppliedEchoRef.current.value === echoCancellation
    ) {
      return;
    }
    lastAppliedEchoRef.current = { channelId: activeCallChannelId, value: echoCancellation };

    const pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
    const mst = pub?.track?.mediaStreamTrack;
    if (!mst) return;

    void mst
      .applyConstraints({
        echoCancellation,
        noiseSuppression: shouldUseBrowserNs(),
        autoGainControl: readAutoGainPreference(),
      })
      .catch(() => {
        if (!room.localParticipant.isMicrophoneEnabled) return;
        enqueueMicOp(async () => {
          await room.localParticipant.setMicrophoneEnabled(false).catch(() => {});
          await tryEnableMic(room, false);
        });
      });
  }, [echoCancellation, activeCallChannelId]);

  // Dynamic stereoMusicMode update — republishes ONLY local mic track, zero Room reconnect! (KILL-01)
  useEffect(() => {
    const room = roomRef.current;
    if (!room || !activeCallChannelId) return;
    if (
      lastAppliedStereoRef.current.channelId === activeCallChannelId &&
      lastAppliedStereoRef.current.value === stereoMusicMode
    ) {
      return;
    }
    lastAppliedStereoRef.current = { channelId: activeCallChannelId, value: stereoMusicMode };

    if (!room.localParticipant.isMicrophoneEnabled) return;
    enqueueMicOp(async () => {
      await room.localParticipant.setMicrophoneEnabled(false).catch(() => {});
      await tryEnableMic(room, false);
    });
  }, [stereoMusicMode, activeCallChannelId]);

  // Sync mute, deafen, serverDeafen, stage canSpeak, PTT state, and live mic retry (serialized!)
  useEffect(() => {
    const room = roomRef.current;
    if (!room || !activeCallChannelId) return;

    applyAllAudioGains();
    syncRemotePublicationEnabling(room);

    const shouldEnableMic =
      canSpeak &&
      !activeCallMuted &&
      !activeCallDeafened &&
      !serverDeafened &&
      (voiceMode === 'vad' || pttActive);

    enqueueMicOp(async () => {
      if (roomRef.current !== room) return;
      if (shouldEnableMic) {
        await tryEnableMic(room, false);
      } else {
        await room.localParticipant
          .setMicrophoneEnabled(false)
          .then(() => syncParticipantsFromRoom(room))
          .catch(() => {});
      }
    });
  }, [
    activeCallChannelId,
    activeCallMuted,
    activeCallDeafened,
    serverDeafened,
    canSpeak,
    voiceMode,
    pttActive,
    micRetryNonce,
  ]);

  // Sync per-user 0–200% GainNode volume (up to 2.5x), local mutes, stream volume, deafen, and spotlight (+ ZERO hidden decoders!)
  useEffect(() => {
    applyAllAudioGains();
    const room = roomRef.current;
    if (room && activeCallChannelId) {
      syncRemotePublicationEnabling(room);
    }
  }, [
    activeCallChannelId,
    perUserVolume,
    localMutedUsers,
    streamVolume,
    spotlightIdentity,
    activeCallDeafened,
    serverDeafened,
  ]);

  // Sync camera enable/disable
  useEffect(() => {
    const room = roomRef.current;
    if (!room || !activeCallChannelId) return;
    if (activeCallCameraOn && !useVoiceStore.getState().canStream) {
      useAppStore.getState().addToast('Camera publishing is not allowed in this channel.');
      useAppStore.getState().toggleCamera();
      return;
    }
    const isPotato = useAppStore.getState().potatoMode;
    void room.localParticipant
      .setCameraEnabled(activeCallCameraOn, {
        deviceId: useVoiceStore.getState().selectedCameraId || undefined,
        resolution: isPotato ? VideoPresets.h360.resolution : VideoPresets.h720.resolution,
      })
      .then(() => syncParticipantsFromRoom(room))
      .catch((err) => {
        useAppStore
          .getState()
          .addToast(err instanceof Error ? `Camera error: ${err.message}` : 'Camera unavailable');
        if (useAppStore.getState().activeCall?.cameraOn) {
          useAppStore.getState().toggleCamera();
        }
      });
  }, [activeCallChannelId, activeCallCameraOn]);

  // Sync screen share — prevents double-share, reads live quality, treats picker Cancel as benign!
  useEffect(() => {
    const room = roomRef.current;
    if (!room || !activeCallChannelId) return;

    const wasSharing = prevScreenSharingRef.current;
    prevScreenSharingRef.current = activeCallScreenSharing;
    const cfg = encodingForQuality(useVoiceStore.getState().streamQuality);

    if (activeCallScreenSharing && !wasSharing) {
      if (localScreenActiveRef.current || localScreenInFlightRef.current) return;
      if (!useVoiceStore.getState().canStream) {
        useAppStore.getState().addToast('Screen sharing is not allowed in this channel.');
        useAppStore.getState().toggleScreenShare();
        return;
      }

      localScreenInFlightRef.current = true;
      const startShareWithOpts = (withAudio: boolean) =>
        room.localParticipant.setScreenShareEnabled(
          true,
          {
            resolution: cfg.resolution,
            audio: withAudio,
            ...(withAudio ? { systemAudio: 'include' } : {}),
            selfBrowserSurface: 'exclude',
            surfaceSwitching: 'include',
            preferCurrentTab: false,
            contentHint: cfg.contentHint,
          } as Parameters<typeof room.localParticipant.setScreenShareEnabled>[1],
          {
            simulcast: false,
            degradationPreference: cfg.degradationPreference,
            screenShareEncoding: {
              maxBitrate: cfg.maxBitrate,
              maxFramerate: cfg.maxFramerate,
            },
          },
        );

      void startShareWithOpts(true)
        .catch(async (firstErr) => {
          const name = firstErr instanceof Error ? firstErr.name : '';
          if (name === 'NotAllowedError' || name === 'AbortError') throw firstErr;
          // Fallback without audio if WebView2 rejects audio capture constraints
          useAppStore.getState().addToast('Sharing video (system audio not available on this source).');
          return startShareWithOpts(false);
        })
        .then(() => {
          localScreenInFlightRef.current = false;
          localScreenActiveRef.current = true;
          playSfx('stream_start');
          const pub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
          if (pub?.track?.mediaStreamTrack) {
            if ('contentHint' in pub.track.mediaStreamTrack) {
              pub.track.mediaStreamTrack.contentHint = cfg.contentHint;
            }
            pub.track.mediaStreamTrack.onended = () => {
              localScreenActiveRef.current = false;
              prevScreenSharingRef.current = false;
              if (useAppStore.getState().activeCall?.screenSharing) {
                useAppStore.getState().toggleScreenShare();
              }
              if (roomRef.current) {
                void roomRef.current.localParticipant.setScreenShareEnabled(false).catch(() => {});
                playSfx('stream_stop');
                syncParticipantsFromRoom(roomRef.current);
              }
            };
          }
          syncParticipantsFromRoom(room);
        })
        .catch((err) => {
          localScreenInFlightRef.current = false;
          localScreenActiveRef.current = false;
          prevScreenSharingRef.current = false;

          if (isBenignScreenShareCancel(err)) {
            useAppStore.getState().addToast('Screen share cancelled.');
          } else {
            const msg = err instanceof Error ? err.message : 'Screen share blocked.';
            useAppStore.getState().addToast(`Screen share: ${msg}`);
          }

          if (useAppStore.getState().activeCall?.screenSharing) {
            useAppStore.getState().toggleScreenShare();
          }
        });
    } else if (!activeCallScreenSharing && (wasSharing || localScreenActiveRef.current)) {
      const stopLocalScreenHard = async (targetRoom: Room) => {
        try {
          for (const source of [Track.Source.ScreenShare, Track.Source.ScreenShareAudio]) {
            const pub = targetRoom.localParticipant.getTrackPublication(source);
            if (pub?.track) {
              const mst = pub.track.mediaStreamTrack;
              try {
                await targetRoom.localParticipant.unpublishTrack(pub.track, true);
              } catch {}
              try {
                pub.track.stop();
              } catch {}
              try {
                mst?.stop();
              } catch {}
            }
          }
        } catch {}
        try {
          await targetRoom.localParticipant.setScreenShareEnabled(false);
        } catch {}
      };

      localScreenActiveRef.current = false;
      localScreenInFlightRef.current = false;
      void stopLocalScreenHard(room).finally(() => {
        playSfx('stream_stop');
        syncParticipantsFromRoom(room);
      });
    }
  }, [activeCallChannelId, activeCallScreenSharing]);

  // Apply quality preset adjustments (+ contentHint + degradationPreference!) to active screen share
  useEffect(() => {
    const room = roomRef.current;
    if (!room || !localScreenActiveRef.current) return;
    const pub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
    if (!pub?.track) return;
    const cfg = encodingForQuality(streamQuality);
    const mst = pub.track.mediaStreamTrack;
    if (mst) {
      if ('contentHint' in mst) {
        try { mst.contentHint = cfg.contentHint; } catch {}
      }
      if (cfg.resolution && typeof mst.applyConstraints === 'function') {
        void mst
          .applyConstraints({
            width: { ideal: cfg.resolution.width },
            height: { ideal: cfg.resolution.height },
            frameRate: { ideal: cfg.resolution.frameRate },
          })
          .catch(() => {});
      }
    }
    const sender = (pub.track as unknown as { sender?: RTCRtpSender }).sender;
    if (sender && typeof sender.getParameters === 'function' && typeof sender.setParameters === 'function') {
      try {
        const params = sender.getParameters();
        params.degradationPreference = cfg.degradationPreference;
        if (params.encodings && params.encodings.length > 0) {
          params.encodings[0].maxBitrate = cfg.maxBitrate;
          if (cfg.maxFramerate) params.encodings[0].maxFramerate = cfg.maxFramerate;
        }
        void sender.setParameters(params).catch(() => {});
      } catch {}
    }
  }, [streamQuality]);

  // Device switching: Audio Input
  useEffect(() => {
    const room = roomRef.current;
    if (!room) return;
    const targetId = selectedAudioInputId || 'default';
    if (targetId === 'default' && !room.localParticipant) return;
    void room.switchActiveDevice('audioinput', targetId).catch((err) => {
      if (selectedAudioInputId) {
        useAppStore
          .getState()
          .addToast(err instanceof Error ? `Mic switch failed: ${err.message}` : 'Could not switch microphone');
      }
    });
  }, [selectedAudioInputId]);

  // Device switching: Audio Output
  useEffect(() => {
    const room = roomRef.current;
    const targetId = selectedAudioOutputId || 'default';
    if (room) {
      void room.switchActiveDevice('audiooutput', targetId).catch(() => {});
    }
    if (selectedAudioOutputId && audioCtxRef.current) {
      void setElementSinkId(audioCtxRef.current, selectedAudioOutputId);
    }
    if (selectedAudioOutputId) {
      audioNodesRef.current.forEach((entry) => {
        void setElementSinkId(entry.el, selectedAudioOutputId);
      });
    }
  }, [selectedAudioOutputId]);

  // Device switching: Camera
  useEffect(() => {
    const room = roomRef.current;
    if (!room || !selectedCameraId) return;
    void room.switchActiveDevice('videoinput', selectedCameraId).catch((err) => {
      useAppStore
        .getState()
        .addToast(err instanceof Error ? `Camera switch failed: ${err.message}` : 'Could not switch camera');
    });
  }, [selectedCameraId]);

  // Device hot-swap recovery (USB/Bluetooth headset plug/unplug mid-call)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) return;
    let debounceTimer: number | null = null;
    const handleDeviceChange = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        void (async () => {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const room = roomRef.current;
            if (!room) return;
            const audioInputs = devices.filter((d) => d.kind === 'audioinput');
            const audioOutputs = devices.filter((d) => d.kind === 'audiooutput');
            const { selectedAudioInputId: curIn, selectedAudioOutputId: curOut } = useVoiceStore.getState();

            if (curIn && curIn !== 'default' && !audioInputs.some((d) => d.deviceId === curIn)) {
              const fallbackIn = audioInputs[0]?.deviceId || 'default';
              useVoiceStore.getState().setSelectedAudioInputId(fallbackIn === 'default' ? null : fallbackIn);
              await room.switchActiveDevice('audioinput', fallbackIn).catch(() => {});
              useAppStore.getState().addToast('Microphone changed — switched to default audio input.');
            }
            if (curOut && curOut !== 'default' && !audioOutputs.some((d) => d.deviceId === curOut)) {
              const fallbackOut = audioOutputs[0]?.deviceId || 'default';
              useVoiceStore.getState().setSelectedAudioOutputId(fallbackOut === 'default' ? null : fallbackOut);
              await room.switchActiveDevice('audiooutput', fallbackOut).catch(() => {});
            }
          } catch {}
        })();
      }, 350);
    };
    navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
    };
  }, []);

  // Optional lazy Krisp Noise Suppression (serialized teardown/init; also hooked on LocalTrackPublished!)
  useEffect(() => {
    syncKrisp(roomRef.current);
  }, [krispEnabled, potatoMode, activeCallChannelId, connectionState]);

  return null;
}
