// Global Root Modal Host — mounted directly in App.tsx (outside <header> & Radix DropdownMenu).
// Guarantees every `...` menu feature opens reliably, never hits focus/pointer traps,
// and isolates failures via ViewErrorBoundary so one modal error can never freeze LiteCord.
import { lazy, Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { useModalStore } from '../../stores/useModalStore';
import { ViewErrorBoundary } from '../ui/ViewErrorBoundary';

const WhiteboardStudio = lazy(() => import('../../features/whiteboard/WhiteboardStudio'));
const WatchTogetherModal = lazy(() => import('../../features/watch/WatchTogetherModal'));
const SavedVaultModal = lazy(() => import('../../features/vault/SavedVaultModal'));
const PomodoroTimerPopover = lazy(() => import('../../features/focus/PomodoroTimerPopover'));
const VoiceClipRecorderModal = lazy(() => import('../../features/soundboard/VoiceClipRecorderModal'));
const GuestInviteModal = lazy(() => import('../../features/invites/GuestInviteModal'));
const ReplayBufferModal = lazy(() => import('../../features/replay/ReplayBufferModal'));
const LfgModal = lazy(() => import('../../features/lfg/LfgModal'));

function ModalLoading({ label }: { label: string }) {
  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center pointer-events-auto"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.55)' }}
      role="status"
    >
      <div
        className="flex items-center gap-2.5 px-4 py-2.5 rounded-[10px] text-[13px]"
        style={{
          backgroundColor: 'var(--surface-3)',
          border: '1px solid var(--border-default)',
          color: 'var(--text-primary)',
        }}
      >
        <Loader2 size={15} className="animate-spin" />
        <span>Opening {label}…</span>
      </div>
    </div>
  );
}

export function GlobalModalsRoot() {
  const activeModal = useModalStore((s) => s.activeModal);
  const lfgInit = useModalStore((s) => s.lfgInit);
  const closeModal = useModalStore((s) => s.closeModal);

  const viewMode = useAppStore((s) => s.viewMode);
  const channels = useAppStore((s) => s.channels);
  const dms = useAppStore((s) => s.dms);
  const activeChannelId = useAppStore((s) => s.activeChannelId);
  const activeDmId = useAppStore((s) => s.activeDmId);
  const activeServerId = useAppStore((s) => s.activeServerId);
  const activeVoiceViewChannelId = useAppStore((s) => s.activeVoiceViewChannelId);

  if (!activeModal) return null;

  const activeChannel = channels.find((c) => c.id === activeChannelId) ?? null;
  const activeVoiceChannel = activeVoiceViewChannelId
    ? (channels.find((c) => c.id === activeVoiceViewChannelId) ?? null)
    : null;
  const activeDm = activeDmId ? (dms.find((d) => d.id === activeDmId) ?? null) : null;

  const effectiveChannelId =
    viewMode === 'dms'
      ? (activeVoiceViewChannelId || activeDmId || 'dm-global')
      : (activeVoiceViewChannelId || activeChannelId || 'ch-global');
  const effectiveServerId =
    viewMode === 'servers'
      ? (activeVoiceChannel?.serverId || activeChannel?.serverId || activeServerId || null)
      : null;
  const channelTitle =
    activeVoiceChannel?.name ||
    (viewMode === 'dms' ? (activeDm?.name || 'Direct Messages') : (activeChannel?.name || 'LiteCord'));

  const modalNode = (() => {
    switch (activeModal) {
      case 'whiteboard':
        return (
          <ViewErrorBoundary name="Whiteboard Studio" onReset={closeModal}>
            <Suspense fallback={<ModalLoading label="Whiteboard Studio" />}>
              <WhiteboardStudio
                channelId={effectiveChannelId}
                channelName={channelTitle}
                serverId={effectiveServerId}
                onClose={closeModal}
              />
            </Suspense>
          </ViewErrorBoundary>
        );
      case 'watch':
        return (
          <ViewErrorBoundary name="Watch Together" onReset={closeModal}>
            <Suspense fallback={<ModalLoading label="Watch Together" />}>
              <WatchTogetherModal channelId={effectiveChannelId} onClose={closeModal} />
            </Suspense>
          </ViewErrorBoundary>
        );
      case 'vault':
        return (
          <ViewErrorBoundary name="Saved Messages Vault" onReset={closeModal}>
            <Suspense fallback={<ModalLoading label="Saved Vault" />}>
              <SavedVaultModal onClose={closeModal} />
            </Suspense>
          </ViewErrorBoundary>
        );
      case 'pomodoro':
        return (
          <ViewErrorBoundary name="Focus Timer" onReset={closeModal}>
            <Suspense fallback={<ModalLoading label="Focus Timer" />}>
              <PomodoroTimerPopover channelId={effectiveChannelId} onClose={closeModal} />
            </Suspense>
          </ViewErrorBoundary>
        );
      case 'clip-recorder':
        return (
          <ViewErrorBoundary name="Sound Bite Recorder" onReset={closeModal}>
            <Suspense fallback={<ModalLoading label="Sound Bite Recorder" />}>
              <VoiceClipRecorderModal
                channelId={effectiveChannelId}
                serverId={effectiveServerId}
                onClose={closeModal}
              />
            </Suspense>
          </ViewErrorBoundary>
        );
      case 'guest-invite':
        if (!activeChannel) return null;
        return (
          <ViewErrorBoundary name="Guest Invite" onReset={closeModal}>
            <Suspense fallback={<ModalLoading label="Guest Invite" />}>
              <GuestInviteModal
                serverId={activeChannel.serverId}
                channelId={activeChannel.id}
                channelName={activeChannel.name}
                onClose={closeModal}
              />
            </Suspense>
          </ViewErrorBoundary>
        );
      case 'replay':
        return (
          <ViewErrorBoundary name="Instant Replay" onReset={closeModal}>
            <Suspense fallback={<ModalLoading label="Instant Replay" />}>
              <ReplayBufferModal channelId={effectiveChannelId} onClose={closeModal} />
            </Suspense>
          </ViewErrorBoundary>
        );
      case 'lfg':
        if (!activeChannel) return null;
        return (
          <ViewErrorBoundary name="LFG Squads" onReset={closeModal}>
            <Suspense fallback={<ModalLoading label="LFG Squads" />}>
              <LfgModal
                serverId={activeChannel.serverId}
                channelId={activeChannel.id}
                initialGame={lfgInit?.game}
                initialRank={lfgInit?.modeRank}
                initialSlots={lfgInit?.slotsTotal}
                initialNote={lfgInit?.note}
                onClose={closeModal}
              />
            </Suspense>
          </ViewErrorBoundary>
        );
      default:
        return null;
    }
  })();

  return modalNode;
}
