// Ultra-lightweight transparent In-Game Voice Overlay (mounted strictly at `#/overlay`).
// Click-through, zero polling, pure CSS pills matching Discord-style voice overlay.
import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Eye, HeadphoneOff, MicOff } from 'lucide-react';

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
    // Ensure root html/body are completely transparent in the overlay WebView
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
      className="w-screen h-screen p-2 flex flex-col gap-1.5 select-none pointer-events-none overflow-hidden"
      style={{ background: 'transparent', opacity: Math.max(0.35, Math.min(1, state.opacity ?? 0.9)) }}
    >
      {/* Compact VC Header Pill showing channel name, occupant count & LIVE status */}
      {state.channelName && (
        <div
          className="inline-flex items-center gap-1.5 px-2.5 h-6 rounded-full w-fit max-w-[240px]"
          style={{
            backgroundColor: 'rgba(15, 17, 23, 0.84)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            color: '#F8FAFC',
          }}
        >
          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: anyStreaming ? '#da373c' : '#23a559' }} />
          <span className="text-[11px] font-semibold truncate">{state.channelName}</span>
          <span className="text-[10px] tabular-nums opacity-70 shrink-0">· {state.participants.length}</span>
          {anyStreaming && (
            <span className="px-1 rounded text-[8.5px] font-bold uppercase text-white shrink-0" style={{ backgroundColor: '#da373c' }}>SS</span>
          )}
        </div>
      )}
      {state.participants.map((p) => (
        <div key={p.id} className="flex items-center gap-2">
          {/* Circular Avatar with crisp green speaking ring */}
          <div
            className="w-8 h-8 rounded-full shrink-0 overflow-hidden flex items-center justify-center text-[11px] font-bold text-white"
            style={{
              backgroundColor: p.avatarColor || '#4F7DF3',
              boxShadow: p.speaking
                ? '0 0 0 2px #23a559, 0 0 8px rgba(35,165,89,0.5)'
                : '0 0 0 1.5px rgba(255,255,255,0.2)',
            }}
          >
            {p.avatarUrl ? (
              <img src={p.avatarUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <span>{p.initials}</span>
            )}
          </div>

          {/* Translucent dark name pill + LIVE / Watching / Mute / Deafen icons */}
          <div
            className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full max-w-[196px]"
            style={{
              backgroundColor: 'rgba(15, 17, 23, 0.78)',
              border: p.speaking
                ? '1px solid rgba(35, 165, 89, 0.65)'
                : '1px solid rgba(255, 255, 255, 0.12)',
              color: p.speaking ? '#ffffff' : 'rgba(241, 243, 246, 0.92)',
            }}
          >
            <span className="text-[12px] font-semibold truncate">{p.name}</span>

            {p.streaming && (
              <span
                className="px-1.5 py-[1px] rounded-[4px] text-[9.5px] font-bold uppercase tracking-wide text-white shrink-0"
                style={{ backgroundColor: '#da373c' }}
              >
                LIVE
              </span>
            )}

            {p.watching && !p.streaming && (
              <Eye size={12} strokeWidth={2.2} className="shrink-0" style={{ color: '#9ca3b2' }} />
            )}

            {p.deafened ? (
              <HeadphoneOff size={12} strokeWidth={2.2} className="shrink-0" style={{ color: '#f28b8b' }} />
            ) : p.muted ? (
              <MicOff size={12} strokeWidth={2.2} className="shrink-0" style={{ color: '#f28b8b' }} />
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}
