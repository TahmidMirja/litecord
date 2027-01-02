// Top Channel Header (48px tall) — Calm progressive disclosure:
// Left: Mobile nav drawer trigger (<768px), channel icon + name + truncated topic.
// Right: Threads, Pins, Member List Toggle, Notifications Inbox, Search, More Menu, and native window controls.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import {
  Bell,
  BellOff,
  Bookmark,
  Calendar,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Command,
  Compass,
  EyeOff,
  Film,
  Gamepad2,
  Hash,
  Inbox,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  MessageSquareText,
  MessagesSquare,
  Mic,
  MoreHorizontal,
  PenTool,
  PhoneCall,
  Pin,
  Radio,
  Search,
  Settings,
  Timer,
  Trophy,
  Tv,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { useCosmeticsStore } from '../../stores/useCosmeticsStore';
import { useModalStore, type GlobalModalId } from '../../stores/useModalStore';
import { getCosmeticById } from '../../data/cosmeticsRegistry';
import { winToggleMaximize } from '../../lib/tauri';
import { computePairFingerprint, getOrCreateLocalKeyPair } from '../../lib/e2ee';
import { isDmE2eeEnabled, primePeerPublicKey, setDmE2eeEnabled } from '../../lib/dmE2eeState';
import { getSupabase } from '../../lib/supabase';
import { ConfirmDialog, EmptyState, LcTooltip } from '../ui/primitives';
import { Dock } from './Dock';
import { Sidebar } from './Sidebar';

type ChannelNotifPref = 'default' | 'all' | 'mentions' | 'nothing';

const NOTIF_PREFS_STORAGE_KEY = 'lc.channelNotifPref.v1';

function loadNotifPrefs(): Record<string, ChannelNotifPref> {
  try {
    const raw = localStorage.getItem(NOTIF_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, ChannelNotifPref>) : {};
  } catch {
    return {};
  }
}

