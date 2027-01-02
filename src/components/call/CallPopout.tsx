// Calm floating draggable mini video / screen-share popout card.
// - Zero backdrop-filter blur, viewport-clamped drag, >=32px controls
// - Honors spotlightIdentity cleanly (zero hidden/unwatched decoders!)
// - Isolated 1s PopoutElapsedTimer leaf so the video tile & participant chips never re-render every second
// - Clean track.detach() + srcObject = null + load() on unmount
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import type { LocalTrack, RemoteTrack } from 'livekit-client';
import {
  GripHorizontal,
  HeadphoneOff,
  Headphones,
  Maximize2,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { useVoiceStore } from '../../stores/useVoiceStore';
import { Avatar } from '../ui/Avatar';
import { LcTooltip } from '../ui/primitives';

export interface CallPopoutParticipant {
  id: string;
  displayName: string;
  initials: string;
  avatarUrl?: string | null;
  avatarColor: string;
  speaking?: boolean;
  muted?: boolean;
  deafened?: boolean;
  cameraOn?: boolean;
  screenSharing?: boolean;
}

export interface CallPopoutProps {
  channelName?: string;
  participants?: CallPopoutParticipant[];
  mediaPreview?: ReactNode;
  muted?: boolean;
  deafened?: boolean;
  cameraOn?: boolean;
  screenSharing?: boolean;
  onToggleMute?: () => void;
  onToggleDeafen?: () => void;
  onToggleCamera?: () => void;
  onToggleScreenShare?: () => void;
  onDisconnect?: () => void;
  onPopIn?: () => void;
}

const POPOUT_WIDTH = 316;
const VIEWPORT_MARGIN = 16;

const PopoutVideoPreview = memo(function PopoutVideoPreview({ track }: { track: RemoteTrack | LocalTrack }) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    el.play().catch(() => {});
    return () => {
      try { el.pause(); } catch {}
      try { track.detach(el); } catch {}
      try {
        el.srcObject = null;
        el.load();
      } catch {}
    };
  }, [track]);

  return <video ref={ref} autoPlay playsInline muted className="w-full h-full object-contain bg-black" />;
});

function formatElapsed(joinedAt: number, now: number): string {
  const totalSec = Math.max(0, Math.floor((now - joinedAt) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// Isolated 1s timer leaf component so the popout card and <video> never re-render on each tick.
const PopoutElapsedTimer = memo(function PopoutElapsedTimer({ joinedAt }: { joinedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [joinedAt]);
  return (
    <span className="mono-font text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
      {formatElapsed(joinedAt, now)}
    </span>
  );
});

const PopoutParticipantChip = memo(function PopoutParticipantChip({ p }: { p: CallPopoutParticipant }) {
  return (
    <div
      className="flex flex-col items-center gap-1.5 p-2 rounded-[8px]"
      style={{
        backgroundColor: 'var(--surface-2)',
        border: `1.5px solid ${p.speaking ? 'var(--status-online)' : 'var(--border-subtle)'}`,
      }}
    >
      <Avatar
        initials={p.initials}
        imageUrl={p.avatarUrl}
        color={p.avatarColor}
        size={34}
        speaking={p.speaking}
        ringBg="var(--surface-2)"
      />
      <div className="w-full flex items-center justify-center gap-1 min-w-0">
        <span className="text-[11px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
          {p.displayName}
        </span>
        {p.deafened ? (
          <HeadphoneOff size={11} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--status-dnd)' }} />
        ) : p.muted ? (
          <MicOff size={11} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--status-dnd)' }} />
        ) : p.cameraOn ? (
          <Video size={11} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--accent)' }} />
        ) : null}
      </div>
    </div>
  );
});

function clampPosition(x: number, y: number, elHeight: number) {
  const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - POPOUT_WIDTH - VIEWPORT_MARGIN);
  const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - elHeight - VIEWPORT_MARGIN);
  return {
    x: Math.min(Math.max(VIEWPORT_MARGIN, x), maxX),
    y: Math.min(Math.max(VIEWPORT_MARGIN, y), maxY),
  };
}

