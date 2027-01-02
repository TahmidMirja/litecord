import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as ContextMenu from '@radix-ui/react-context-menu';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import { AnimatePresence, m } from 'motion/react';
import {
  AudioLines,
  Bell,
  BellOff,
  BookOpen,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Copy,
  FolderPlus,
  GripVertical,
  Hash,
  HeadphoneOff,
  Headphones,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  MessagesSquare,
  Mic,
  MicOff,
  MonitorUp,
  Pencil,
  PhoneCall,
  PhoneOff,
  PictureInPicture2,
  Plus,
  Radio,
  Search,
  Settings,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import type { ChannelItem, ChannelKind, ServerCategoryItem, UserStatus } from '../../types/models';
import { useAppStore } from '../../stores/useAppStore';
import { FadeScrollArea } from '../ui/FadeScrollArea';
import { useVoiceStore } from '../../stores/useVoiceStore';
import { getSupabase } from '../../lib/supabase';
import {
  createDmOrGroupRemote,
  createServerInviteRemote,
  fetchServerInvitesRemote,
  fetchServerMembersRemote,
  fetchServerRolesRemote,
  invokeVoiceModRemote,
  isUuid,
  updateMyProfilePatch,
} from '../../lib/supabaseData';
import { computeBasePermissions, hasPerm, PERM } from '../../lib/permissions';
import { Avatar } from '../ui/Avatar';
import { DecoratedAvatar, NameplateRow } from '../cosmetics/ZeroDriftWrappers';
import { useCosmeticsStore } from '../../stores/useCosmeticsStore';
import { StatusIcon, type StatusIconKind } from '../ui/StatusIcon';
import { ConfirmDialog, LcTooltip } from '../ui/primitives';
import { ConnectionQualityPopover } from '../call/ConnectionQualityPopover';
import { ModVoiceMenu } from '../call/ModVoiceMenu';
import { ChannelSettingsOverlay } from './ChannelSettingsOverlay';

const COLLAPSED_CATS_KEY = 'litecord.collapsedCats.v1';
const MUTED_CHANNELS_KEY = 'litecord.mutedChannels.v1';
const SIDEBAR_WIDTH_KEY = 'litecord.sidebarWidth.v1';
const SIDEBAR_MIN_W = 180;
const SIDEBAR_MAX_W = 360;
const SIDEBAR_DEFAULT_W = 240;

const CUSTOM_STATUS_EMOJIS = ['😀', '🎮', '🎧', '💻', '☕', '🔥', '🌙', '🚫'];

const STATUS_CLEAR_OPTIONS: { id: '30m' | '1h' | '4h' | 'today' | 'never'; label: string }[] = [
  { id: '30m', label: '30 min' },
  { id: '1h', label: '1 hr' },
  { id: '4h', label: '4 hrs' },
  { id: 'today', label: 'Today' },
  { id: 'never', label: "Don't clear" },
];

function computeStatusExpiryIso(option: '30m' | '1h' | '4h' | 'today' | 'never'): string | null {
  const now = Date.now();
  if (option === '30m') return new Date(now + 30 * 60 * 1000).toISOString();
  if (option === '1h') return new Date(now + 60 * 60 * 1000).toISOString();
  if (option === '4h') return new Date(now + 4 * 60 * 60 * 1000).toISOString();
  if (option === 'today') {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return end.toISOString();
  }
  return null;
}

function splitStatusEmoji(raw: string): { emoji: string; text: string } {
  const trimmed = raw.trim();
  for (const em of CUSTOM_STATUS_EMOJIS) {
    if (trimmed === em) return { emoji: em, text: '' };
    if (trimmed.startsWith(`${em} `)) return { emoji: em, text: trimmed.slice(em.length + 1) };
  }
  return { emoji: '', text: trimmed };
}

function streamQualityHintLabel(quality: string): string {
  if (quality === 'source') return 'Source quality';
  if (quality === '1080p60') return '1080p · 60 fps';
  if (quality === '1080p30') return '1080p · 30 fps';
  if (quality === '720p30') return '720p · 30 fps';
  if (quality === '480p') return '480p · 30 fps';
  return 'Live stream';
}

function LiveStreamPreviewBadge({
  displayName,
  initials,
  avatarUrl,
  avatarColor,
  channelName,
  isSelf,
  inThisVoice,
  onWatch,
}: {
  displayName: string;
  initials: string;
  avatarUrl?: string | null;
  avatarColor: string;
  channelName: string;
  isSelf: boolean;
  inThisVoice: boolean;
  onWatch: () => void;
}) {
  const [open, setOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const selfStreamQuality = useVoiceStore((s) => s.streamQuality);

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

  const resolutionHint = isSelf ? streamQualityHintLabel(selfStreamQuality) : 'Screen Share · Live';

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
          aria-label={`Preview ${displayName}'s live stream`}
          className="lc-press px-1.5 py-[1px] rounded text-[10px] font-semibold uppercase tracking-wide text-white cursor-pointer"
          style={{ backgroundColor: 'var(--status-dnd)' }}
        >
          Live
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="right"
          align="center"
          sideOffset={10}
          onMouseEnter={handleEnter}
          onMouseLeave={handleLeave}
          onClick={(e) => e.stopPropagation()}
          className="lc-pop-in lc-glass-float z-[92] w-[248px] rounded-[12px] overflow-hidden bg-[var(--surface-3)] border border-[var(--border-strong)] shadow-[var(--shadow-popover)] focus:outline-none"
        >
          {/* Preview Frame Header */}
          <div
            className="relative h-[96px] flex flex-col items-center justify-center gap-1.5 px-3"
            style={{
              background: 'linear-gradient(145deg, #12161E 0%, #1C2331 58%, #281B22 100%)',
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            <span
              className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-[2px] rounded text-[9.5px] font-bold uppercase tracking-wide text-white"
              style={{ backgroundColor: 'var(--status-dnd)' }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              Live
            </span>
            <span
              className="absolute top-2 right-2 px-1.5 py-[2px] rounded text-[10px] font-medium"
              style={{
                backgroundColor: 'rgba(0,0,0,0.52)',
                color: 'rgba(255,255,255,0.88)',
              }}
            >
              {resolutionHint}
            </span>
            <MonitorUp size={24} strokeWidth={1.75} style={{ color: 'rgba(255,255,255,0.72)' }} />
            <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.72)' }}>
              {inThisVoice ? 'Click to focus stream' : 'Join voice to watch live'}
            </span>
          </div>

          <div className="p-3 space-y-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar
                initials={initials}
                imageUrl={avatarUrl}
                alt={displayName}
                color={avatarColor}
                size={34}
                speaking
                ringBg="var(--surface-3)"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                  {displayName}
                </div>
                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  Streaming in {channelName}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onWatch();
                setOpen(false);
              }}
              className="lc-press w-full h-8 rounded-[8px] inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--status-dnd)' }}
            >
              <MonitorUp size={13} strokeWidth={1.75} />
              <span>{inThisVoice ? 'Focus Stream' : 'Watch Stream'}</span>
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

type SidebarDragState =
  | { kind: 'category'; id: string; label: string }
  | { kind: 'channel'; id: string; fromCategoryId: string | null; label: string }
  | { kind: 'voice-member'; userId: string; fromChannelId: string; label: string };

type SidebarDropHint =
  | { type: 'category'; id: string; pos: 'before' | 'after' }
  | { type: 'channel'; id: string; categoryId: string | null; pos: 'before' | 'after' }
  | { type: 'cat-bucket'; categoryId: string | null }
  | { type: 'voice-channel'; channelId: string; label: string };

function loadSidebarWidth(): number {
  try {
    const raw = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (Number.isFinite(raw)) return Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_MIN_W, raw));
  } catch {}
  return SIDEBAR_DEFAULT_W;
}

function loadRecord(key: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function saveRecord(key: string, value: Record<string, boolean>) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function loadStringList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveStringList(key: string, value: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function hiddenDmsKey(userId: string | null): string {
  return `litecord.hiddenDms.v1.${userId || 'anon'}`;
}

function formatVcElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

function VcElapsedTimer({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);

  return (
    <span
      className="tabular-nums text-[11px] font-medium shrink-0 whitespace-nowrap"
      style={{ color: 'var(--status-online)' }}
    >
      {formatVcElapsed(now - startedAt)}
    </span>
  );
}

function ChannelGlyph({ kind, isPrivate = false }: { kind: ChannelKind | 'stage'; isPrivate?: boolean }) {
  const icon =
    kind === 'stage' ? <Radio size={16} strokeWidth={1.75} className="shrink-0" />
    : kind === 'voice' ? <Volume2 size={16} strokeWidth={1.75} className="shrink-0" />
    : kind === 'announcement' ? <Megaphone size={16} strokeWidth={1.75} className="shrink-0" />
    : kind === 'forum' ? <MessagesSquare size={16} strokeWidth={1.75} className="shrink-0" />
    : kind === 'wiki' ? <BookOpen size={16} strokeWidth={1.75} className="shrink-0" />
    : <Hash size={16} strokeWidth={1.75} className="shrink-0" />;

  if (!isPrivate) return icon;
  return (
    <span className="relative inline-flex items-center shrink-0" aria-label="Private channel">
      {icon}
      <Lock
        size={12}
        strokeWidth={1.75}
        className="absolute -bottom-1 -right-1 rounded-full"
        style={{
          color: 'var(--text-muted)',
          backgroundColor: 'var(--surface-1)',
          padding: '1px',
        }}
      />
    </span>
  );
}

export interface SidebarProps {
  forceVisible?: boolean;
  onNavigate?: () => void;
}

export function Sidebar({ forceVisible = false, onNavigate }: SidebarProps) {
  const viewMode = useAppStore((s) => s.viewMode);
  const authUserId = useAppStore((s) => s.authUserId);
  const remoteProfile = useAppStore((s) => s.remoteProfile);
  const usersById = useAppStore((s) => s.usersById);
  const presenceByUserId = useAppStore((s) => s.presenceByUserId);
  const activeSpeakers = useAppStore((s) => s.activeSpeakers);
  const liveVoiceParticipants = useVoiceStore((s) => s.participants);
  const voiceRoomStartedAtByChannel = useAppStore((s) => s.voiceRoomStartedAtByChannel);
  const servers = useAppStore((s) => s.servers);
  const serverOwners = useAppStore((s) => s.serverOwners);
  const channels = useAppStore((s) => s.channels);
  const dms = useAppStore((s) => s.dms);
  const activeServerId = useAppStore((s) => s.activeServerId);
  const activeChannelId = useAppStore((s) => s.activeChannelId);
  const activeDmId = useAppStore((s) => s.activeDmId);
  const studioOpen = useCosmeticsStore((s) => s.studioOpen);
  const cosmByUserId = useCosmeticsStore((s) => s.byUserId);
  const activeCall = useAppStore((s) => s.activeCall);
  const selfMuted = useAppStore((s) => s.selfMuted);
  const selfDeafened = useAppStore((s) => s.selfDeafened);
  const krispEnabled = useAppStore((s) => s.krispEnabled);
  const potatoMode = useAppStore((s) => s.potatoMode);
  const pingMs = useAppStore((s) => s.pingMs);
  const unreadCleared = useAppStore((s) => s.unreadClearedChannels);
  const userStatus = useAppStore((s) => s.userStatus);
  const customStatusText = useAppStore((s) => s.customStatusText);

  const selectChannel = useAppStore((s) => s.selectChannel);
  const selectDm = useAppStore((s) => s.selectDm);
  const joinVoiceChannel = useAppStore((s) => s.joinVoiceChannel);
  const leaveCall = useAppStore((s) => s.leaveCall);
  const toggleSelfMute = useAppStore((s) => s.toggleSelfMute);
  const toggleSelfDeafen = useAppStore((s) => s.toggleSelfDeafen);
  const toggleCamera = useAppStore((s) => s.toggleCamera);
  const toggleScreenShare = useAppStore((s) => s.toggleScreenShare);
  const setKrispEnabled = useAppStore((s) => s.setKrispEnabled);
  const setCustomStatusText = useAppStore((s) => s.setCustomStatusText);
  const openSettings = useAppStore((s) => s.openSettings);
  const setQuickSearchOpen = useAppStore((s) => s.setQuickSearchOpen);
  const setServerAdminOpen = useAppStore((s) => s.setServerAdminOpen);
  const setProfilePopoverUserId = useAppStore((s) => s.setProfilePopoverUserId);
  const setCallPopoutOpen = useAppStore((s) => s.setCallPopoutOpen);
  const callPopoutOpen = useAppStore((s) => s.callPopoutOpen);
  const addToast = useAppStore((s) => s.addToast);

  const selfProfile = (authUserId && usersById[authUserId]) || null;
  const selfDisplayName = remoteProfile?.display_name || selfProfile?.displayName || 'User';
  const selfInitials = selfDisplayName.trim().slice(0, 2).toUpperCase() || 'U';
  const selfAvatarUrl = remoteProfile?.avatar_url ?? selfProfile?.avatarUrl ?? null;

  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>(() =>
    loadRecord(COLLAPSED_CATS_KEY),
  );
  const [mutedChannels, setMutedChannels] = useState<Record<string, boolean>>(() =>
    loadRecord(MUTED_CHANNELS_KEY),
  );
  const [hiddenDmIds, setHiddenDmIds] = useState<string[]>(() => loadStringList(hiddenDmsKey(authUserId)));
  const [everyoneRoleId, setEveryoneRoleId] = useState<string | null>(null);
  const [privateChannelIds, setPrivateChannelIds] = useState<Set<string>>(() => new Set());
  const [channelUserLimits, setChannelUserLimits] = useState<Record<string, number>>({});
  const [quickCreateOpen, setQuickCreateOpen] = useState<'channel' | 'category' | null>(null);
  const [quickCatName, setQuickCatName] = useState('');
  const [quickChName, setQuickChName] = useState('');
  const [quickChKind, setQuickChKind] = useState<ChannelKind>('text');
  const [quickChCategory, setQuickChCategory] = useState<string>('');
  const [quickBusy, setQuickBusy] = useState(false);

  // Self User-Dock quick popout state
  const [selfDockOpen, setSelfDockOpen] = useState(false);
  const [copiedSelfHandle, setCopiedSelfHandle] = useState(false);
  const [statusEmojiDraft, setStatusEmojiDraft] = useState('');
  const [statusTextDraft, setStatusTextDraft] = useState('');
  const [statusClearDraft, setStatusClearDraft] = useState<'30m' | '1h' | '4h' | 'today' | 'never'>('today');
  const [savingCustomStatus, setSavingCustomStatus] = useState(false);

  // Quick Server Invite modal (1-click Copy Link or direct Send to any Friend/DM!)
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteSearch, setInviteSearch] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteSentIds, setInviteSentIds] = useState<Record<string, boolean>>({});

  const openQuickInviteModal = async () => {
    if (!server || !isUuid(server.id)) {
      addToast('Select a live server first.');
      return;
    }
    setInviteModalOpen(true);
    setInviteSearch('');
    setInviteCopied(false);
    setInviteSentIds({});
    setInviteLoading(true);
    try {
      const existing = await fetchServerInvitesRemote(server.id);
      const now = Date.now();
      const usable = existing.find(
        (inv) =>
          inv.code &&
          !inv.revoked_at &&
          (!inv.expires_at || new Date(inv.expires_at).getTime() > now) &&
          (inv.max_uses === null || inv.uses < inv.max_uses),
      );
      if (usable?.code) {
        setInviteCode(usable.code);
      } else {
        const created = await createServerInviteRemote(server.id, null, null);
        setInviteCode(created?.code ?? '');
        if (!created) addToast('Could not create invite (check Create Invite permission).');
      }
    } finally {
      setInviteLoading(false);
    }
  };

  const handleCopyInviteLink = () => {
    if (!inviteCode) return;
    void navigator.clipboard?.writeText(`litecord://invite/${inviteCode}`);
    setInviteCopied(true);
    addToast('Invite link copied!');
    window.setTimeout(() => setInviteCopied(false), 1800);
  };

  const handleSendInviteToFriend = async (targetUserId: string, label: string) => {
    if (!inviteCode) return;
    const st = useAppStore.getState();
    const existingDm = st.dms.find((d) => !d.isGroup && d.otherUserId === targetUserId);
    let dmId: string | null = existingDm?.id ?? null;
    if (!dmId) {
      dmId = await createDmOrGroupRemote(label, [targetUserId], false);
      if (dmId) await st.refreshWorkspace();
    }
    if (!dmId) {
      addToast(`Could not send invite to ${label}.`);
      return;
    }
    st.sendMessage(dmId, `Join **${server?.name ?? 'our server'}** on LiteCord:\nlitecord://invite/${inviteCode}`);
    setInviteSentIds((prev) => ({ ...prev, [targetUserId]: true }));
    addToast(`Invite sent to ${label}`);
  };

  // Resizable sidebar width (180..360, persisted)
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => loadSidebarWidth());
  const latestSidebarWidthRef = useRef(sidebarWidth);
  const [resizing, setResizing] = useState(false);
  const resizeStartRef = useRef<{ x: number; width: number } | null>(null);
  const [bannerFailedUrl, setBannerFailedUrl] = useState<string | null>(null);

  // Inline Edit Category & Channel modals (replaces kicking out to Server Settings!)
  const [editingCategory, setEditingCategory] = useState<ServerCategoryItem | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [savingCat, setSavingCat] = useState(false);
  const [deleteCatConfirm, setDeleteCatConfirm] = useState<ServerCategoryItem | null>(null);

  const [editingChannel, setEditingChannel] = useState<ChannelItem | null>(null);
  const [deleteChConfirm, setDeleteChConfirm] = useState<ChannelItem | null>(null);

  // Pointer-capture drag-and-drop state (WebView2 safe — zero HTML5 draggable!)
  const [dragState, setDragState] = useState<SidebarDragState | null>(null);
  const [dropHint, setDropHint] = useState<SidebarDropHint | null>(null);
  const [dragCursor, setDragCursor] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragPressRef = useRef<{ payload: SidebarDragState; startX: number; startY: number; active: boolean } | null>(null);
  const dropHintRef = useRef<SidebarDropHint | null>(null);
  const suppressClickRef = useRef(false);
  const catRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const chRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const vcFallbackStartRef = useRef<Record<string, number>>({});

  const refreshWorkspace = useAppStore((s) => s.refreshWorkspace);
  const setUserStatus = useAppStore((s) => s.setUserStatus);
  const selectChannelFn = useAppStore((s) => s.selectChannel);
  const selfUsername = remoteProfile?.username || selfProfile?.username || 'user';
  const gameModeActive = useVoiceStore((s) => s.gameModeActive);
  const [myServerPerms, setMyServerPerms] = useState<bigint>(0n);

  const server = servers.find((s) => s.id === activeServerId) ?? servers[0] ?? null;
  const isServerOwner = Boolean(authUserId && server && serverOwners[server.id] === authUserId);
  const [leaveServerConfirmOpen, setLeaveServerConfirmOpen] = useState(false);

  const handleLeaveServerConfirmed = async () => {
    if (!server || !authUserId || isServerOwner || !isUuid(server.id)) return;
    const sb = getSupabase();
    if (!sb) return;
    const { error } = await sb
      .from('server_members')
      .delete()
      .eq('server_id', server.id)
      .eq('user_id', authUserId);
    if (error) {
      addToast(error.message || 'Could not leave server.');
      return;
    }
    const st = useAppStore.getState();
    if (st.activeCall) {
      const ch = st.channels.find((c) => c.id === st.activeCall?.channelId);
      if (ch && ch.serverId === server.id) st.leaveCall();
    }
    addToast(`Left ${server.name}`);
    await refreshWorkspace();
    useAppStore.getState().selectDm(null);
  };

  // Sync hidden DM list per signed-in account.
  useEffect(() => {
    setHiddenDmIds(loadStringList(hiddenDmsKey(authUserId)));
  }, [authUserId]);

  // Automatically unhide any DM that becomes active or receives unread messages.
  useEffect(() => {
    if (hiddenDmIds.length === 0) return;
    const toUnhide = hiddenDmIds.filter((id) => {
      if (id === activeDmId) return true;
      const dm = dms.find((d) => d.id === id);
      return Boolean(dm && dm.unread > 0);
    });
    if (toUnhide.length > 0) {
      const next = hiddenDmIds.filter((id) => !toUnhide.includes(id));
      setHiddenDmIds(next);
      saveStringList(hiddenDmsKey(authUserId), next);
    }
  }, [activeDmId, authUserId, dms, hiddenDmIds]);

  const hideDm = useCallback(
    (dmId: string, dmName: string) => {
      setHiddenDmIds((prev) => {
        if (prev.includes(dmId)) return prev;
        const next = [...prev, dmId];
        saveStringList(hiddenDmsKey(authUserId), next);
        return next;
      });
      if (activeDmId === dmId) {
        selectDm(null);
      }
      addToast(`Closed ${dmName}`);
    },
    [activeDmId, addToast, authUserId, selectDm],
  );

  const visibleDms = useMemo(() => {
    if (hiddenDmIds.length === 0) return dms;
    const hidden = new Set(hiddenDmIds);
    return dms.filter((d) => !hidden.has(d.id));
  }, [dms, hiddenDmIds]);

  // Real RBAC bitmask check (fail-closed: defaults strictly to 0n / false when unknown).
  useEffect(() => {
    if (!authUserId || !server || !isUuid(server.id)) {
      setMyServerPerms(0n);
      setEveryoneRoleId(null);
      return;
    }
    let cancelled = false;
    if (isServerOwner) {
      setMyServerPerms(computeBasePermissions(true, []));
      void fetchServerRolesRemote(server.id)
        .then((roles) => {
          if (cancelled) return;
          const defRole = roles.find((r) => r.is_default);
          setEveryoneRoleId(defRole?.id ?? null);
        })
        .catch(() => {
          if (!cancelled) setEveryoneRoleId(null);
        });
      return () => {
        cancelled = true;
      };
    }
    setMyServerPerms(0n);
    void Promise.all([
      fetchServerRolesRemote(server.id),
      fetchServerMembersRemote(server.id),
    ])
      .then(([roles, members]) => {
        if (cancelled) return;
        const defRole = roles.find((r) => r.is_default);
        setEveryoneRoleId(defRole?.id ?? null);
        const me = members.find((mem) => mem.user_id === authUserId);
        if (!me) {
          setMyServerPerms(0n);
          return;
        }
        const assignedIds = new Set(me.role_ids);
        const myRoles = roles
          .filter((r) => r.is_default || assignedIds.has(r.id))
          .map((r) => {
            let bits = 0n;
            try {
              bits = BigInt(r.permissions || '0');
            } catch {
              bits = 0n;
            }
            return { id: r.id, position: r.position, permissions: bits };
          });
        setMyServerPerms(computeBasePermissions(false, myRoles));
      })
      .catch(() => {
        if (!cancelled) {
          setMyServerPerms(0n);
          setEveryoneRoleId(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId, server?.id, isServerOwner]);

  const canModerateVoice = useMemo(
    () =>
      isServerOwner ||
      hasPerm(myServerPerms, PERM.MUTE_MEMBERS) ||
      hasPerm(myServerPerms, PERM.DEAFEN_MEMBERS) ||
      hasPerm(myServerPerms, PERM.MOVE_MEMBERS) ||
      hasPerm(myServerPerms, PERM.DISCONNECT_MEMBERS),
    [isServerOwner, myServerPerms],
  );

  const openQuickCreateChannel = (categoryName: string, defaultKind: ChannelKind = 'text') => {
    setQuickChCategory(categoryName);
    setQuickChKind(defaultKind);
    setQuickChName('');
    setQuickCreateOpen('channel');
  };

  const handleQuickCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb || !server || !isUuid(server.id) || quickBusy) return;
    setQuickBusy(true);
    try {
      if (quickCreateOpen === 'category') {
        const cleanCat = quickCatName.trim().slice(0, 48);
        if (!cleanCat) return;
        const { error } = await sb.from('categories').insert({
          server_id: server.id,
          name: cleanCat,
          position: 50,
        });
        if (error) {
          addToast(error.message || 'Could not create category.');
          return;
        }
        addToast(`Category "${cleanCat}" created!`);
        setQuickCatName('');
        setQuickCreateOpen(null);
        await refreshWorkspace();
      } else if (quickCreateOpen === 'channel') {
        const cleanCh = quickChName.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 40);
        if (!cleanCh) return;
        let categoryId: string | null = null;
        if (quickChCategory) {
          const { data: catRows } = await sb
            .from('categories')
            .select('id,name')
            .eq('server_id', server.id);
          const match = (catRows ?? []).find(
            (r) => String(r.name ?? '').toLowerCase() === quickChCategory.toLowerCase(),
          );
          if (match) categoryId = match.id as string;
        }
        const { data: created, error } = await sb
          .from('channels')
          .insert({
            server_id: server.id,
            category_id: categoryId,
            kind: quickChKind,
            name: cleanCh,
            position: 50,
          })
          .select('id,kind')
          .single();
        if (error || !created) {
          addToast(error?.message || 'Could not create channel.');
          return;
        }
        addToast(`Created ${quickChKind === 'voice' || quickChKind === 'stage' ? '' : '#'}${cleanCh}!`);
        setQuickChName('');
        setQuickCreateOpen(null);
        await refreshWorkspace();
        if (created.kind !== 'voice' && created.kind !== 'stage') {
          selectChannelFn(created.id as string);
        }
      }
    } finally {
      setQuickBusy(false);
    }
  };

  const canManageChannels = useMemo(
    () => isServerOwner || hasPerm(myServerPerms, PERM.MANAGE_CHANNELS),
    [isServerOwner, myServerPerms],
  );

  const canInviteMembers = useMemo(
    () =>
      isServerOwner ||
      hasPerm(myServerPerms, PERM.CREATE_INVITE) ||
      hasPerm(myServerPerms, PERM.MANAGE_CHANNELS),
    [isServerOwner, myServerPerms],
  );

  const catKey = (cat: string) => `${server?.id ?? 'default'}:${cat}`;

  const toggleCat = (cat: string) => {
    const key = catKey(cat);
    setCollapsedCats((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveRecord(COLLAPSED_CATS_KEY, next);
      return next;
    });
  };

  const toggleMuteChannel = (channelId: string, channelName: string) => {
    setMutedChannels((prev) => {
      const muted = !prev[channelId];
      const next = { ...prev, [channelId]: muted };
      saveRecord(MUTED_CHANNELS_KEY, next);
      addToast(muted ? `Muted #${channelName}` : `Unmuted #${channelName}`);
      return next;
    });
  };

  const markChannelRead = (channelId: string, channelName: string) => {
    useAppStore.setState((s) => ({
      unreadClearedChannels: { ...s.unreadClearedChannels, [channelId]: true },
    }));
    addToast(`Marked #${channelName} as read`);
  };

  const copyChannelLink = async (serverId: string, channelId: string, channelName: string) => {
    try {
      await navigator.clipboard.writeText(`litecord://channels/${serverId}/${channelId}`);
      addToast(`Copied link to #${channelName}`);
    } catch {
      addToast('Could not copy link to clipboard');
    }
  };

  const effectiveMuted = activeCall ? activeCall.muted : selfMuted;
  const effectiveDeaf = activeCall ? activeCall.deafened : selfDeafened;

  const serverChannels = useMemo(
    () => (server ? channels.filter((c) => c.serverId === server.id) : []),
    [channels, server],
  );

  const serverChannelIdsKey = useMemo(
    () => serverChannels.filter((c) => isUuid(c.id)).map((c) => c.id).sort().join(','),
    [serverChannels],
  );

  // Fetch real voice/stage user_limit values from Supabase for active server channels.
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !server || !isUuid(server.id)) {
      setChannelUserLimits({});
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await sb
          .from('channels')
          .select('id,user_limit')
          .eq('server_id', server.id);
        if (cancelled || !Array.isArray(data)) return;
        const limits: Record<string, number> = {};
        for (const row of data as { id: string; user_limit?: number | null }[]) {
          const lim = Number(row.user_limit ?? 0);
          if (lim > 0) limits[row.id] = lim;
        }
        setChannelUserLimits(limits);
      } catch {
        if (!cancelled) setChannelUserLimits({});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [server?.id, serverChannelIdsKey]);

  const handleOpenSelfDockChange = (nextOpen: boolean) => {
    setSelfDockOpen(nextOpen);
    if (nextOpen) {
      setCopiedSelfHandle(false);
      const parsed = splitStatusEmoji(customStatusText || '');
      setStatusEmojiDraft(parsed.emoji);
      setStatusTextDraft(parsed.text);
    }
  };

  const handleCopySelfUsername = () => {
    void navigator.clipboard?.writeText(`@${selfUsername}`);
    setCopiedSelfHandle(true);
    addToast(`Copied @${selfUsername}`);
    window.setTimeout(() => setCopiedSelfHandle(false), 1800);
  };

  const handleSaveCustomStatus = async (e?: React.FormEvent, clear = false) => {
    e?.preventDefault();
    if (savingCustomStatus) return;
    const cleanText = clear ? '' : statusTextDraft.trim().slice(0, 80);
    const combined = clear
      ? ''
      : [statusEmojiDraft, cleanText].filter(Boolean).join(' ').slice(0, 84);
    const expiresAtIso = clear || !combined ? null : computeStatusExpiryIso(statusClearDraft);

    setSavingCustomStatus(true);
    try {
      const sb = getSupabase();
      if (sb && authUserId && isUuid(authUserId)) {
        const { error } = await sb
          .from('profiles')
          .update({
            custom_status: combined,
            custom_status_expires_at: expiresAtIso,
          })
          .eq('id', authUserId);
        if (error) {
          addToast(error.message || 'Could not save custom status.');
          return;
        }
        useAppStore.setState((s) => ({
          customStatusText: combined,
          remoteProfile: s.remoteProfile
            ? { ...s.remoteProfile, custom_status: combined }
            : null,
        }));
        useAppStore.getState().pushSelfPresence();
      } else {
        setCustomStatusText(combined);
        void updateMyProfilePatch({ custom_status: combined });
      }
      if (clear) {
        setStatusEmojiDraft('');
        setStatusTextDraft('');
        addToast('Custom status cleared');
      } else {
        addToast(combined ? 'Custom status updated' : 'Custom status cleared');
      }
      setSelfDockOpen(false);
    } finally {
      setSavingCustomStatus(false);
    }
  };

  // Detect private channels where @everyone denies VIEW_CHANNEL so Sidebar shows subtle Lock glyph.
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !everyoneRoleId || !serverChannelIdsKey) {
      setPrivateChannelIds(new Set());
      return;
    }
    let cancelled = false;
    const ids = serverChannelIdsKey.split(',');
    void (async () => {
      try {
        const { data } = await sb
          .from('channel_permission_overrides')
          .select('channel_id,deny_bits')
          .eq('target_type', 'role')
          .eq('target_id', everyoneRoleId)
          .in('channel_id', ids);
        if (cancelled) return;
        const priv = new Set<string>();
        for (const row of (data ?? []) as { channel_id: string; deny_bits: string | number | null }[]) {
          let deny = 0n;
          try {
            deny = BigInt(row.deny_bits ?? '0');
          } catch {
            deny = 0n;
          }
          if ((deny & PERM.VIEW_CHANNEL) !== 0n) priv.add(row.channel_id);
        }
        setPrivateChannelIds(priv);
      } catch {
        if (!cancelled) setPrivateChannelIds(new Set());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [everyoneRoleId, serverChannelIdsKey]);

  // Build ordered category groups strictly from DB position (`server.categories`)
  // plus any uncategorized / fallback channel bucket so no channel is ever hidden.
  const orderedCategoryGroups = useMemo(() => {
    const groups: {
      key: string;
      id: string | null;
      name: string;
      meta: ServerCategoryItem | null;
      items: ChannelItem[];
    }[] = [];

    const dbCats = [...(server?.categories ?? [])].sort((a, b) => a.position - b.position);
    const assignedIds = new Set<string>();

    for (const cat of dbCats) {
      const items = serverChannels
        .filter((c) => (c.categoryId ?? null) === cat.id)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
      items.forEach((c) => assignedIds.add(c.id));
      groups.push({ key: cat.id, id: cat.id, name: cat.name, meta: cat, items });
    }

    const leftovers = serverChannels
      .filter((c) => !assignedIds.has(c.id))
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

    if (leftovers.length > 0) {
      if (dbCats.length === 0) {
        for (const catName of Array.from(new Set(leftovers.map((c) => c.category)))) {
          groups.push({
            key: `legacy-${catName}`,
            id: null,
            name: catName,
            meta: null,
            items: leftovers.filter((c) => c.category === catName),
          });
        }
      } else {
        groups.push({
          key: 'uncategorized',
          id: null,
          name: 'OTHER CHANNELS',
          meta: null,
          items: leftovers,
        });
      }
    }

    return groups;
  }, [server?.categories, serverChannels]);

  const categories = orderedCategoryGroups.map((g) => g.name);

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    resizeStartRef.current = { x: e.clientX, width: sidebarWidth };
    setResizing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = resizeStartRef.current;
    if (!start) return;
    const next = Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_MIN_W, Math.round(start.width + (e.clientX - start.x))));
    latestSidebarWidthRef.current = next;
    setSidebarWidth(next);
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeStartRef.current) return;
    resizeStartRef.current = null;
    setResizing(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(latestSidebarWidthRef.current));
    } catch {}
  };

  const resetSidebarWidth = () => {
    latestSidebarWidthRef.current = SIDEBAR_DEFAULT_W;
    setSidebarWidth(SIDEBAR_DEFAULT_W);
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(SIDEBAR_DEFAULT_W));
    } catch {}
  };

  const openEditCategoryModal = (cat: ServerCategoryItem) => {
    setEditingCategory(cat);
    setEditCatName(cat.name);
  };

  const openEditChannelModal = (ch: ChannelItem) => {
    setEditingChannel(ch);
  };

  const handleSaveCategoryEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabase();
    const clean = editCatName.trim().slice(0, 48);
    if (!sb || !editingCategory || !clean || savingCat) return;
    setSavingCat(true);
    const { error } = await sb.from('categories').update({ name: clean }).eq('id', editingCategory.id);
    setSavingCat(false);
    if (error) {
      addToast(error.message || 'Could not rename category.');
      return;
    }
    setEditingCategory(null);
    await refreshWorkspace();
    addToast(`Category renamed to "${clean}"`);
  };

  const handleConfirmDeleteCategory = async () => {
    const sb = getSupabase();
    if (!sb || !deleteCatConfirm) return;
    const { error } = await sb.from('categories').delete().eq('id', deleteCatConfirm.id);
    if (error) {
      addToast(error.message || 'Could not delete category.');
      return;
    }
    const name = deleteCatConfirm.name;
    setDeleteCatConfirm(null);
    setEditingCategory(null);
    await refreshWorkspace();
    addToast(`Deleted category "${name}" (channels preserved)`);
  };

  const handleConfirmDeleteChannel = async () => {
    const sb = getSupabase();
    if (!sb || !deleteChConfirm) return;
    const { error } = await sb.from('channels').delete().eq('id', deleteChConfirm.id);
    if (error) {
      addToast(error.message || 'Could not delete channel.');
      return;
    }
    const removedName = deleteChConfirm.name;
    setDeleteChConfirm(null);
    setEditingChannel(null);
    await refreshWorkspace();
    addToast(`Deleted "${removedName}"`);
  };

  const commitCategoryDrop = useCallback(
    async (movingId: string, hint: SidebarDropHint) => {
      const sb = getSupabase();
      if (!sb || !server || !isUuid(server.id) || hint.type !== 'category') return;
      const dbCats = [...(server.categories ?? [])].sort((a, b) => a.position - b.position);
      const fromIdx = dbCats.findIndex((c) => c.id === movingId);
      const toIdx = dbCats.findIndex((c) => c.id === hint.id);
      if (fromIdx < 0 || toIdx < 0 || movingId === hint.id) return;
      const moving = dbCats[fromIdx];
      const without = dbCats.filter((c) => c.id !== movingId);
      const targetIdx = without.findIndex((c) => c.id === hint.id);
      const insertAt = hint.pos === 'after' ? targetIdx + 1 : targetIdx;
      const reordered = [...without.slice(0, insertAt), moving, ...without.slice(insertAt)];
      const { error } = await sb.rpc('reorder_server_categories', {
        p_server_id: server.id,
        p_category_ids: reordered.map((c) => c.id),
      });
      if (error) {
        addToast(error.message || 'Could not reorder categories.');
        return;
      }
      await refreshWorkspace();
      addToast('Category order saved');
    },
    [server, refreshWorkspace, addToast],
  );

  const commitChannelDrop = useCallback(
    async (movingId: string, fromCategoryId: string | null, hint: SidebarDropHint) => {
      const sb = getSupabase();
      if (!sb || !server || !isUuid(server.id)) return;
      let toCategoryId: string | null = fromCategoryId;
      let targetChannelId: string | null = null;
      let pos: 'before' | 'after' = 'after';

      if (hint.type === 'channel') {
        toCategoryId = hint.categoryId;
        targetChannelId = hint.id;
        pos = hint.pos;
      } else if (hint.type === 'cat-bucket') {
        toCategoryId = hint.categoryId;
      } else {
        return;
      }

      if (targetChannelId === movingId && toCategoryId === fromCategoryId) return;

      const moving = serverChannels.find((c) => c.id === movingId);
      if (!moving) return;

      const targetSiblings = serverChannels
        .filter((c) => (c.categoryId ?? null) === toCategoryId && c.id !== movingId)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

      let insertIdx = targetSiblings.length;
      if (targetChannelId) {
        const idx = targetSiblings.findIndex((c) => c.id === targetChannelId);
        if (idx >= 0) insertIdx = pos === 'after' ? idx + 1 : idx;
      }

      const nextTargetIds = [
        ...targetSiblings.slice(0, insertIdx).map((c) => c.id),
        movingId,
        ...targetSiblings.slice(insertIdx).map((c) => c.id),
      ];

      const { error } = await sb.rpc('reorder_server_channels', {
        p_server_id: server.id,
        p_channel_ids: nextTargetIds,
        p_category_id: toCategoryId,
        p_assign_category: true,
      });
      if (error) {
        addToast(error.message || 'Could not move channel.');
        return;
      }

      if (fromCategoryId !== toCategoryId) {
        const sourceLeft = serverChannels
          .filter((c) => (c.categoryId ?? null) === fromCategoryId && c.id !== movingId)
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          .map((c) => c.id);
        if (sourceLeft.length > 0) {
          await sb.rpc('reorder_server_channels', {
            p_server_id: server.id,
            p_channel_ids: sourceLeft,
            p_category_id: fromCategoryId,
            p_assign_category: true,
          });
        }
      }

      await refreshWorkspace();
      addToast(fromCategoryId !== toCategoryId ? 'Channel moved' : 'Channel order saved');
    },
    [server, serverChannels, refreshWorkspace, addToast],
  );

  // Global pointer listener for smooth drag-and-drop inside Tauri WebView2
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const press = dragPressRef.current;
      if (!press) return;
      if (!press.active) {
        const dist = Math.hypot(e.clientX - press.startX, e.clientY - press.startY);
        if (dist < 5) return;
        press.active = true;
        suppressClickRef.current = true;
        setDragState(press.payload);
      }
      setDragCursor({ x: e.clientX, y: e.clientY });

      let nextHint: SidebarDropHint | null = null;
      if (press.payload.kind === 'voice-member') {
        for (const ch of serverChannels) {
          if (ch.kind !== 'voice' && ch.kind !== 'stage') continue;
          const el = chRefs.current[ch.id];
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (e.clientY >= rect.top - 2 && e.clientY <= rect.bottom + 2) {
            if (ch.id !== press.payload.fromChannelId) {
              nextHint = { type: 'voice-channel', channelId: ch.id, label: ch.name };
            }
            break;
          }
        }
      } else if (press.payload.kind === 'category') {
        for (const grp of orderedCategoryGroups) {
          if (!grp.id) continue;
          const el = catRefs.current[grp.id];
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (e.clientY >= rect.top - 4 && e.clientY <= rect.bottom + 4) {
            const pos = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
            if (grp.id !== press.payload.id) {
              nextHint = { type: 'category', id: grp.id, pos };
            }
            break;
          }
        }
      } else {
        let matched = false;
        for (const ch of serverChannels) {
          const el = chRefs.current[ch.id];
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
            const pos = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
            nextHint = { type: 'channel', id: ch.id, categoryId: ch.categoryId ?? null, pos };
            matched = true;
            break;
          }
        }
        if (!matched) {
          for (const grp of orderedCategoryGroups) {
            const el = grp.id ? catRefs.current[grp.id] : catRefs.current[grp.key];
            if (!el) continue;
            const rect = el.getBoundingClientRect();
            if (e.clientY >= rect.top - 4 && e.clientY <= rect.bottom + 4) {
              nextHint = { type: 'cat-bucket', categoryId: grp.id };
              break;
            }
          }
        }
      }

      dropHintRef.current = nextHint;
      setDropHint(nextHint);
    };

    const onUp = () => {
      const press = dragPressRef.current;
      const hint = dropHintRef.current;
      dragPressRef.current = null;
      dropHintRef.current = null;
      setDragState(null);
      setDropHint(null);
      if (!press || !press.active) return;

      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);

      if (!hint) return;
      if (press.payload.kind === 'voice-member' && hint.type === 'voice-channel') {
        const { userId, fromChannelId, label } = press.payload;
        if (isUuid(fromChannelId) && isUuid(userId) && isUuid(hint.channelId)) {
          void invokeVoiceModRemote(fromChannelId, userId, 'move', false, hint.channelId).then((res) => {
            addToast(res.ok ? `Moved ${label} to ${hint.label}` : res.error || 'Could not move member');
          });
        }
      } else if (press.payload.kind === 'category') {
        void commitCategoryDrop(press.payload.id, hint);
      } else if (press.payload.kind === 'channel') {
        void commitChannelDrop(press.payload.id, press.payload.fromCategoryId, hint);
      }
    };

    const onCancel = () => {
      dragPressRef.current = null;
      dropHintRef.current = null;
      suppressClickRef.current = false;
      setDragState(null);
      setDropHint(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dragPressRef.current) onCancel();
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
  }, [orderedCategoryGroups, serverChannels, commitCategoryDrop, commitChannelDrop, addToast]);

  const startDragPress = (e: React.PointerEvent, payload: SidebarDragState) => {
    if (!server || !isUuid(server.id) || e.button !== 0) return;
    if (payload.kind === 'voice-member') {
      if (!canModerateVoice && !hasPerm(myServerPerms, PERM.MOVE_MEMBERS)) return;
    } else if (!canManageChannels) {
      return;
    }
    if ((e.target as HTMLElement)?.closest('button[data-no-drag="true"]')) return;
    dragPressRef.current = {
      payload,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
    };
  };

  const validPingMs = Number.isFinite(pingMs) && pingMs > 0 ? Math.round(pingMs) : null;
  const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const pingColor =
    isBrowserOffline || validPingMs === null
      ? 'var(--text-muted)'
      : validPingMs < 80
        ? 'var(--status-online)'
        : validPingMs < 150
          ? 'var(--status-idle)'
          : 'var(--status-dnd)';

  const hasServerBanner = Boolean(
    viewMode === 'servers' && server?.bannerUrl && bannerFailedUrl !== server.bannerUrl,
  );

  return (
    <>
    <aside
      aria-label={viewMode === 'dms' ? 'Direct messages' : `${server?.name ?? 'LiteCord'} channels`}
      className={`${forceVisible ? 'flex' : 'hidden md:flex'} flex-col shrink-0 overflow-hidden h-full`}
      style={{
        width: forceVisible ? '240px' : `${sidebarWidth}px`,
        maxWidth: forceVisible ? undefined : '34vw',
        backgroundColor: 'var(--surface-1)',
        borderRight: '1px solid var(--border-subtle)',
      }}
    >
      {/* Top Header — Discord-inspired Server Banner header when bannerUrl is set */}
      {viewMode === 'dms' ? (
        <div
          className="h-12 px-3 flex items-center shrink-0"
          style={{ borderBottom: '1px solid var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={() => {
              setQuickSearchOpen(true);
              onNavigate?.();
            }}
            className="w-full h-8 px-2.5 rounded-[8px] flex items-center gap-2 text-[13px] cursor-pointer hover:bg-[var(--surface-4)] lc-press"
            style={{
              backgroundColor: 'var(--surface-0)',
              color: 'var(--text-muted)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <Search size={14} strokeWidth={1.75} />
            <span className="truncate">Find conversation</span>
          </button>
        </div>
      ) : (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className={`relative w-full shrink-0 cursor-pointer text-left overflow-hidden group/srvhead ${
                hasServerBanner
                  ? 'h-[132px] flex items-start justify-between gap-2 px-3.5 pt-3'
                  : 'h-12 px-3.5 flex items-center justify-between gap-2 hover:bg-[var(--surface-4)] lc-press'
              }`}
              style={{ borderBottom: '1px solid var(--border-subtle)' }}
            >
              {hasServerBanner && server?.bannerUrl && (
                <>
                  <img
                    src={server.bannerUrl}
                    alt={`${server.name} banner`}
                    loading="lazy"
                    decoding="async"
                    onError={() => setBannerFailedUrl(server.bannerUrl ?? null)}
                    className="absolute inset-0 w-full h-full object-cover object-center"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 transition-opacity duration-150 group-hover/srvhead:opacity-85"
                    style={{
                      background:
                        'linear-gradient(to bottom, rgba(10,12,16,0.52) 0%, rgba(10,12,16,0.04) 44%, rgba(10,12,16,0.08) 72%, rgba(20,22,28,0.46) 100%)',
                    }}
                  />
                </>
              )}
              <span className="relative z-10 flex items-center gap-2 min-w-0">
                {!hasServerBanner && server?.iconUrl && (
                  <img
                    src={server.iconUrl}
                    alt=""
                    className="w-5 h-5 rounded-[6px] object-cover shrink-0"
                  />
                )}
                <span
                  className="text-[15px] font-semibold tracking-[-0.01em] truncate"
                  style={{
                    color: hasServerBanner ? '#FFFFFF' : 'var(--text-primary)',
                    textShadow: hasServerBanner
                      ? '0 1px 6px rgba(0,0,0,0.78), 0 0 2px rgba(0,0,0,0.58)'
                      : undefined,
                  }}
                >
                  {server?.name ?? 'No servers yet'}
                </span>
              </span>
              <span className="relative z-10 flex items-center gap-1.5 shrink-0">
                {server && isUuid(server.id) && (
                  <LcTooltip label="Invite People" side="bottom">
                    <span
                      role="button"
                      tabIndex={0}
                      data-no-drag="true"
                      aria-label="Invite people to server"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        void openQuickInviteModal();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.stopPropagation();
                          e.preventDefault();
                          void openQuickInviteModal();
                        }
                      }}
                      className="w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer hover:bg-white/15"
                      style={{ color: hasServerBanner ? '#FFFFFF' : 'var(--text-secondary)' }}
                    >
                      <UserPlus size={15} strokeWidth={1.9} />
                    </span>
                  </LcTooltip>
                )}
                <ChevronDown
                  size={16}
                  strokeWidth={1.75}
                  style={{ color: hasServerBanner ? 'rgba(255,255,255,0.92)' : 'var(--text-secondary)' }}
                />
              </span>
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="start"
              sideOffset={6}
              className="lc-pop-in w-52 p-1.5 rounded-[10px] z-[85]"
              style={{
                backgroundColor: 'var(--surface-3)',
                border: '1px solid var(--border-default)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              {canManageChannels && (
                <>
                  <DropdownMenu.Item
                    onSelect={() => window.setTimeout(() => openQuickCreateChannel(categories[0] ?? 'CHANNELS', 'text'), 0)}
                    className="flex items-center gap-2.5 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <Plus size={14} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
                    Create Channel
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() =>
                      window.setTimeout(() => {
                        setQuickCatName('');
                        setQuickCreateOpen('category');
                      }, 0)
                    }
                    className="flex items-center gap-2.5 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <FolderPlus size={14} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
                    Create Category
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                </>
              )}
              <DropdownMenu.Item
                onSelect={() => {
                  window.setTimeout(() => {
                    setServerAdminOpen(true);
                    onNavigate?.();
                  }, 0);
                }}
                className="flex items-center gap-2.5 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Settings size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Server Settings
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => {
                  window.setTimeout(() => {
                    openSettings('profile');
                    onNavigate?.();
                  }, 0);
                }}
                className="flex items-center gap-2.5 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Users size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Edit Server Profile
              </DropdownMenu.Item>
              {!isServerOwner && server && isUuid(server.id) && (
                <>
                  <DropdownMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                  <DropdownMenu.Item
                    onSelect={() => window.setTimeout(() => setLeaveServerConfirmOpen(true), 0)}
                    className="flex items-center gap-2.5 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                    style={{ color: 'var(--status-dnd)' }}
                  >
                    <LogOut size={14} strokeWidth={1.75} />
                    Leave Server
                  </DropdownMenu.Item>
                </>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}

      {/* Scrollable Lists */}
      <FadeScrollArea className="flex-1 px-2.5 py-3 space-y-4">
        {viewMode === 'dms' ? (
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                useCosmeticsStore.getState().setStudioOpen(false);
                selectDm(null);
                onNavigate?.();
              }}
              className="lc-press w-full flex items-center gap-2.5 px-2.5 h-9 rounded-[8px] text-[14px] font-medium cursor-pointer"
              style={{
                backgroundColor: activeDmId === null && !studioOpen ? 'var(--surface-4)' : 'transparent',
                color: activeDmId === null && !studioOpen ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <Users size={16} strokeWidth={1.75} />
              <span>Friends</span>
            </button>

            <button
              type="button"
              data-testid="sidebar-style-studio"
              onClick={() => {
                const st = useAppStore.getState();
                st.setActiveVoiceViewChannelId(null);
                st.setViewMode('dms');
                st.selectDm(null);
                useCosmeticsStore.getState().setStudioOpen(true);
                onNavigate?.();
              }}
              className="lc-press w-full flex items-center justify-between gap-2 px-2.5 h-9 rounded-[8px] text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
              style={{
                backgroundColor: studioOpen ? 'var(--accent-soft)' : 'transparent',
                color: studioOpen ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Sparkles size={16} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
                <span className="truncate">Style Studio</span>
              </span>
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-[0.04em] shrink-0" style={{ backgroundColor: 'rgba(35,165,89,0.2)', color: '#4ADE80' }}>
                FREE
              </span>
            </button>

            <div className="pt-3 pb-1 px-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
              <span>Direct messages</span>
              <LcTooltip label="New group DM">
                <button
                  type="button"
                  aria-label="Create group DM"
                  onClick={() => {
                    useAppStore.getState().setGroupDmModalOpen(true);
                    onNavigate?.();
                  }}
                  className="flex items-center justify-center w-6 h-6 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Plus size={14} strokeWidth={1.75} />
                </button>
              </LcTooltip>
            </div>

            {visibleDms.map((dm) => {
              const active = activeDmId === dm.id;
              const otherPres = !dm.isGroup && dm.otherUserId ? presenceByUserId[dm.otherUserId] : undefined;
              const dmCallMembers = Object.values(presenceByUserId).filter(
                (p) => p.status !== 'offline' && p.voiceChannelId === dm.id,
              );
              const otherInDmCall = Boolean(
                otherPres && otherPres.status !== 'offline' && otherPres.voiceChannelId === dm.id,
              );
              const selfInDmCall = activeCall?.channelId === dm.id;
              const hasLiveDmCall = dmCallMembers.length > 0 || otherInDmCall || selfInDmCall;
              const dmCallStreaming =
                dmCallMembers.some((p) => p.streaming) ||
                Boolean(selfInDmCall && activeCall?.screenSharing);

              return (
                <ContextMenu.Root key={dm.id}>
                  <ContextMenu.Trigger asChild>
                    <div
                      className="group/dm relative lc-press w-full flex items-center rounded-[8px] overflow-hidden hover:bg-[var(--surface-4)]"
                      style={{ backgroundColor: active ? 'var(--surface-4)' : 'transparent' }}
                    >
                      <NameplateRow
                        nameplateId={!dm.isGroup && dm.otherUserId ? cosmByUserId[dm.otherUserId]?.nameplateId : null}
                        className="w-full px-2 py-1.5 rounded-[8px]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            useCosmeticsStore.getState().setStudioOpen(false);
                            selectDm(dm.id);
                            onNavigate?.();
                          }}
                          className="flex items-center gap-2.5 min-w-0 flex-1 pr-6 text-left cursor-pointer"
                        >
                        <DecoratedAvatar
                          initials={dm.initials}
                          imageUrl={dm.avatarUrl}
                          color={dm.avatarColor}
                          size={32}
                          status={dm.isGroup ? undefined : (dm.otherUserId ? (presenceByUserId[dm.otherUserId]?.status ?? dm.status) : dm.status)}
                          decorationId={!dm.isGroup && dm.otherUserId ? cosmByUserId[dm.otherUserId]?.avatarDecorationId : null}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="text-[13.5px] font-medium truncate"
                                style={{ color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                              >
                                {dm.name}
                              </span>
                              {hasLiveDmCall && (
                                <LcTooltip label={dmCallStreaming ? 'Live screen share in call' : 'Call in progress'} side="top">
                                  <span
                                    aria-label={dmCallStreaming ? 'Live stream in call' : 'Ongoing call'}
                                    className="inline-flex items-center shrink-0"
                                  >
                                    <span
                                      className="w-2 h-2 rounded-full animate-pulse"
                                      style={{
                                        backgroundColor: dmCallStreaming ? 'var(--status-dnd)' : 'var(--status-online)',
                                      }}
                                    />
                                  </span>
                                </LcTooltip>
                              )}
                            </span>
                            {dm.unread > 0 && !active && (
                              <span
                                className="tabular-nums min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-semibold text-white flex items-center justify-center shrink-0"
                                style={{ backgroundColor: 'var(--status-dnd)' }}
                              >
                                {dm.unread > 99 ? '99+' : dm.unread}
                              </span>
                            )}
                          </div>
                          <div
                            className="text-[11.5px] truncate"
                            style={{
                              color: hasLiveDmCall
                                ? (dmCallStreaming ? 'var(--status-dnd)' : 'var(--status-online)')
                                : (!dm.isGroup && dm.otherUserId && presenceByUserId[dm.otherUserId]?.activityGame)
                                  ? '#7AD498'
                                  : 'var(--text-muted)',
                            }}
                          >
                            {hasLiveDmCall
                              ? (dmCallStreaming ? 'Live call' : 'In call')
                              : (!dm.isGroup && dm.otherUserId && presenceByUserId[dm.otherUserId]?.activityGame)
                                ? `Playing ${presenceByUserId[dm.otherUserId]?.activityGame}`
                                : dm.isGroup ? `${dm.memberCount} members` : dm.lastSnippet}
                          </div>
                        </div>
                        </button>
                      </NameplateRow>
                      <button
                        type="button"
                        aria-label={`Close ${dm.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          hideDm(dm.id, dm.name);
                        }}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 z-20 flex items-center justify-center w-5 h-5 rounded-[5px] opacity-0 group-hover/dm:opacity-100 focus:opacity-100 hover:bg-[rgba(0,0,0,0.58)] hover:text-white cursor-pointer shrink-0 transition-opacity"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <X size={12} strokeWidth={1.75} />
                      </button>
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
                        onSelect={() => {
                          selectDm(dm.id);
                          onNavigate?.();
                        }}
                        className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <MessageSquare size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                        <span>Message</span>
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onSelect={() => {
                          joinVoiceChannel(dm.id, dm.name);
                          onNavigate?.();
                        }}
                        className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <PhoneCall size={14} strokeWidth={1.75} style={{ color: 'var(--status-online)' }} />
                        <span>Call</span>
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onSelect={() => {
                          const targetId = !dm.isGroup && dm.otherUserId ? dm.otherUserId : dm.id;
                          void navigator.clipboard
                            ?.writeText(targetId)
                            .then(() => addToast(!dm.isGroup && dm.otherUserId ? 'Copied User ID' : 'Copied DM ID'))
                            .catch(() => addToast('Could not copy ID'));
                        }}
                        className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <Copy size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                        <span>{!dm.isGroup && dm.otherUserId ? 'Copy User ID' : 'Copy DM ID'}</span>
                      </ContextMenu.Item>
                      <ContextMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                      <ContextMenu.Item
                        onSelect={() => hideDm(dm.id, dm.name)}
                        className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                        style={{ color: 'var(--status-dnd)' }}
                      >
                        <X size={14} strokeWidth={1.75} />
                        <span>Close DM</span>
                      </ContextMenu.Item>
                    </ContextMenu.Content>
                  </ContextMenu.Portal>
                </ContextMenu.Root>
              );
            })}
          </div>
        ) : (
          orderedCategoryGroups.map((grp) => {
            const cat = grp.name;
            const isCollapsed = !!collapsedCats[catKey(cat)];
            const items = grp.items;
            const isCatDropBefore = dropHint?.type === 'category' && grp.id === dropHint.id && dropHint.pos === 'before';
            const isCatDropAfter = dropHint?.type === 'category' && grp.id === dropHint.id && dropHint.pos === 'after';
            const isCatBucketHit = dropHint?.type === 'cat-bucket' && dropHint.categoryId === grp.id;
            const isCatDragging = dragState?.kind === 'category' && grp.id === dragState.id;

            return (
              <div
                key={grp.key}
                ref={(el) => {
                  catRefs.current[grp.id ?? grp.key] = el;
                }}
                className="relative"
                style={{
                  opacity: isCatDragging ? 0.45 : 1,
                  borderTop: isCatDropBefore ? '2px solid var(--accent)' : '2px solid transparent',
                  borderBottom: isCatDropAfter ? '2px solid var(--accent)' : '2px solid transparent',
                }}
              >
                <ContextMenu.Root>
                  <ContextMenu.Trigger asChild>
                    <div
                      onPointerDown={(e) => {
                        if (grp.id && grp.meta) {
                          startDragPress(e, { kind: 'category', id: grp.id, label: grp.name });
                        }
                      }}
                      className={`group/cat flex items-center justify-between gap-1 px-1.5 py-1 rounded-[6px] select-none ${
                        canManageChannels && grp.id ? 'cursor-grab active:cursor-grabbing' : ''
                      }`}
                      style={{
                        backgroundColor: isCatBucketHit ? 'var(--accent-soft)' : 'transparent',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (suppressClickRef.current) return;
                          toggleCat(cat);
                        }}
                        aria-expanded={!isCollapsed}
                        className="flex-1 min-w-0 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.06em] hover:text-[var(--text-primary)] cursor-pointer text-left"
                        style={{ color: isCatBucketHit ? 'var(--accent)' : 'var(--text-muted)' }}
                      >
                        {isCollapsed ? <ChevronRight size={12} strokeWidth={1.75} /> : <ChevronDown size={12} strokeWidth={1.75} />}
                        <span className="truncate">{cat}</span>
                      </button>
                      {canManageChannels && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          {grp.meta && (
                            <LcTooltip label={`Category settings (${cat})`}>
                              <button
                                type="button"
                                data-no-drag="true"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (grp.meta) openEditCategoryModal(grp.meta);
                                }}
                                aria-label={`Category settings for ${cat}`}
                                className="flex items-center justify-center w-5 h-5 rounded-[5px] opacity-0 group-hover/cat:opacity-100 focus:opacity-100 hover:bg-[var(--surface-4)] hover:text-[var(--text-primary)] cursor-pointer shrink-0 transition-opacity"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <Settings size={12} strokeWidth={1.75} />
                              </button>
                            </LcTooltip>
                          )}
                          <LcTooltip label={`Create channel in ${cat}`}>
                            <button
                              type="button"
                              data-no-drag="true"
                              onClick={(e) => {
                                e.stopPropagation();
                                openQuickCreateChannel(
                                  cat,
                                  cat.toLowerCase().includes('voice') ? 'voice' : 'text',
                                );
                              }}
                              aria-label={`Create channel in ${cat}`}
                              className="flex items-center justify-center w-5 h-5 rounded-[5px] hover:bg-[var(--surface-4)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Plus size={14} strokeWidth={1.75} />
                            </button>
                          </LcTooltip>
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
                        onSelect={() => toggleCat(cat)}
                        className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {isCollapsed ? <ChevronDown size={14} strokeWidth={1.75} /> : <ChevronRight size={14} strokeWidth={1.75} />}
                        <span>{isCollapsed ? 'Expand Category' : 'Collapse Category'}</span>
                      </ContextMenu.Item>
                      {canManageChannels && (
                        <>
                          <ContextMenu.Item
                            onSelect={() =>
                              window.setTimeout(
                                () =>
                                  openQuickCreateChannel(
                                    cat,
                                    cat.toLowerCase().includes('voice') ? 'voice' : 'text',
                                  ),
                                0,
                              )
                            }
                            className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                            style={{ color: 'var(--accent)' }}
                          >
                            <Plus size={14} strokeWidth={1.75} />
                            <span>Create Channel</span>
                          </ContextMenu.Item>
                          {grp.meta && (
                            <>
                              <ContextMenu.Item
                                onSelect={() => window.setTimeout(() => { if (grp.meta) openEditCategoryModal(grp.meta); }, 0)}
                                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                <Settings size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                <span>Edit Category</span>
                              </ContextMenu.Item>
                              <ContextMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                              <ContextMenu.Item
                                onSelect={() => window.setTimeout(() => { if (grp.meta) setDeleteCatConfirm(grp.meta); }, 0)}
                                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                                style={{ color: 'var(--status-dnd)' }}
                              >
                                <Trash2 size={14} strokeWidth={1.75} />
                                <span>Delete Category</span>
                              </ContextMenu.Item>
                            </>
                          )}
                        </>
                      )}
                    </ContextMenu.Content>
                  </ContextMenu.Portal>
                </ContextMenu.Root>

                {(() => {
                  const visibleItems = isCollapsed
                    ? items.filter((ch) => {
                        const isVoiceLike = ch.kind === 'voice' || ch.kind === 'stage';
                        const isSelected = !isVoiceLike && activeChannelId === ch.id;
                        const inThisVoice = isVoiceLike && activeCall?.channelId === ch.id;
                        const isMuted = Boolean(mutedChannels[ch.id]);
                        const hasUnread = !unreadCleared[ch.id] && !!ch.unread && !isSelected && !isMuted;
                        const hasMentions = !unreadCleared[ch.id] && !!ch.mentions && !isSelected;
                        return isSelected || inThisVoice || hasUnread || hasMentions;
                      })
                    : items;
                  if (visibleItems.length === 0) return null;
                  return (
                  <div className="space-y-0.5">
                    {visibleItems.map((ch) => {
                      const kindValue = ch.kind as ChannelKind | 'stage';
                      const isVoiceLike = kindValue === 'voice' || kindValue === 'stage';
                      const isSelected = !isVoiceLike && activeChannelId === ch.id;
                      const inThisVoice = isVoiceLike && activeCall?.channelId === ch.id;
                      const isMuted = Boolean(mutedChannels[ch.id]);
                      const isPrivate = privateChannelIds.has(ch.id);
                      const hasUnread = !unreadCleared[ch.id] && !!ch.unread && !isSelected && !isMuted;
                      const hasMentions = !unreadCleared[ch.id] && !!ch.mentions && !isSelected;

                      const isChDragging = dragState?.kind === 'channel' && dragState.id === ch.id;
                      const isVoiceDropTarget = dropHint?.type === 'voice-channel' && dropHint.channelId === ch.id;
                      const isChDropBefore =
                        dropHint?.type === 'channel' && dropHint.id === ch.id && dropHint.pos === 'before';
                      const isChDropAfter =
                        dropHint?.type === 'channel' && dropHint.id === ch.id && dropHint.pos === 'after';

                      const voiceIds = new Set<string>();
                      for (const p of Object.values(presenceByUserId)) {
                        if (p.status !== 'offline' && p.voiceChannelId === ch.id) voiceIds.add(p.userId);
                      }
                      if (inThisVoice && authUserId) voiceIds.add(authUserId);
                      const userLimit = channelUserLimits[ch.id] ?? 0;
                      const isVoiceFull = userLimit > 0 && voiceIds.size >= userLimit;

                      let vcStartedAt: number | null = null;
                      if (isVoiceLike && voiceIds.size > 0) {
                        let earliest = voiceRoomStartedAtByChannel[ch.id];
                        if (typeof earliest !== 'number' || !Number.isFinite(earliest) || earliest <= 0) {
                          earliest = Number.POSITIVE_INFINITY;
                        }
                        for (const uid of voiceIds) {
                          const jt = (presenceByUserId[uid] as { voiceJoinedAt?: number | null } | undefined)?.voiceJoinedAt;
                          if (typeof jt === 'number' && Number.isFinite(jt) && jt > 0 && jt < earliest) {
                            earliest = jt;
                          }
                        }
                        if (inThisVoice && activeCall?.joinedAt && activeCall.joinedAt < earliest) {
                          earliest = activeCall.joinedAt;
                        }
                        if (Number.isFinite(earliest)) {
                          vcFallbackStartRef.current[ch.id] = earliest;
                          vcStartedAt = earliest;
                        } else {
                          if (!vcFallbackStartRef.current[ch.id]) vcFallbackStartRef.current[ch.id] = Date.now();
                          vcStartedAt = vcFallbackStartRef.current[ch.id];
                        }
                      } else if (isVoiceLike) {
                        delete vcFallbackStartRef.current[ch.id];
                      }

                      const tooltipTitle = ch.topic
                        ? `${kindValue === 'voice' || kindValue === 'stage' ? '' : '#'}${ch.name} — ${ch.topic}`
                        : ch.name;

                      return (
                        <div
                          key={ch.id}
                          ref={(el) => {
                            chRefs.current[ch.id] = el;
                          }}
                          style={{
                            opacity: isChDragging ? 0.4 : 1,
                            borderTop: isChDropBefore ? '2px solid var(--accent)' : '2px solid transparent',
                            borderBottom: isChDropAfter ? '2px solid var(--accent)' : '2px solid transparent',
                            backgroundColor: isVoiceDropTarget ? 'var(--accent-soft)' : undefined,
                            borderRadius: isVoiceDropTarget ? '6px' : undefined,
                          }}
                        >
                          <ContextMenu.Root>
                            <ContextMenu.Trigger asChild>
                              <div
                                onPointerDown={(e) =>
                                  startDragPress(e, {
                                    kind: 'channel',
                                    id: ch.id,
                                    fromCategoryId: ch.categoryId ?? null,
                                    label: `${isVoiceLike ? '' : '#'}${ch.name}`,
                                  })
                                }
                                style={{
                                  height: 'var(--channel-h)',
                                  fontSize: 'var(--font-channel)',
                                  backgroundColor: isSelected
                                    ? 'var(--surface-4)'
                                    : inThisVoice
                                      ? 'rgba(35, 165, 89, 0.12)'
                                      : 'transparent',
                                  color: isSelected
                                    ? 'var(--text-primary)'
                                    : inThisVoice
                                      ? 'var(--status-online)'
                                      : isMuted && !hasMentions
                                        ? 'var(--text-muted)'
                                        : hasUnread || hasMentions
                                          ? 'var(--text-primary)'
                                          : 'var(--text-secondary)',
                                }}
                                className="group/ch lc-press w-full flex items-center justify-between gap-1 px-2 rounded-[8px] hover:bg-[var(--surface-4)] select-none"
                              >
                                <button
                                  type="button"
                                  title={tooltipTitle}
                                  onClick={() => {
                                    if (suppressClickRef.current) return;
                                    if (isVoiceLike) joinVoiceChannel(ch.id, ch.name);
                                    else selectChannel(ch.id);
                                    onNavigate?.();
                                  }}
                                  className="flex-1 min-w-0 h-full flex items-center gap-2 text-left cursor-pointer"
                                >
                                  <span style={{ opacity: isSelected ? 1 : isMuted ? 0.55 : 0.78 }}>
                                    <ChannelGlyph kind={kindValue} isPrivate={isPrivate} />
                                  </span>
                                  <span
                                    className={`truncate ${
                                      isSelected || hasUnread || hasMentions ? 'font-medium' : 'font-normal'
                                    }`}
                                  >
                                    {ch.name}
                                  </span>
                                </button>

                                <span className="flex items-center gap-0.5 shrink-0">
                                  {isVoiceLike && (
                                    <LcTooltip label={`Open chat for ${ch.name}`}>
                                      <button
                                        type="button"
                                        data-no-drag="true"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          useAppStore.getState().setActiveVoiceViewChannelId(ch.id);
                                          useVoiceStore.getState().setSideChatOpen(true);
                                          onNavigate?.();
                                        }}
                                        aria-label={`Open chat for ${ch.name}`}
                                        className="flex items-center justify-center w-6 h-6 rounded-[5px] opacity-75 group-hover/ch:opacity-100 focus:opacity-100 hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)] cursor-pointer transition-opacity"
                                        style={{ color: 'var(--text-secondary)' }}
                                      >
                                        <MessageSquare size={13} strokeWidth={1.85} />
                                      </button>
                                    </LcTooltip>
                                  )}
                                  {canInviteMembers && (
                                    <LcTooltip label={`Invite to ${isVoiceLike ? ch.name : `#${ch.name}`}`}>
                                      <button
                                        type="button"
                                        data-no-drag="true"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void openQuickInviteModal();
                                        }}
                                        aria-label={`Invite people to ${ch.name}`}
                                        className={`flex items-center justify-center w-6 h-6 rounded-[5px] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)] cursor-pointer transition-opacity ${
                                          isSelected || inThisVoice || (isVoiceLike && voiceIds.size > 0)
                                            ? 'opacity-80 group-hover/ch:opacity-100 focus:opacity-100'
                                            : 'opacity-45 group-hover/ch:opacity-100 focus:opacity-100'
                                        }`}
                                        style={{ color: 'var(--text-secondary)' }}
                                      >
                                        <UserPlus size={12.5} strokeWidth={1.8} />
                                      </button>
                                    </LcTooltip>
                                  )}
                                  {canManageChannels && isUuid(ch.id) && (
                                    <LcTooltip label={`Channel settings for ${isVoiceLike ? ch.name : `#${ch.name}`}`}>
                                      <button
                                        type="button"
                                        data-no-drag="true"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openEditChannelModal(ch);
                                        }}
                                        aria-label={`Channel settings for ${ch.name}`}
                                        className={`flex items-center justify-center w-6 h-6 rounded-[5px] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)] cursor-pointer transition-opacity ${
                                          isSelected || inThisVoice || (isVoiceLike && voiceIds.size > 0)
                                            ? 'opacity-80 group-hover/ch:opacity-100 focus:opacity-100'
                                            : 'opacity-45 group-hover/ch:opacity-100 focus:opacity-100'
                                        }`}
                                        style={{ color: 'var(--text-secondary)' }}
                                      >
                                        <Settings size={12.5} strokeWidth={1.8} />
                                      </button>
                                    </LcTooltip>
                                  )}
                                  {isMuted && !hasMentions && (
                                    <BellOff size={12} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} aria-label="Muted" />
                                  )}
                                  {hasMentions && (
                                    <span
                                      className="tabular-nums min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-semibold text-white flex items-center justify-center shrink-0"
                                      style={{ backgroundColor: 'var(--status-dnd)' }}
                                    >
                                      {(ch.mentions ?? 0) > 99 ? '99+' : ch.mentions}
                                    </span>
                                  )}
                                  {!hasMentions && hasUnread && (
                                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: 'var(--text-primary)' }} />
                                  )}
                                  {isVoiceLike && userLimit > 0 && (
                                    <span className="flex items-center gap-1.5 shrink-0">
                                      {vcStartedAt !== null && <VcElapsedTimer startedAt={vcStartedAt} />}
                                      <span
                                        className="tabular-nums px-1.5 py-[1px] rounded-[5px] text-[10.5px] font-medium"
                                        style={{
                                          backgroundColor: isVoiceFull
                                            ? 'rgba(218,55,60,0.16)'
                                            : voiceIds.size > 0
                                              ? 'rgba(35,165,89,0.14)'
                                              : 'var(--surface-2)',
                                          color: isVoiceFull
                                            ? 'var(--status-dnd)'
                                            : voiceIds.size > 0
                                              ? 'var(--status-online)'
                                              : 'var(--text-muted)',
                                          border: '1px solid var(--border-subtle)',
                                        }}
                                      >
                                        {String(voiceIds.size).padStart(2, '0')} / {String(userLimit).padStart(2, '0')}
                                      </span>
                                    </span>
                                  )}
                                  {isVoiceLike && userLimit === 0 && voiceIds.size > 0 && (
                                    <span className="flex items-center gap-1.5 shrink-0">
                                      {vcStartedAt !== null && <VcElapsedTimer startedAt={vcStartedAt} />}
                                      <span className="tabular-nums text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                                        {voiceIds.size}
                                      </span>
                                    </span>
                                  )}
                                </span>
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
                                  onSelect={() => markChannelRead(ch.id, ch.name)}
                                  className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  <CheckCheck size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                  <span>Mark as Read</span>
                                </ContextMenu.Item>
                                <ContextMenu.Item
                                  onSelect={() => void copyChannelLink(ch.serverId, ch.id, ch.name)}
                                  className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  <Link2 size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                  <span>Copy Link</span>
                                </ContextMenu.Item>
                                <ContextMenu.Item
                                  onSelect={() => {
                                    window.setTimeout(() => void openQuickInviteModal(), 0);
                                  }}
                                  className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                                  style={{ color: 'var(--accent)' }}
                                >
                                  <UserPlus size={14} strokeWidth={1.75} />
                                  <span>Invite People</span>
                                </ContextMenu.Item>
                                {canManageChannels && isUuid(ch.id) && (
                                  <ContextMenu.Item
                                    onSelect={() => window.setTimeout(() => openEditChannelModal(ch), 0)}
                                    className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                                    style={{ color: 'var(--text-primary)' }}
                                  >
                                    <Pencil size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                    <span>Edit Channel</span>
                                  </ContextMenu.Item>
                                )}
                                <ContextMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                                <ContextMenu.Item
                                  onSelect={() => toggleMuteChannel(ch.id, ch.name)}
                                  className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  {isMuted ? (
                                    <Bell size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                  ) : (
                                    <BellOff size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                  )}
                                  <span>{isMuted ? 'Unmute Channel' : 'Mute Channel'}</span>
                                </ContextMenu.Item>
                              </ContextMenu.Content>
                            </ContextMenu.Portal>
                          </ContextMenu.Root>

                          {/* Active voice / stage members */}
                          {isVoiceLike && voiceIds.size > 0 && (
                            <div className="pl-6 pr-1 py-1 space-y-1">
                              {Array.from(voiceIds).map((uid) => {
                                const u = usersById[uid];
                                if (!u) return null;
                                const pres = presenceByUserId[uid];
                                const vs = u.voiceStatus;
                                const isSelf = uid === authUserId;
                                const livePart = inThisVoice
                                  ? liveVoiceParticipants.find((p) => p.identity === uid)
                                  : undefined;
                                const showMuted = isSelf ? effectiveMuted : Boolean(livePart?.isMuted ?? pres?.muted ?? vs?.muted);
                                const showDeaf = isSelf ? effectiveDeaf : Boolean(livePart?.isDeafened ?? pres?.deafened ?? vs?.deafened);
                                const isSpeaking =
                                  !showMuted &&
                                  !showDeaf &&
                                  Boolean(
                                    livePart?.isSpeaking ||
                                      activeSpeakers.includes(uid) ||
                                      pres?.speaking ||
                                      vs?.speaking,
                                  );
                                const showCam = isSelf ? activeCall?.cameraOn : Boolean(livePart?.isCameraOn ?? pres?.camera ?? vs?.camera);
                                const showLive = isSelf ? activeCall?.screenSharing : Boolean(livePart?.isScreenSharing ?? pres?.streaming ?? vs?.streaming);

                                return (
                                  <ModVoiceMenu
                                    key={uid}
                                    asContextMenu
                                    userId={uid}
                                    displayName={u.serverNickname || u.displayName}
                                    currentChannelId={ch.id}
                                    canModerate={canModerateVoice}
                                    isSelf={isSelf}
                                    isServerDeafened={showDeaf}
                                  >
                                  <div
                                    onPointerDown={(e) => {
                                      if (isVoiceLike && (canModerateVoice || hasPerm(myServerPerms, PERM.MOVE_MEMBERS))) {
                                        startDragPress(e, {
                                          kind: 'voice-member',
                                          userId: uid,
                                          fromChannelId: ch.id,
                                          label: u.serverNickname || u.displayName,
                                        });
                                      }
                                    }}
                                    className={`group/vrow flex items-center justify-between gap-1 px-1.5 h-7 rounded-[6px] text-[12.5px] hover:bg-[var(--surface-4)] ${
                                      isVoiceLike && (canModerateVoice || hasPerm(myServerPerms, PERM.MOVE_MEMBERS))
                                        ? 'cursor-grab active:cursor-grabbing'
                                        : ''
                                    }`}
                                    style={{
                                      color: 'var(--text-secondary)',
                                      opacity:
                                        dragState?.kind === 'voice-member' && dragState.userId === uid ? 0.45 : 1,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (suppressClickRef.current) return;
                                        setProfilePopoverUserId(uid);
                                      }}
                                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                                    >
                                      <span
                                        className="relative flex items-center justify-center rounded-full shrink-0"
                                        style={{
                                          boxShadow: isSpeaking
                                            ? '0 0 0 2px var(--status-online), 0 0 8px rgba(35,165,89,0.55)'
                                            : 'none',
                                          transition: 'box-shadow 110ms ease-out',
                                        }}
                                      >
                                        <Avatar
                                          initials={u.initials}
                                          imageUrl={u.avatarUrl}
                                          color={u.avatarColor}
                                          size={22}
                                          speaking={false}
                                        />
                                      </span>
                                      <span
                                        className="truncate"
                                        style={{
                                          color: isSpeaking ? 'var(--text-primary)' : undefined,
                                          fontWeight: isSpeaking ? 600 : undefined,
                                        }}
                                      >
                                        {u.serverNickname || u.displayName}
                                      </span>
                                    </button>
                                    <span className="flex items-center gap-1 shrink-0">
                                      {showCam && <Video size={12} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />}
                                      {showMuted && <MicOff size={12} strokeWidth={1.75} style={{ color: 'var(--status-dnd)' }} />}
                                      {showDeaf && <HeadphoneOff size={12} strokeWidth={1.75} style={{ color: 'var(--status-dnd)' }} />}
                                      {showLive && (
                                        <LiveStreamPreviewBadge
                                          displayName={u.serverNickname || u.displayName}
                                          initials={u.initials}
                                          avatarUrl={u.avatarUrl}
                                          avatarColor={u.avatarColor}
                                          channelName={ch.name}
                                          isSelf={isSelf}
                                          inThisVoice={inThisVoice}
                                          onWatch={() => {
                                            if (!inThisVoice) {
                                              joinVoiceChannel(ch.id, ch.name);
                                            }
                                            const vs = useVoiceStore.getState();
                                            vs.setSpotlightIdentity(uid);
                                            vs.setLayoutMode('focus');
                                            onNavigate?.();
                                          }}
                                        />
                                      )}
                                      {!isSelf && (
                                        <span className="opacity-70 hover:opacity-100 focus-within:opacity-100 shrink-0 transition-opacity">
                                          <ModVoiceMenu
                                            userId={uid}
                                            displayName={u.serverNickname || u.displayName}
                                            currentChannelId={ch.id}
                                            canModerate={canModerateVoice}
                                            isServerDeafened={showDeaf}
                                            onServerMute={(_id, muted) => {
                                              if (!canModerateVoice) return;
                                              if (useAppStore.getState().authUserId && isUuid(ch.id) && isUuid(uid)) {
                                                void invokeVoiceModRemote(ch.id, uid, 'mute', muted).then((r) =>
                                                  addToast(
                                                    r.ok
                                                      ? `${u.displayName} ${muted ? 'server muted' : 'server unmuted'}`
                                                      : r.error || 'Mute failed',
                                                  ),
                                                );
                                              }
                                            }}
                                            onServerDeafen={(_id, deaf) => {
                                              if (!canModerateVoice) return;
                                              if (useAppStore.getState().authUserId && isUuid(ch.id) && isUuid(uid)) {
                                                void invokeVoiceModRemote(ch.id, uid, 'deafen', deaf).then((r) =>
                                                  addToast(
                                                    r.ok
                                                      ? `${u.displayName} ${deaf ? 'server deafened' : 'server undeafened'}`
                                                      : r.error || 'Deafen failed',
                                                  ),
                                                );
                                              }
                                            }}
                                            onMoveToChannel={(_id, targetChannelId, cname) => {
                                              if (!canModerateVoice) return;
                                              if (useAppStore.getState().authUserId && isUuid(ch.id) && isUuid(uid) && isUuid(targetChannelId)) {
                                                void invokeVoiceModRemote(ch.id, uid, 'move', false, targetChannelId).then((r) =>
                                                  addToast(r.ok ? `Moved ${u.displayName} to ${cname}` : r.error || 'Move failed'),
                                                );
                                              } else {
                                                addToast('Move requires a live voice channel and signed-in moderator.');
                                              }
                                            }}
                                            onDisconnect={() => {
                                              if (!canModerateVoice) return;
                                              if (useAppStore.getState().authUserId && isUuid(ch.id) && isUuid(uid)) {
                                                void invokeVoiceModRemote(ch.id, uid, 'disconnect').then((r) =>
                                                  addToast(r.ok ? `Disconnected ${u.displayName}` : r.error || 'Disconnect failed'),
                                                );
                                              }
                                            }}
                                          />
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                  </ModVoiceMenu>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  );
                })()}
              </div>
            );
          })
        )}
      </FadeScrollArea>

      {/* Active Voice Bar — stacked cleanly ABOVE User Dock ONLY when connected */}
      <AnimatePresence>
        {activeCall && (
          <m.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.16 }}
            className="px-3 py-2.5 shrink-0 space-y-2"
            style={{
              backgroundColor: 'var(--surface-0)',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <ConnectionQualityPopover
                trigger={
                  <button type="button" className="min-w-0 flex-1 text-left cursor-pointer hover:opacity-90">
                    <div
                      className="flex items-center gap-1.5 text-[12px] font-semibold whitespace-nowrap overflow-hidden"
                      style={{ color: 'var(--status-online)' }}
                    >
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: pingColor }} />
                      <span className="truncate">Voice connected</span>
                      <span className="tabular-nums text-[11px] font-medium shrink-0 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                        {isBrowserOffline ? 'Offline' : validPingMs !== null ? `${validPingMs} ms` : 'Measuring…'}
                      </span>
                    </div>
                    <div className="text-[12px] truncate" style={{ color: 'var(--text-secondary)' }}>
                      {activeCall.channelName}
                    </div>
                  </button>
                }
              />
              <LcTooltip label="Disconnect">
                <button
                  type="button"
                  onClick={leaveCall}
                  aria-label="Disconnect voice"
                  className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] cursor-pointer hover:bg-[var(--surface-3)]"
                  style={{ color: 'var(--status-dnd)' }}
                >
                  <PhoneOff size={16} strokeWidth={1.75} />
                </button>
              </LcTooltip>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              <LcTooltip label={potatoMode ? 'Noise filter off in Lite Mode' : krispEnabled ? 'Noise suppression on' : 'Noise suppression off'}>
                <button
                  type="button"
                  disabled={potatoMode}
                  onClick={() => setKrispEnabled(!krispEnabled)}
                  aria-label="Toggle noise suppression"
                  className="lc-press flex items-center justify-center h-8 rounded-[8px] cursor-pointer disabled:opacity-40"
                  style={{
                    backgroundColor: krispEnabled && !potatoMode ? 'var(--accent-soft)' : 'var(--surface-2)',
                    color: krispEnabled && !potatoMode ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <AudioLines size={16} strokeWidth={1.75} />
                </button>
              </LcTooltip>
              <LcTooltip label={activeCall.screenSharing ? 'Stop sharing' : 'Share screen'}>
                <button
                  type="button"
                  onClick={toggleScreenShare}
                  aria-label="Toggle screen share"
                  className="lc-press flex items-center justify-center h-8 rounded-[8px] cursor-pointer"
                  style={{
                    backgroundColor: activeCall.screenSharing ? 'var(--accent-soft)' : 'var(--surface-2)',
                    color: activeCall.screenSharing ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <MonitorUp size={16} strokeWidth={1.75} />
                </button>
              </LcTooltip>
              <LcTooltip label={activeCall.cameraOn ? 'Turn off camera' : 'Turn on camera'}>
                <button
                  type="button"
                  onClick={toggleCamera}
                  aria-label="Toggle camera"
                  className="lc-press flex items-center justify-center h-8 rounded-[8px] cursor-pointer"
                  style={{
                    backgroundColor: activeCall.cameraOn ? 'var(--accent-soft)' : 'var(--surface-2)',
                    color: activeCall.cameraOn ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <Video size={16} strokeWidth={1.75} />
                </button>
              </LcTooltip>
              <LcTooltip label={callPopoutOpen ? 'Close popout' : 'Popout call'}>
                <button
                  type="button"
                  onClick={() => setCallPopoutOpen(!callPopoutOpen)}
                  aria-label="Toggle call popout"
                  className="lc-press flex items-center justify-center h-8 rounded-[8px] cursor-pointer"
                  style={{
                    backgroundColor: callPopoutOpen ? 'var(--accent-soft)' : 'var(--surface-2)',
                    color: callPopoutOpen ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <PictureInPicture2 size={16} strokeWidth={1.75} />
                </button>
              </LcTooltip>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {/* Bottom User Dock — strictly 56px tall: Avatar + Name + Status; ONLY 3 spaced controls */}
      <div
        className="h-14 px-2.5 flex items-center justify-between gap-2 shrink-0"
        style={{
          backgroundColor: 'var(--surface-0)',
          borderTop: '1px solid var(--border-subtle)',
        }}
      >
        <Popover.Root open={selfDockOpen} onOpenChange={handleOpenSelfDockChange}>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label="Open quick profile & status menu"
              className="flex items-center gap-2.5 min-w-0 flex-1 px-1.5 py-1 rounded-[8px] hover:bg-[var(--surface-3)] text-left cursor-pointer"
            >
              <DecoratedAvatar
                initials={selfInitials}
                imageUrl={selfAvatarUrl}
                color="#4F7DF3"
                size={32}
                status={userStatus}
                decorationId={authUserId ? cosmByUserId[authUserId]?.avatarDecorationId : undefined}
                ringBg="var(--surface-0)"
              />
              <div className="min-w-0 flex-1 leading-tight">
                <div className="text-[13px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                  {selfDisplayName}
                </div>
                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  {customStatusText || (userStatus === 'dnd' ? 'Do Not Disturb' : userStatus === 'offline' ? 'Invisible' : userStatus === 'idle' ? 'Idle' : 'Online')}
                </div>
              </div>
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="top"
              align="start"
              sideOffset={10}
              className="lc-pop-in w-[276px] p-3 rounded-[12px] z-[90] space-y-3 border border-[var(--border-strong)] shadow-[var(--shadow-popover)] focus:outline-none"
              style={{ backgroundColor: 'var(--surface-3)' }}
            >
              {/* Header + 1-click Copy @username with green "Copied!" state */}
              <div className="flex items-center justify-between gap-2 pb-2.5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    aria-label="Open my profile card"
                    onClick={() => {
                      setSelfDockOpen(false);
                      if (authUserId) setProfilePopoverUserId(authUserId);
                    }}
                    className="rounded-full shrink-0 cursor-pointer hover:opacity-90"
                  >
                    <DecoratedAvatar
                      initials={selfInitials}
                      imageUrl={selfAvatarUrl}
                      color="#4F7DF3"
                      size={40}
                      status={userStatus}
                      decorationId={authUserId ? cosmByUserId[authUserId]?.avatarDecorationId : undefined}
                      ringBg="var(--surface-3)"
                    />
                  </button>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                      {selfDisplayName}
                    </div>
                    <button
                      type="button"
                      onClick={handleCopySelfUsername}
                      className="mono-font mt-0.5 inline-flex items-center gap-1.5 text-[11.5px] hover:underline cursor-pointer"
                      style={{ color: copiedSelfHandle ? 'var(--status-online)' : 'var(--text-secondary)' }}
                    >
                      {copiedSelfHandle ? (
                        <>
                          <Check size={12} strokeWidth={2} />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <span>@{selfUsername}</span>
                          <Copy size={11} strokeWidth={1.75} />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Status Picker */}
              <div className="space-y-0.5">
                <div className="px-1.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                  Set Status
                </div>
                {([
                  { id: 'online' as UserStatus, iconStatus: 'online' as StatusIconKind, label: 'Online' },
                  { id: 'idle' as UserStatus, iconStatus: 'idle' as StatusIconKind, label: 'Idle' },
                  { id: 'dnd' as UserStatus, iconStatus: 'dnd' as StatusIconKind, label: 'Do Not Disturb' },
                  { id: 'offline' as UserStatus, iconStatus: 'invisible' as StatusIconKind, label: 'Invisible' },
                ]).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      setUserStatus(st.id);
                      addToast(`Status set to ${st.label}`);
                    }}
                    className="w-full flex items-center justify-between px-2.5 h-8 rounded-[6px] text-[12.5px] hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{
                      backgroundColor: userStatus === st.id ? 'var(--surface-2)' : 'transparent',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="flex items-center gap-2">
                      <StatusIcon status={st.iconStatus} size={13} />
                      <span>{st.label}</span>
                    </span>
                    {userStatus === st.id && (
                      <Check size={13} strokeWidth={2} style={{ color: 'var(--accent)' }} />
                    )}
                  </button>
                ))}
              </div>

              {/* Set Custom Status (text + emoji selector + auto-clear timer) */}
              <form
                onSubmit={(e) => void handleSaveCustomStatus(e, false)}
                className="pt-2.5 space-y-2"
                style={{ borderTop: '1px solid var(--border-subtle)' }}
              >
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    Custom Status
                  </span>
                  {customStatusText && (
                    <button
                      type="button"
                      disabled={savingCustomStatus}
                      onClick={() => void handleSaveCustomStatus(undefined, true)}
                      className="text-[11px] font-medium hover:underline cursor-pointer disabled:opacity-50"
                      style={{ color: 'var(--status-dnd)' }}
                    >
                      Clear
                    </button>
                  )}
                </div>

                {/* Emoji selector */}
                <div className="flex items-center gap-1 flex-wrap">
                  {CUSTOM_STATUS_EMOJIS.map((em) => {
                    const selected = statusEmojiDraft === em;
                    return (
                      <button
                        key={em}
                        type="button"
                        aria-label={`Select emoji ${em}`}
                        onClick={() => setStatusEmojiDraft(selected ? '' : em)}
                        className="w-6 h-6 rounded-[6px] text-[13px] flex items-center justify-center cursor-pointer hover:bg-[var(--surface-4)]"
                        style={{
                          backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-2)',
                          border: selected ? '1px solid var(--accent)' : '1px solid transparent',
                        }}
                      >
                        {em}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  maxLength={80}
                  value={statusTextDraft}
                  onChange={(e) => setStatusTextDraft(e.target.value)}
                  placeholder="What are you up to?"
                  aria-label="Custom status text"
                  className="w-full h-8 px-2.5 rounded-[7px] text-[12px]"
                  style={{
                    backgroundColor: 'var(--surface-0)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                />

                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Clear status after"
                    value={statusClearDraft}
                    onChange={(e) => setStatusClearDraft(e.target.value as '30m' | '1h' | '4h' | 'today' | 'never')}
                    className="flex-1 min-w-0 h-8 px-2 rounded-[7px] text-[11.5px]"
                    style={{
                      backgroundColor: 'var(--surface-0)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {STATUS_CLEAR_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        Clear: {opt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={savingCustomStatus}
                    className="lc-press shrink-0 h-8 px-3 rounded-[7px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-55"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    {savingCustomStatus ? '…' : 'Save'}
                  </button>
                </div>
              </form>

              {/* Profile Quick Links */}
              <div className="pt-2 space-y-0.5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                <button
                  type="button"
                  onClick={() => {
                    setSelfDockOpen(false);
                    openSettings('profile');
                    onNavigate?.();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[12.5px] hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <Sparkles size={14} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
                  <span>Edit Name, Pic &amp; Banner</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cur = useVoiceStore.getState().manualGameMode;
                    useVoiceStore.getState().setManualGameMode(!cur);
                    addToast(!cur ? 'Game Mode ON (animations paused)' : 'Game Mode OFF');
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 h-8 rounded-[6px] text-[12.5px] hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="flex items-center gap-2">
                    <Sparkles size={14} strokeWidth={1.75} />
                    <span>Game Mode (RAM Saver)</span>
                  </span>
                  <span
                    className="text-[10.5px] font-semibold uppercase"
                    style={{ color: gameModeActive ? 'var(--status-online)' : 'var(--text-muted)' }}
                  >
                    {gameModeActive ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelfDockOpen(false);
                    if (authUserId) setProfilePopoverUserId(authUserId);
                    onNavigate?.();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[12.5px] hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Users size={14} strokeWidth={1.75} />
                  <span>View Profile Card</span>
                </button>
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        <div className="flex items-center gap-1.5 shrink-0">
          <LcTooltip label={effectiveMuted ? 'Unmute' : 'Mute'}>
            <button
              type="button"
              onClick={toggleSelfMute}
              aria-label={effectiveMuted ? 'Unmute microphone' : 'Mute microphone'}
              className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-3)] cursor-pointer"
              style={{ color: effectiveMuted ? 'var(--status-dnd)' : 'var(--text-secondary)' }}
            >
              {effectiveMuted ? <MicOff size={16} strokeWidth={1.75} /> : <Mic size={16} strokeWidth={1.75} />}
            </button>
          </LcTooltip>

          <LcTooltip label={effectiveDeaf ? 'Undeafen' : 'Deafen'}>
            <button
              type="button"
              onClick={toggleSelfDeafen}
              aria-label={effectiveDeaf ? 'Undeafen audio' : 'Deafen audio'}
              className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-3)] cursor-pointer"
              style={{ color: effectiveDeaf ? 'var(--status-dnd)' : 'var(--text-secondary)' }}
            >
              {effectiveDeaf ? <HeadphoneOff size={16} strokeWidth={1.75} /> : <Headphones size={16} strokeWidth={1.75} />}
            </button>
          </LcTooltip>

          <LcTooltip label="User Settings">
            <button
              type="button"
              onClick={() => {
                openSettings('account');
                onNavigate?.();
              }}
              aria-label="Open User Settings"
              className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-3)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Settings size={16} strokeWidth={1.75} />
            </button>
          </LcTooltip>
        </div>
      </div>

      {/* Inline Quick Create Channel / Category Modal */}
      <Dialog.Root open={quickCreateOpen !== null} onOpenChange={(o) => { if (!o) setQuickCreateOpen(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[95]" style={{ backgroundColor: 'var(--backdrop-modal)' }} />
          <Dialog.Content
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[96] w-[92vw] max-w-[380px] rounded-[12px] p-5 space-y-4 focus:outline-none"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
          >
            <div className="flex items-center justify-between">
              <Dialog.Title className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                {quickCreateOpen === 'category' ? 'Create Category' : `Create Channel${quickChCategory ? ` in ${quickChCategory}` : ''}`}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" aria-label="Close" className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                  <X size={16} strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>
            <form onSubmit={(e) => void handleQuickCreateSubmit(e)} className="space-y-3.5">
              {quickCreateOpen === 'category' ? (
                <label className="block space-y-1.5 text-[12px]">
                  <span style={{ color: 'var(--text-secondary)' }}>Category name</span>
                  <input
                    autoFocus
                    type="text"
                    required
                    maxLength={48}
                    value={quickCatName}
                    onChange={(e) => setQuickCatName(e.target.value)}
                    placeholder="e.g. GAMING"
                    className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                    style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                  />
                </label>
              ) : (
                <>
                  <div className="space-y-1.5 text-[12px]">
                    <span style={{ color: 'var(--text-secondary)' }}>Channel type</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([
                        { id: 'text', label: 'Text' },
                        { id: 'voice', label: 'Voice' },
                        { id: 'forum', label: 'Forum' },
                        { id: 'stage', label: 'Stage' },
                        { id: 'announcement', label: 'News' },
                      ] as { id: ChannelKind; label: string }[]).map((k) => (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => setQuickChKind(k.id)}
                          className="lc-press h-8 rounded-[7px] text-[12px] font-medium cursor-pointer"
                          style={{
                            backgroundColor: quickChKind === k.id ? 'var(--accent-soft)' : 'var(--surface-2)',
                            color: quickChKind === k.id ? 'var(--accent)' : 'var(--text-secondary)',
                            border: `1px solid ${quickChKind === k.id ? 'var(--accent)' : 'var(--border-subtle)'}`,
                          }}
                        >
                          {k.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="block space-y-1.5 text-[12px]">
                    <span style={{ color: 'var(--text-secondary)' }}>Channel name</span>
                    <input
                      autoFocus
                      type="text"
                      required
                      maxLength={40}
                      value={quickChName}
                      onChange={(e) => setQuickChName(e.target.value)}
                      placeholder={quickChKind === 'voice' ? 'Squad Room' : 'new-channel'}
                      className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                      style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                    />
                  </label>
                </>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
                <Dialog.Close asChild>
                  <button type="button" className="h-9 px-3.5 rounded-[8px] text-[12.5px] font-medium cursor-pointer" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={quickBusy}
                  className="lc-press h-9 px-4 rounded-[8px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {quickBusy ? 'Creating…' : 'Create'}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Inline Edit Category Modal (opened by hover Settings gear or Context Menu) */}
      <Dialog.Root open={editingCategory !== null} onOpenChange={(o) => { if (!o) setEditingCategory(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[95]" style={{ backgroundColor: 'var(--backdrop-modal)' }} />
          <Dialog.Content
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[96] w-[92vw] max-w-[380px] rounded-[12px] p-5 space-y-4 focus:outline-none"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
          >
            <div className="flex items-center justify-between">
              <Dialog.Title className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Category Settings
              </Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" aria-label="Close" className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                  <X size={16} strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>
            <form onSubmit={(e) => void handleSaveCategoryEdit(e)} className="space-y-4">
              <label className="block space-y-1.5 text-[12px]">
                <span style={{ color: 'var(--text-secondary)' }}>Category name</span>
                <input
                  autoFocus
                  type="text"
                  required
                  maxLength={48}
                  value={editCatName}
                  onChange={(e) => setEditCatName(e.target.value)}
                  className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                  style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                />
              </label>
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (editingCategory) {
                      setDeleteCatConfirm(editingCategory);
                      setEditingCategory(null);
                    }
                  }}
                  className="lc-press inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                  style={{ backgroundColor: 'rgba(218,55,60,0.14)', color: 'var(--status-dnd)' }}
                >
                  <Trash2 size={14} strokeWidth={1.75} />
                  Delete
                </button>
                <div className="flex items-center gap-2">
                  <Dialog.Close asChild>
                    <button type="button" className="h-9 px-3.5 rounded-[8px] text-[12.5px] font-medium cursor-pointer" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                      Cancel
                    </button>
                  </Dialog.Close>
                  <button
                    type="submit"
                    disabled={savingCat}
                    className="lc-press h-9 px-4 rounded-[8px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    {savingCat && <Loader2 size={14} strokeWidth={1.75} className="animate-spin" />}
                    Save
                  </button>
                </div>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Discord-style Full-Screen Channel Settings Overlay (real inline Overview · Permissions · Invites · Integrations · Delete) */}
      <ChannelSettingsOverlay
        channel={editingChannel}
        serverId={server?.id ?? null}
        categories={server?.categories ?? []}
        onClose={() => setEditingChannel(null)}
        onSaved={refreshWorkspace}
        onDeleteRequest={(ch) => {
          setEditingChannel(null);
          setDeleteChConfirm(ch);
        }}
        onToast={addToast}
      />

      {/* Quick Invite People Modal (Copy Invite Link or 1-click Send to Friends/DMs) */}
      <Dialog.Root open={inviteModalOpen} onOpenChange={setInviteModalOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[95]" style={{ backgroundColor: 'var(--backdrop-modal)' }} />
          <Dialog.Content
            aria-describedby={undefined}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[96] w-[92vw] max-w-[420px] rounded-[14px] p-5 space-y-4 focus:outline-none"
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <Dialog.Title className="text-[16px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                Invite friends to {server?.name ?? 'Server'}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close invite modal"
                  className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X size={16} strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                1-Click Invite Link
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={inviteLoading ? 'Generating invite…' : inviteCode ? `litecord://invite/${inviteCode}` : 'No invite available'}
                  className="mono-font flex-1 min-w-0 h-9 px-3 rounded-[8px] text-[12.5px]"
                  style={{
                    backgroundColor: 'var(--surface-0)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  disabled={!inviteCode || inviteLoading}
                  onClick={handleCopyInviteLink}
                  className="lc-press shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-[12.5px] font-semibold text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: inviteCopied ? 'var(--status-online)' : 'var(--accent)' }}
                >
                  {inviteCopied ? <Check size={14} /> : <Copy size={14} />}
                  <span>{inviteCopied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                Send Directly to Friends &amp; Groups
              </div>
              <input
                type="text"
                value={inviteSearch}
                onChange={(e) => setInviteSearch(e.target.value)}
                placeholder="Search friends or groups…"
                aria-label="Search friends or groups"
                className="w-full h-9 px-3 rounded-[8px] text-[13px] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                style={{
                  backgroundColor: 'var(--surface-0)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="max-h-60 overflow-y-auto lc-scroll space-y-1">
                {(() => {
                  const q = inviteSearch.trim().toLowerCase();
                  const st = useAppStore.getState();
                  const friendItems = st.friends
                    .filter((f) => f.relation === 'online' || f.relation === 'all')
                    .filter((f) => !q || f.user.displayName.toLowerCase().includes(q) || f.user.username.toLowerCase().includes(q));
                  const groupItems = st.dms
                    .filter((d) => d.isGroup)
                    .filter((d) => !q || d.name.toLowerCase().includes(q));
                  if (friendItems.length === 0 && groupItems.length === 0) {
                    return (
                      <div className="py-4 text-center text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                        {q ? 'No matching friends or groups.' : 'Add friends or create a group to send 1-click invites.'}
                      </div>
                    );
                  }
                  return (
                    <>
                      {groupItems.map((g) => {
                        const key = `grp:${g.id}`;
                        const sent = Boolean(inviteSentIds[key]);
                        return (
                          <div
                            key={key}
                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px] hover:bg-[var(--surface-4)]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar initials={g.name.slice(0, 2).toUpperCase()} color="#4F7DF3" size={32} shape="squircle" />
                              <div className="min-w-0">
                                <div className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                  {g.name}
                                </div>
                                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                  Group DM · {g.memberCount ?? 0} members
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={!inviteCode || sent}
                              onClick={() => {
                                if (!inviteCode) return;
                                st.sendMessage(g.id, `Join **${server?.name ?? 'our server'}** on LiteCord:\nlitecord://invite/${inviteCode}`);
                                setInviteSentIds((prev) => ({ ...prev, [key]: true }));
                                addToast(`Invite sent to ${g.name}`);
                              }}
                              className="lc-press shrink-0 h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer disabled:opacity-65"
                              style={{
                                backgroundColor: sent ? 'var(--surface-2)' : 'rgba(35,165,89,0.16)',
                                color: 'var(--status-online)',
                                border: '1px solid rgba(35,165,89,0.35)',
                              }}
                            >
                              {sent ? 'Sent' : 'Invite'}
                            </button>
                          </div>
                        );
                      })}
                      {friendItems.map((f) => {
                        const sent = Boolean(inviteSentIds[f.user.id]);
                        return (
                          <div
                            key={f.user.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px] hover:bg-[var(--surface-4)]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar
                                initials={f.user.initials}
                                imageUrl={f.user.avatarUrl}
                                color={f.user.avatarColor}
                                size={32}
                                status={st.presenceByUserId[f.user.id]?.status ?? f.user.status}
                              />
                              <div className="min-w-0">
                                <div className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                  {f.user.displayName}
                                </div>
                                <div className="mono-font text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                  @{f.user.username}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={!inviteCode || sent}
                              onClick={() => void handleSendInviteToFriend(f.user.id, f.user.displayName)}
                              className="lc-press shrink-0 h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer disabled:opacity-65"
                              style={{
                                backgroundColor: sent ? 'var(--surface-2)' : 'rgba(35,165,89,0.16)',
                                color: 'var(--status-online)',
                                border: '1px solid rgba(35,165,89,0.35)',
                              }}
                            >
                              {sent ? 'Sent' : 'Invite'}
                            </button>
                          </div>
                        );
                      })}
                    </>
                  );
                })()}
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <ConfirmDialog
        open={deleteCatConfirm !== null}
        onOpenChange={(o) => { if (!o) setDeleteCatConfirm(null); }}
        title={`Delete category "${deleteCatConfirm?.name ?? ''}"?`}
        description="Channels inside this category will be kept safely as uncategorized."
        confirmLabel="Delete Category"
        destructive
        onConfirm={handleConfirmDeleteCategory}
      />

      <ConfirmDialog
        open={deleteChConfirm !== null}
        onOpenChange={(o) => { if (!o) setDeleteChConfirm(null); }}
        title={`Delete "${deleteChConfirm?.name ?? ''}"?`}
        description="This permanently removes the channel and its message history."
        confirmLabel="Delete Channel"
        destructive
        onConfirm={handleConfirmDeleteChannel}
      />

      <ConfirmDialog
        open={leaveServerConfirmOpen}
        onOpenChange={setLeaveServerConfirmOpen}
        title={`Leave "${server?.name ?? 'server'}"?`}
        description="You won't be able to rejoin unless you receive a new invite or it's a public server."
        confirmLabel="Leave Server"
        cancelLabel="Stay"
        destructive
        onConfirm={handleLeaveServerConfirmed}
      />
    </aside>

    {/* Drag Ghost Pill */}
    {dragState && (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed z-[120] inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[8px] text-[12.5px] font-medium"
        style={{
          left: dragCursor.x + 12,
          top: dragCursor.y - 14,
          backgroundColor: 'var(--surface-3)',
          border: '1px solid var(--accent)',
          color: 'var(--text-primary)',
          boxShadow: 'var(--shadow-popover)',
        }}
      >
        <GripVertical size={14} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
        <span>{dragState.label}</span>
      </div>
    )}

    {/* Resizable Sidebar Handle (drag left / right, double-click resets to 240px) */}
    {!forceVisible && (
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize channel sidebar"
        data-dragging={resizing}
        title="Drag to resize · Double-click to reset"
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
        onPointerCancel={handleResizePointerUp}
        onLostPointerCapture={handleResizePointerUp}
        onDoubleClick={resetSidebarWidth}
        className="hidden md:block lc-resize-handle -ml-[3px] -mr-[2px]"
      />
    )}
    </>
  );
}
