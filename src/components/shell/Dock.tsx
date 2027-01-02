import { useEffect, useMemo, useRef, useState } from 'react';
import * as ContextMenu from '@radix-ui/react-context-menu';
import * as Dialog from '@radix-ui/react-dialog';
import * as Popover from '@radix-ui/react-popover';
import { m } from 'motion/react';
import {
  CheckCheck,
  ChevronRight,
  Compass,
  Copy,
  Folder,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  HeadphoneOff,
  MicOff,
  Pencil,
  PhoneCall,
  Plus,
  Radio,
  Settings,
  Trash2,
  UserPlus,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { useVoiceStore } from '../../stores/useVoiceStore';
import { broadcastCallInvite } from '../../lib/realtime';
import { stopRingtone } from '../../lib/sfx';
import { Avatar } from '../ui/Avatar';
import { BrandMark } from '../ui/BrandMark';
import { LcTooltip } from '../ui/primitives';

interface ServerFolder {
  id: string;
  name: string;
  color: string;
  serverIds: string[];
  collapsed: boolean;
}

const FOLDER_COLORS = ['#4F7DF3', '#D97742', '#23A559', '#6372C3', '#C25D6B', '#6B7280'];

function folderStorageKey(userId: string | null): string {
  return `litecord.serverFolders.v1.${userId || 'anon'}`;
}

function loadFolders(userId: string | null): ServerFolder[] {
  try {
    const raw = localStorage.getItem(folderStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (f): f is ServerFolder =>
        Boolean(f) &&
        typeof f.id === 'string' &&
        typeof f.name === 'string' &&
        Array.isArray(f.serverIds),
    );
  } catch {
    return [];
  }
}

function saveFolders(userId: string | null, folders: ServerFolder[]) {
  try {
    localStorage.setItem(folderStorageKey(userId), JSON.stringify(folders));
  } catch {}
}

function orderStorageKey(userId: string | null): string {
  return `litecord.serverOrder.v1.${userId || 'anon'}`;
}

function loadServerOrder(userId: string | null): string[] {
  try {
    const raw = localStorage.getItem(orderStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveServerOrder(userId: string | null, ids: string[]) {
  try {
    localStorage.setItem(orderStorageKey(userId), JSON.stringify(ids));
  } catch {}
}

export interface DockProps {
  forceVisible?: boolean;
  onNavigate?: () => void;
  onOpenCreateServer?: () => void;
  onOpenDiscover?: () => void;
}

interface VoiceParticipantSummary {
  userId: string;
  isSelf: boolean;
  displayName: string;
  initials: string;
  avatarUrl?: string | null;
  avatarColor: string;
  muted: boolean;
  deafened: boolean;
  camera: boolean;
  streaming: boolean;
  speaking: boolean;
}

interface ActiveVoiceChannelSummary {
  serverId: string;
  serverName: string;
  channelId: string;
  channelName: string;
  kind: 'voice' | 'stage';
  selfInChannel: boolean;
  hasLiveStream: boolean;
  participants: VoiceParticipantSummary[];
}

interface ServerVoiceSummary {
  channels: ActiveVoiceChannelSummary[];
  selfInServer: boolean;
  hasLiveStream: boolean;
  totalUsers: number;
}

function ServerVoiceBadgePopover({
  summary,
  onJoin,
  onWatch,
}: {
  summary: ServerVoiceSummary;
  onJoin: (serverId: string, channelId: string, channelName: string) => void;
  onWatch: (serverId: string, channelId: string, channelName: string, streamerId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleEnter = () => {
    clearTimer();
    setOpen(true);
  };

  const handleLeave = () => {
    clearTimer();
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 140);
  };

  useEffect(() => () => clearTimer(), []);

  const badgeLabel = summary.selfInServer
    ? `You are in voice (${summary.totalUsers} active)${summary.hasLiveStream ? ', live stream active' : ''}`
    : `${summary.totalUsers} in voice${summary.hasLiveStream ? ', live stream active' : ''}`;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          onMouseEnter={handleEnter}
          onMouseLeave={handleLeave}
          aria-label={badgeLabel}
          className="lc-press absolute -top-1 -right-1 z-10 flex items-center justify-center w-[20px] h-[20px] rounded-full cursor-pointer"
          style={{
            backgroundColor: summary.selfInServer ? 'var(--status-online)' : 'var(--surface-3)',
            color: summary.selfInServer ? '#FFFFFF' : 'var(--accent)',
            border: '2px solid var(--surface-0)',
            boxShadow: summary.selfInServer ? '0 0 0 1px rgba(35,165,89,0.45)' : '0 0 0 1px var(--border-strong)',
          }}
        >
          <Volume2 size={10} strokeWidth={2} />
          {summary.hasLiveStream && (
            <span
              aria-hidden="true"
              className="absolute -top-[3px] -right-[3px] w-2.5 h-2.5 rounded-full animate-pulse"
              style={{
                backgroundColor: 'var(--status-dnd)',
                border: '1.5px solid var(--surface-0)',
              }}
            />
          )}
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          side="right"
          align="start"
          sideOffset={12}
          onMouseEnter={handleEnter}
          onMouseLeave={handleLeave}
          onClick={(e) => e.stopPropagation()}
          className="lc-pop-in lc-glass-float z-[92] w-[264px] max-h-[340px] overflow-y-auto lc-scroll rounded-[12px] p-2.5 space-y-2.5 bg-[var(--surface-3)] border border-[var(--border-strong)] shadow-[var(--shadow-popover)] focus:outline-none"
        >
          <div className="flex items-center justify-between gap-2 px-1">
            <span
              className="text-[11px] font-semibold uppercase tracking-[0.06em]"
              style={{ color: 'var(--text-muted)' }}
            >
              Active Voice
            </span>
            <div className="flex items-center gap-1.5">
              {summary.hasLiveStream && (
                <span
                  className="px-1.5 py-[1px] rounded text-[9.5px] font-bold uppercase tracking-wide text-white"
                  style={{ backgroundColor: 'var(--status-dnd)' }}
                >
                  Live
                </span>
              )}
              <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {summary.totalUsers} active
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {summary.channels.map((vc) => {
              const firstStreamer = vc.participants.find((p) => p.streaming);
              return (
                <div
                  key={vc.channelId}
                  className="p-2 rounded-[9px] space-y-2"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: vc.selfInChannel
                      ? '1px solid rgba(35,165,89,0.38)'
                      : '1px solid var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: vc.selfInChannel ? 'var(--status-online)' : 'var(--text-primary)' }}>
                        {vc.kind === 'stage' ? (
                          <Radio size={13} strokeWidth={1.75} className="shrink-0" />
                        ) : (
                          <Volume2 size={13} strokeWidth={1.75} className="shrink-0" />
                        )}
                        <span className="truncate">{vc.channelName}</span>
                      </div>
                      <div className="text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                        {vc.serverName}
                      </div>
                    </div>

                    {vc.selfInChannel ? (
                      firstStreamer && !firstStreamer.isSelf ? (
                        <button
                          type="button"
                          onClick={() => {
                            onWatch(vc.serverId, vc.channelId, vc.channelName, firstStreamer.userId);
                            setOpen(false);
                          }}
                          className="lc-press shrink-0 px-2 h-6 rounded-[6px] text-[11px] font-semibold text-white cursor-pointer"
                          style={{ backgroundColor: 'var(--status-dnd)' }}
                        >
                          Watch
                        </button>
                      ) : (
                        <span
                          className="shrink-0 px-2 py-0.5 rounded-[6px] text-[10.5px] font-semibold"
                          style={{ backgroundColor: 'rgba(35,165,89,0.16)', color: 'var(--status-online)' }}
                        >
                          Joined
                        </span>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onJoin(vc.serverId, vc.channelId, vc.channelName);
                          setOpen(false);
                        }}
                        className="lc-press shrink-0 px-2.5 h-6 rounded-[6px] text-[11px] font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--status-online)', color: '#FFFFFF' }}
                      >
                        Join
                      </button>
                    )}
                  </div>

                  <div className="space-y-1">
                    {vc.participants.slice(0, 8).map((p) => (
                      <div
                        key={p.userId}
                        className="flex items-center justify-between gap-2 text-[12px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar
                            initials={p.initials}
                            imageUrl={p.avatarUrl}
                            alt={p.displayName}
                            color={p.avatarColor}
                            size={20}
                            speaking={p.speaking}
                            ringBg="var(--surface-2)"
                          />
                          <span className="truncate" style={{ color: p.isSelf ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                            {p.displayName}{p.isSelf ? ' (you)' : ''}
                          </span>
                        </div>
                        <span className="flex items-center gap-1 shrink-0">
                          {p.camera && <Video size={11} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />}
                          {p.muted && <MicOff size={11} strokeWidth={1.75} style={{ color: 'var(--status-dnd)' }} />}
                          {p.deafened && <HeadphoneOff size={11} strokeWidth={1.75} style={{ color: 'var(--status-dnd)' }} />}
                          {p.streaming && (
                            <span
                              className="px-1 py-[1px] rounded text-[9px] font-bold uppercase tracking-wide text-white"
                              style={{ backgroundColor: 'var(--status-dnd)' }}
                            >
                              Live
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                    {vc.participants.length > 8 && (
                      <div className="text-[11px] pl-7 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        +{vc.participants.length - 8} more
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ServerIconVisual({
  iconUrl,
  short,
  alt,
}: {
  iconUrl?: string | null;
  short: string;
  alt: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (iconUrl && failedUrl !== iconUrl) {
    return (
      <img
        src={iconUrl}
        alt={alt}
        draggable={false}
        loading="lazy"
        decoding="async"
        onError={() => setFailedUrl(iconUrl)}
        className="w-full h-full object-cover select-none pointer-events-none"
      />
    );
  }
  return <>{short}</>;
}

export function Dock({
  forceVisible = false,
  onNavigate,
  onOpenCreateServer,
  onOpenDiscover,
}: DockProps) {
  const authUserId = useAppStore((s) => s.authUserId);
  const viewMode = useAppStore((s) => s.viewMode);
  const servers = useAppStore((s) => s.servers);
  const channels = useAppStore((s) => s.channels);
  const dms = useAppStore((s) => s.dms);
  const usersById = useAppStore((s) => s.usersById);
  const presenceByUserId = useAppStore((s) => s.presenceByUserId);
  const activeCall = useAppStore((s) => s.activeCall);
  const incomingCall = useAppStore((s) => s.incomingCall);
  const ongoingCallsByChannel = useAppStore((s) => s.ongoingCallsByChannel);
  const unreadCleared = useAppStore((s) => s.unreadClearedChannels);
  const activeServerId = useAppStore((s) => s.activeServerId);
  const selectServer = useAppStore((s) => s.selectServer);
  const selectDm = useAppStore((s) => s.selectDm);
  const setActiveVoiceViewChannelId = useAppStore((s) => s.setActiveVoiceViewChannelId);
  const setIncomingCall = useAppStore((s) => s.setIncomingCall);
  const joinVoiceChannel = useAppStore((s) => s.joinVoiceChannel);
  const setServerAdminOpen = useAppStore((s) => s.setServerAdminOpen);
  const addToast = useAppStore((s) => s.addToast);

  const [homeCallOpen, setHomeCallOpen] = useState(false);
  const homeCallCloseTimerRef = useRef<number | null>(null);

  const clearHomeCallTimer = () => {
    if (homeCallCloseTimerRef.current !== null) {
      window.clearTimeout(homeCallCloseTimerRef.current);
      homeCallCloseTimerRef.current = null;
    }
  };

  const handleHomeCallEnter = () => {
    clearHomeCallTimer();
    setHomeCallOpen(true);
  };

  const handleHomeCallLeave = () => {
    clearHomeCallTimer();
    homeCallCloseTimerRef.current = window.setTimeout(() => setHomeCallOpen(false), 160);
  };

  useEffect(() => () => clearHomeCallTimer(), []);

  const [folders, setFolders] = useState<ServerFolder[]>(() => loadFolders(authUserId));
  const [serverOrder, setServerOrder] = useState<string[]>(() => loadServerOrder(authUserId));
  const [dragServerId, setDragServerId] = useState<string | null>(null);
  const [railDropHint, setRailDropHint] = useState<{ targetId: string; pos: 'before' | 'after' } | null>(null);
  const railRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const railDragPressRef = useRef<{ id: string; startX: number; startY: number; active: boolean } | null>(null);
  const railDropHintRef = useRef<{ targetId: string; pos: 'before' | 'after' } | null>(null);
  const suppressRailClickRef = useRef(false);
  const [folderModal, setFolderModal] = useState<{
    mode: 'create' | 'rename';
    serverId?: string;
    folderId?: string;
    initialName: string;
    initialColor: string;
  } | null>(null);
  const [folderNameInput, setFolderNameInput] = useState('');
  const [folderColorInput, setFolderColorInput] = useState(FOLDER_COLORS[0]);

  useEffect(() => {
    setFolders(loadFolders(authUserId));
    setServerOrder(loadServerOrder(authUserId));
  }, [authUserId]);

  const orderedServers = useMemo(() => {
    if (serverOrder.length === 0) return servers;
    const rank = new Map<string, number>();
    serverOrder.forEach((id, idx) => rank.set(id, idx));
    return [...servers].sort((a, b) => {
      const ra = rank.has(a.id) ? (rank.get(a.id) as number) : Number.MAX_SAFE_INTEGER;
      const rb = rank.has(b.id) ? (rank.get(b.id) as number) : Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
  }, [servers, serverOrder]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const press = railDragPressRef.current;
      if (!press) return;
      if (!press.active) {
        if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) < 6) return;
        press.active = true;
        suppressRailClickRef.current = true;
        setDragServerId(press.id);
      }
      let nextHint: { targetId: string; pos: 'before' | 'after' } | null = null;
      for (const s of orderedServers) {
        if (s.id === press.id) continue;
        const el = railRefs.current[s.id];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (e.clientY >= rect.top - 4 && e.clientY <= rect.bottom + 4) {
          nextHint = { targetId: s.id, pos: e.clientY < rect.top + rect.height / 2 ? 'before' : 'after' };
          break;
        }
      }
      railDropHintRef.current = nextHint;
      setRailDropHint(nextHint);
    };

    const onUp = () => {
      const press = railDragPressRef.current;
      const hint = railDropHintRef.current;
      railDragPressRef.current = null;
      railDropHintRef.current = null;
      setDragServerId(null);
      setRailDropHint(null);
      if (!press || !press.active) return;
      window.setTimeout(() => {
        suppressRailClickRef.current = false;
      }, 80);
      if (!hint || hint.targetId === press.id) return;
      const ids = orderedServers.map((s) => s.id).filter((id) => id !== press.id);
      const tIdx = ids.indexOf(hint.targetId);
      if (tIdx === -1) return;
      ids.splice(hint.pos === 'after' ? tIdx + 1 : tIdx, 0, press.id);
      setServerOrder(ids);
      saveServerOrder(authUserId, ids);
      addToast('Server order saved');
    };

    const onCancel = () => {
      railDragPressRef.current = null;
      railDropHintRef.current = null;
      suppressRailClickRef.current = false;
      setDragServerId(null);
      setRailDropHint(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && railDragPressRef.current) onCancel();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    document.addEventListener('visibilitychange', onCancel);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      document.removeEventListener('visibilitychange', onCancel);
      window.removeEventListener('keydown', onKey);
    };
  }, [orderedServers, authUserId, addToast]);

  const updateFolders = (updater: (prev: ServerFolder[]) => ServerFolder[]) => {
    setFolders((prev) => {
      const next = updater(prev);
      saveFolders(authUserId, next);
      return next;
    });
  };

  const dmUnreadTotal = useMemo(
    () => dms.reduce((sum, dm) => sum + (dm.unread > 0 ? dm.unread : 0), 0),
    [dms],
  );

  const serverStats = useMemo(() => {
    const map = new Map<string, { unread: boolean; mentions: number }>();
    for (const ch of channels) {
      if (unreadCleared[ch.id]) continue;
      const cur = map.get(ch.serverId) ?? { unread: false, mentions: 0 };
      if ((ch.unread ?? 0) > 0) cur.unread = true;
      if ((ch.mentions ?? 0) > 0) cur.mentions += ch.mentions ?? 0;
      map.set(ch.serverId, cur);
    }
    return map;
  }, [channels, unreadCleared]);

  type RailCallItem = {
    channelId: string;
    kind: 'incoming' | 'active' | 'ongoing';
    title: string;
    subtitle: string;
    avatarUrl: string | null;
    initials: string;
    avatarColor: string;
    isDm: boolean;
    isGroup: boolean;
    serverId: string | null;
    participants: Array<{
      userId: string;
      displayName: string;
      initials: string;
      avatarUrl: string | null;
      avatarColor: string;
    }>;
  };

  const railCallItems = useMemo<RailCallItem[]>(() => {
    const items: RailCallItem[] = [];
    const seen = new Set<string>();

    if (incomingCall) {
      const dm = dms.find((d) => d.id === incomingCall.channelId);
      const otherUser = !dm?.isGroup && dm?.otherUserId ? usersById[dm.otherUserId] : undefined;
      const callerParticipant = {
        userId: dm?.otherUserId || `incoming-${incomingCall.channelId}`,
        displayName: incomingCall.callerName,
        initials: incomingCall.callerInitials,
        avatarUrl: otherUser?.avatarUrl ?? dm?.avatarUrl ?? null,
        avatarColor: incomingCall.callerColor,
      };
      items.push({
        channelId: incomingCall.channelId,
        kind: 'incoming',
        title: dm?.isGroup ? `${incomingCall.callerName} · ${dm.name}` : incomingCall.callerName,
        subtitle: dm?.isGroup ? 'Incoming group call…' : 'Incoming call…',
        avatarUrl: callerParticipant.avatarUrl,
        initials: dm?.isGroup ? dm.initials : incomingCall.callerInitials,
        avatarColor: dm?.isGroup ? dm.avatarColor : incomingCall.callerColor,
        isDm: true,
        isGroup: Boolean(dm?.isGroup),
        serverId: null,
        participants: [callerParticipant],
      });
      seen.add(incomingCall.channelId);
    }

    if (activeCall && !seen.has(activeCall.channelId)) {
      const dm = dms.find((d) => d.id === activeCall.channelId);
      const srvCh = !dm ? channels.find((c) => c.id === activeCall.channelId) : undefined;
      const memberIds = new Set<string>();
      for (const p of Object.values(presenceByUserId)) {
        if (p.status !== 'offline' && p.voiceChannelId === activeCall.channelId) {
          memberIds.add(p.userId);
        }
      }
      if (authUserId) memberIds.add(authUserId);
      const ongoing = ongoingCallsByChannel[activeCall.channelId];
      if (ongoing?.participants) {
        for (const uid of ongoing.participants) memberIds.add(uid);
      }
      const participants = Array.from(memberIds).map((uid) => {
        const u = usersById[uid];
        return {
          userId: uid,
          displayName: u?.serverNickname || u?.displayName || 'Member',
          initials: u?.initials || '?',
          avatarUrl: u?.avatarUrl ?? null,
          avatarColor: u?.avatarColor || '#4F7DF3',
        };
      });
      const fallbackUser = dm && !dm.isGroup && dm.otherUserId ? usersById[dm.otherUserId] : undefined;
      items.push({
        channelId: activeCall.channelId,
        kind: 'active',
        title: dm?.name || srvCh?.name || activeCall.channelName,
        subtitle: srvCh ? 'Voice connected' : dm?.isGroup ? 'Group call · Connected' : 'Connected',
        avatarUrl: fallbackUser?.avatarUrl ?? dm?.avatarUrl ?? null,
        initials: dm?.initials || (activeCall.channelName || 'VC').slice(0, 2).toUpperCase(),
        avatarColor: dm?.avatarColor || '#23A559',
        isDm: Boolean(dm || !srvCh),
        isGroup: Boolean(dm?.isGroup),
        serverId: srvCh?.serverId ?? null,
        participants,
      });
      seen.add(activeCall.channelId);
    }

    for (const [cid, info] of Object.entries(ongoingCallsByChannel)) {
      if (seen.has(cid)) continue;
      const dm = dms.find((d) => d.id === cid);
      if (!dm) continue;
      const ids = new Set<string>(info.participants ?? []);
      for (const p of Object.values(presenceByUserId)) {
        if (p.status !== 'offline' && p.voiceChannelId === cid) ids.add(p.userId);
      }
      if (ids.size === 0) continue;
      const participants = Array.from(ids).map((uid) => {
        const u = usersById[uid];
        return {
          userId: uid,
          displayName: u?.serverNickname || u?.displayName || 'Member',
          initials: u?.initials || '?',
          avatarUrl: u?.avatarUrl ?? null,
          avatarColor: u?.avatarColor || '#4F7DF3',
        };
      });
      const primaryUser = !dm.isGroup && dm.otherUserId ? usersById[dm.otherUserId] : participants[0];
      items.push({
        channelId: cid,
        kind: 'ongoing',
        title: dm.name,
        subtitle: dm.isGroup ? `Ongoing group call · ${participants.length}` : 'Ongoing call',
        avatarUrl: primaryUser?.avatarUrl ?? dm.avatarUrl ?? null,
        initials: dm.initials,
        avatarColor: dm.avatarColor,
        isDm: true,
        isGroup: dm.isGroup,
        serverId: null,
        participants,
      });
      seen.add(cid);
    }

    return items;
  }, [incomingCall, activeCall, ongoingCallsByChannel, dms, channels, usersById, presenceByUserId, authUserId]);

  const homeCallItems = useMemo(
    () => railCallItems.filter((item) => item.isDm),
    [railCallItems],
  );
  const primaryRailCall = railCallItems[0] ?? null;

  useEffect(() => {
    if (homeCallItems.length === 0) setHomeCallOpen(false);
  }, [homeCallItems.length]);

  const handleJumpToCall = (item: RailCallItem) => {
    if (item.serverId) {
      selectServer(item.serverId);
      setActiveVoiceViewChannelId(item.channelId);
    } else {
      selectDm(item.channelId);
      setActiveVoiceViewChannelId(item.channelId);
    }
    setHomeCallOpen(false);
    onNavigate?.();
  };

  const handleAcceptOrJoinCall = (item: RailCallItem) => {
    stopRingtone();
    if (item.kind === 'incoming' || incomingCall?.channelId === item.channelId) {
      setIncomingCall(null);
    }
    if (item.serverId) {
      selectServer(item.serverId);
    } else {
      selectDm(item.channelId);
    }
    joinVoiceChannel(item.channelId, item.title);
    setActiveVoiceViewChannelId(item.channelId);
    setHomeCallOpen(false);
    onNavigate?.();
  };

  const handleDeclineIncoming = (channelId: string) => {
    const st = useAppStore.getState();
    const selfId = st.authUserId;
    const selfProf = selfId ? st.usersById[selfId] : undefined;
    const targetDm = st.dms.find((d) => d.id === channelId);
    if (selfId) {
      const selfName =
        selfProf?.displayName ||
        st.remoteProfile?.display_name ||
        st.remoteProfile?.username ||
        'Someone';
      broadcastCallInvite({
        type: 'decline',
        channelId,
        callerId: selfId,
        callerName: selfName,
        callerInitials: selfProf?.initials || selfName.slice(0, 2).toUpperCase(),
        callerColor: selfProf?.avatarColor || '#4F7DF3',
        isGroup: targetDm?.isGroup,
        memberIds: targetDm?.memberIds,
      });
    }
    stopRingtone();
    setIncomingCall(null);
    setHomeCallOpen(false);
  };

  const serverVoiceMap = useMemo(() => {
    const byChannel = new Map<string, Set<string>>();
    for (const p of Object.values(presenceByUserId)) {
      if (p.status === 'offline' || !p.voiceChannelId) continue;
      let set = byChannel.get(p.voiceChannelId);
      if (!set) {
        set = new Set<string>();
        byChannel.set(p.voiceChannelId, set);
      }
      set.add(p.userId);
    }
    if (activeCall?.channelId && authUserId) {
      let set = byChannel.get(activeCall.channelId);
      if (!set) {
        set = new Set<string>();
        byChannel.set(activeCall.channelId, set);
      }
      set.add(authUserId);
    }

    const serverNameById = new Map<string, string>();
    for (const s of servers) serverNameById.set(s.id, s.name);

    const map = new Map<string, ServerVoiceSummary>();
    for (const ch of channels) {
      if (ch.kind !== 'voice' && ch.kind !== 'stage') continue;
      const uids = byChannel.get(ch.id);
      if (!uids || uids.size === 0) continue;

      const participants: VoiceParticipantSummary[] = [];
      let selfInChannel = false;
      let hasLiveStream = false;

      for (const uid of uids) {
        const isSelf = Boolean(authUserId && uid === authUserId);
        const pres = presenceByUserId[uid];
        const u = usersById[uid];
        const streaming = isSelf ? Boolean(activeCall?.screenSharing) : Boolean(pres?.streaming);
        const camera = isSelf ? Boolean(activeCall?.cameraOn) : Boolean(pres?.camera);
        const muted = isSelf ? Boolean(activeCall?.muted) : Boolean(pres?.muted);
        const deafened = isSelf ? Boolean(activeCall?.deafened) : Boolean(pres?.deafened);
        const speaking = Boolean(pres?.speaking);
        if (isSelf) selfInChannel = true;
        if (streaming) hasLiveStream = true;
        participants.push({
          userId: uid,
          isSelf,
          displayName: u?.serverNickname || u?.displayName || 'Member',
          initials: u?.initials || '?',
          avatarUrl: u?.avatarUrl ?? null,
          avatarColor: u?.avatarColor || '#4F7DF3',
          muted,
          deafened,
          camera,
          streaming,
          speaking,
        });
      }

      participants.sort((a, b) => Number(b.streaming) - Number(a.streaming) || Number(b.isSelf) - Number(a.isSelf));

      const existing = map.get(ch.serverId) ?? {
        channels: [],
        selfInServer: false,
        hasLiveStream: false,
        totalUsers: 0,
      };
      existing.channels.push({
        serverId: ch.serverId,
        serverName: serverNameById.get(ch.serverId) || 'Server',
        channelId: ch.id,
        channelName: ch.name,
        kind: ch.kind,
        selfInChannel,
        hasLiveStream,
        participants,
      });
      if (selfInChannel) existing.selfInServer = true;
      if (hasLiveStream) existing.hasLiveStream = true;
      existing.totalUsers += participants.length;
      map.set(ch.serverId, existing);
    }
    return map;
  }, [channels, servers, presenceByUserId, activeCall, authUserId, usersById]);

  const handleJoinFromBadge = (serverId: string, channelId: string, channelName: string) => {
    selectServer(serverId);
    joinVoiceChannel(channelId, channelName);
    onNavigate?.();
  };

  const handleWatchFromBadge = (
    serverId: string,
    channelId: string,
    channelName: string,
    streamerId: string,
  ) => {
    selectServer(serverId);
    joinVoiceChannel(channelId, channelName);
    const vs = useVoiceStore.getState();
    vs.setSpotlightIdentity(streamerId);
    vs.setLayoutMode('focus');
    onNavigate?.();
  };

  const handleOpenCreateServer = () => {
    if (onOpenCreateServer) {
      onOpenCreateServer();
    } else {
      const store = useAppStore.getState() as { setCreateServerModalOpen?: (v: boolean) => void };
      if (typeof store.setCreateServerModalOpen === 'function') {
        store.setCreateServerModalOpen(true);
      } else {
        setServerAdminOpen(true);
      }
    }
    onNavigate?.();
  };

  const handleOpenDiscover = () => {
    if (onOpenDiscover) {
      onOpenDiscover();
    } else {
      useAppStore.getState().setViewMode('discover');
    }
    onNavigate?.();
  };

  const markServerRead = (serverId: string, serverName: string) => {
    useAppStore.setState((s) => {
      const next = { ...s.unreadClearedChannels };
      for (const ch of s.channels) {
        if (ch.serverId === serverId) next[ch.id] = true;
      }
      return { unreadClearedChannels: next };
    });
    addToast(`Marked ${serverName} as read`);
  };

  const copyServerId = async (serverId: string, serverName: string) => {
    try {
      await navigator.clipboard.writeText(serverId);
      addToast(`Copied ${serverName} ID`);
    } catch {
      addToast('Could not copy ID to clipboard');
    }
  };

  const openCreateFolder = (serverId: string) => {
    setFolderNameInput('');
    setFolderColorInput(FOLDER_COLORS[0]);
    setFolderModal({
      mode: 'create',
      serverId,
      initialName: '',
      initialColor: FOLDER_COLORS[0],
    });
  };

  const openRenameFolder = (folder: ServerFolder) => {
    setFolderNameInput(folder.name);
    setFolderColorInput(folder.color || FOLDER_COLORS[0]);
    setFolderModal({
      mode: 'rename',
      folderId: folder.id,
      initialName: folder.name,
      initialColor: folder.color || FOLDER_COLORS[0],
    });
  };

  const handleSaveFolder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderModal) return;
    const cleanName = folderNameInput.trim().slice(0, 32) || 'Folder';
    if (folderModal.mode === 'create' && folderModal.serverId) {
      const targetSrvId = folderModal.serverId;
      const newFolder: ServerFolder = {
        id: `fld-${Date.now()}`,
        name: cleanName,
        color: folderColorInput,
        serverIds: [targetSrvId],
        collapsed: false,
      };
      updateFolders((prev) => [
        ...prev.map((f) => ({
          ...f,
          serverIds: f.serverIds.filter((id) => id !== targetSrvId),
        })),
        newFolder,
      ]);
      addToast(`Created folder "${cleanName}"`);
    } else if (folderModal.mode === 'rename' && folderModal.folderId) {
      const fid = folderModal.folderId;
      updateFolders((prev) =>
        prev.map((f) => (f.id === fid ? { ...f, name: cleanName, color: folderColorInput } : f)),
      );
      addToast(`Updated folder "${cleanName}"`);
    }
    setFolderModal(null);
  };

  const moveServerToFolder = (serverId: string, folderId: string | null) => {
    updateFolders((prev) =>
      prev
        .map((f) => {
          const without = f.serverIds.filter((id) => id !== serverId);
          if (f.id === folderId) {
            return { ...f, serverIds: [...without, serverId] };
          }
          return { ...f, serverIds: without };
        })
        .filter((f) => f.serverIds.length > 0),
    );
  };

  const toggleFolderCollapsed = (folderId: string) => {
    updateFolders((prev) =>
      prev.map((f) => (f.id === folderId ? { ...f, collapsed: !f.collapsed } : f)),
    );
  };

  const removeFolder = (folderId: string, folderName: string) => {
    updateFolders((prev) => prev.filter((f) => f.id !== folderId));
    addToast(`Removed folder "${folderName}"`);
  };

  const serverById = useMemo(() => {
    const map = new Map<string, (typeof servers)[number]>();
    for (const s of servers) map.set(s.id, s);
    return map;
  }, [servers]);

  const { activeFolders, ungroupedServers } = useMemo(() => {
    const assigned = new Set<string>();
    const validFolders = folders
      .map((f) => {
        const present = f.serverIds.filter((id) => serverById.has(id) && !assigned.has(id));
        present.forEach((id) => assigned.add(id));
        return { ...f, serverIds: present };
      })
      .filter((f) => f.serverIds.length > 0);
    const ungrouped = orderedServers.filter((s) => !assigned.has(s.id));
    return { activeFolders: validFolders, ungroupedServers: ungrouped };
  }, [folders, serverById, orderedServers]);

  const renderServerItem = (srv: (typeof servers)[number], currentFolderId: string | null) => {
    const active = viewMode === 'servers' && activeServerId === srv.id;
    const stats = serverStats.get(srv.id) ?? { unread: false, mentions: 0 };
    const voiceSummary = serverVoiceMap.get(srv.id);
    const isDraggingThis = dragServerId === srv.id;
    const isDropBefore = railDropHint?.targetId === srv.id && railDropHint.pos === 'before';
    const isDropAfter = railDropHint?.targetId === srv.id && railDropHint.pos === 'after';

    return (
      <ContextMenu.Root key={srv.id}>
        <ContextMenu.Trigger asChild>
          <div
            ref={(el) => {
              railRefs.current[srv.id] = el;
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              railDragPressRef.current = { id: srv.id, startX: e.clientX, startY: e.clientY, active: false };
            }}
            className="relative flex items-center justify-center w-full group/rail touch-none cursor-grab active:cursor-grabbing"
            style={{
              opacity: isDraggingThis ? 0.42 : 1,
              borderTop: isDropBefore ? '2px solid var(--accent)' : '2px solid transparent',
              borderBottom: isDropAfter ? '2px solid var(--accent)' : '2px solid transparent',
            }}
          >
            {active ? (
              <m.span
                layoutId={forceVisible ? undefined : 'rail-active-pill'}
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                className="absolute left-0 w-1 h-9 rounded-r-full"
                style={{ backgroundColor: 'var(--text-primary)' }}
              />
            ) : (
              <>
                {(stats.unread || stats.mentions > 0) && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 w-1 h-2 rounded-r-full transition-opacity duration-150 group-hover/rail:opacity-0 group-focus-within/rail:opacity-0"
                    style={{ backgroundColor: 'var(--text-primary)' }}
                  />
                )}
                <span
                  aria-hidden="true"
                  className="absolute left-0 w-1 h-5 rounded-r-full opacity-0 scale-y-50 transition-[opacity,transform] duration-150 ease-out group-hover/rail:opacity-100 group-hover/rail:scale-y-100 group-focus-within/rail:opacity-100 group-focus-within/rail:scale-y-100"
                  style={{ backgroundColor: 'var(--text-primary)' }}
                />
              </>
            )}

            <div className="relative w-12 h-12 shrink-0">
              <LcTooltip
                label={
                  voiceSummary
                    ? `${srv.name} · ${voiceSummary.totalUsers} in VC (${voiceSummary.channels.flatMap((c) => c.participants.map((p) => p.displayName)).slice(0, 4).join(', ')})`
                    : `${srv.name} · ${srv.memberCount} member${srv.memberCount === 1 ? '' : 's'}`
                }
                side="right"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (suppressRailClickRef.current) return;
                    const mentionedCh = channels.find(
                      (c) => c.serverId === srv.id && (c.mentions ?? 0) > 0 && !unreadCleared[c.id],
                    );
                    if (mentionedCh && !active) {
                      selectServer(srv.id);
                      useAppStore.getState().selectChannel(mentionedCh.id);
                    } else {
                      selectServer(srv.id);
                    }
                    onNavigate?.();
                  }}
                  data-active={active}
                  aria-label={srv.name}
                  className="lc-rail-icon lc-press relative flex items-center justify-center w-12 h-12 rounded-full hover:!rounded-[16px] data-[active=true]:!rounded-[16px] transition-[border-radius,background-color,color] !duration-200 ease-out text-[14px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: active ? srv.color : 'var(--surface-2)',
                    color: active ? '#FFFFFF' : 'var(--text-primary)',
                  }}
                >
                  <span className="w-full h-full flex items-center justify-center overflow-hidden" style={{ borderRadius: 'inherit' }}>
                    <ServerIconVisual iconUrl={srv.iconUrl} short={srv.short} alt={srv.name} />
                  </span>
                  {stats.mentions > 0 && !active && (
                    <span
                      className="tabular-nums absolute -bottom-1 -right-1 min-w-[20px] h-[20px] px-1.5 rounded-full text-[11px] font-bold text-white flex items-center justify-center"
                      style={{
                        backgroundColor: 'var(--status-dnd)',
                        border: '2px solid var(--surface-0)',
                      }}
                    >
                      {stats.mentions > 99 ? '99+' : stats.mentions}
                    </span>
                  )}
                </button>
              </LcTooltip>

              {voiceSummary && (
                <ServerVoiceBadgePopover
                  summary={voiceSummary}
                  onJoin={handleJoinFromBadge}
                  onWatch={handleWatchFromBadge}
                />
              )}
            </div>
          </div>
        </ContextMenu.Trigger>

        <ContextMenu.Portal>
          <ContextMenu.Content
            className="lc-pop-in z-[85] w-52 p-1.5 rounded-[10px]"
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div
              className="px-2.5 py-1 text-[11px] font-semibold truncate"
              style={{ color: 'var(--text-muted)' }}
            >
              {srv.name}
            </div>
            <ContextMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

            <ContextMenu.Item
              onSelect={() => {
                window.setTimeout(() => {
                  selectServer(srv.id);
                  setServerAdminOpen(true);
                  onNavigate?.();
                }, 0);
              }}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--accent)' }}
            >
              <UserPlus size={14} strokeWidth={1.75} />
              <span>Invite People</span>
            </ContextMenu.Item>

            <ContextMenu.Item
              onSelect={() => {
                window.setTimeout(() => {
                  selectServer(srv.id);
                  setServerAdminOpen(true);
                  onNavigate?.();
                }, 0);
              }}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <Settings size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              <span>Server Settings</span>
            </ContextMenu.Item>

            <ContextMenu.Item
              onSelect={() => markServerRead(srv.id, srv.name)}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <CheckCheck size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              <span>Mark as Read</span>
            </ContextMenu.Item>

            <ContextMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

            <ContextMenu.Sub>
              <ContextMenu.SubTrigger
                className="flex items-center justify-between gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <span className="flex items-center gap-2">
                  <Folder size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                  <span>Folder</span>
                </span>
                <ChevronRight size={14} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
              </ContextMenu.SubTrigger>
              <ContextMenu.Portal>
                <ContextMenu.SubContent
                  sideOffset={6}
                  className="lc-pop-in z-[86] min-w-[168px] p-1.5 rounded-[10px]"
                  style={{
                    backgroundColor: 'var(--surface-3)',
                    border: '1px solid var(--border-default)',
                    boxShadow: 'var(--shadow-popover)',
                  }}
                >
                  <ContextMenu.Item
                    onSelect={() => window.setTimeout(() => openCreateFolder(srv.id), 0)}
                    className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <FolderPlus size={14} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
                    <span>New Folder…</span>
                  </ContextMenu.Item>
                  {activeFolders.length > 0 && (
                    <ContextMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                  )}
                  {activeFolders.map((f) => (
                    <ContextMenu.Item
                      key={f.id}
                      disabled={f.id === currentFolderId}
                      onSelect={() => moveServerToFolder(srv.id, f.id)}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)] data-[disabled]:opacity-45"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: f.color || 'var(--accent)' }}
                      />
                      <span className="truncate">{f.name}</span>
                    </ContextMenu.Item>
                  ))}
                  {currentFolderId && (
                    <>
                      <ContextMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                      <ContextMenu.Item
                        onSelect={() => moveServerToFolder(srv.id, null)}
                        className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                        style={{ color: 'var(--status-dnd)' }}
                      >
                        <FolderMinus size={14} strokeWidth={1.75} />
                        <span>Remove from Folder</span>
                      </ContextMenu.Item>
                    </>
                  )}
                </ContextMenu.SubContent>
              </ContextMenu.Portal>
            </ContextMenu.Sub>

            <ContextMenu.Item
              onSelect={() => void copyServerId(srv.id, srv.name)}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <Copy size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              <span>Copy Server ID</span>
            </ContextMenu.Item>
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    );
  };

  return (
    <nav
      aria-label="Servers and Direct Messages"
      className={`${forceVisible ? 'flex' : 'hidden md:flex'} flex-col items-center w-[72px] shrink-0 py-3 gap-2 select-none overflow-y-auto lc-scroll h-full`}
      style={{
        backgroundColor: 'var(--surface-0)',
        borderRight: '1px solid var(--border-subtle)',
      }}
    >
      {/* Direct Messages & Friends — 48px circular icon */}
      <div className="relative flex items-center justify-center w-full group/rail">
        {viewMode === 'dms' ? (
          <m.span
            layoutId={forceVisible ? undefined : 'rail-active-pill'}
            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
            className="absolute left-0 w-1 h-9 rounded-r-full"
            style={{ backgroundColor: 'var(--text-primary)' }}
          />
        ) : (
          <>
            {dmUnreadTotal > 0 && (
              <span
                aria-hidden="true"
                className="absolute left-0 w-1 h-2 rounded-r-full transition-opacity duration-150 group-hover/rail:opacity-0 group-focus-within/rail:opacity-0"
                style={{ backgroundColor: 'var(--text-primary)' }}
              />
            )}
            <span
              aria-hidden="true"
              className="absolute left-0 w-1 h-5 rounded-r-full opacity-0 scale-y-50 transition-[opacity,transform] duration-150 ease-out group-hover/rail:opacity-100 group-hover/rail:scale-y-100 group-focus-within/rail:opacity-100 group-focus-within/rail:scale-y-100"
              style={{ backgroundColor: 'var(--text-primary)' }}
            />
          </>
        )}
        {homeCallItems.length > 0 ? (
          <Popover.Root open={homeCallOpen} onOpenChange={setHomeCallOpen}>
            <Popover.Trigger asChild>
              <div
                className="relative w-12 h-12 shrink-0"
                onMouseEnter={handleHomeCallEnter}
                onMouseLeave={handleHomeCallLeave}
              >
                <button
                  type="button"
                  onClick={() => {
                    selectDm(null);
                    onNavigate?.();
                  }}
                  data-active={viewMode === 'dms'}
                  aria-label={`Direct Messages and Friends (${homeCallItems.length} active call${homeCallItems.length === 1 ? '' : 's'})`}
                  className="lc-rail-icon lc-press relative flex items-center justify-center w-12 h-12 rounded-full hover:!rounded-[16px] data-[active=true]:!rounded-[16px] transition-[border-radius,background-color,color] !duration-200 ease-out cursor-pointer"
                  style={{
                    backgroundColor: viewMode === 'dms' ? 'var(--accent)' : 'var(--surface-2)',
                    color: viewMode === 'dms' ? 'var(--accent-ink)' : 'var(--text-secondary)',
                  }}
                >
                  <BrandMark variant="home" size={28} />
                  {dmUnreadTotal > 0 && (
                    <span
                      className="tabular-nums absolute -bottom-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-semibold text-white flex items-center justify-center"
                      style={{
                        backgroundColor: 'var(--status-dnd)',
                        border: '2px solid var(--surface-0)',
                      }}
                    >
                      {dmUnreadTotal > 99 ? '99+' : dmUnreadTotal}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHomeCallOpen((prev) => !prev);
                  }}
                  aria-label="View active or incoming call"
                  className="lc-press absolute -top-1 -right-1 z-10 flex items-center justify-center w-[20px] h-[20px] rounded-full cursor-pointer animate-pulse"
                  style={{
                    backgroundColor: 'var(--status-online)',
                    color: '#FFFFFF',
                    border: '2px solid var(--surface-0)',
                    boxShadow: '0 0 0 1px rgba(35,165,89,0.5)',
                  }}
                >
                  <PhoneCall size={10} strokeWidth={2} />
                </button>
              </div>
            </Popover.Trigger>

            <Popover.Portal>
              <Popover.Content
                side="right"
                align="start"
                sideOffset={12}
                onMouseEnter={handleHomeCallEnter}
                onMouseLeave={handleHomeCallLeave}
                onClick={(e) => e.stopPropagation()}
                className="lc-pop-in lc-glass-float z-[92] w-[288px] max-h-[360px] overflow-y-auto lc-scroll rounded-[12px] p-2.5 space-y-2.5 bg-[var(--surface-3)] border border-[var(--border-strong)] shadow-[var(--shadow-popover)] focus:outline-none"
              >
                <div className="flex items-center justify-between gap-2 px-1">
                  <span
                    className="text-[11px] font-semibold uppercase tracking-[0.06em]"
                    style={{ color: 'var(--status-online)' }}
                  >
                    {homeCallItems.some((i) => i.kind === 'incoming') ? 'Incoming Call' : 'Active DM Calls'}
                  </span>
                  <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {homeCallItems.length}
                  </span>
                </div>

                <div className="space-y-2">
                  {homeCallItems.map((item) => (
                    <div
                      key={item.channelId}
                      className="p-2.5 rounded-[10px] space-y-2.5"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border:
                          item.kind === 'incoming'
                            ? '1px solid rgba(35,165,89,0.55)'
                            : '1px solid rgba(35,165,89,0.28)',
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar
                          initials={item.initials}
                          imageUrl={item.avatarUrl}
                          alt={item.title}
                          color={item.avatarColor}
                          size={34}
                          shape={item.isGroup ? 'squircle' : 'circle'}
                          speaking={item.kind === 'incoming'}
                          ringBg="var(--surface-2)"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                            {item.title}
                          </div>
                          <div className="text-[11px] truncate" style={{ color: 'var(--status-online)' }}>
                            {item.subtitle}
                          </div>
                        </div>
                      </div>

                      {item.participants.length > 0 && (
                        <div className="space-y-1">
                          {item.participants.slice(0, 6).map((p) => (
                            <div
                              key={p.userId}
                              className="flex items-center gap-2 text-[12px]"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              <Avatar
                                initials={p.initials}
                                imageUrl={p.avatarUrl}
                                alt={p.displayName}
                                color={p.avatarColor}
                                size={20}
                                ringBg="var(--surface-2)"
                              />
                              <span className="truncate">{p.displayName}</span>
                            </div>
                          ))}
                          {item.participants.length > 6 && (
                            <div className="text-[11px] pl-7 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                              +{item.participants.length - 6} more
                            </div>
                          )}
                        </div>
                      )}

                      {/* Global Button Order: Decline strictly LEFT, View Call + Join/Accept strictly RIGHT */}
                      <div className="flex items-center justify-between gap-1.5 pt-0.5">
                        <div>
                          {item.kind === 'incoming' && (
                            <button
                              type="button"
                              onClick={() => handleDeclineIncoming(item.channelId)}
                              className="lc-press h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold cursor-pointer"
                              style={{
                                backgroundColor: 'rgba(218,55,60,0.16)',
                                color: 'var(--status-dnd)',
                                border: '1px solid rgba(218,55,60,0.34)',
                              }}
                            >
                              Decline
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleJumpToCall(item)}
                            className="lc-press h-7 px-2.5 rounded-[7px] text-[11.5px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'var(--surface-3)',
                              color: 'var(--text-primary)',
                              border: '1px solid var(--border-default)',
                            }}
                          >
                            View Call
                          </button>
                          {item.kind !== 'active' && (
                            <button
                              type="button"
                              onClick={() => handleAcceptOrJoinCall(item)}
                              className="lc-press h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold text-white cursor-pointer"
                              style={{ backgroundColor: 'var(--status-online)' }}
                            >
                              {item.kind === 'incoming' ? 'Accept' : 'Join Call'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        ) : (
          <LcTooltip label="Direct Messages & Friends" side="right">
            <button
              type="button"
              onClick={() => {
                selectDm(null);
                onNavigate?.();
              }}
              data-active={viewMode === 'dms'}
              aria-label={
                dmUnreadTotal > 0
                  ? `Direct Messages and Friends (${dmUnreadTotal} unread)`
                  : 'Direct Messages and Friends'
              }
              className="lc-rail-icon lc-press relative flex items-center justify-center w-12 h-12 rounded-full hover:!rounded-[16px] data-[active=true]:!rounded-[16px] transition-[border-radius,background-color,color] !duration-200 ease-out cursor-pointer"
              style={{
                backgroundColor: viewMode === 'dms' ? 'var(--accent)' : 'var(--surface-2)',
                color: viewMode === 'dms' ? 'var(--accent-ink)' : 'var(--text-secondary)',
              }}
            >
              <BrandMark variant="home" size={28} />
              {dmUnreadTotal > 0 && (
                <span
                  className="tabular-nums absolute -bottom-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-semibold text-white flex items-center justify-center"
                  style={{
                    backgroundColor: 'var(--status-dnd)',
                    border: '2px solid var(--surface-0)',
                  }}
                >
                  {dmUnreadTotal > 99 ? '99+' : dmUnreadTotal}
                </span>
              )}
            </button>
          </LcTooltip>
        )}
      </div>

      {/* Discord-style Unread DM Avatar Badges (visible from any server, 1-click jump!) */}
      {(() => {
        const unreadDms = dms
          .filter((d) => (d.unread ?? 0) > 0 && d.id !== primaryRailCall?.channelId)
          .slice(0, 3);
        if (unreadDms.length === 0) return null;
        return (
          <>
            {unreadDms.map((dm) => {
              const unread = dm.unread ?? 0;
              return (
                <div key={`unread-dm-${dm.id}`} className="relative flex items-center justify-center w-full shrink-0">
                  <LcTooltip label={`${dm.name} (${unread} unread)`} side="right">
                    <div className="relative w-12 h-12 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          selectDm(dm.id);
                          onNavigate?.();
                        }}
                        aria-label={`${dm.name} (${unread} unread messages)`}
                        className="lc-rail-icon lc-press relative flex items-center justify-center w-12 h-12 overflow-hidden cursor-pointer hover:!rounded-[16px] transition-[border-radius] duration-150"
                        style={{
                          borderRadius: dm.isGroup ? '14px' : '9999px',
                          backgroundColor: dm.avatarColor || 'var(--accent)',
                          color: '#FFFFFF',
                        }}
                      >
                        {dm.avatarUrl ? (
                          <img src={dm.avatarUrl} alt={dm.name} draggable={false} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[14px] font-bold">{dm.initials}</span>
                        )}
                      </button>
                      <span
                        className="tabular-nums pointer-events-none absolute -bottom-1 -right-1 min-w-[20px] h-[20px] px-1 rounded-full text-[11px] font-bold text-white flex items-center justify-center"
                        style={{
                          backgroundColor: 'var(--status-dnd)',
                          border: '2.5px solid var(--surface-0)',
                        }}
                      >
                        {unread > 99 ? '99+' : unread}
                      </span>
                    </div>
                  </LcTooltip>
                </div>
              );
            })}
            <div className="w-8 h-px shrink-0" style={{ backgroundColor: 'var(--border-subtle)' }} />
          </>
        );
      })()}

      {/* Top-of-Rail Pulsing Green Call Avatar Pill (directly under Home icon, above all servers) */}
      {primaryRailCall && (
        <div className="relative flex items-center justify-center w-full shrink-0">
          <LcTooltip
            label={`${primaryRailCall.title} · ${primaryRailCall.subtitle} (Click to jump)`}
            side="right"
          >
            <div className="relative w-12 h-12 shrink-0">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-[3px] animate-pulse"
                style={{
                  borderRadius: primaryRailCall.isGroup ? '17px' : '9999px',
                  border: '2px solid var(--status-online)',
                  boxShadow: '0 0 12px rgba(35,165,89,0.5)',
                }}
              />
              <button
                type="button"
                onClick={() => handleJumpToCall(primaryRailCall)}
                aria-label={`Jump to call: ${primaryRailCall.title}`}
                className="lc-rail-icon lc-press relative flex items-center justify-center w-12 h-12 overflow-hidden cursor-pointer"
                style={{
                  borderRadius: primaryRailCall.isGroup ? '14px' : '9999px',
                  backgroundColor: primaryRailCall.avatarColor || 'var(--status-online)',
                  color: '#FFFFFF',
                  boxShadow: '0 0 0 2px var(--status-online)',
                }}
              >
                {primaryRailCall.avatarUrl ? (
                  <img
                    src={primaryRailCall.avatarUrl}
                    alt={primaryRailCall.title}
                    className="w-full h-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <PhoneCall size={18} strokeWidth={1.75} />
                )}
              </button>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-0.5 -right-0.5 flex items-center justify-center w-[18px] h-[18px] rounded-full text-white"
                style={{
                  backgroundColor: 'var(--status-online)',
                  border: '2px solid var(--surface-0)',
                }}
              >
                {railCallItems.length > 1 ? (
                  <span className="tabular-nums text-[9.5px] font-bold leading-none">
                    {railCallItems.length}
                  </span>
                ) : (
                  <PhoneCall size={9} strokeWidth={2} />
                )}
              </span>
            </div>
          </LcTooltip>
        </div>
      )}

      <div className="w-8 h-px my-1 shrink-0" style={{ backgroundColor: 'var(--border-default)' }} />

      {/* Collapsible Server Folders */}
      {activeFolders.length > 0 && (
        <div className="flex flex-col items-center gap-2 w-full">
          {activeFolders.map((folder) => {
            const folderServers = folder.serverIds
              .map((id) => serverById.get(id))
              .filter((s): s is (typeof servers)[number] => Boolean(s));
            const combinedMentions = folderServers.reduce(
              (sum, s) => sum + (serverStats.get(s.id)?.mentions ?? 0),
              0,
            );
            const hasUnread = folderServers.some((s) => serverStats.get(s.id)?.unread);
            const containsActive =
              viewMode === 'servers' && folderServers.some((s) => s.id === activeServerId);
            const folderVoiceSummary: ServerVoiceSummary | null = folder.collapsed
              ? (() => {
                  const vcs: ActiveVoiceChannelSummary[] = [];
                  let selfInServer = false;
                  let hasLiveStream = false;
                  let totalUsers = 0;
                  for (const s of folderServers) {
                    const vs = serverVoiceMap.get(s.id);
                    if (!vs) continue;
                    vcs.push(...vs.channels);
                    if (vs.selfInServer) selfInServer = true;
                    if (vs.hasLiveStream) hasLiveStream = true;
                    totalUsers += vs.totalUsers;
                  }
                  return vcs.length > 0 ? { channels: vcs, selfInServer, hasLiveStream, totalUsers } : null;
                })()
              : null;

            return (
              <ContextMenu.Root key={folder.id}>
                <ContextMenu.Trigger asChild>
                  <div
                    className="flex flex-col items-center gap-1.5 w-[56px] py-1 rounded-[16px]"
                    style={{
                      backgroundColor: folder.collapsed ? 'transparent' : 'var(--surface-1)',
                      border: folder.collapsed ? 'none' : '1px solid var(--border-subtle)',
                    }}
                  >
                    <div className="relative w-12 h-12 shrink-0">
                      <LcTooltip label={`${folder.name} (${folderServers.length})`} side="right">
                        <button
                          type="button"
                          onClick={() => toggleFolderCollapsed(folder.id)}
                          aria-expanded={!folder.collapsed}
                          aria-label={`${folder.collapsed ? 'Expand' : 'Collapse'} folder ${folder.name}`}
                          className="lc-press relative flex items-center justify-center w-12 h-12 rounded-[14px] cursor-pointer"
                          style={{
                            backgroundColor: folder.collapsed ? 'var(--surface-2)' : 'transparent',
                            color: folder.color || 'var(--accent)',
                            border:
                              folder.collapsed && containsActive
                                ? '1px solid var(--border-strong)'
                                : '1px solid transparent',
                          }}
                        >
                          {folder.collapsed ? (
                            <div className="grid grid-cols-2 gap-1 p-1.5 w-10 h-10 place-items-center">
                              {folderServers.slice(0, 4).map((s) => (
                                <span
                                  key={s.id}
                                  className="w-3.5 h-3.5 rounded-full text-[7px] font-bold text-white flex items-center justify-center overflow-hidden"
                                  style={{ backgroundColor: s.color }}
                                >
                                  <ServerIconVisual iconUrl={s.iconUrl} short={s.short.slice(0, 1)} alt="" />
                                </span>
                              ))}
                            </div>
                          ) : (
                            <FolderOpen size={18} strokeWidth={1.75} />
                          )}
                          {folder.collapsed && combinedMentions > 0 && (
                            <span
                              className="tabular-nums absolute -bottom-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-semibold text-white flex items-center justify-center"
                              style={{
                                backgroundColor: 'var(--status-dnd)',
                                border: '2px solid var(--surface-0)',
                              }}
                            >
                              {combinedMentions > 99 ? '99+' : combinedMentions}
                            </span>
                          )}
                          {folder.collapsed && combinedMentions === 0 && hasUnread && (
                            <span
                              aria-hidden="true"
                              className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 rounded-full"
                              style={{
                                backgroundColor: 'var(--text-primary)',
                                border: '2px solid var(--surface-0)',
                              }}
                            />
                          )}
                        </button>
                      </LcTooltip>
                      {folderVoiceSummary && (
                        <ServerVoiceBadgePopover
                          summary={folderVoiceSummary}
                          onJoin={handleJoinFromBadge}
                          onWatch={handleWatchFromBadge}
                        />
                      )}
                    </div>

                    {!folder.collapsed && (
                      <div className="flex flex-col items-center gap-1.5 w-full pb-1">
                        {folderServers.map((srv) => renderServerItem(srv, folder.id))}
                      </div>
                    )}
                  </div>
                </ContextMenu.Trigger>

                <ContextMenu.Portal>
                  <ContextMenu.Content
                    className="lc-pop-in z-[85] w-48 p-1.5 rounded-[10px]"
                    style={{
                      backgroundColor: 'var(--surface-3)',
                      border: '1px solid var(--border-default)',
                      boxShadow: 'var(--shadow-popover)',
                    }}
                  >
                    <ContextMenu.Item
                      onSelect={() => toggleFolderCollapsed(folder.id)}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <FolderOpen size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                      <span>{folder.collapsed ? 'Expand Folder' : 'Collapse Folder'}</span>
                    </ContextMenu.Item>
                    <ContextMenu.Item
                      onSelect={() => window.setTimeout(() => openRenameFolder(folder), 0)}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Pencil size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                      <span>Rename Folder</span>
                    </ContextMenu.Item>
                    <ContextMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                    <ContextMenu.Item
                      onSelect={() => removeFolder(folder.id, folder.name)}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--status-dnd)' }}
                    >
                      <Trash2 size={14} strokeWidth={1.75} />
                      <span>Ungroup Folder</span>
                    </ContextMenu.Item>
                  </ContextMenu.Content>
                </ContextMenu.Portal>
              </ContextMenu.Root>
            );
          })}
        </div>
      )}

      {/* Ungrouped Server Icons — 48px morphing circle -> rounded-[16px] */}
      <div className="flex flex-col items-center gap-2 w-full">
        {ungroupedServers.map((srv) => renderServerItem(srv, null))}

        <LcTooltip label="Create Server" side="right">
          <button
            type="button"
            onClick={handleOpenCreateServer}
            aria-label="Create server"
            className="lc-rail-icon lc-press flex items-center justify-center w-12 h-12 rounded-full hover:!rounded-[16px] transition-[border-radius,background-color,color] !duration-200 ease-out hover:bg-[var(--surface-3)] cursor-pointer"
            style={{
              backgroundColor: 'var(--surface-2)',
              color: 'var(--status-online)',
              border: '1px dashed var(--border-strong)',
            }}
          >
            <Plus size={20} strokeWidth={1.75} />
          </button>
        </LcTooltip>

        <LcTooltip label="Discover Servers" side="right">
          <button
            type="button"
            onClick={handleOpenDiscover}
            aria-label="Discover servers"
            className="lc-rail-icon lc-press flex items-center justify-center w-12 h-12 rounded-full hover:!rounded-[16px] transition-[border-radius,background-color,color] !duration-200 ease-out hover:bg-[var(--surface-3)] cursor-pointer"
            style={{
              backgroundColor: 'var(--surface-2)',
              color: 'var(--status-online)',
            }}
          >
            <Compass size={20} strokeWidth={1.75} />
          </button>
        </LcTooltip>
      </div>

      {/* Folder Create / Rename Dialog */}
      <Dialog.Root open={Boolean(folderModal)} onOpenChange={(o) => !o && setFolderModal(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[90]" style={{ backgroundColor: 'var(--backdrop-modal)' }} />
          <Dialog.Content
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[91] w-[calc(100vw-32px)] max-w-[340px] rounded-[12px] p-5 focus:outline-none"
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-popover)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <Dialog.Title className="text-[15px] font-semibold">
                {folderModal?.mode === 'rename' ? 'Rename Folder' : 'New Server Folder'}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close dialog"
                  className="flex items-center justify-center w-7 h-7 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X size={16} strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>
            <form onSubmit={handleSaveFolder} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Folder name
                </label>
                <input
                  type="text"
                  value={folderNameInput}
                  onChange={(e) => setFolderNameInput(e.target.value)}
                  maxLength={32}
                  placeholder="Friends, Study, Dev…"
                  autoFocus
                  className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                  style={{
                    backgroundColor: 'var(--surface-0)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <span className="block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Accent color
                </span>
                <div className="flex items-center gap-2">
                  {FOLDER_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setFolderColorInput(hex)}
                      aria-label={`Select color ${hex}`}
                      className="w-6 h-6 rounded-full cursor-pointer"
                      style={{
                        backgroundColor: hex,
                        outline: folderColorInput === hex ? '2px solid var(--text-primary)' : 'none',
                        outlineOffset: 2,
                      }}
                    />
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="lc-press h-8 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  className="lc-press h-8 px-3.5 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  Save
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </nav>
  );
}