export function CallPopout({
  channelName: channelNameProp,
  participants: participantsProp,
  mediaPreview,
  muted: mutedProp,
  deafened: deafenedProp,
  cameraOn: cameraProp,
  screenSharing: screenProp,
  onToggleMute,
  onToggleDeafen,
  onToggleCamera,
  onToggleScreenShare,
  onDisconnect,
  onPopIn,
}: CallPopoutProps) {
  const activeCall = useAppStore((s) => s.activeCall);
  const usersById = useAppStore((s) => s.usersById);
  const voiceParticipants = useVoiceStore((s) => s.participants);
  const spotlightIdentity = useVoiceStore((s) => s.spotlightIdentity);
  const setSpotlightIdentity = useVoiceStore((s) => s.setSpotlightIdentity);
  const rtcStats = useVoiceStore((s) => s.rtcStats);
  const serverDeafened = useVoiceStore((s) => s.serverDeafened);
  const storeToggleMute = useAppStore((s) => s.toggleMute);
  const storeToggleDeafen = useAppStore((s) => s.toggleDeafen);
  const storeToggleCamera = useAppStore((s) => s.toggleCamera);
  const storeToggleScreen = useAppStore((s) => s.toggleScreenShare);
  const storeLeaveCall = useAppStore((s) => s.leaveCall);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 24, y: 24 };
    return {
      x: Math.max(VIEWPORT_MARGIN, window.innerWidth - POPOUT_WIDTH - 24),
      y: Math.max(VIEWPORT_MARGIN, window.innerHeight - 396),
    };
  });

  useEffect(() => {
    const h = cardRef.current?.offsetHeight;
    if (h) {
      setPos((p) => clampPosition(p.x, p.y, h));
    }
  }, []);

  useEffect(() => {
    const onResize = () => {
      const h = cardRef.current?.offsetHeight ?? 260;
      setPos((p) => clampPosition(p.x, p.y, h));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const channelName = channelNameProp ?? activeCall?.channelName ?? 'Voice Channel';
  const muted = mutedProp ?? activeCall?.muted ?? false;
  const deafened = deafenedProp ?? Boolean(activeCall?.deafened || serverDeafened);
  const cameraOn = cameraProp ?? activeCall?.cameraOn ?? false;
  const screenSharing = screenProp ?? activeCall?.screenSharing ?? false;
  const rttText = rtcStats.rttMs !== null ? `${rtcStats.rttMs} ms` : '—';

  const participants: CallPopoutParticipant[] =
    participantsProp ??
    voiceParticipants.map((vp) => {
      const u = usersById[vp.identity];
      const name = u?.serverNickname || u?.displayName || vp.name || 'Member';
      return {
        id: vp.identity,
        displayName: name,
        initials: u?.initials || name.trim().slice(0, 2).toUpperCase() || 'M',
        avatarUrl: u?.avatarUrl,
        avatarColor: u?.avatarColor || '#4F6E9A',
        speaking: vp.isSpeaking,
        muted: vp.isLocal ? muted : vp.isMuted,
        deafened: vp.isLocal ? deafened : Boolean(vp.isDeafened),
        cameraOn: vp.isLocal ? cameraOn : Boolean(vp.cameraTrack),
        screenSharing: vp.isLocal ? screenSharing : Boolean(vp.screenTrack),
      };
    });

  // Honor spotlightIdentity cleanly — never hardcode-attach the first unwatched screen share!
  const spotlightStreamTile = spotlightIdentity
    ? voiceParticipants.find((vp) => vp.identity === spotlightIdentity && vp.isScreenSharing && vp.screenTrack)
    : undefined;
  const availableSharer = !spotlightStreamTile
    ? voiceParticipants.find((vp) => vp.isScreenSharing && vp.screenTrack)
    : undefined;
  const presenterProfile = spotlightStreamTile
    ? usersById[spotlightStreamTile.identity]
    : availableSharer
      ? usersById[availableSharer.identity]
      : undefined;
  const presenterName =
    presenterProfile?.serverNickname ||
    presenterProfile?.displayName ||
    spotlightStreamTile?.name ||
    availableSharer?.name ||
    '';

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      setPos((p) => clampPosition(p.x, p.y, el.offsetHeight || 260));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragOffsetRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOffsetRef.current) return;
    const h = cardRef.current?.offsetHeight ?? 260;
    setPos(clampPosition(e.clientX - dragOffsetRef.current.dx, e.clientY - dragOffsetRef.current.dy, h));
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOffsetRef.current) return;
    dragOffsetRef.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const visibleParticipants = participants.slice(0, 6);
  const extraCount = Math.max(0, participants.length - visibleParticipants.length);

  return (
    <section
      ref={cardRef}
      aria-label={`Floating call popout: ${channelName}`}
      className="lc-pop-in fixed z-[78] rounded-[12px] overflow-hidden select-none"
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${POPOUT_WIDTH}px`,
        backgroundColor: 'var(--surface-3)',
        border: '1px solid var(--border-strong)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      {/* Drag Handle Header */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        onPointerCancel={handleHeaderPointerUp}
        className="h-10 px-3 flex items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--surface-1)',
          borderBottom: '1px solid var(--border-subtle)',
          cursor: dragging ? 'grabbing' : 'grab',
          touchAction: 'none',
        }}
      >
        <div className="min-w-0 flex items-center gap-1.5">
          <GripHorizontal size={14} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: 'var(--status-online)' }} />
          <span className="text-[12.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
            {channelName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {activeCall ? (
            <PopoutElapsedTimer joinedAt={activeCall.joinedAt} />
          ) : (
            <span className="mono-font text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {rttText}
            </span>
          )}
          {onPopIn && (
            <LcTooltip label="Pop in call">
              <button
                type="button"
                onClick={onPopIn}
                aria-label="Pop in call"
                className="lc-press flex items-center justify-center w-8 h-8 rounded-[7px] hover:bg-[var(--surface-4)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Maximize2 size={14} strokeWidth={1.75} />
              </button>
            </LcTooltip>
          )}
        </div>
      </div>

      {/* Stage / Spotlight Stream Preview */}
      {(mediaPreview || spotlightStreamTile?.screenTrack || availableSharer) && (
        <div
          className="relative h-32 w-full flex items-center justify-center overflow-hidden"
          style={{
            backgroundColor: spotlightStreamTile?.screenTrack || mediaPreview ? '#0B0D11' : 'var(--surface-2)',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          {mediaPreview ? (
            mediaPreview
          ) : spotlightStreamTile?.screenTrack ? (
            <PopoutVideoPreview track={spotlightStreamTile.screenTrack} />
          ) : availableSharer ? (
            <div className="flex flex-col items-center gap-2 text-center px-3">
              <div className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                <MonitorUp size={15} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
                <span className="truncate max-w-[230px]">{presenterName} is sharing screen</span>
              </div>
              <button
                type="button"
                onClick={() => setSpotlightIdentity(availableSharer.identity)}
                className="lc-press h-7 px-3 rounded-[7px] text-[11.5px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                Watch Stream
              </button>
            </div>
          ) : null}
          {(mediaPreview || spotlightStreamTile?.screenTrack) && (
            <span
              className="absolute top-2 left-2 px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold uppercase tracking-wide text-white"
              style={{ backgroundColor: 'var(--status-dnd)' }}
            >
              Live
            </span>
          )}
        </div>
      )}

      {/* Participants Strip */}
      <div className="p-3 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
            In call ({participants.length})
          </span>
          <span className="mono-font tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {rttText}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {visibleParticipants.map((p) => (
            <PopoutParticipantChip key={p.id} p={p} />
          ))}
        </div>
        {extraCount > 0 && (
          <div className="text-[11px] text-center tabular-nums" style={{ color: 'var(--text-muted)' }}>
            +{extraCount} more in room
          </div>
        )}
      </div>

      {/* Controls Bar */}
      <div
        className="px-3 py-2.5 flex items-center justify-between gap-1.5"
        style={{
          backgroundColor: 'var(--surface-2)',
          borderTop: '1px solid var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-1.5">
          <LcTooltip label={muted ? 'Unmute' : 'Mute'}>
            <button
              type="button"
              onClick={onToggleMute ?? storeToggleMute}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
              aria-pressed={muted}
              className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] cursor-pointer"
              style={{
                backgroundColor: muted ? 'rgba(218, 55, 60, 0.16)' : 'var(--surface-3)',
                color: muted ? 'var(--status-dnd)' : 'var(--text-primary)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              {muted ? <MicOff size={15} strokeWidth={1.75} /> : <Mic size={15} strokeWidth={1.75} />}
            </button>
          </LcTooltip>

          <LcTooltip label={deafened ? 'Undeafen' : 'Deafen'}>
            <button
              type="button"
              onClick={onToggleDeafen ?? storeToggleDeafen}
              aria-label={deafened ? 'Undeafen audio' : 'Deafen audio'}
              aria-pressed={deafened}
              className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] cursor-pointer"
              style={{
                backgroundColor: deafened ? 'rgba(218, 55, 60, 0.16)' : 'var(--surface-3)',
                color: deafened ? 'var(--status-dnd)' : 'var(--text-primary)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              {deafened ? <HeadphoneOff size={15} strokeWidth={1.75} /> : <Headphones size={15} strokeWidth={1.75} />}
            </button>
          </LcTooltip>

          <LcTooltip label={cameraOn ? 'Turn off camera' : 'Turn on camera'}>
            <button
              type="button"
              onClick={onToggleCamera ?? storeToggleCamera}
              aria-label={cameraOn ? 'Turn off camera' : 'Turn on camera'}
              aria-pressed={cameraOn}
              className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] cursor-pointer"
              style={{
                backgroundColor: cameraOn ? 'var(--accent-soft)' : 'var(--surface-3)',
                color: cameraOn ? 'var(--accent)' : 'var(--text-primary)',
                border: `1px solid ${cameraOn ? 'var(--accent)' : 'var(--border-subtle)'}`,
              }}
            >
              {cameraOn ? <Video size={15} strokeWidth={1.75} /> : <VideoOff size={15} strokeWidth={1.75} />}
            </button>
          </LcTooltip>

          <LcTooltip label={screenSharing ? 'Stop sharing' : 'Share screen'}>
            <button
              type="button"
              onClick={onToggleScreenShare ?? storeToggleScreen}
              aria-label={screenSharing ? 'Stop screen share' : 'Start screen share'}
              aria-pressed={screenSharing}
              className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] cursor-pointer"
              style={{
                backgroundColor: screenSharing ? 'var(--accent-soft)' : 'var(--surface-3)',
                color: screenSharing ? 'var(--accent)' : 'var(--text-primary)',
                border: `1px solid ${screenSharing ? 'var(--accent)' : 'var(--border-subtle)'}`,
              }}
            >
              {screenSharing ? <MonitorOff size={15} strokeWidth={1.75} /> : <MonitorUp size={15} strokeWidth={1.75} />}
            </button>
          </LcTooltip>
        </div>

        <LcTooltip label="Disconnect">
          <button
            type="button"
            onClick={onDisconnect ?? storeLeaveCall}
            aria-label="Disconnect from call"
            className="lc-press flex items-center justify-center w-9 h-8 rounded-[8px] text-white cursor-pointer"
            style={{ backgroundColor: 'var(--status-dnd)' }}
          >
            <PhoneOff size={15} strokeWidth={1.75} />
          </button>
        </LcTooltip>
      </div>
    </section>
  );
}
