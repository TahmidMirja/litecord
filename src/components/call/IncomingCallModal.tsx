// Clean DM / Group DM incoming call ringing modal.
// Uses the shared lazy SFX engine (startIncomingRingtone / stopRingtone) —
// zero AudioContext leaks, zero external audio bloat, immediate stop on answer/decline/unmount.
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Bell, BellOff, Phone, PhoneOff, Users } from 'lucide-react';
import { startIncomingRingtone, stopRingtone } from '../../lib/sfx';
import { useAppStore } from '../../stores/useAppStore';
import { useAmbientActive } from '../effects/MotionEffects';
import { Avatar } from '../ui/Avatar';

export interface IncomingCallModalProps {
  open: boolean;
  callerName: string;
  callerInitials: string;
  callerColor?: string;
  isGroup?: boolean;
  memberCount?: number;
  subtitle?: string;
  defaultRingMuted?: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

export function IncomingCallModal({
  open,
  callerName,
  callerInitials,
  callerColor = '#4F7DF3',
  isGroup = false,
  memberCount,
  subtitle,
  defaultRingMuted = false,
  onAccept,
  onDecline,
}: IncomingCallModalProps) {
  const chimesEnabled = useAppStore((s) => s.chimesEnabled);
  const userStatus = useAppStore((s) => s.userStatus);
  const streamerMode = useAppStore((s) => s.streamerMode);
  const ambientOn = useAmbientActive();
  const silencedByMode = userStatus === 'dnd' || streamerMode;
  const [ringMuted, setRingMuted] = useState(() => defaultRingMuted || !chimesEnabled);
  const acceptBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open) {
      setRingMuted(defaultRingMuted || !chimesEnabled);
    }
  }, [open, defaultRingMuted, chimesEnabled]);

  useEffect(() => {
    if (!open || ringMuted || silencedByMode) {
      stopRingtone();
      return;
    }
    startIncomingRingtone();
    return () => {
      stopRingtone();
    };
  }, [open, ringMuted, silencedByMode]);

  const handleAccept = useCallback(() => {
    stopRingtone();
    onAccept();
  }, [onAccept]);

  const handleDecline = useCallback(() => {
    stopRingtone();
    onDecline();
  }, [onDecline]);

  const callKindLabel = isGroup
    ? memberCount
      ? `Incoming group call · ${memberCount} members`
      : 'Incoming group call'
    : 'Incoming voice call';

  const statusText = subtitle ?? callKindLabel;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleDecline();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-[80]"
          style={{ backgroundColor: 'rgba(10, 12, 16, 0.68)' }}
        />
        <Dialog.Content
          role="alertdialog"
          aria-modal="true"
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            handleDecline();
          }}
          onOpenAutoFocus={(event) => {
            if (acceptBtnRef.current) {
              event.preventDefault();
              acceptBtnRef.current.focus();
            }
          }}
          className="lc-pop-in lc-glass-float fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[80] w-[92vw] max-w-[340px] p-6 rounded-[14px] flex flex-col items-center text-center gap-5 bg-[var(--surface-3)] focus:outline-none"
          style={{
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          {/* Caller Avatar with Ring Halo (auto-paused in Potato Mode / reduced motion / hidden tab) */}
          <div className="relative flex items-center justify-center w-24 h-24">
            <span
              aria-hidden="true"
              className={`absolute inset-0 rounded-full ${ambientOn ? 'lc-speak-ring' : ''}`}
              style={{
                border: '2px solid var(--status-online)',
                opacity: 0.45,
              }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-2 rounded-full"
              style={{
                border: '1.5px solid var(--status-online)',
                opacity: 0.25,
              }}
            />
            <Avatar
              initials={callerInitials}
              color={callerColor}
              size={64}
              shape={isGroup ? 'squircle' : 'circle'}
              ringBg="var(--surface-3)"
            />
          </div>

          <div className="space-y-1 min-w-0 max-w-full">
            <Dialog.Title
              className="text-[18px] font-semibold truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              {callerName}
            </Dialog.Title>
            <Dialog.Description
              className="inline-flex items-center gap-1.5 text-[12.5px]"
              style={{ color: 'var(--text-secondary)' }}
            >
              {isGroup && <Users size={13} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />}
              <span>{statusText}</span>
            </Dialog.Description>
            {(ringMuted || silencedByMode) && (
              <div className="text-[11px]" role="status" aria-live="polite" style={{ color: 'var(--text-muted)' }}>
                {userStatus === 'dnd'
                  ? 'Silenced (Do Not Disturb)'
                  : streamerMode
                    ? 'Silenced (Streamer Mode)'
                    : 'Ring sound muted'}
              </div>
            )}
          </div>

          {/* Global Button Order: Decline strictly LEFT, mute toggle center, Join/Accept strictly RIGHT */}
          <div className="w-full flex items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleDecline}
              aria-label={`Decline call from ${callerName}`}
              className="lc-press flex-1 inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-[10px] text-[13px] font-medium text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              style={{ backgroundColor: 'var(--status-dnd)' }}
            >
              <PhoneOff size={15} strokeWidth={1.75} />
              <span>Decline</span>
            </button>

            <button
              type="button"
              onClick={() => setRingMuted((m) => !m)}
              aria-label={ringMuted ? 'Unmute ring sound' : 'Mute ring sound'}
              aria-pressed={ringMuted}
              disabled={silencedByMode}
              title={ringMuted ? 'Unmute ring sound' : 'Mute ring sound'}
              className="lc-press flex items-center justify-center w-10 h-10 rounded-[10px] shrink-0 cursor-pointer hover:bg-[var(--surface-4)] disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              style={{
                backgroundColor: ringMuted || silencedByMode ? 'var(--surface-4)' : 'var(--surface-2)',
                border: '1px solid var(--border-default)',
                color: ringMuted || silencedByMode ? 'var(--text-muted)' : 'var(--text-primary)',
              }}
            >
              {ringMuted || silencedByMode ? <BellOff size={16} strokeWidth={1.75} /> : <Bell size={16} strokeWidth={1.75} />}
            </button>

            <button
              ref={acceptBtnRef}
              type="button"
              onClick={handleAccept}
              aria-label={`${isGroup ? 'Join' : 'Accept'} call from ${callerName}`}
              className="lc-press flex-1 inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-[10px] text-[13px] font-medium text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              style={{ backgroundColor: 'var(--status-online)' }}
            >
              <Phone size={15} strokeWidth={1.75} />
              <span>{isGroup ? 'Join' : 'Accept'}</span>
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
