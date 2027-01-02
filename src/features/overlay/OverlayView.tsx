// Ultra-lightweight transparent In-Game Voice Overlay (mounted strictly at `#/overlay`).
// High-contrast Discord-style pills readable over bright games (Roblox/FPS/etc.):
// active speaking ring, mute, deafen, LIVE stream badge, and who is watching the stream!
import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Eye, HeadphoneOff, MicOff, MonitorUp } from 'lucide-react';

export interface OverlayParticipant {
  id: string;
  name: string;
  initials: string;
  avatarUrl?: string | null;
  avatarColor?: string;
  speaking?: boolean;
  muted?: boolean;
  deafened?: boolean;
  streaming?: boolean;
  watching?: boolean;
  watchersCount?: number;
  watcherNames?: string[];
}

export interface OverlayStatePayload {
  channelName: string;
  opacity?: number;
  participants: OverlayParticipant[];
}

export function OverlayView() {
  const [state, setState] = useState<OverlayStatePayload>({
    channelName: '',
    participants: [],
  });

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';

    let cancelled = false;
    let unlisten: (() => void) | null = null;
    void listen<OverlayStatePayload>('litecord://overlay-state', (ev) => {
      if (ev.payload && Array.isArray(ev.payload.participants)) {
        setState(ev.payload);
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, []);

  if (state.participants.length === 0) return null;

  const anyStreaming = state.participants.some((p) => p.streaming);

  return (
    <div
      className="w-screen h-screen p-2.5 flex flex-col gap-1.5 select-none pointer-events-none overflow-hidden"
      style={{ background: 'transparent', opacity: Math.max(0.55, Math.min(1, state.opacity ?? 0.94)) }}
    >
      {/* Compact high-contrast VC Header Pill */}
      {state.channelName && (
        <div
          className="inline-flex items-center gap-1.5 px-2.5 h-6 rounded-full w-fit max-w-[244px]"
          style={{
            backgroundColor: 'rgba(10, 12, 17, 0.92)',
            border: '1px solid rgba(255, 255, 255, 0.2)',
            boxShadow: '0 2px 10px rgba(0, 0, 0, 0.5)',
            color: '#F8FAFC',
          }}
        >
          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: anyStreaming ? '#EF4444' : '#22C55E' }} />
          <span className="text-[11px] font-semibold truncate">{state.channelName}</span>
          <span className="text-[10px] tabular-nums opacity-75 shrink-0">· {state.participants.length}</span>
          {anyStreaming && (
            <span className="inline-flex items-center gap-0.5 px-1.5 rounded text-[8.5px] font-bold uppercase text-white shrink-0" style={{ backgroundColor: '#DC2626' }}>
              <MonitorUp size={8} /> LIVE
            </span>
          )}
        </div>
      )}

      {state.participants.map((p) => (
        <div key={p.id} className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            {/* Circular Avatar with crisp emerald speaking ring */}
            <div
              className="w-8 h-8 rounded-full shrink-0 overflow-hidden flex items-center justify-center text-[11px] font-bold text-white"
              style={{
                backgroundColor: p.avatarColor || '#4F7DF3',
                boxShadow: p.speaking
                  ? '0 0 0 2.5px #22C55E, 0 0 12px rgba(34,197,94,0.65)'
                  : '0 0 0 1.5px rgba(255,255,255,0.32), 0 2px 8px rgba(0,0,0,0.45)',
              }}
            >
              {p.avatarUrl ? (
                <img src={p.avatarUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <span>{p.initials}</span>
              )}
            </div>

            {/* High-contrast dark frosted pill readable over bright skies */}
            <div
              className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full max-w-[202px]"
              style={{
                backgroundColor: p.speaking ? 'rgba(10, 22, 16, 0.94)' : 'rgba(10, 12, 17, 0.9)',
                border: p.speaking
                  ? '1px solid rgba(34, 197, 94, 0.85)'
                  : '1px solid rgba(255, 255, 255, 0.2)',
                boxShadow: '0 2px 10px rgba(0, 0, 0, 0.48)',
                color: '#FFFFFF',
              }}
            >
              <span className="text-[12px] font-semibold truncate">{p.name}</span>

              {p.streaming && (
                <span
                  className="px-1.5 py-[1px] rounded-[4px] text-[9px] font-bold uppercase tracking-wide text-white shrink-0"
                  style={{ backgroundColor: '#DC2626' }}
                >
                  LIVE
                </span>
              )}

              {p.watching && !p.streaming && (
                <Eye size={12} strokeWidth={2.2} className="shrink-0" style={{ color: '#93C5FD' }} />
              )}

              {p.deafened ? (
                <HeadphoneOff size={12} strokeWidth={2.3} className="shrink-0" style={{ color: '#F87171' }} />
              ) : p.muted ? (
                <MicOff size={12} strokeWidth={2.3} className="shrink-0" style={{ color: '#F87171' }} />
              ) : null}
            </div>
          </div>

          {/* Stream watchers pill right under any streamer */}
          {p.streaming && (p.watchersCount ?? 0) > 0 && (
            <div
              className="ml-10 inline-flex items-center gap-1 px-2 h-5 rounded-full w-fit max-w-[196px] text-[10px]"
              style={{
                backgroundColor: 'rgba(10, 12, 17, 0.88)',
                border: '1px solid rgba(147, 197, 253, 0.35)',
                color: '#BFDBFE',
              }}
            >
              <Eye size={10} className="shrink-0" />
              <span className="truncate">
                {p.watcherNames && p.watcherNames.length > 0
                  ? `${p.watcherNames.join(', ')}${(p.watchersCount ?? 0) > p.watcherNames.length ? ` +${(p.watchersCount ?? 0) - p.watcherNames.length}` : ''}`
                  : `${p.watchersCount} watching`}
              </span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
