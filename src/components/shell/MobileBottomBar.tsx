// Responsive mobile bottom navigation bar (<768px) with accessible drawer sheet
// for Servers and Channels, plus direct tabs for Friends and User Settings.
import { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Hash, Server, Settings, Users, X } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { Dock } from './Dock';
import { Sidebar } from './Sidebar';

type SheetMode = 'servers' | 'channels' | null;

export function MobileBottomBar() {
  const viewMode = useAppStore((s) => s.viewMode);
  const activeDmId = useAppStore((s) => s.activeDmId);
  const dms = useAppStore((s) => s.dms);
  const channels = useAppStore((s) => s.channels);
  const unreadCleared = useAppStore((s) => s.unreadClearedChannels);
  const selectDm = useAppStore((s) => s.selectDm);
  const openSettings = useAppStore((s) => s.openSettings);

  const [sheet, setSheet] = useState<SheetMode>(null);

  const dmUnread = useMemo(
    () => dms.reduce((sum, dm) => sum + (dm.unread > 0 ? dm.unread : 0), 0),
    [dms],
  );
  const channelUnread = useMemo(
    () => channels.some((c) => !unreadCleared[c.id] && ((c.mentions ?? 0) > 0 || (c.unread ?? 0) > 0)),
    [channels, unreadCleared],
  );

  const onFriends = viewMode === 'dms' && activeDmId === null;

  return (
    <>
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 lc-pb-safe w-full max-w-full overflow-hidden"
        style={{
          backgroundColor: 'var(--surface-1)',
          borderTop: '1px solid var(--border-subtle)',
        }}
      >
        <div className="grid grid-cols-4 h-14 w-full">
          <button
            type="button"
            onClick={() => setSheet('servers')}
            aria-label="Open servers list"
            className="lc-press relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[11px] font-medium cursor-pointer"
            style={{ color: sheet === 'servers' || viewMode === 'servers' ? 'var(--accent)' : 'var(--text-secondary)' }}
          >
            <Server size={18} strokeWidth={1.75} />
            <span>Servers</span>
          </button>

          <button
            type="button"
            onClick={() => setSheet('channels')}
            aria-label="Open channels list"
            className="lc-press relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[11px] font-medium cursor-pointer"
            style={{ color: sheet === 'channels' ? 'var(--accent)' : 'var(--text-secondary)' }}
          >
            <span className="relative">
              <Hash size={18} strokeWidth={1.75} />
              {channelUnread && (
                <span
                  aria-hidden="true"
                  className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full"
                  style={{ backgroundColor: 'var(--status-dnd)' }}
                />
              )}
            </span>
            <span>Channels</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSheet(null);
              selectDm(null);
            }}
            aria-label={dmUnread > 0 ? `Friends (${dmUnread} unread)` : 'Friends'}
            className="lc-press relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[11px] font-medium cursor-pointer"
            style={{ color: onFriends ? 'var(--accent)' : 'var(--text-secondary)' }}
          >
            <span className="relative">
              <Users size={18} strokeWidth={1.75} />
              {dmUnread > 0 && (
                <span
                  className="tabular-nums absolute -top-1 -right-2 min-w-[14px] h-[14px] px-0.5 rounded-full text-[9px] font-semibold text-white flex items-center justify-center"
                  style={{ backgroundColor: 'var(--status-dnd)' }}
                >
                  {dmUnread > 9 ? '9+' : dmUnread}
                </span>
              )}
            </span>
            <span>Friends</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSheet(null);
              openSettings('account');
            }}
            aria-label="Open User Settings"
            className="lc-press flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[11px] font-medium cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Settings size={18} strokeWidth={1.75} />
            <span>Settings</span>
          </button>
        </div>
      </nav>

      <Dialog.Root open={sheet !== null} onOpenChange={(open) => !open && setSheet(null)}>
        <Dialog.Portal>
          <Dialog.Overlay
            className="md:hidden fixed inset-0 z-[80]"
            style={{ backgroundColor: 'rgba(10, 12, 16, 0.62)' }}
          />
          <Dialog.Content
            className="md:hidden fixed inset-y-0 left-0 z-[81] flex max-w-[92vw] h-full focus:outline-none"
            style={{
              backgroundColor: 'var(--surface-0)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <Dialog.Title className="sr-only">
              {sheet === 'servers' ? 'Servers navigation' : 'Channels navigation'}
            </Dialog.Title>
            <Dialog.Description className="sr-only">
              Browse servers, categories, channels, and direct messages.
            </Dialog.Description>
            <Dock forceVisible />
            <Sidebar forceVisible onNavigate={() => setSheet(null)} />
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close navigation drawer"
                className="absolute top-2 right-2 flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