function saveNotifPrefs(map: Record<string, ChannelNotifPref>): void {
  try {
    localStorage.setItem(NOTIF_PREFS_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

function formatMuteRemaining(until: number | undefined): string {
  if (!until) return '';
  if (until === -1) return 'Until turned back on';
  const diffMs = until - Date.now();
  if (diffMs <= 0) return '';
  const mins = Math.ceil(diffMs / 60_000);
  if (mins < 60) return `Muted for ${mins}m`;
  const hrs = Math.ceil(mins / 60);
  return `Muted for ${hrs}h`;
}

const MUTE_DURATION_OPTIONS: readonly { id: string; label: string; ms: number }[] = [
  { id: '15m', label: 'For 15 minutes', ms: 15 * 60_000 },
  { id: '1h', label: 'For 1 hour', ms: 60 * 60_000 },
  { id: '8h', label: 'For 8 hours', ms: 8 * 60 * 60_000 },
  { id: '24h', label: 'For 24 hours', ms: 24 * 60 * 60_000 },
  { id: 'forever', label: 'Until I turn it back on', ms: -1 },
];

export function Topbar() {
  const viewMode = useAppStore((s) => s.viewMode);
  const channels = useAppStore((s) => s.channels);
  const servers = useAppStore((s) => s.servers);
  const dms = useAppStore((s) => s.dms);
  const activeChannelId = useAppStore((s) => s.activeChannelId);
  const activeDmId = useAppStore((s) => s.activeDmId);
  const activeVoiceViewChannelId = useAppStore((s) => s.activeVoiceViewChannelId);
  const activeCall = useAppStore((s) => s.activeCall);
  const ongoingCallsByChannel = useAppStore((s) => s.ongoingCallsByChannel);
  const setActiveVoiceViewChannelId = useAppStore((s) => s.setActiveVoiceViewChannelId);
  const drawerOpen = useAppStore((s) => s.drawerOpen);
  const drawerTab = useAppStore((s) => s.drawerTab);
  const navHistory = useAppStore((s) => s.navHistory);
  const navHistoryIndex = useAppStore((s) => s.navHistoryIndex);
  const unreadCleared = useAppStore((s) => s.unreadClearedChannels);

  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const setDrawerTab = useAppStore((s) => s.setDrawerTab);
  const navBack = useAppStore((s) => s.navBack);
  const navForward = useAppStore((s) => s.navForward);
  const setQuickSearchOpen = useAppStore((s) => s.setQuickSearchOpen);
  const openSettings = useAppStore((s) => s.openSettings);
  const setServerAdminOpen = useAppStore((s) => s.setServerAdminOpen);
  const setGroupDmSettingsOpen = useAppStore((s) => s.setGroupDmSettingsOpen);
  const setEventsModalOpen = useAppStore((s) => s.setEventsModalOpen);
  const setXpLeaderboardOpen = useAppStore((s) => s.setXpLeaderboardOpen);
  const selectChannel = useAppStore((s) => s.selectChannel);
  const selectServer = useAppStore((s) => s.selectServer);
  const selectDm = useAppStore((s) => s.selectDm);
  const markAllRead = useAppStore((s) => s.markAllRead);
  const joinVoiceChannel = useAppStore((s) => s.joinVoiceChannel);
  const leaveGroupDm = useAppStore((s) => s.leaveGroupDm);
  const channelMuteUntil = useAppStore((s) => s.channelMuteUntil);
  const setChannelMuteUntil = useAppStore((s) => s.setChannelMuteUntil);
  const addToast = useAppStore((s) => s.addToast);

  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [e2eeFingerprint, setE2eeFingerprint] = useState<string | null>(null);
  const [e2eeOpen, setE2eeOpen] = useState(false);
  const [e2eeActive, setE2eeActive] = useState(false);

  const handleOpenE2eeInfo = async () => {
    const startDmId = activeDm?.id;
    const authId = useAppStore.getState().authUserId;
    if (!authId || !startDmId || !activeDm?.otherUserId) return;
    setE2eeActive(isDmE2eeEnabled(startDmId));
    try {
      const mine = await getOrCreateLocalKeyPair(authId);
      const sb = getSupabase();
      if (sb) {
        await sb.from('dm_e2ee_keys').upsert({
          user_id: authId,
          public_key_jwk: mine.publicJwk,
          fingerprint: mine.fingerprint,
          updated_at: new Date().toISOString(),
        });
        const { data: peer } = await sb
          .from('dm_e2ee_keys')
          .select('public_key_jwk, fingerprint')
          .eq('user_id', activeDm.otherUserId)
          .maybeSingle();
        if (useAppStore.getState().activeDmId !== startDmId) return;
        if (peer?.public_key_jwk) {
          primePeerPublicKey(activeDm.otherUserId, peer.public_key_jwk as JsonWebKey);
          setE2eeFingerprint(await computePairFingerprint(mine.publicJwk, peer.public_key_jwk as JsonWebKey));
        } else {
          setE2eeFingerprint(`Your key: ${mine.fingerprint} (waiting for peer)`);
        }
      } else {
        setE2eeFingerprint(`Your key: ${mine.fingerprint}`);
      }
      setE2eeOpen(true);
    } catch {
      addToast('Could not load encryption key right now.');
    }
  };
  const [inboxOpen, setInboxOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const openGlobalModal = useModalStore((s) => s.openModal);
  const openAfterMenuClose = (fn: () => void) => {
    window.setTimeout(fn, 30);
  };
  const openModalSafe = (id: Exclude<GlobalModalId, null>) => {
    openAfterMenuClose(() => openGlobalModal(id));
  };

  useEffect(() => {
    const onOpenLfg = (ev: Event) => {
      const detail = (ev as CustomEvent<{ game?: string; modeRank?: string; slotsTotal?: number; note?: string } | null>).detail;
      openGlobalModal('lfg', { lfgInit: detail ?? null });
    };
    window.addEventListener('lc:open-lfg', onOpenLfg);
    return () => window.removeEventListener('lc:open-lfg', onOpenLfg);
  }, [openGlobalModal]);
  const [searchDraft, setSearchDraft] = useState('');
  const [notifPrefs, setNotifPrefs] = useState<Record<string, ChannelNotifPref>>(() => loadNotifPrefs());
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const canGoBack = navHistoryIndex > 0;
  const canGoForward = navHistoryIndex >= 0 && navHistoryIndex < navHistory.length - 1;

  // Global Alt+Left / Alt+Right back-forward navigation (outside editable fields)
  // Alt+ArrowLeft / Alt+ArrowRight global shortcuts are owned by App.tsx (prevents double-step).

  const dispatchSearchQuery = (raw: string) => {
    const q = raw.trim();
    try {
      sessionStorage.setItem('lc.pendingSearchQuery', q);
    } catch {}
    setDrawerTab('search');
    window.dispatchEvent(new CustomEvent('lc:search-query', { detail: q }));
  };

  const activeChannel = channels.find((c) => c.id === activeChannelId);
  const activeVoiceChannel = useMemo(
    () =>
      activeVoiceViewChannelId
        ? channels.find(
            (c) =>
              c.id === activeVoiceViewChannelId &&
              (c.kind === 'voice' || c.kind === 'stage'),
          ) ?? null
        : null,
    [activeVoiceViewChannelId, channels],
  );
  const isVoiceStageView = Boolean(
    activeVoiceChannel || (activeVoiceViewChannelId && activeVoiceViewChannelId === activeDmId),
  );
  const activeDm = activeDmId ? dms.find((d) => d.id === activeDmId) : null;
  const isDiscover = viewMode === 'discover';
  const showingFriends = viewMode === 'dms' && !activeDm && !isVoiceStageView;
  const hideChannelControls = showingFriends || isDiscover || isVoiceStageView;

  const inboxItems = useMemo(() => {
    const serverNameMap = new Map(servers.map((s) => [s.id, s.name]));
    const items: {
      id: string;
      kind: 'channel' | 'dm';
      label: string;
      subtitle: string;
      count: number;
      serverId?: string;
    }[] = [];

    for (const dm of dms) {
      if (dm.unread > 0) {
        items.push({
          id: dm.id,
          kind: 'dm',
          label: dm.name,
          subtitle: dm.isGroup ? 'Group DM' : 'Direct message',
          count: dm.unread,
        });
      }
    }

    for (const ch of channels) {
      if (unreadCleared[ch.id]) continue;
      const count = ch.mentions ?? 0;
      if (count > 0 || (ch.unread ?? 0) > 0) {
        items.push({
          id: ch.id,
          kind: 'channel',
          label: `#${ch.name}`,
          subtitle: serverNameMap.get(ch.serverId) || 'Server',
          count: count || 1,
          serverId: ch.serverId,
        });
      }
    }

    return items;
  }, [channels, dms, servers, unreadCleared]);

  const pendingGifts = useCosmeticsStore((s) => s.pendingGifts);
  const claimGift = useCosmeticsStore((s) => s.claimGift);
  const skipGift = useCosmeticsStore((s) => s.skipGift);
  const usersById = useAppStore((s) => s.usersById);
  const inboxCount = useMemo(
    () => inboxItems.reduce((sum, item) => sum + item.count, 0) + pendingGifts.length,
    [inboxItems, pendingGifts.length],
  );

  const handleMarkInboxAllRead = () => {
    markAllRead();
  };

  const handleToggleMax = async () => {
    await winToggleMaximize();
  };

  const renderGlyph = () => {
    if (isVoiceStageView && activeVoiceChannel) {
      return activeVoiceChannel.kind === 'stage' ? (
        <Radio size={17} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
      ) : (
        <Volume2 size={17} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
      );
    }
    if (isDiscover) {
      return <Compass size={17} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} className="shrink-0" />;
    }
    if (viewMode === 'dms') {
      return activeDm ? (
        <MessageSquare size={16} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
      ) : (
        <Users size={16} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
      );
    }
    if (!activeChannel) return null;
    const k = activeChannel.kind as string;
    if (k === 'stage') return <Radio size={16} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} className="shrink-0" />;
    if (k === 'announcement') return <Megaphone size={16} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} className="shrink-0" />;
    if (k === 'forum') return <MessagesSquare size={16} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} className="shrink-0" />;
    return <Hash size={18} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} className="shrink-0" />;
  };

  const titleText = isVoiceStageView && activeVoiceChannel
    ? activeVoiceChannel.name
    : isDiscover
      ? 'Discover Servers'
      : viewMode === 'dms'
        ? (activeDm ? activeDm.name : 'Friends')
        : (activeChannel?.name ?? 'general');
  const topicText = isVoiceStageView || isDiscover
    ? undefined
    : viewMode === 'servers'
      ? activeChannel?.topic
      : activeDm?.isGroup
        ? `${activeDm.memberCount} members`
        : undefined;

  const muteTargetId = isVoiceStageView && activeVoiceChannel
    ? activeVoiceChannel.id
    : viewMode === 'dms' && activeDm
      ? activeDm.id
      : viewMode === 'servers' && activeChannel
        ? activeChannel.id
        : null;
  const muteTargetKind = viewMode === 'dms' && activeDm
    ? (activeDm.isGroup ? 'Group' : 'DM')
    : 'Channel';
  const muteUntilVal = muteTargetId ? channelMuteUntil[muteTargetId] : undefined;
  const isTargetMuted = Boolean(muteUntilVal && (muteUntilVal === -1 || muteUntilVal > Date.now()));
  const activeNotifPref: ChannelNotifPref = muteTargetId ? (notifPrefs[muteTargetId] ?? 'default') : 'default';

  const setTargetNotifPref = (pref: ChannelNotifPref) => {
    if (!muteTargetId) return;
    setNotifPrefs((prev) => {
      const next = { ...prev, [muteTargetId]: pref };
      saveNotifPrefs(next);
      return next;
    });
    const labels: Record<ChannelNotifPref, string> = {
      default: muteTargetKind === 'Channel' ? 'Using category default' : 'Using default alerts',
      all: 'All messages',
      mentions: 'Only @mentions',
      nothing: 'Nothing',
    };
    addToast(`Notifications: ${labels[pref]}`);
  };

  return (
    <header
      className="h-12 px-2.5 sm:px-3.5 flex items-center justify-between gap-2 shrink-0 select-none min-w-0"
      style={{
        backgroundColor: 'var(--surface-2)',
        borderBottom: '1px solid var(--border-subtle)',
      }}
    >
      {/* Left: Mobile Drawer Button + Channel Icon + Title + Truncated Topic (drag region) */}
      <div className="flex items-center gap-2 min-w-0 flex-1 h-full overflow-hidden">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open navigation menu"
          className="md:hidden lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Menu size={18} strokeWidth={1.75} />
        </button>

        {!isDiscover && (
          <div className="hidden lg:flex items-center gap-0.5 shrink-0 mr-0.5">
            <LcTooltip label="Back (Alt+Left)">
              <button
                type="button"
                disabled={!canGoBack}
                onClick={navBack}
                aria-label="Navigate back"
                className="lc-press flex items-center justify-center w-6 h-6 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-35 disabled:cursor-default disabled:hover:bg-transparent"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronLeft size={15} strokeWidth={1.75} />
              </button>
            </LcTooltip>
            <LcTooltip label="Forward (Alt+Right)">
              <button
                type="button"
                disabled={!canGoForward}
                onClick={navForward}
                aria-label="Navigate forward"
                className="lc-press flex items-center justify-center w-6 h-6 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-35 disabled:cursor-default disabled:hover:bg-transparent"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronRight size={15} strokeWidth={1.75} />
              </button>
            </LcTooltip>
          </div>
        )}

        <div
          data-tauri-drag-region
          onDoubleClick={() => void handleToggleMax()}
          className="flex items-center gap-2 min-w-0 flex-1 h-full cursor-default"
        >
          {renderGlyph()}
          <h1
            data-tauri-drag-region
            className="text-[15px] font-semibold tracking-[-0.01em] truncate min-w-0"
            style={{ color: 'var(--text-primary)' }}
          >
            {titleText}
          </h1>
          {topicText && (
            <span
              data-tauri-drag-region
              className="hidden xl:inline text-[13px] truncate pl-3 ml-1 min-w-0"
              style={{
                color: 'var(--text-muted)',
                borderLeft: '1px solid var(--border-default)',
              }}
            >
              {topicText}
            </span>
          )}
        </div>
      </div>

      {/* Right: essential controls cleanly aligned inside header (titlebar sits in its own 28px strip above) */}
      <div className="flex items-center gap-1 shrink-0">
        {!hideChannelControls && (
          <>
            {muteTargetId && (
              <DropdownMenu.Root>
                <LcTooltip label={isTargetMuted ? `Unmute ${muteTargetKind}` : `Notification settings`}>
                  <DropdownMenu.Trigger asChild>
                    <button
                      type="button"
                      aria-label={isTargetMuted ? `${muteTargetKind} muted — notification settings` : `${muteTargetKind} notification settings`}
                      className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{
                        color: isTargetMuted ? 'var(--status-dnd)' : 'var(--text-secondary)',
                      }}
                    >
                      {isTargetMuted ? <BellOff size={16} strokeWidth={1.75} /> : <Bell size={16} strokeWidth={1.75} />}
                    </button>
                  </DropdownMenu.Trigger>
                </LcTooltip>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={8}
                    className="lc-pop-in z-[85] w-60 p-1.5 rounded-[12px] focus:outline-none"
                    style={{
                      backgroundColor: 'var(--surface-3)',
                      border: '1px solid var(--border-default)',
                      boxShadow: 'var(--shadow-popover)',
                    }}
                  >
                    {isTargetMuted ? (
                      <DropdownMenu.Item
                        onSelect={() => {
                          setChannelMuteUntil(muteTargetId, null);
                          addToast(`Unmuted ${muteTargetKind.toLowerCase()}`);
                        }}
                        className="flex flex-col items-start justify-center px-2.5 py-2 rounded-[7px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <span className="font-medium">Unmute {muteTargetKind}</span>
                        {formatMuteRemaining(muteUntilVal) && (
                          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {formatMuteRemaining(muteUntilVal)}
                          </span>
                        )}
                      </DropdownMenu.Item>
                    ) : (
                      <DropdownMenu.Sub>
                        <DropdownMenu.SubTrigger
                          className="flex items-center justify-between gap-2 px-2.5 h-9 rounded-[7px] text-[13px] font-medium outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <span>Mute {muteTargetKind}</span>
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </DropdownMenu.SubTrigger>
                        <DropdownMenu.Portal>
                          <DropdownMenu.SubContent
                            sideOffset={6}
                            className="lc-pop-in z-[90] w-52 p-1.5 rounded-[10px] focus:outline-none"
                            style={{
                              backgroundColor: 'var(--surface-3)',
                              border: '1px solid var(--border-default)',
                              boxShadow: 'var(--shadow-popover)',
                            }}
                          >
                            {MUTE_DURATION_OPTIONS.map((opt) => (
                              <DropdownMenu.Item
                                key={opt.id}
                                onSelect={() => {
                                  const until = opt.ms === -1 ? -1 : Date.now() + opt.ms;
                                  setChannelMuteUntil(muteTargetId, until);
                                  addToast(`${muteTargetKind} muted ${opt.label.toLowerCase()}`);
                                }}
                                className="flex items-center px-2.5 h-8 rounded-[6px] text-[12.5px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {opt.label}
                              </DropdownMenu.Item>
                            ))}
                          </DropdownMenu.SubContent>
                        </DropdownMenu.Portal>
                      </DropdownMenu.Sub>
                    )}

                    <DropdownMenu.Separator className="my-1.5 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

                    {([
                      {
                        id: 'default' as const,
                        label: muteTargetKind === 'Channel' ? 'Use Category Default' : 'Use Default',
                        sub: muteTargetKind === 'Channel' ? 'Only @mentions' : 'All messages',
                      },
                      { id: 'all' as const, label: 'All Messages' },
                      { id: 'mentions' as const, label: 'Only @mentions' },
                      { id: 'nothing' as const, label: 'Nothing' },
                    ]).map((opt) => {
                      const selected = activeNotifPref === opt.id;
                      return (
                        <DropdownMenu.Item
                          key={opt.id}
                          onSelect={() => setTargetNotifPref(opt.id)}
                          className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[7px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <div className="min-w-0">
                            <div className="font-medium leading-tight">{opt.label}</div>
                            {opt.sub && (
                              <div className="text-[11px] leading-tight mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                {opt.sub}
                              </div>
                            )}
                          </div>
                          <span
                            className="w-4 h-4 rounded-full flex items-center justify-center shrink-0"
                            style={{
                              border: `1.5px solid ${selected ? 'var(--accent)' : 'var(--border-strong)'}`,
                              backgroundColor: selected ? 'var(--accent)' : 'transparent',
                            }}
                          >
                            {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </span>
                        </DropdownMenu.Item>
                      );
                    })}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )}

            {viewMode === 'dms' && activeDm && (
              <>
                {activeCall?.channelId === activeDm.id ? (
                  <button
                    type="button"
                    onClick={() => setActiveVoiceViewChannelId(activeDm.id)}
                    aria-label="Open active call"
                    className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--status-online)' }}
                  >
                    <PhoneCall size={14} strokeWidth={2} />
                    <span>In Call · View</span>
                  </button>
                ) : ongoingCallsByChannel[activeDm.id] ? (
                  <button
                    type="button"
                    onClick={() => joinVoiceChannel(activeDm.id, activeDm.name)}
                    aria-label="Join ongoing call"
                    className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--status-online)' }}
                  >
                    <PhoneCall size={14} strokeWidth={2} />
                    <span>Join Call</span>
                  </button>
                ) : (
                  <LcTooltip label="Start voice / video call">
                    <button
                      type="button"
                      onClick={() => joinVoiceChannel(activeDm.id, activeDm.name)}
                      aria-label="Start DM call"
                      className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{ color: 'var(--status-online)' }}
                    >
                      <PhoneCall size={16} strokeWidth={1.75} />
                    </button>
                  </LcTooltip>
                )}
                {!activeDm.isGroup && activeDm.otherUserId && (
                  <LcTooltip label="E2EE Encryption & Safety Fingerprint">
                    <button
                      type="button"
                      onClick={() => void handleOpenE2eeInfo()}
                      aria-label="Encryption fingerprint"
                      className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{ color: 'var(--status-online)' }}
                    >
                      <Lock size={15} strokeWidth={1.85} />
                    </button>
                  </LcTooltip>
                )}
                {activeDm.isGroup && (
                  <>
                    <LcTooltip label="Group settings">
                      <button
                        type="button"
                        onClick={() => setGroupDmSettingsOpen(true)}
                        aria-label="Group DM settings"
                        className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <Settings size={16} strokeWidth={1.75} />
                      </button>
                    </LcTooltip>
                    <LcTooltip label="Leave group">
                      <button
                        type="button"
                        onClick={() => setLeaveConfirmOpen(true)}
                        aria-label="Leave group"
                        className="lc-press flex items-center gap-1 px-2 lg:px-2.5 h-8 rounded-[8px] text-[12px] font-medium hover:bg-[var(--surface-4)] cursor-pointer"
                        style={{ color: 'var(--status-dnd)' }}
                      >
                        <LogOut size={14} strokeWidth={1.75} />
                        <span className="hidden lg:inline">Leave</span>
                      </button>
                    </LcTooltip>
                  </>
                )}
              </>
            )}

            {viewMode === 'servers' && activeChannel && activeChannel.kind !== 'voice' && activeChannel.kind !== 'stage' && (
              <>
                <LcTooltip label="Events">
                  <button
                    type="button"
                    onClick={() => setEventsModalOpen(true)}
                    aria-label="Server events"
                    className="hidden xl:flex lc-press items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Calendar size={16} strokeWidth={1.75} />
                  </button>
                </LcTooltip>
                <LcTooltip label="XP Leaderboard">
                  <button
                    type="button"
                    onClick={() => setXpLeaderboardOpen(true)}
                    aria-label="XP Leaderboard"
                    className="hidden xl:flex lc-press items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Trophy size={16} strokeWidth={1.75} />
                  </button>
                </LcTooltip>
              </>
            )}

            <LcTooltip label="Threads">
              <button
                type="button"
                onClick={() => toggleDrawer('threads')}
                aria-label="Toggle threads"
                className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                style={{
                  backgroundColor: drawerOpen && drawerTab === 'threads' ? 'var(--surface-4)' : 'transparent',
                  color: drawerOpen && drawerTab === 'threads' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <MessageSquareText size={16} strokeWidth={1.75} />
              </button>
            </LcTooltip>

            <LcTooltip label="Pinned messages">
              <button
                type="button"
                onClick={() => toggleDrawer('pins')}
                aria-label="Toggle pinned messages"
                className="hidden lg:flex lc-press items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                style={{
                  backgroundColor: drawerOpen && drawerTab === 'pins' ? 'var(--surface-4)' : 'transparent',
                  color: drawerOpen && drawerTab === 'pins' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <Pin size={16} strokeWidth={1.75} />
              </button>
            </LcTooltip>

            <LcTooltip label={drawerOpen && drawerTab === 'members' ? 'Hide member list' : 'Show member list'}>
              <button
                type="button"
                onClick={() => toggleDrawer('members')}
                aria-label="Toggle member list"
                className="hidden lg:flex lc-press items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                style={{
                  backgroundColor: drawerOpen && drawerTab === 'members' ? 'var(--surface-4)' : 'transparent',
                  color: drawerOpen && drawerTab === 'members' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <Users size={16} strokeWidth={1.75} />
              </button>
            </LcTooltip>

            {/* Expanding Search Bar (144px → 240px on focus) on xl+, compact icon below xl */}
            <LcTooltip label="Search messages">
              <button
                type="button"
                onClick={() => toggleDrawer('search')}
                aria-label="Search channel messages"
                className="xl:hidden lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                style={{
                  backgroundColor: drawerOpen && drawerTab === 'search' ? 'var(--surface-4)' : 'transparent',
                  color: drawerOpen && drawerTab === 'search' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <Search size={16} strokeWidth={1.75} />
              </button>
            </LcTooltip>
            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                dispatchSearchQuery(searchDraft);
              }}
              onClick={() => {
                searchInputRef.current?.focus();
                if (!drawerOpen || drawerTab !== 'search') {
                  dispatchSearchQuery(searchDraft);
                }
              }}
              className="hidden xl:flex items-center gap-1.5 h-8 px-2.5 w-32 focus-within:w-52 rounded-[8px] ml-0.5 transition-[width,background-color,border-color] duration-200 ease-out cursor-text shrink-0"
              style={{
                backgroundColor: 'var(--surface-1)',
                border: `1px solid ${drawerOpen && drawerTab === 'search' ? 'var(--accent)' : 'var(--border-subtle)'}`,
                color: 'var(--text-muted)',
              }}
            >
              <Search size={14} strokeWidth={1.75} className="shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchDraft}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setSearchDraft(nextVal);
                  if (drawerOpen && drawerTab === 'search') {
                    window.dispatchEvent(new CustomEvent('lc:search-query', { detail: nextVal }));
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchDraft('');
                    searchInputRef.current?.blur();
                  }
                }}
                placeholder="Search"
                aria-label="Search channel messages"
                className="flex-1 min-w-0 bg-transparent text-[12.5px] focus:outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              {searchDraft && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSearchDraft('');
                    window.dispatchEvent(new CustomEvent('lc:search-query', { detail: '' }));
                    searchInputRef.current?.focus();
                  }}
                  className="flex items-center justify-center w-4 h-4 rounded hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X size={11} strokeWidth={1.75} />
                </button>
              )}
            </form>
          </>
        )}

        {/* Notification Inbox Popover */}
        <Popover.Root open={inboxOpen} onOpenChange={setInboxOpen}>
          <LcTooltip label="Inbox">
            <Popover.Trigger asChild>
              <button
                type="button"
                aria-label={inboxCount > 0 ? `Inbox (${inboxCount} unread)` : 'Inbox'}
                className="lc-press relative flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                style={{
                  backgroundColor: inboxOpen ? 'var(--surface-4)' : 'transparent',
                  color: inboxOpen ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <Inbox size={16} strokeWidth={1.75} />
                {inboxCount > 0 && (
                  <span
                    className="tabular-nums absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-semibold text-white flex items-center justify-center"
                    style={{
                      backgroundColor: 'var(--status-dnd)',
                      border: '2px solid var(--surface-2)',
                    }}
                  >
                    {inboxCount > 99 ? '99+' : inboxCount}
                  </span>
                )}
              </button>
            </Popover.Trigger>
          </LcTooltip>

          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={8}
              className="lc-pop-in z-[75] w-72 rounded-[12px] overflow-hidden"
              style={{
                backgroundColor: 'var(--surface-3)',
                border: '1px solid var(--border-default)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              <div
                className="px-3.5 py-2.5 flex items-center justify-between"
                style={{ borderBottom: '1px solid var(--border-subtle)' }}
              >
                <span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Inbox
                </span>
                {inboxItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkInboxAllRead}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium cursor-pointer hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    <CheckCheck size={12} strokeWidth={1.75} />
                    <span>Mark all read</span>
                  </button>
                )}
              </div>

              <div className="max-h-72 overflow-y-auto lc-scroll p-2 space-y-1">
                {pendingGifts.map((gift) => {
                  const item = getCosmeticById(gift.cosmetic_id);
                  const sender = usersById[gift.sender_id]?.displayName ?? 'A friend';
                  if (!item) return null;
                  return (
                    <div
                      key={gift.id}
                      className="p-2.5 rounded-[8px] space-y-2"
                      style={{ backgroundColor: 'var(--accent-soft)', border: '1px solid var(--border-default)' }}
                    >
                      <div className="text-[12px]" style={{ color: 'var(--text-primary)' }}>
                        <strong>{sender}</strong> gifted you <strong>{item.name}</strong>
                        {gift.message ? <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>&ldquo;{gift.message}&rdquo;</div> : null}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void skipGift(gift.id)}
                          className="h-6 px-2.5 rounded-[5px] text-[11px] font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                        >
                          Skip
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void claimGift(gift).then((ok) => {
                              if (ok) addToast(`Equipped ${item.name}!`);
                            });
                          }}
                          className="h-6 px-2.5 rounded-[5px] text-[11px] font-semibold cursor-pointer"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          Equip now
                        </button>
                      </div>
                    </div>
                  );
                })}
                {inboxItems.length === 0 && pendingGifts.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<Bell size={16} strokeWidth={1.75} />}
                    title="All caught up"
                    description="No unread mentions or direct messages right now."
                  />
                ) : (
                  inboxItems.map((item) => (
                    <button
                      key={`${item.kind}-${item.id}`}
                      type="button"
                      onClick={() => {
                        if (item.kind === 'dm') {
                          selectDm(item.id);
                          useAppStore.setState((s) => ({
                            dms: s.dms.map((d) => (d.id === item.id ? { ...d, unread: 0 } : d)),
                          }));
                        } else {
                          if (item.serverId) selectServer(item.serverId);
                          selectChannel(item.id);
                        }
                        setInboxOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px] text-left hover:bg-[var(--surface-4)] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                          {item.label}
                        </div>
                        <div className="text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {item.subtitle}
                        </div>
                      </div>
                      <span
                        className="tabular-nums min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-semibold text-white flex items-center justify-center shrink-0"
                        style={{ backgroundColor: 'var(--status-dnd)' }}
                      >
                        {item.count > 99 ? '99+' : item.count}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        {/* Overflow More Menu */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label="More options"
              className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <MoreHorizontal size={16} strokeWidth={1.75} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={6}
              className="lc-pop-in w-52 p-1.5 rounded-[10px] z-[85]"
              style={{
                backgroundColor: 'var(--surface-3)',
                border: '1px solid var(--border-default)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              <DropdownMenu.Item
                onSelect={() => setQuickSearchOpen(true)}
                className="flex items-center justify-between px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <span className="flex items-center gap-2">
                  <Command size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                  Quick Switcher
                </span>
                <span className="mono-font text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Ctrl+K</span>
              </DropdownMenu.Item>
              {!hideChannelControls && (
                <DropdownMenu.Item
                  onSelect={() => toggleDrawer('notes')}
                  className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <Bookmark size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                  Saved Notes
                </DropdownMenu.Item>
              )}
              {!hideChannelControls && (
                <>
                  <DropdownMenu.Item
                    onSelect={() => toggleDrawer('pins')}
                    className="lg:hidden flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <Pin size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                    Pinned Messages
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => toggleDrawer('members')}
                    className="lg:hidden flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <Users size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                    {drawerOpen && drawerTab === 'members' ? 'Hide Member List' : 'Show Member List'}
                  </DropdownMenu.Item>
                </>
              )}
              {!isVoiceStageView && viewMode === 'servers' && activeChannel && activeChannel.kind !== 'voice' && activeChannel.kind !== 'stage' && (
                <>
                  <DropdownMenu.Item
                    onSelect={() => setEventsModalOpen(true)}
                    className="xl:hidden flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <Calendar size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                    Server Events
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => setXpLeaderboardOpen(true)}
                    className="xl:hidden flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <Trophy size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                    XP Leaderboard
                  </DropdownMenu.Item>
                </>
              )}
              <DropdownMenu.Item
                onSelect={() => openModalSafe('whiteboard')}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--accent)' }}
              >
                <PenTool size={14} strokeWidth={1.75} />
                Whiteboard Studio
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => openModalSafe('watch')}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Tv size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Watch Together
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => openModalSafe('pomodoro')}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Timer size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Focus / Pomodoro Timer
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => openModalSafe('vault')}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Bookmark size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Saved Messages Vault
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => openModalSafe('replay')}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Film size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Instant Replay (Last 30s)
              </DropdownMenu.Item>
              {viewMode === 'servers' && activeChannel && (
                <DropdownMenu.Item
                  onSelect={() => openModalSafe('lfg')}
                  className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <Gamepad2 size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                  LFG Squad Lobbies
                </DropdownMenu.Item>
              )}
              <DropdownMenu.Item
                onSelect={() => openAfterMenuClose(() => window.dispatchEvent(new CustomEvent('lc:toggle-privacy-blur')))}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <EyeOff size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Privacy Blur (Ctrl+Shift+B)
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => openModalSafe('clip-recorder')}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Mic size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Record Sound Bite (≤15s)
              </DropdownMenu.Item>
              {viewMode === 'servers' && activeChannel && (
                <DropdownMenu.Item
                  onSelect={() => openModalSafe('guest-invite')}
                  className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <Compass size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                  Guest Browser Invite Link
                </DropdownMenu.Item>
              )}
              {viewMode === 'servers' && (
                <>
                  <DropdownMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                  <DropdownMenu.Item
                    onSelect={() =>
                      openAfterMenuClose(() => {
                        const st = useAppStore.getState();
                        if (st.servers.length === 0) {
                          st.addToast('Create or join a server first to open Server Settings.');
                          st.setCreateServerModalOpen(true);
                          return;
                        }
                        if (!st.activeServerId) st.selectServer(st.servers[0].id);
                        setServerAdminOpen(true);
                      })
                    }
                    className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <Settings size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                    Server Settings
                  </DropdownMenu.Item>
                </>
              )}
              <DropdownMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
              <DropdownMenu.Item
                onSelect={() => openAfterMenuClose(() => openSettings('appearance'))}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Settings size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Appearance & Settings
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>

      {/* Accessible Leave Group ConfirmDialog (replaces window.confirm) */}
      <ConfirmDialog
        open={leaveConfirmOpen}
        onOpenChange={setLeaveConfirmOpen}
        title={`Leave "${activeDm?.name ?? 'group'}"?`}
        description="You will no longer receive messages from this group DM unless a member invites you back."
        confirmLabel="Leave group"
        cancelLabel="Stay"
        destructive
        onConfirm={async () => {
          if (!activeDm) return;
          const ok = await leaveGroupDm(activeDm.id);
          if (!ok) useAppStore.getState().addToast('Could not leave group chat. Please try again.');
        }}
      />

      <ConfirmDialog
        open={e2eeOpen}
        onOpenChange={setE2eeOpen}
        title="DM End-to-End Encryption (AES-GCM)"
        description={
          e2eeFingerprint
            ? `Auto-encrypt outgoing DM messages: ${e2eeActive ? 'ON (AES-GCM-256)' : 'OFF (standard TLS)'}\nECDH P-256 safety fingerprint:\n\n${e2eeFingerprint}`
            : 'Generating client-side keypair…'
        }
        confirmLabel={e2eeActive ? 'Disable E2EE' : 'Enable E2EE'}
        cancelLabel="Close"
        onConfirm={() => {
          if (activeDm?.id) {
            const next = !e2eeActive;
            setDmE2eeEnabled(activeDm.id, next);
            setE2eeActive(next);
            addToast(next ? 'E2EE auto-encryption enabled for this DM' : 'E2EE disabled for this DM');
          }
          setE2eeOpen(false);
        }}
      />

      {/* Responsive Mobile Navigation Drawer (<768px) */}
      <Dialog.Root open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <Dialog.Portal>
          <Dialog.Overlay
            className="md:hidden fixed inset-0 z-[80]"
            style={{ backgroundColor: 'var(--backdrop-modal)' }}
          />
          <Dialog.Content
            className="md:hidden fixed inset-y-0 left-0 z-[81] flex max-w-[92vw] h-full focus:outline-none"
            style={{
              backgroundColor: 'var(--surface-0)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <Dialog.Title className="sr-only">Servers and channels navigation</Dialog.Title>
            <Dialog.Description className="sr-only">
              Switch between servers, channels, and direct messages.
            </Dialog.Description>
            <Dock forceVisible />
            <Sidebar forceVisible onNavigate={() => setMobileNavOpen(false)} />
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close navigation menu"
                className="absolute top-2 right-2 flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </header>
  );
}
