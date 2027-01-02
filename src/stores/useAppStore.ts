import { create } from 'zustand';
import type { AvatarFrame, BannerStyle, StreamPresetId, ThemeId as BrandThemeId } from '../config/brand';
import type {
  BookmarkItem,
  ChannelItem,
  ChatMessage,
  DensityMode,
  DmItem,
  DrawerTab,
  FriendItem,
  FriendsTab,
  PollData,
  ServerItem,
  SettingsSection,
  UserProfile,
  UserStatus,
  ViewMode,
} from '../types/models';
import { playChime } from '../lib/audioChimes';
import { playSfx, setSfxDndActive, setSfxStreamerMode } from '../lib/sfx';
import { realtimeManager, type LivePresenceEntry } from '../lib/realtime';
import {
  editOfflineOutbox,
  enqueueOfflineMessage,
  listOfflineOutbox,
  removeOfflineOutbox,
} from '../lib/offlineOutbox';
import { maybeEncryptOutgoingDm } from '../lib/dmE2eeState';
import { getSupabase } from '../lib/supabase';
import { getEffectiveServerConfig } from '../lib/serverConfig';
import {
  loadLocalReadStates,
  mergeReadStateMaps,
  persistChannelReadLocal,
  persistChannelUnreadLocal,
  resolveChannelUnread,
} from '../lib/readStates';
import { useOfflineStore } from './useOfflineStore';
import {
  clearGlobalHotkeys,
  clearLocalCaches,
  dbDeleteBookmark,
  dbDeleteMessage,
  dbGetMessages,
  dbListBookmarks,
  dbUpsertBookmark,
  dbUpsertMessages,
  sendNativeNotification,
  setAutostartEnabled,
  setGlobalHotkeys,
  syncMinimizeToTray,
  syncPotatoState,
  type CachedMessageDto,
} from '../lib/tauri';
import {
  createDmOrGroupRemote,
  createPollRemote,
  createServerRemote,
  deleteRemoteBookmark,
  deleteRemoteMessage,
  fetchDmThreadsRemote,
  fetchFriendshipsRemote,
  fetchMyProfile,
  fetchReadStatesRemote,
  fetchRemoteBookmarks,
  fetchRemoteMessages,
  fetchRemoteServersAndChannels,
  insertRemoteBookmark,
  insertRemoteMessage,
  isUuid,
  leaveGroupDmRemote,
  markChannelReadRemote,
  redeemInviteRemote,
  removeFriendshipRemote,
  renameGroupDmRemote,
  setRemoteReaction,
  togglePollVoteRemote,
  toggleRemotePin,
  updateFriendshipStatusRemote,
  updateMyProfilePatch,
  updateRemoteMessage,
  type RemoteProfile,
} from '../lib/supabaseData';
import { useVoiceStore } from './useVoiceStore';

function pickContrastInk(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#FFFFFF';
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.52 ? '#0D0F13' : '#FFFFFF';
}

function loadBool(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === 'true';
  } catch {
    return fallback;
  }
}

function loadStr<T extends string>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return (v as T) || fallback;
  } catch {
    return fallback;
  }
}

export type ThemeId =
  | 'obsidian-slate'
  | 'obsidian-glass'
  | 'midnight-frost'
  | 'deep-carbon'
  | 'classic-dark'
  | 'warm-charcoal'
  | 'midnight-graphite'
  | 'soft-daylight';

export type AppLanguage = 'en' | 'bn';

export interface ThemeOptionMeta {
  id: ThemeId;
  name: string;
  description: string;
  glass?: boolean;
  preview: [string, string, string];
}

export const ALL_FREE_THEMES: ThemeOptionMeta[] = [
  {
    id: 'obsidian-slate',
    name: 'Obsidian Slate',
    description: 'Calm matte dark slate with steel blue accent',
    preview: ['#111317', '#1E2028', '#4F7DF3'],
  },
  {
    id: 'obsidian-glass',
    name: 'Obsidian Glass',
    description: 'Translucent dark glass layered over deep slate',
    glass: true,
    preview: ['#0F1218', '#1C2230', '#5B8AF5'],
  },
  {
    id: 'midnight-frost',
    name: 'Midnight Frost',
    description: 'Cool frosted navy glass with crisp contrast',
    glass: true,
    preview: ['#0C1018', '#182235', '#6895F8'],
  },
  {
    id: 'deep-carbon',
    name: 'Deep Carbon',
    description: 'Ultra-dark carbon neutral for OLED & focus',
    preview: ['#090A0C', '#14161A', '#5681EE'],
  },
  {
    id: 'classic-dark',
    name: 'Classic Dark',
    description: 'Familiar balanced charcoal dark workspace',
    preview: ['#1E1F22', '#2B2D31', '#5865F2'],
  },
  {
    id: 'warm-charcoal',
    name: 'Warm Charcoal',
    description: 'Dark matte warm neutral with muted amber accent',
    preview: ['#141311', '#221F1B', '#D97742'],
  },
  {
    id: 'midnight-graphite',
    name: 'Midnight Graphite',
    description: 'Deep monochrome graphite for minimal distraction',
    preview: ['#0C0D10', '#191B20', '#4F7DF3'],
  },
  {
    id: 'soft-daylight',
    name: 'Soft Daylight',
    description: 'Low-glare light workspace for bright rooms',
    preview: ['#E5E8EE', '#FFFFFF', '#3563D8'],
  },
];

export interface OngoingCallInfo {
  channelId: string;
  participants: string[];
  startedAt: number;
}

export interface NavHistoryEntry {
  viewMode: ViewMode;
  serverId: string;
  channelId: string;
  dmId: string | null;
  voiceChannelId?: string | null;
}

export const GLASS_OPACITY_MIN = 0.45;
export const GLASS_OPACITY_MAX = 0.95;
export const GLASS_OPACITY_DEFAULT = 0.76;

function clampGlassOpacity(val: unknown): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return GLASS_OPACITY_DEFAULT;
  return Math.min(GLASS_OPACITY_MAX, Math.max(GLASS_OPACITY_MIN, Math.round(val * 100) / 100));
}

function loadGlassOpacity(): number {
  try {
    const raw = localStorage.getItem('lc.glassOpacity');
    if (raw === null) return GLASS_OPACITY_DEFAULT;
    return clampGlassOpacity(parseFloat(raw));
  } catch {
    return GLASS_OPACITY_DEFAULT;
  }
}

function loadLanguage(): AppLanguage {
  const v = loadStr<string>('lc.language', 'en');
  return v === 'bn' ? 'bn' : 'en';
}

function loadChannelMuteUntil(): Record<string, number> {
  try {
    const raw = localStorage.getItem('lc.channelMuteUntil');
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const out: Record<string, number> = {};
    for (const [cid, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof val === 'number' && Number.isFinite(val) && (val === -1 || val > now)) {
        out[cid] = val;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function persistChannelMuteUntil(map: Record<string, number>): void {
  try {
    localStorage.setItem('lc.channelMuteUntil', JSON.stringify(map));
  } catch {}
}

export function isChannelMutedAt(
  map: Record<string, number>,
  channelId: string,
  now = Date.now(),
): boolean {
  const until = map[channelId];
  if (until === undefined) return false;
  return until === -1 || until > now;
}

function formatTimeLabel(d: Date, use24h: boolean): string {
  const hh = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (use24h) return `${String(hh).padStart(2, '0')}:${mm}`;
  return `${hh % 12 || 12}:${mm} ${hh >= 12 ? 'PM' : 'AM'}`;
}

const VALID_THEME_IDS: ReadonlySet<string> = new Set<ThemeId>([
  'obsidian-slate',
  'obsidian-glass',
  'midnight-frost',
  'deep-carbon',
  'classic-dark',
  'warm-charcoal',
  'midnight-graphite',
  'soft-daylight',
]);

function normalizeTheme(raw: string): ThemeId {
  if (VALID_THEME_IDS.has(raw)) return raw as ThemeId;
  return 'obsidian-slate';
}

const MAX_NAV_HISTORY = 50;

function isSameNav(a: NavHistoryEntry, b: NavHistoryEntry): boolean {
  return (
    a.viewMode === b.viewMode &&
    a.serverId === b.serverId &&
    a.channelId === b.channelId &&
    a.dmId === b.dmId &&
    (a.voiceChannelId ?? null) === (b.voiceChannelId ?? null)
  );
}

function pushNavEntry(
  history: NavHistoryEntry[],
  index: number,
  prev: NavHistoryEntry,
  next: NavHistoryEntry,
): { navHistory: NavHistoryEntry[]; navHistoryIndex: number } {
  if (isSameNav(prev, next)) {
    return { navHistory: history, navHistoryIndex: index };
  }
  let base = index >= 0 ? history.slice(0, index + 1) : [];
  if (base.length === 0 && (prev.channelId || prev.dmId || prev.voiceChannelId)) {
    base.push(prev);
  }
  if (base.length === 0 || !isSameNav(base[base.length - 1], next)) {
    base.push(next);
  }
  if (base.length > MAX_NAV_HISTORY) {
    base = base.slice(base.length - MAX_NAV_HISTORY);
  }
  return { navHistory: base, navHistoryIndex: base.length - 1 };
}

function normalizeBanner(raw: string): BannerStyle {
  if (raw === 'water-flow' || raw === 'ember-drift' || raw === 'aurora-mist' || raw === 'midnight-rain' || raw === 'calm-stardust' || raw === 'static-matte') return raw;
  return 'aurora-mist';
}

function normalizeFrame(raw: string): AvatarFrame {
  if (raw === 'none' || raw === 'minimal-ring' || raw === 'water-shimmer' || raw === 'ember-glow' || raw === 'aurora-halo') return raw;
  return 'none';
}

const MAX_CHANNEL_MESSAGES = 200;
const TYPING_TTL_MS = 5000;
let typingSweepTimer: number | null = null;

function capMessages(list: ChatMessage[]): ChatMessage[] {
  return list.length > MAX_CHANNEL_MESSAGES ? list.slice(-MAX_CHANNEL_MESSAGES) : list;
}

function resolveActiveRoomId(s: {
  activeVoiceViewChannelId: string | null;
  viewMode: ViewMode;
  activeDmId: string | null;
  activeChannelId: string;
}): string {
  return s.activeVoiceViewChannelId || (s.viewMode === 'dms' ? (s.activeDmId ?? '') : s.activeChannelId);
}

function pruneTypingMap(
  map: Record<string, Record<string, number>>,
  now: number,
): { nextMap: Record<string, Record<string, number>>; changed: boolean; soonestExpiry: number | null } {
  let changed = false;
  let soonestExpiry: number | null = null;
  const nextMap: Record<string, Record<string, number>> = {};
  for (const [cid, entries] of Object.entries(map)) {
    const kept: Record<string, number> = {};
    let keptAny = false;
    for (const [name, exp] of Object.entries(entries)) {
      if (exp > now) {
        kept[name] = exp;
        keptAny = true;
        if (soonestExpiry === null || exp < soonestExpiry) soonestExpiry = exp;
      } else {
        changed = true;
      }
    }
    if (keptAny) nextMap[cid] = kept;
    else if (Object.keys(entries).length > 0) changed = true;
  }
  return { nextMap, changed, soonestExpiry };
}

function getActiveTypingNames(
  map: Record<string, Record<string, number>>,
  channelId: string,
  now = Date.now(),
): string[] {
  if (!channelId) return [];
  const entries = map[channelId];
  if (!entries) return [];
  return Object.entries(entries)
    .filter(([, exp]) => exp > now)
    .map(([name]) => name);
}

function scheduleTypingSweep(soonestExpiry: number | null, onSweep: () => void) {
  if (typingSweepTimer !== null) {
    window.clearTimeout(typingSweepTimer);
    typingSweepTimer = null;
  }
  if (soonestExpiry === null || typeof window === 'undefined') return;
  const delay = Math.max(50, soonestExpiry - Date.now() + 20);
  typingSweepTimer = window.setTimeout(() => {
    typingSweepTimer = null;
    onSweep();
  }, delay);
}

const LAST_NAV_PREFIX = 'litecord.lastNav.';

interface SavedNavState {
  viewMode: ViewMode;
  serverId: string;
  channelId: string;
  dmId: string | null;
}

let lastNavRestoredForUser: string | null = null;

function saveLastNav(userId: string | null, nav: SavedNavState) {
  if (!userId) return;
  try {
    localStorage.setItem(`${LAST_NAV_PREFIX}${userId}`, JSON.stringify(nav));
  } catch {}
}

function loadLastNav(userId: string): SavedNavState | null {
  try {
    const raw = localStorage.getItem(`${LAST_NAV_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedNavState>;
    const viewMode: ViewMode = parsed.viewMode === 'servers' ? 'servers' : 'dms';
    return {
      viewMode,
      serverId: typeof parsed.serverId === 'string' ? parsed.serverId : '',
      channelId: typeof parsed.channelId === 'string' ? parsed.channelId : '',
      dmId: typeof parsed.dmId === 'string' ? parsed.dmId : null,
    };
  } catch {
    return null;
  }
}

function mergeUserProfile(existing: UserProfile | undefined, incoming: UserProfile): UserProfile {
  if (!existing) return incoming;
  const hasIncomingAvatar = Object.prototype.hasOwnProperty.call(incoming, 'avatarUrl');
  const hasIncomingBanner = Object.prototype.hasOwnProperty.call(incoming, 'bannerUrl');
  return {
    ...existing,
    ...incoming,
    // Do NOT stick another server's role globally onto usersById (prevents DM & cross-server role leaks).
    roleColor: undefined,
    roleLabel: undefined,
    roleId: undefined,
    hoistRole: undefined,
    avatarUrl: hasIncomingAvatar ? incoming.avatarUrl : existing.avatarUrl,
    bannerUrl: hasIncomingBanner ? incoming.bannerUrl : existing.bannerUrl,
    pronouns: incoming.pronouns ?? existing.pronouns,
    serverNickname: undefined,
  };
}

function toCachedMessageDto(msg: ChatMessage, userId: string): CachedMessageDto {
  return {
    id: msg.id,
    user_id: userId,
    channel_id: msg.channelId,
    author_id: msg.authorId,
    content: msg.content,
    timestamp: msg.timestamp,
    time_label: msg.timeLabel,
    date_label: msg.dateLabel,
    is_pinned: Boolean(msg.isPinned),
    is_edited: Boolean(msg.isEdited),
    has_mention: Boolean(msg.hasMention),
    reply_json: msg.replyTo ? JSON.stringify(msg.replyTo) : null,
    reactions_json: msg.reactions ? JSON.stringify(msg.reactions) : null,
    code_block_json: msg.codeBlock ? JSON.stringify(msg.codeBlock) : null,
  };
}

function fromCachedMessageDto(dto: CachedMessageDto): ChatMessage {
  let replyTo: ChatMessage['replyTo'];
  let reactions: ChatMessage['reactions'];
  let codeBlock: ChatMessage['codeBlock'];
  try {
    if (dto.reply_json) replyTo = JSON.parse(dto.reply_json) as ChatMessage['replyTo'];
  } catch {}
  try {
    if (dto.reactions_json) reactions = JSON.parse(dto.reactions_json) as ChatMessage['reactions'];
  } catch {}
  try {
    if (dto.code_block_json) codeBlock = JSON.parse(dto.code_block_json) as ChatMessage['codeBlock'];
  } catch {}
  return {
    id: dto.id,
    channelId: dto.channel_id,
    authorId: dto.author_id,
    content: dto.content,
    timestamp: dto.timestamp,
    timeLabel: dto.time_label,
    dateLabel: dto.date_label,
    isPinned: dto.is_pinned,
    isEdited: dto.is_edited,
    hasMention: dto.has_mention,
    replyTo,
    reactions,
    codeBlock,
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isContentMentioningSelf(
  content: string,
  profile: RemoteProfile | null,
): boolean {
  if (!content) return false;
  if (/@(?:everyone|here)\b/i.test(content)) return true;
  if (!profile) return false;
  if (profile.username) {
    const uRe = new RegExp(`@${escapeRegExp(profile.username)}\\b`, 'i');
    if (uRe.test(content)) return true;
  }
  if (profile.display_name && profile.display_name.trim().length >= 2) {
    const dRe = new RegExp(`@${escapeRegExp(profile.display_name.trim())}\\b`, 'i');
    if (dRe.test(content)) return true;
  }
  return false;
}

type PresenceEntryWithVoice = LivePresenceEntry & { voiceJoinedAt?: number | null };

function computeEarliestRoomStart(
  channelId: string,
  presenceByUserId: Record<string, LivePresenceEntry> | undefined,
  startedMap: Record<string, number> | undefined,
  fallback: number,
): number {
  let earliest = fallback;
  const mapped = startedMap?.[channelId];
  if (typeof mapped === 'number' && Number.isFinite(mapped) && mapped > 0) {
    earliest = Math.min(earliest, mapped);
  }
  if (presenceByUserId) {
    for (const p of Object.values(presenceByUserId)) {
      if (p.status === 'offline' || p.voiceChannelId !== channelId) continue;
      const jt = (p as PresenceEntryWithVoice).voiceJoinedAt;
      if (typeof jt === 'number' && Number.isFinite(jt) && jt > 0) {
        earliest = Math.min(earliest, jt);
      }
    }
  }
  return earliest;
}

export function buildSelfPresencePayload(st: {
  authUserId: string | null;
  userStatus: UserStatus;
  remoteProfile: RemoteProfile | null;
  customStatusText: string;
  activeCall: CallState | null;
  selfMuted: boolean;
  selfDeafened: boolean;
  activeSpeakers: string[];
  watchingStreamOf?: string | null;
  presenceByUserId?: Record<string, LivePresenceEntry>;
  voiceRoomStartedAtByChannel?: Record<string, number>;
}): LivePresenceEntry | null {
  if (!st.authUserId) return null;
  const isInvisible =
    st.userStatus === 'offline' ||
    (st.userStatus as string) === 'invisible' ||
    st.remoteProfile?.preferred_status === 'invisible';
  if (isInvisible) {
    return {
      userId: st.authUserId,
      status: 'offline',
      customStatus: '',
      voiceChannelId: null,
      voiceJoinedAt: null,
      muted: false,
      deafened: false,
      streaming: false,
      watchingStreamOf: null,
      camera: false,
      speaking: false,
      lastSeen: Date.now(),
    } as PresenceEntryWithVoice;
  }
  const vcId = st.activeCall?.channelId ?? null;
  const voiceJoinedAt =
    vcId && st.activeCall
      ? computeEarliestRoomStart(
          vcId,
          st.presenceByUserId,
          st.voiceRoomStartedAtByChannel,
          st.activeCall.joinedAt,
        )
      : null;
  return {
    userId: st.authUserId,
    status: st.userStatus,
    customStatus: st.customStatusText || undefined,
    voiceChannelId: vcId,
    voiceJoinedAt,
    muted: st.activeCall ? st.activeCall.muted : st.selfMuted,
    deafened: st.activeCall ? st.activeCall.deafened : st.selfDeafened,
    streaming: Boolean(st.activeCall?.screenSharing),
    watchingStreamOf: st.activeCall ? (st.watchingStreamOf ?? null) : null,
    camera: Boolean(st.activeCall?.cameraOn),
    speaking: st.activeSpeakers.includes(st.authUserId),
    lastSeen: Date.now(),
  } as PresenceEntryWithVoice;
}

export function applyDocumentTheme(
  theme: ThemeId,
  density: DensityMode,
  potato: boolean,
  customAccent: string | null,
  fontScale = 1,
  glassEnabled?: boolean,
  glassOpacity?: number,
) {
  const root = document.documentElement;
  const resolvedGlassEnabled = glassEnabled ?? loadBool('lc.glassEnabled', true);
  const resolvedGlassOpacity = clampGlassOpacity(glassOpacity ?? loadGlassOpacity());

  root.setAttribute('data-theme', theme);
  root.setAttribute('data-density', density);
  root.setAttribute('data-glass', resolvedGlassEnabled && !potato ? 'on' : 'off');
  root.classList.toggle('potato-mode', potato);
  root.classList.toggle('lc-glass-off', !resolvedGlassEnabled || potato);
  root.style.setProperty('--font-scale', String(fontScale));
  root.style.setProperty('--glass-opacity', String(resolvedGlassOpacity));

  if (customAccent && /^#[0-9a-fA-F]{6}$/.test(customAccent)) {
    root.style.setProperty('--accent', customAccent);
    root.style.setProperty('--accent-hover', customAccent);
    root.style.setProperty('--accent-soft', `${customAccent}24`);
    root.style.setProperty('--accent-ink', pickContrastInk(customAccent));
  } else {
    root.style.removeProperty('--accent');
    root.style.removeProperty('--accent-hover');
    root.style.removeProperty('--accent-soft');
    root.style.removeProperty('--accent-ink');
  }
}

interface CallState {
  channelId: string;
  channelName: string;
  muted: boolean;
  deafened: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  collapsed: boolean;
  joinedAt: number;
}

interface ToastItem {
  id: number;
  text: string;
}

interface AppState {
  // Real Auth Session
  authReady: boolean;
  authUserId: string | null;
  authNotice: string | null;
  pendingInviteCode: string | null;
  remoteProfile: RemoteProfile | null;

  // Navigation & Workspace
  viewMode: ViewMode;
  activeServerId: string;
  activeChannelId: string;
  activeDmId: string | null;
  activeVoiceViewChannelId: string | null;
  friendsTab: FriendsTab;
  sidebarOpen: boolean;
  drawerOpen: boolean;
  drawerTab: DrawerTab;

  quickSearchOpen: boolean;
  settingsOpen: boolean;
  settingsSection: SettingsSection;
  callPanelOpen: boolean;
  callPopoutOpen: boolean;
  soundboardOpen: boolean;
  serverAdminOpen: boolean;
  createServerModalOpen: boolean;
  groupDmModalOpen: boolean;
  groupDmSettingsOpen: boolean;
  eventsModalOpen: boolean;
  xpLeaderboardOpen: boolean;
  authModalOpen: boolean;
  onboardingOpen: boolean;
  profilePopoverUserId: string | null;
  activeThreadMessage: ChatMessage | null;
  lightboxAttachment: { url: string; filename: string; contentType?: string; sizeBytes?: number } | null;
  incomingCall: { callerName: string; callerInitials: string; callerColor: string; channelId: string } | null;
  sleeping: boolean;
  toasts: ToastItem[];
  navHistory: NavHistoryEntry[];
  navHistoryIndex: number;

  // Preferences (100% Free Forever)
  theme: ThemeId;
  customAccent: string | null;
  density: DensityMode;
  fontScale: number;
  glassEnabled: boolean;
  glassOpacity: number;
  language: AppLanguage;
  streamerMode: boolean;
  timeFormat24h: boolean;
  developerMode: boolean;
  potatoMode: boolean;
  reducedMotionOverride: boolean;
  autoPauseUnfocused: boolean;
  bannerStyle: BannerStyle;
  avatarFrame: AvatarFrame;
  chimesEnabled: boolean;
  chimesVolume: number;
  desktopNotifsEnabled: boolean;
  channelMuteDefault: boolean;
  channelMuteUntil: Record<string, number>;
  minimizeToTray: boolean;
  launchAtStartup: boolean;
  streamPreset: StreamPresetId;
  krispEnabled: boolean;
  echoCancellation: boolean;
  stereoMusicMode: boolean;
  inputVolume: number;
  voiceMode: 'vad' | 'ptt';
  selfMuted: boolean;
  selfDeafened: boolean;
  dmPermissions: 'everyone' | 'friends' | 'none';
  activityVisible: boolean;
  pttKey: string;
  muteKey: string;
  deafenKey: string;
  pttActive: boolean;
  userStatus: UserStatus;
  customStatusText: string;

  // 100% Real Live Collections (ZERO fake/demo data)
  servers: ServerItem[];
  channels: ChannelItem[];
  serverOwners: Record<string, string>;
  serverMembersById: Record<string, UserProfile[]>;
  dms: DmItem[];
  friends: FriendItem[];
  usersById: Record<string, UserProfile>;
  presenceByUserId: Record<string, LivePresenceEntry>;
  voiceRoomStartedAtByChannel: Record<string, number>;
  messagesByChannel: Record<string, ChatMessage[]>;
  replyTarget: ChatMessage | null;
  jumpMessageId: string | null;
  unreadClearedChannels: Record<string, boolean>;
  bookmarks: BookmarkItem[];
  typingByChannel: Record<string, Record<string, number>>;
  typingUsers: string[];

  // Voice & Live HUD Telemetry
  activeCall: CallState | null;
  ongoingCallsByChannel: Record<string, OngoingCallInfo>;
  callConnectionLabel: string;
  activeSpeakers: string[];
  watchingStreamOf: string | null;
  userVolumes: Record<string, number>;
  pingMs: number;
  packetLoss: number;
  jitterMs: number;
  ramMb: number;
  cpuPct: number;
  pingPopoverOpen: boolean;

  // Actions
  setViewMode: (mode: ViewMode) => void;
  selectServer: (serverId: string) => void;
  selectChannel: (channelId: string) => void;
  selectDm: (dmId: string | null) => void;
  setActiveVoiceViewChannelId: (id: string | null) => void;
  setFriendsTab: (tab: FriendsTab) => void;
  toggleSidebar: () => void;
  toggleDrawer: (tab?: DrawerTab) => void;
  setDrawerTab: (tab: DrawerTab) => void;
  setQuickSearchOpen: (open: boolean) => void;
  openSettings: (section?: SettingsSection) => void;
  closeSettings: () => void;
  setSettingsSection: (section: SettingsSection) => void;
  setCallPanelOpen: (open: boolean) => void;
  setCallPopoutOpen: (open: boolean) => void;
  setSoundboardOpen: (open: boolean) => void;
  setServerAdminOpen: (open: boolean) => void;
  setCreateServerModalOpen: (open: boolean) => void;
  setGroupDmModalOpen: (open: boolean) => void;
  setGroupDmSettingsOpen: (open: boolean) => void;
  setEventsModalOpen: (open: boolean) => void;
  setXpLeaderboardOpen: (open: boolean) => void;
  setAuthModalOpen: (open: boolean) => void;
  setAuthNotice: (notice: string | null) => void;
  setPendingInviteCode: (code: string | null) => void;
  setOnboardingOpen: (open: boolean) => void;
  setProfilePopoverUserId: (id: string | null) => void;
  setActiveThreadMessage: (msg: ChatMessage | null) => void;
  setLightboxAttachment: (att: { url: string; filename: string; contentType?: string; sizeBytes?: number } | null) => void;
  setIncomingCall: (call: { callerName: string; callerInitials: string; callerColor: string; channelId: string } | null) => void;
  markAllRead: () => void;
  markAllChannelsRead: () => void;
  markChannelUnread: (channelId: string) => void;
  setSleeping: (sleeping: boolean) => void;
  addToast: (text: string) => void;
  navBack: () => void;
  navForward: () => void;
  canNavBack: () => boolean;
  canNavForward: () => boolean;

  setTheme: (theme: ThemeId) => void;
  setCustomAccent: (hex: string | null) => void;
  setDensity: (density: DensityMode) => void;
  setFontScale: (scale: number) => void;
  setGlassEnabled: (enabled: boolean) => void;
  setGlassOpacity: (opacity: number) => void;
  setLanguage: (language: AppLanguage) => void;
  setStreamerMode: (enabled: boolean) => void;
  setTimeFormat24h: (enabled: boolean) => void;
  setDeveloperMode: (enabled: boolean) => void;
  togglePotatoMode: () => void;
  setPotatoMode: (enabled: boolean) => void;
  setReducedMotionOverride: (enabled: boolean) => void;
  setAutoPauseUnfocused: (enabled: boolean) => void;
  setBannerStyle: (style: BannerStyle) => void;
  setAvatarFrame: (frame: AvatarFrame) => void;
  setChimesEnabled: (enabled: boolean) => void;
  setChimesVolume: (vol: number) => void;
  setDesktopNotifsEnabled: (enabled: boolean) => void;
  setChannelMuteDefault: (enabled: boolean) => void;
  setChannelMuteUntil: (channelId: string, until: number | null) => void;
  isChannelMuted: (channelId: string) => boolean;
  setMinimizeToTray: (enabled: boolean) => void;
  setLaunchAtStartup: (enabled: boolean) => void;
  setStreamPreset: (preset: StreamPresetId) => void;
  setKrispEnabled: (enabled: boolean) => void;
  setEchoCancellation: (enabled: boolean) => void;
  setStereoMusicMode: (enabled: boolean) => void;
  setInputVolume: (vol: number) => void;
  setVoiceMode: (mode: 'vad' | 'ptt') => void;
  toggleSelfMute: () => void;
  toggleSelfDeafen: () => void;
  setDmPermissions: (val: 'everyone' | 'friends' | 'none') => void;
  setActivityVisible: (enabled: boolean) => void;
  applyHotkeys: (ptt: string, mute: string, deafen: string) => Promise<void>;
  disableHotkeys: () => Promise<void>;
  setPttActive: (active: boolean) => void;
  setUserStatus: (status: UserStatus | 'invisible') => void;
  setTransientIdle: (idle: boolean) => void;
  setCustomStatusText: (text: string) => void;

  syncAuthSession: (userId: string | null) => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  loadChannelHistory: (channelId: string) => Promise<void>;
  applyPresenceMap: (map: Record<string, LivePresenceEntry>) => void;
  pushSelfPresence: () => void;
  createLiveServer: (name: string, description?: string) => Promise<string | null>;
  redeemLiveInvite: (code: string) => Promise<string>;
  createLiveDmOrGroup: (name: string, memberIds: string[], isGroup: boolean) => Promise<string | null>;
  leaveGroupDm: (channelId: string) => Promise<boolean>;
  renameGroupDm: (channelId: string, name: string) => Promise<boolean>;
  acceptFriend: (userId: string) => Promise<boolean>;
  removeOrDeclineFriend: (userId: string) => Promise<boolean>;
  blockFriend: (userId: string) => Promise<boolean>;
  unblockFriend: (userId: string) => Promise<boolean>;
  appendRemoteMessage: (msg: ChatMessage) => void;
  applyRemoteMessageEvent: (rec: Record<string, unknown>, eventType: 'INSERT' | 'UPDATE') => void;
  setTypingUsers: (names: string[]) => void;
  registerTypingUser: (name: string, channelId?: string) => void;
  removeTypingUser: (channelId: string, name: string) => void;

  sendMessage: (channelId: string, content: string, poll?: PollData) => void;
  editMessage: (channelId: string, messageId: string, content: string) => void;
  deleteMessage: (channelId: string, messageId: string) => void;
  setReplyTarget: (msg: ChatMessage | null) => void;
  setJumpMessageId: (id: string | null) => void;
  toggleReaction: (channelId: string, messageId: string, emoji: string) => void;
  togglePin: (channelId: string, messageId: string) => void;
  votePoll: (channelId: string, messageId: string, optionId: string) => void;

  loadBookmarks: () => Promise<void>;
  addBookmark: (noteText: string, snippet: string, channelId?: string, messageId?: string) => void;
  deleteBookmark: (id: string) => void;

  joinVoiceChannel: (channelId: string, channelName: string) => void;
  leaveCall: () => void;
  toggleMute: () => void;
  toggleDeafen: () => void;
  toggleCamera: () => void;
  toggleScreenShare: () => void;
  toggleCallCollapsed: () => void;
  setCallConnectionLabel: (label: string) => void;
  setOngoingCallsByChannel: (map: Record<string, OngoingCallInfo>) => void;
  setOngoingCallForChannel: (channelId: string, info: OngoingCallInfo | null) => void;
  setActiveSpeakers: (ids: string[]) => void;
  setWatchingStreamOf: (identity: string | null) => void;
  setUserVolume: (userId: string, volume: number) => void;
  setPingSample: (ms: number, jitter: number, loss: number) => void;
  setHudTelemetry: (ramMb: number, cpuPct: number) => void;
  setPingPopoverOpen: (open: boolean) => void;
}

const initialTheme = normalizeTheme(loadStr('lc.theme.v3', 'obsidian-slate'));
const initialDensity = loadStr<DensityMode>('lc.density', 'cozy');
const initialPotato = loadBool('lc.potato', false);
const initialGlassEnabled = loadBool('lc.glassEnabled', true);
const initialGlassOpacity = loadGlassOpacity();
const initialLanguage = loadLanguage();
const initialStreamerMode = loadBool('lc.streamerMode', false);
const initialTimeFormat24h = loadBool('lc.timeFormat24h', false);
const initialDeveloperMode = loadBool('lc.developerMode', false);
const initialChannelMuteUntil = loadChannelMuteUntil();
const initialAccent = (() => {
  try { return localStorage.getItem('lc.accent.v3'); } catch { return null; }
})();

setSfxStreamerMode(initialStreamerMode);
if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLanguage;
}

let toastCounter = 0;

export const useAppStore = create<AppState>((set, get) => ({
  authReady: false,
  authUserId: null,
  authNotice: null,
  pendingInviteCode: null,
  remoteProfile: null,

  viewMode: 'dms',
  activeServerId: '',
  activeChannelId: '',
  activeDmId: null,
  activeVoiceViewChannelId: null,
  friendsTab: 'online',
  sidebarOpen: true,
  drawerOpen: typeof window !== 'undefined' ? window.innerWidth >= 1180 : true,
  drawerTab: 'members',

  quickSearchOpen: false,
  settingsOpen: false,
  settingsSection: 'account',
  callPanelOpen: false,
  callPopoutOpen: false,
  soundboardOpen: false,
  serverAdminOpen: false,
  createServerModalOpen: false,
  groupDmModalOpen: false,
  groupDmSettingsOpen: false,
  eventsModalOpen: false,
  xpLeaderboardOpen: false,
  authModalOpen: false,
  onboardingOpen: false,
  profilePopoverUserId: null,
  activeThreadMessage: null,
  lightboxAttachment: null,
  incomingCall: null,
  sleeping: false,
  toasts: [],
  navHistory: [],
  navHistoryIndex: -1,

  theme: initialTheme,
  customAccent: initialAccent,
  density: initialDensity,
  fontScale: (() => {
    try {
      const n = Number(localStorage.getItem('lc.fontScale'));
      if (Number.isFinite(n) && n >= 0.85 && n <= 1.35) return n;
    } catch {}
    return 1;
  })(),
  glassEnabled: initialGlassEnabled,
  glassOpacity: initialGlassOpacity,
  language: initialLanguage,
  streamerMode: initialStreamerMode,
  timeFormat24h: initialTimeFormat24h,
  developerMode: initialDeveloperMode,
  potatoMode: initialPotato,
  reducedMotionOverride: loadBool('lc.reducedMotion', false),
  autoPauseUnfocused: loadBool('lc.autoPauseUnfocused', true),
  bannerStyle: normalizeBanner(loadStr('lc.bannerStyle.v3', 'aurora-mist')),
  avatarFrame: normalizeFrame(loadStr('lc.avatarFrame.v3', 'none')),
  chimesEnabled: loadBool('lc.chimes', true),
  chimesVolume: 0.4,
  desktopNotifsEnabled: loadBool('lc.desktopNotifs', true),
  channelMuteDefault: loadBool('lc.channelMuteDefault', false),
  channelMuteUntil: initialChannelMuteUntil,
  minimizeToTray: loadBool('lc.tray', true),
  launchAtStartup: loadBool('lc.autostart', false),
  streamPreset: loadStr<StreamPresetId>('lc.streamPreset', '720p30'),
  krispEnabled: loadBool('lc.krisp', false),
  echoCancellation: loadBool('lc.echoCancel', true),
  stereoMusicMode: loadBool('lc.stereo', false),
  inputVolume: (() => {
    try {
      const n = Number(localStorage.getItem('lc.inputVolume'));
      if (Number.isFinite(n) && n >= 0 && n <= 200) return n;
    } catch {}
    return 85;
  })(),
  voiceMode: loadStr<'vad' | 'ptt'>('lc.voiceMode', 'vad'),
  selfMuted: false,
  selfDeafened: false,
  dmPermissions: loadStr<'everyone' | 'friends' | 'none'>('lc.dmPerm', 'friends'),
  activityVisible: loadBool('lc.activityVis', true),
  pttKey: loadStr('lc.pttKey', 'Alt+V'),
  muteKey: loadStr('lc.muteKey', 'Ctrl+Shift+M'),
  deafenKey: loadStr('lc.deafenKey', 'Ctrl+Shift+D'),
  pttActive: false,
  userStatus: 'online',
  customStatusText: '',

  servers: [],
  channels: [],
  serverOwners: {},
  serverMembersById: {},
  dms: [],
  friends: [],
  usersById: {},
  presenceByUserId: {},
  voiceRoomStartedAtByChannel: {},
  messagesByChannel: {},
  replyTarget: null,
  jumpMessageId: null,
  unreadClearedChannels: {},
  bookmarks: [],
  typingByChannel: {},
  typingUsers: [],

  activeCall: null,
  ongoingCallsByChannel: {},
  callConnectionLabel: 'Idle',
  activeSpeakers: [],
  watchingStreamOf: null,
  userVolumes: {},
  pingMs: 0,
  packetLoss: 0,
  jitterMs: 0,
  ramMb: 0,
  cpuPct: 0,
  pingPopoverOpen: false,

  addToast: (text) => {
    const id = ++toastCounter;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text }] }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 2800);
  },

  setViewMode: (mode) => {
    set((s) => {
      const prev: NavHistoryEntry = {
        viewMode: s.viewMode,
        serverId: s.activeServerId,
        channelId: s.activeChannelId,
        dmId: s.activeDmId,
        voiceChannelId: s.activeVoiceViewChannelId,
      };
      const next: NavHistoryEntry = { ...prev, viewMode: mode, voiceChannelId: null };
      const hist = pushNavEntry(s.navHistory, s.navHistoryIndex, prev, next);
      const nextRoom = resolveActiveRoomId({ ...s, viewMode: mode, activeVoiceViewChannelId: null });
      return {
        viewMode: mode,
        activeVoiceViewChannelId: null,
        replyTarget: null,
        typingUsers: getActiveTypingNames(s.typingByChannel, nextRoom),
        ...hist,
      };
    });
    const st = get();
    saveLastNav(st.authUserId, {
      viewMode: mode,
      serverId: st.activeServerId,
      channelId: st.activeChannelId,
      dmId: st.activeDmId,
    });
  },

  selectServer: (serverId) => {
    const firstText = get().channels.find((c) => c.serverId === serverId && c.kind !== 'voice' && c.kind !== 'stage');
    const nextChannelId = firstText ? firstText.id : '';
    set((s) => {
      const prev: NavHistoryEntry = {
        viewMode: s.viewMode,
        serverId: s.activeServerId,
        channelId: s.activeChannelId,
        dmId: s.activeDmId,
        voiceChannelId: s.activeVoiceViewChannelId,
      };
      const next: NavHistoryEntry = {
        viewMode: 'servers',
        serverId,
        channelId: nextChannelId,
        dmId: s.activeDmId,
        voiceChannelId: null,
      };
      const hist = pushNavEntry(s.navHistory, s.navHistoryIndex, prev, next);
      return {
        viewMode: 'servers',
        activeServerId: serverId,
        activeChannelId: nextChannelId,
        activeVoiceViewChannelId: null,
        replyTarget: null,
        typingUsers: getActiveTypingNames(s.typingByChannel, nextChannelId),
        channels: firstText
          ? s.channels.map((c) => (c.id === firstText.id ? { ...c, unread: 0, mentions: 0 } : c))
          : s.channels,
        unreadClearedChannels: firstText ? { ...s.unreadClearedChannels, [firstText.id]: true } : s.unreadClearedChannels,
        ...hist,
      };
    });
    const st = get();
    saveLastNav(st.authUserId, {
      viewMode: 'servers',
      serverId,
      channelId: nextChannelId,
      dmId: st.activeDmId,
    });
    if (firstText && st.authUserId && isUuid(firstText.id)) {
      void get().loadChannelHistory(firstText.id);
      void markChannelReadRemote(firstText.id);
    }
  },

  selectChannel: (channelId) => {
    const ch = get().channels.find((c) => c.id === channelId);
    const isVoiceLike = ch?.kind === 'voice' || ch?.kind === 'stage';
    const existing = get().messagesByChannel[channelId];
    const tailId = existing && existing.length > 0 ? existing[existing.length - 1].id : null;
    const prevUid = get().authUserId;
    if (prevUid && channelId) {
      persistChannelReadLocal(getEffectiveServerConfig()?.supabaseUrl ?? null, prevUid, channelId, tailId, Date.now());
    }
    set((s) => {
      const nextServerId = ch?.serverId ?? s.activeServerId;
      const nextVoiceId = isVoiceLike ? channelId : null;
      const prev: NavHistoryEntry = {
        viewMode: s.viewMode,
        serverId: s.activeServerId,
        channelId: s.activeChannelId,
        dmId: s.activeDmId,
        voiceChannelId: s.activeVoiceViewChannelId,
      };
      const next: NavHistoryEntry = {
        viewMode: 'servers',
        serverId: nextServerId,
        channelId,
        dmId: s.activeDmId,
        voiceChannelId: nextVoiceId,
      };
      const hist = pushNavEntry(s.navHistory, s.navHistoryIndex, prev, next);
      return {
        viewMode: 'servers',
        activeServerId: nextServerId,
        activeChannelId: channelId,
        activeVoiceViewChannelId: nextVoiceId,
        replyTarget: null,
        typingUsers: getActiveTypingNames(s.typingByChannel, channelId),
        channels: s.channels.map((c) => (c.id === channelId ? { ...c, unread: 0, mentions: 0 } : c)),
        unreadClearedChannels: { ...s.unreadClearedChannels, [channelId]: true },
        ...hist,
      };
    });
    const st = get();
    saveLastNav(st.authUserId, {
      viewMode: 'servers',
      serverId: st.activeServerId,
      channelId,
      dmId: st.activeDmId,
    });
    if (st.authUserId && isUuid(channelId)) {
      const existing = st.messagesByChannel[channelId];
      const tailId = existing && existing.length > 0 ? existing[existing.length - 1].id : null;
      void get().loadChannelHistory(channelId);
      void markChannelReadRemote(channelId, tailId);
    }
  },

  selectDm: (dmId) => {
    if (dmId) {
      const prevUid = get().authUserId;
      const existing = get().messagesByChannel[dmId];
      const tailId = existing && existing.length > 0 ? existing[existing.length - 1].id : null;
      if (prevUid) {
        persistChannelReadLocal(getEffectiveServerConfig()?.supabaseUrl ?? null, prevUid, dmId, tailId, Date.now());
      }
    }
    set((s) => {
      const prev: NavHistoryEntry = {
        viewMode: s.viewMode,
        serverId: s.activeServerId,
        channelId: s.activeChannelId,
        dmId: s.activeDmId,
        voiceChannelId: s.activeVoiceViewChannelId,
      };
      const next: NavHistoryEntry = {
        viewMode: 'dms',
        serverId: s.activeServerId,
        channelId: s.activeChannelId,
        dmId,
        voiceChannelId: null,
      };
      const hist = pushNavEntry(s.navHistory, s.navHistoryIndex, prev, next);
      return {
        viewMode: 'dms',
        activeDmId: dmId,
        activeVoiceViewChannelId: null,
        replyTarget: null,
        typingUsers: getActiveTypingNames(s.typingByChannel, dmId ?? ''),
        dms: dmId ? s.dms.map((d) => (d.id === dmId ? { ...d, unread: 0 } : d)) : s.dms,
        ...hist,
      };
    });
    const st = get();
    saveLastNav(st.authUserId, {
      viewMode: 'dms',
      serverId: st.activeServerId,
      channelId: st.activeChannelId,
      dmId,
    });
    if (dmId && st.authUserId && isUuid(dmId)) {
      const existing = st.messagesByChannel[dmId];
      const tailId = existing && existing.length > 0 ? existing[existing.length - 1].id : null;
      void get().loadChannelHistory(dmId);
      void markChannelReadRemote(dmId, tailId);
    }
  },

  setActiveVoiceViewChannelId: (activeVoiceViewChannelId) => {
    set((s) => {
      if (s.activeVoiceViewChannelId === activeVoiceViewChannelId) return {};
      const nextVcCh = activeVoiceViewChannelId
        ? s.channels.find((c) => c.id === activeVoiceViewChannelId)
        : undefined;
      const nextServerId = nextVcCh?.serverId ?? s.activeServerId;
      const nextViewMode: ViewMode = nextVcCh ? 'servers' : s.viewMode;
      const prev: NavHistoryEntry = {
        viewMode: s.viewMode,
        serverId: s.activeServerId,
        channelId: s.activeChannelId,
        dmId: s.activeDmId,
        voiceChannelId: s.activeVoiceViewChannelId,
      };
      const next: NavHistoryEntry = {
        viewMode: nextViewMode,
        serverId: nextServerId,
        channelId: s.activeChannelId,
        dmId: s.activeDmId,
        voiceChannelId: activeVoiceViewChannelId,
      };
      const hist = activeVoiceViewChannelId
        ? pushNavEntry(s.navHistory, s.navHistoryIndex, prev, next)
        : { navHistory: s.navHistory, navHistoryIndex: s.navHistoryIndex };
      return {
        viewMode: nextViewMode,
        activeServerId: nextServerId,
        activeVoiceViewChannelId,
        ...hist,
      };
    });
  },
  setFriendsTab: (tab) => set({ friendsTab: tab }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  toggleDrawer: (tab) =>
    set((s) => {
      if (tab && tab !== s.drawerTab) return { drawerOpen: true, drawerTab: tab };
      return { drawerOpen: !s.drawerOpen };
    }),
  setDrawerTab: (tab) => set({ drawerTab: tab, drawerOpen: true }),
  setQuickSearchOpen: (open) => set({ quickSearchOpen: open }),
  openSettings: (section) => set((s) => ({ settingsOpen: true, settingsSection: section ?? s.settingsSection })),
  closeSettings: () => set({ settingsOpen: false }),
  setSettingsSection: (section) => set({ settingsSection: section }),
  setCallPanelOpen: (callPanelOpen) => set({ callPanelOpen }),
  setCallPopoutOpen: (callPopoutOpen) => set({ callPopoutOpen }),
  setSoundboardOpen: (soundboardOpen) => set({ soundboardOpen }),
  setServerAdminOpen: (serverAdminOpen) => set({ serverAdminOpen }),
  setCreateServerModalOpen: (createServerModalOpen) => set({ createServerModalOpen }),
  setGroupDmModalOpen: (groupDmModalOpen) => set({ groupDmModalOpen }),
  setGroupDmSettingsOpen: (groupDmSettingsOpen) => set({ groupDmSettingsOpen }),
  setEventsModalOpen: (eventsModalOpen) => set({ eventsModalOpen }),
  setXpLeaderboardOpen: (xpLeaderboardOpen) => set({ xpLeaderboardOpen }),
  setAuthModalOpen: (authModalOpen) => set({ authModalOpen }),
  setAuthNotice: (authNotice) => set({ authNotice }),
  setPendingInviteCode: (pendingInviteCode) => set({ pendingInviteCode }),
  setOnboardingOpen: (onboardingOpen) => set({ onboardingOpen }),
  setProfilePopoverUserId: (profilePopoverUserId) => set({ profilePopoverUserId }),
  setActiveThreadMessage: (activeThreadMessage) => set({ activeThreadMessage }),
  setLightboxAttachment: (lightboxAttachment) => {
    const prev = get().lightboxAttachment;
    if (prev && prev.url !== lightboxAttachment?.url && prev.url.startsWith('blob:')) {
      URL.revokeObjectURL(prev.url);
    }
    set({ lightboxAttachment });
  },
  setIncomingCall: (incomingCall) => set({ incomingCall }),
  navBack: () => {
    const s = get();
    if (s.navHistoryIndex <= 0) return;
    const nextIdx = s.navHistoryIndex - 1;
    const target = s.navHistory[nextIdx];
    if (!target) return;
    const nextVoiceId = target.voiceChannelId ?? null;
    const nextRoom = nextVoiceId || (target.viewMode === 'dms' ? (target.dmId ?? '') : target.channelId);
    set((cur) => ({
      viewMode: target.viewMode,
      activeServerId: target.serverId,
      activeChannelId: target.channelId,
      activeDmId: target.dmId,
      activeVoiceViewChannelId: nextVoiceId,
      replyTarget: null,
      navHistoryIndex: nextIdx,
      typingUsers: getActiveTypingNames(cur.typingByChannel, nextRoom),
    }));
    saveLastNav(s.authUserId, target);
    if (s.authUserId && nextRoom && isUuid(nextRoom)) {
      void get().loadChannelHistory(nextRoom);
      void markChannelReadRemote(nextRoom);
    }
  },
  navForward: () => {
    const s = get();
    if (s.navHistoryIndex < 0 || s.navHistoryIndex >= s.navHistory.length - 1) return;
    const nextIdx = s.navHistoryIndex + 1;
    const target = s.navHistory[nextIdx];
    if (!target) return;
    const nextVoiceId = target.voiceChannelId ?? null;
    const nextRoom = nextVoiceId || (target.viewMode === 'dms' ? (target.dmId ?? '') : target.channelId);
    set((cur) => ({
      viewMode: target.viewMode,
      activeServerId: target.serverId,
      activeChannelId: target.channelId,
      activeDmId: target.dmId,
      activeVoiceViewChannelId: nextVoiceId,
      replyTarget: null,
      navHistoryIndex: nextIdx,
      typingUsers: getActiveTypingNames(cur.typingByChannel, nextRoom),
    }));
    saveLastNav(s.authUserId, target);
    if (s.authUserId && nextRoom && isUuid(nextRoom)) {
      void get().loadChannelHistory(nextRoom);
      void markChannelReadRemote(nextRoom);
    }
  },
  canNavBack: () => get().navHistoryIndex > 0,
  canNavForward: () => {
    const s = get();
    return s.navHistoryIndex >= 0 && s.navHistoryIndex < s.navHistory.length - 1;
  },
  markAllRead: () => {
    const st = get();
    const cleared: Record<string, boolean> = {};
    const idsToMark = new Set<string>();
    for (const c of st.channels) {
      cleared[c.id] = true;
      if (((c.unread ?? 0) > 0 || (c.mentions ?? 0) > 0 || c.id === st.activeChannelId) && isUuid(c.id)) {
        idsToMark.add(c.id);
      }
    }
    for (const d of st.dms) {
      if ((d.unread > 0 || d.id === st.activeDmId) && isUuid(d.id)) {
        idsToMark.add(d.id);
      }
    }
    if (st.activeChannelId && isUuid(st.activeChannelId)) idsToMark.add(st.activeChannelId);
    if (st.activeDmId && isUuid(st.activeDmId)) idsToMark.add(st.activeDmId);

    set((s) => ({
      unreadClearedChannels: cleared,
      channels: s.channels.map((c) => ((c.unread ?? 0) > 0 || (c.mentions ?? 0) > 0 ? { ...c, unread: 0, mentions: 0 } : c)),
      dms: s.dms.map((d) => (d.unread > 0 ? { ...d, unread: 0 } : d)),
    }));

    if (st.authUserId) {
      for (const id of idsToMark) {
        const list = st.messagesByChannel[id];
        const lastId = list && list.length > 0 ? list[list.length - 1].id : null;
        void markChannelReadRemote(id, lastId);
      }
    }
    get().addToast('All channels marked as read');
  },
  markAllChannelsRead: () => get().markAllRead(),
  markChannelUnread: (channelId) => {
    if (!channelId) return;
    const st = get();
    if (st.authUserId) {
      persistChannelUnreadLocal(getEffectiveServerConfig()?.supabaseUrl ?? null, st.authUserId, channelId);
    }
    set((s) => ({
      unreadClearedChannels: { ...s.unreadClearedChannels, [channelId]: false },
      channels: s.channels.map((c) =>
        c.id === channelId ? { ...c, unread: Math.max(1, c.unread ?? 0) } : c,
      ),
      dms: s.dms.map((d) =>
        d.id === channelId ? { ...d, unread: Math.max(1, d.unread) } : d,
      ),
    }));
  },
  setSleeping: (sleeping) => set({ sleeping }),

  setTheme: (theme) => {
    try { localStorage.setItem('lc.theme.v3', theme); } catch {}
    const { density, potatoMode, customAccent, fontScale, glassEnabled, glassOpacity, authUserId } = get();
    applyDocumentTheme(theme, density, potatoMode, customAccent, fontScale, glassEnabled, glassOpacity);
    set({ theme });
    if (authUserId) void updateMyProfilePatch({ theme_id: theme as BrandThemeId });
  },

  setCustomAccent: (hex) => {
    try {
      if (hex) localStorage.setItem('lc.accent.v3', hex);
      else localStorage.removeItem('lc.accent.v3');
    } catch {}
    const { theme, density, potatoMode, fontScale, glassEnabled, glassOpacity, authUserId } = get();
    applyDocumentTheme(theme, density, potatoMode, hex, fontScale, glassEnabled, glassOpacity);
    set({ customAccent: hex });
    if (authUserId) void updateMyProfilePatch({ accent_hex: hex });
  },

  setDensity: (density) => {
    try { localStorage.setItem('lc.density', density); } catch {}
    const { theme, potatoMode, customAccent, fontScale, glassEnabled, glassOpacity } = get();
    applyDocumentTheme(theme, density, potatoMode, customAccent, fontScale, glassEnabled, glassOpacity);
    set({ density });
  },

  setFontScale: (fontScale) => {
    try { localStorage.setItem('lc.fontScale', String(fontScale)); } catch {}
    const { theme, density, potatoMode, customAccent, glassEnabled, glassOpacity } = get();
    applyDocumentTheme(theme, density, potatoMode, customAccent, fontScale, glassEnabled, glassOpacity);
    set({ fontScale });
  },

  setGlassEnabled: (glassEnabled) => {
    try { localStorage.setItem('lc.glassEnabled', String(glassEnabled)); } catch {}
    const { theme, density, potatoMode, customAccent, fontScale, glassOpacity } = get();
    applyDocumentTheme(theme, density, potatoMode, customAccent, fontScale, glassEnabled, glassOpacity);
    set({ glassEnabled });
  },

  setGlassOpacity: (rawOpacity) => {
    const glassOpacity = clampGlassOpacity(rawOpacity);
    try { localStorage.setItem('lc.glassOpacity', String(glassOpacity)); } catch {}
    const { theme, density, potatoMode, customAccent, fontScale, glassEnabled } = get();
    applyDocumentTheme(theme, density, potatoMode, customAccent, fontScale, glassEnabled, glassOpacity);
    set({ glassOpacity });
  },

  setLanguage: (language) => {
    try { localStorage.setItem('lc.language', language); } catch {}
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
    set({ language });
  },

  setStreamerMode: (streamerMode) => {
    try { localStorage.setItem('lc.streamerMode', String(streamerMode)); } catch {}
    setSfxStreamerMode(streamerMode);
    set({ streamerMode });
  },

  setTimeFormat24h: (timeFormat24h) => {
    try { localStorage.setItem('lc.timeFormat24h', String(timeFormat24h)); } catch {}
    set({ timeFormat24h });
  },

  setDeveloperMode: (developerMode) => {
    try { localStorage.setItem('lc.developerMode', String(developerMode)); } catch {}
    set({ developerMode });
  },

  togglePotatoMode: () => get().setPotatoMode(!get().potatoMode),

  setPotatoMode: (enabled) => {
    try { localStorage.setItem('lc.potato', String(enabled)); } catch {}
    const { theme, density, customAccent, fontScale, glassEnabled, glassOpacity } = get();
    applyDocumentTheme(theme, density, enabled, customAccent, fontScale, glassEnabled, glassOpacity);
    void syncPotatoState(enabled);
    set({ potatoMode: enabled });
    get().addToast(enabled ? 'Potato / Lite Mode enabled' : 'Rich Mode enabled');
  },

  setReducedMotionOverride: (enabled) => {
    try { localStorage.setItem('lc.reducedMotion', String(enabled)); } catch {}
    set({ reducedMotionOverride: enabled });
  },

  setAutoPauseUnfocused: (enabled) => {
    try { localStorage.setItem('lc.autoPauseUnfocused', String(enabled)); } catch {}
    set({ autoPauseUnfocused: enabled });
  },

  setBannerStyle: (bannerStyle) => {
    try { localStorage.setItem('lc.bannerStyle.v3', bannerStyle); } catch {}
    set({ bannerStyle });
    if (get().authUserId) void updateMyProfilePatch({ banner_style: bannerStyle });
  },

  setAvatarFrame: (avatarFrame) => {
    try { localStorage.setItem('lc.avatarFrame.v3', avatarFrame); } catch {}
    set({ avatarFrame });
    if (get().authUserId) void updateMyProfilePatch({ avatar_frame: avatarFrame });
  },

  setChimesEnabled: (enabled) => {
    try { localStorage.setItem('lc.chimes', String(enabled)); } catch {}
    set({ chimesEnabled: enabled });
  },
  setChimesVolume: (vol) => set({ chimesVolume: vol }),
  setDesktopNotifsEnabled: (enabled) => {
    try { localStorage.setItem('lc.desktopNotifs', String(enabled)); } catch {}
    set({ desktopNotifsEnabled: enabled });
  },
  setChannelMuteDefault: (enabled) => {
    try { localStorage.setItem('lc.channelMuteDefault', String(enabled)); } catch {}
    set({ channelMuteDefault: enabled });
  },
  setChannelMuteUntil: (channelId, until) => {
    if (!channelId) return;
    set((s) => {
      const next = { ...s.channelMuteUntil };
      if (until === null || until === 0 || (until !== -1 && until <= Date.now())) {
        delete next[channelId];
      } else {
        next[channelId] = until;
      }
      persistChannelMuteUntil(next);
      return { channelMuteUntil: next };
    });
  },
  isChannelMuted: (channelId) => isChannelMutedAt(get().channelMuteUntil, channelId),
  setMinimizeToTray: (enabled) => {
    try { localStorage.setItem('lc.tray', String(enabled)); } catch {}
    void syncMinimizeToTray(enabled);
    set({ minimizeToTray: enabled });
  },
  setLaunchAtStartup: (enabled) => {
    try { localStorage.setItem('lc.autostart', String(enabled)); } catch {}
    void setAutostartEnabled(enabled).catch(() => {});
    set({ launchAtStartup: enabled });
  },
  setStreamPreset: (preset) => {
    try { localStorage.setItem('lc.streamPreset', preset); } catch {}
    set({ streamPreset: preset });
  },
  setKrispEnabled: (enabled) => {
    try { localStorage.setItem('lc.krisp', String(enabled)); } catch {}
    set({ krispEnabled: enabled });
  },
  setEchoCancellation: (enabled) => {
    try { localStorage.setItem('lc.echoCancel', String(enabled)); } catch {}
    set({ echoCancellation: enabled });
  },
  setStereoMusicMode: (enabled) => {
    try { localStorage.setItem('lc.stereo', String(enabled)); } catch {}
    set({ stereoMusicMode: enabled });
  },
  setInputVolume: (inputVolume) => {
    try { localStorage.setItem('lc.inputVolume', String(inputVolume)); } catch {}
    set({ inputVolume });
  },
  setVoiceMode: (voiceMode) => {
    try { localStorage.setItem('lc.voiceMode', voiceMode); } catch {}
    set({ voiceMode });
  },

  toggleSelfMute: () => {
    const call = get().activeCall;
    if (call) {
      get().toggleMute();
      return;
    }
    const next = !get().selfMuted;
    playChime(next ? 'mute' : 'unmute', get().chimesEnabled, get().chimesVolume);
    set({ selfMuted: next, selfDeafened: next ? get().selfDeafened : false });
    get().pushSelfPresence();
  },

  toggleSelfDeafen: () => {
    const call = get().activeCall;
    if (call) {
      get().toggleDeafen();
      return;
    }
    const next = !get().selfDeafened;
    if (get().chimesEnabled) {
      playSfx(next ? 'deafen' : 'undeafen', { volume: get().chimesVolume });
    }
    set({ selfDeafened: next, selfMuted: next });
    get().pushSelfPresence();
  },

  setDmPermissions: (dmPermissions) => {
    try { localStorage.setItem('lc.dmPerm', dmPermissions); } catch {}
    set({ dmPermissions });
  },
  setActivityVisible: (activityVisible) => {
    try { localStorage.setItem('lc.activityVis', String(activityVisible)); } catch {}
    set({ activityVisible });
  },
  applyHotkeys: async (ptt, mute, deafen) => {
    try {
      localStorage.setItem('lc.pttKey', ptt);
      localStorage.setItem('lc.muteKey', mute);
      localStorage.setItem('lc.deafenKey', deafen);
    } catch {}
    await setGlobalHotkeys(ptt, mute, deafen);
    set({ pttKey: ptt, muteKey: mute, deafenKey: deafen });
  },
  disableHotkeys: async () => { await clearGlobalHotkeys(); },
  setPttActive: (pttActive) => set({ pttActive }),

  setUserStatus: (incomingStatus) => {
    const isInvisible = incomingStatus === 'invisible' || incomingStatus === 'offline';
    const mappedPreferred: 'online' | 'idle' | 'dnd' | 'invisible' = isInvisible ? 'invisible' : incomingStatus;
    const nextStatus: UserStatus = isInvisible ? 'offline' : incomingStatus;
    setSfxDndActive(nextStatus === 'dnd');
    set((s) => ({
      userStatus: nextStatus,
      remoteProfile: s.remoteProfile ? { ...s.remoteProfile, preferred_status: mappedPreferred } : null,
    }));
    if (get().authUserId) {
      void updateMyProfilePatch({ preferred_status: mappedPreferred });
      get().pushSelfPresence();
    }
  },
  // Transient Auto-Idle updates presence/UI ONLY — NEVER overwrites saved preferred_status in Supabase!
  setTransientIdle: (idle) => {
    const st = get();
    if (idle) {
      if (st.userStatus !== 'online') return;
      set({ userStatus: 'idle' });
      if (st.authUserId) st.pushSelfPresence();
    } else {
      if (st.userStatus !== 'idle') return;
      if (st.remoteProfile?.preferred_status === 'idle') return;
      set({ userStatus: 'online' });
      if (st.authUserId) st.pushSelfPresence();
    }
  },
  setCustomStatusText: (customStatusText) => {
    set({ customStatusText });
    if (get().authUserId) {
      void updateMyProfilePatch({ custom_status: customStatusText });
      get().pushSelfPresence();
    }
  },

  pushSelfPresence: () => {
    const payload = buildSelfPresencePayload(get());
    if (!payload) return;
    realtimeManager.updatePresence(payload);
  },

  applyPresenceMap: (presenceByUserId) =>
    set((s) => {
      // Skip state update when no meaningful presence field changed (eliminates Lobby avatar flicker!)
      const prevKeys = Object.keys(s.presenceByUserId);
      const nextKeys = Object.keys(presenceByUserId);
      if (prevKeys.length === nextKeys.length) {
        let identical = true;
        for (const k of nextKeys) {
          const a = s.presenceByUserId[k] as PresenceEntryWithVoice | undefined;
          const b = presenceByUserId[k] as PresenceEntryWithVoice | undefined;
          if (!a || !b) {
            identical = false;
            break;
          }
          if (
            a.status !== b.status ||
            (a.customStatus ?? '') !== (b.customStatus ?? '') ||
            (a.voiceChannelId ?? null) !== (b.voiceChannelId ?? null) ||
            Boolean(a.muted) !== Boolean(b.muted) ||
            Boolean(a.deafened) !== Boolean(b.deafened) ||
            Boolean(a.streaming) !== Boolean(b.streaming) ||
            Boolean(a.camera) !== Boolean(b.camera) ||
            Boolean(a.speaking) !== Boolean(b.speaking) ||
            (a.watchingStreamOf ?? null) !== (b.watchingStreamOf ?? null)
          ) {
            identical = false;
            break;
          }
        }
        if (identical) return s;
      }

      const prevOccupied = new Set<string>();
      for (const p of Object.values(s.presenceByUserId)) {
        if (p.status !== 'offline' && p.voiceChannelId) prevOccupied.add(p.voiceChannelId);
      }
      if (s.activeCall?.channelId) prevOccupied.add(s.activeCall.channelId);

      const nowOccupied = new Set<string>();
      const nextStarted: Record<string, number> = { ...s.voiceRoomStartedAtByChannel };

      for (const p of Object.values(presenceByUserId)) {
        if (p.status === 'offline' || !p.voiceChannelId) continue;
        const vcId = p.voiceChannelId;
        nowOccupied.add(vcId);
        const jt = (p as PresenceEntryWithVoice).voiceJoinedAt;
        if (typeof jt === 'number' && Number.isFinite(jt) && jt > 0) {
          const curMin = nextStarted[vcId];
          nextStarted[vcId] = curMin !== undefined ? Math.min(curMin, jt) : jt;
        }
      }

      if (s.activeCall?.channelId) {
        const vcId = s.activeCall.channelId;
        nowOccupied.add(vcId);
        const fallback = nextStarted[vcId] ?? s.activeCall.joinedAt;
        nextStarted[vcId] = Math.min(fallback, s.activeCall.joinedAt);
      }

      // Clear room start time only once a previously occupied channel becomes completely empty.
      for (const vcId of prevOccupied) {
        if (!nowOccupied.has(vcId)) {
          delete nextStarted[vcId];
        }
      }

      return {
        presenceByUserId,
        voiceRoomStartedAtByChannel: nextStarted,
      };
    }),

  syncAuthSession: async (userId) => {
    if (!userId) {
      const prevLightbox = get().lightboxAttachment;
      if (prevLightbox?.url.startsWith('blob:')) {
        URL.revokeObjectURL(prevLightbox.url);
      }
      realtimeManager.disposeAll();
      useVoiceStore.getState().reset();
      void clearLocalCaches().catch(() => {});
      lastNavRestoredForUser = null;
      set({
        authReady: true,
        authUserId: null,
        remoteProfile: null,
        servers: [],
        channels: [],
        serverOwners: {},
        serverMembersById: {},
        dms: [],
        friends: [],
        usersById: {},
        presenceByUserId: {},
        voiceRoomStartedAtByChannel: {},
        messagesByChannel: {},
        bookmarks: [],
        lightboxAttachment: null,
        activeThreadMessage: null,
        incomingCall: null,
        groupDmModalOpen: false,
        groupDmSettingsOpen: false,
        createServerModalOpen: false,
        eventsModalOpen: false,
        xpLeaderboardOpen: false,
        quickSearchOpen: false,
        serverAdminOpen: false,
        settingsOpen: false,
        soundboardOpen: false,
        authModalOpen: false,
        onboardingOpen: false,
        profilePopoverUserId: null,
        callPanelOpen: false,
        callPopoutOpen: false,
        pingPopoverOpen: false,
        replyTarget: null,
        jumpMessageId: null,
        unreadClearedChannels: {},
        navHistory: [],
        navHistoryIndex: -1,
        ongoingCallsByChannel: {},
        activeServerId: '',
        activeChannelId: '',
        activeDmId: null,
        activeVoiceViewChannelId: null,
        activeCall: null,
        activeSpeakers: [],
        typingByChannel: {},
        typingUsers: [],
        userStatus: 'online',
        customStatusText: '',
        viewMode: 'dms',
      });
      setSfxDndActive(false);
      if (typingSweepTimer !== null) {
        window.clearTimeout(typingSweepTimer);
        typingSweepTimer = null;
      }
      return;
    }

    if (typingSweepTimer !== null) {
      window.clearTimeout(typingSweepTimer);
      typingSweepTimer = null;
    }
    set({ authReady: true, authUserId: userId, authNotice: null, typingByChannel: {}, typingUsers: [] });
    const [profile, remoteBookmarks] = await Promise.all([
      fetchMyProfile(),
      fetchRemoteBookmarks(),
    ]);

    if (get().authUserId !== userId) return;

    if (profile) {
      const nextTheme = normalizeTheme(profile.theme_id);
      const nextBanner = normalizeBanner(profile.banner_style);
      const nextFrame = normalizeFrame(profile.avatar_frame);
      const st = get();
      const nextStatus: UserStatus = profile.preferred_status === 'invisible' ? 'offline' : profile.preferred_status;
      setSfxDndActive(nextStatus === 'dnd');
      applyDocumentTheme(
        nextTheme,
        st.density,
        st.potatoMode,
        profile.accent_hex ?? st.customAccent,
        st.fontScale,
        st.glassEnabled,
        st.glassOpacity,
      );
      const selfUser: UserProfile = {
        id: profile.id,
        username: profile.username,
        friendCode: profile.friend_code,
        displayName: profile.display_name || profile.username,
        initials: (profile.display_name || profile.username).trim().slice(0, 2).toUpperCase(),
        avatarUrl: profile.avatar_url,
        avatarColor: '#4F7DF3',
        bannerUrl: profile.banner_url,
        bannerColor: profile.banner_color || '#1E2028',
        bannerStyle: nextBanner,
        avatarFrame: nextFrame,
        status: nextStatus,
        customStatus: profile.custom_status || undefined,
        pronouns: profile.pronouns || undefined,
        bio: profile.bio || '',
      };
      set((prev) => ({
        remoteProfile: profile,
        theme: nextTheme,
        bannerStyle: nextBanner,
        avatarFrame: nextFrame,
        customAccent: profile.accent_hex ?? prev.customAccent,
        customStatusText: profile.custom_status ?? '',
        userStatus: nextStatus,
        usersById: { ...prev.usersById, [selfUser.id]: mergeUserProfile(prev.usersById[selfUser.id], selfUser) },
      }));
    }

    if (remoteBookmarks) {
      set({ bookmarks: remoteBookmarks });
      for (const bm of remoteBookmarks) {
        void dbUpsertBookmark(
          {
            id: bm.id,
            user_id: userId,
            message_id: bm.messageId ?? null,
            channel_id: bm.channelId ?? null,
            note_text: bm.noteText,
            snippet: bm.snippet,
            created_at: bm.createdAt,
          },
          userId,
        ).catch(() => {});
      }
    } else {
      await get().loadBookmarks();
    }
    await get().refreshWorkspace();
  },

  refreshWorkspace: async () => {
    const uid = get().authUserId;
    if (!uid) return;
    const serverUrl = getEffectiveServerConfig()?.supabaseUrl ?? null;
    const [ws, dmRes, friends, remoteReadStates] = await Promise.all([
      fetchRemoteServersAndChannels(),
      fetchDmThreadsRemote(),
      fetchFriendshipsRemote(),
      fetchReadStatesRemote(),
    ]);
    if (get().authUserId !== uid) return;

    // Monotonic MAX merge of local + remote read states so seen channels/DMs NEVER reset to red on reopen
    const mergedReadStates = mergeReadStateMaps(
      loadLocalReadStates(serverUrl, uid),
      remoteReadStates,
    );
    const persistedCleared: Record<string, boolean> = { ...get().unreadClearedChannels };
    for (const [chId, rs] of Object.entries(mergedReadStates)) {
      if (rs.explicitlyUnread) {
        persistedCleared[chId] = false;
      } else if (rs.lastReadAt > 0) {
        persistedCleared[chId] = true;
      }
    }

    const nextUsers: Record<string, UserProfile> = { ...get().usersById };
    const savedNav = lastNavRestoredForUser !== uid ? loadLastNav(uid) : null;
    if (lastNavRestoredForUser !== uid) lastNavRestoredForUser = uid;

    if (ws) {
      for (const memList of Object.values(ws.serverMembers)) {
        for (const u of memList) {
          nextUsers[u.id] = mergeUserProfile(nextUsers[u.id], u);
        }
      }
      const preferredSrv = savedNav?.serverId || get().activeServerId;
      const nextSrv = ws.servers.find((s) => s.id === preferredSrv)?.id ?? ws.servers[0]?.id ?? '';
      const preferredCh = savedNav?.channelId || get().activeChannelId;
      const nextCh =
        ws.channels.find((c) => c.id === preferredCh && c.serverId === nextSrv)?.id ??
        ws.channels.find((c) => c.serverId === nextSrv && c.kind !== 'voice' && c.kind !== 'stage')?.id ??
        '';
      const nextViewMode: ViewMode =
        savedNav?.viewMode === 'servers' && nextSrv
          ? 'servers'
          : savedNav?.viewMode === 'dms'
            ? 'dms'
            : get().viewMode;

      const reconciledChannels = ws.channels.map((c) => {
        const rs = mergedReadStates[c.id];
        const msgs = get().messagesByChannel[c.id];
        const tail = msgs && msgs.length > 0 ? msgs[msgs.length - 1] : undefined;
        const resolved = resolveChannelUnread({
          remoteUnread: c.unread ?? 0,
          lastMessageAtMs: tail?.timestamp ?? null,
          lastMessageId: tail?.id ?? null,
          readState: rs,
        });
        return resolved === (c.unread ?? 0) ? c : { ...c, unread: resolved, mentions: resolved === 0 ? 0 : c.mentions };
      });

      set({
        servers: ws.servers,
        channels: reconciledChannels,
        serverOwners: ws.serverOwners,
        serverMembersById: ws.serverMembers,
        activeServerId: nextSrv,
        activeChannelId: nextCh,
        viewMode: nextViewMode,
        unreadClearedChannels: persistedCleared,
      });

      if (nextViewMode === 'servers' && nextCh && isUuid(nextCh)) {
        void get().loadChannelHistory(nextCh);
      }
    }

    if (dmRes) {
      for (const [pid, prof] of Object.entries(dmRes.profiles)) {
        nextUsers[pid] = mergeUserProfile(nextUsers[pid], prof);
      }
      const nextDmId =
        savedNav?.dmId && dmRes.dms.some((d) => d.id === savedNav.dmId)
          ? savedNav.dmId
          : get().activeDmId && dmRes.dms.some((d) => d.id === get().activeDmId)
            ? get().activeDmId
            : null;
      const reconciledDms = dmRes.dms.map((d) => {
        const rs = mergedReadStates[d.id];
        const msgs = get().messagesByChannel[d.id];
        const tail = msgs && msgs.length > 0 ? msgs[msgs.length - 1] : undefined;
        const resolved = resolveChannelUnread({
          remoteUnread: d.unread ?? 0,
          lastMessageAtMs: tail?.timestamp ?? null,
          lastMessageId: tail?.id ?? null,
          readState: rs,
        });
        return resolved === d.unread ? d : { ...d, unread: resolved };
      });
      set({ dms: reconciledDms, activeDmId: nextDmId, unreadClearedChannels: persistedCleared });
      if (savedNav?.viewMode === 'dms' && nextDmId && isUuid(nextDmId)) {
        void get().loadChannelHistory(nextDmId);
      }
    }

    if (friends) {
      for (const f of friends) {
        nextUsers[f.user.id] = mergeUserProfile(nextUsers[f.user.id], f.user);
      }
      set({ friends });
    }

    set({ usersById: nextUsers });

    // Best-effort seed of active voice session start timestamps from public.voice_sessions.
    try {
      const sb = getSupabase();
      if (sb) {
        const { data: sessionRows, error: sessionErr } = await sb
          .from('voice_sessions')
          .select('room_name,joined_at')
          .is('left_at', null);
        if (!sessionErr && Array.isArray(sessionRows) && sessionRows.length > 0 && get().authUserId === uid) {
          const now = Date.now();
          const maxAgeMs = 2 * 60 * 60 * 1000;
          set((cur) => {
            const occupiedChannels = new Set<string>();
            for (const p of Object.values(cur.presenceByUserId)) {
              if (p.status !== 'offline' && p.voiceChannelId) {
                occupiedChannels.add(p.voiceChannelId);
              }
            }
            const nextStarted = { ...cur.voiceRoomStartedAtByChannel };
            let changed = false;
            for (const row of sessionRows as { room_name?: string | null; joined_at?: string | null }[]) {
              const rawRoom = typeof row.room_name === 'string' ? row.room_name : '';
              if (!rawRoom || !row.joined_at) continue;
              const chId = rawRoom.replace(/^(srv_vc_|dm_)/, '');
              if (!chId || !occupiedChannels.has(chId)) continue;
              const ts = Date.parse(row.joined_at);
              if (!Number.isFinite(ts) || ts <= 0 || ts > now || now - ts > maxAgeMs) continue;
              const prev = nextStarted[chId];
              if (prev === undefined || ts < prev) {
                nextStarted[chId] = ts;
                changed = true;
              }
            }
            return changed ? { voiceRoomStartedAtByChannel: nextStarted } : {};
          });
        }
      }
    } catch {
      // RLS or empty table is safe to ignore; presence still tracks live room start times.
    }
  },

  loadChannelHistory: async (channelId) => {
    const uid = get().authUserId;
    if (!uid || !isUuid(channelId)) return;

    // Hydrate user-scoped SQLite cache first when empty for instant offline/cold display
    if (!get().messagesByChannel[channelId]?.length) {
      try {
        const cached = await dbGetMessages(channelId, null, 80, uid);
        if (cached.length > 0 && get().authUserId === uid && !get().messagesByChannel[channelId]?.length) {
          const hydrated = cached.slice().reverse().map(fromCachedMessageDto);
          set((s) => ({
            messagesByChannel: { ...s.messagesByChannel, [channelId]: hydrated },
          }));
        }
      } catch {}
    }

    const res = await fetchRemoteMessages(channelId, 100);
    if (!res || get().authUserId !== uid) return;

    void dbUpsertMessages(res.messages.map((m) => toCachedMessageDto(m, uid)), uid).catch(() => {});

    set((s) => {
      const mergedUsers: Record<string, UserProfile> = { ...s.usersById };
      for (const [id, prof] of Object.entries(res.authors)) {
        mergedUsers[id] = mergeUserProfile(mergedUsers[id], prof);
      }
      return {
        usersById: mergedUsers,
        messagesByChannel: { ...s.messagesByChannel, [channelId]: capMessages(res.messages) },
      };
    });

    // Persist exact latest read message ID once history finishes loading for the currently open room,
    // so reopening the app or rejoining a channel never resurrects already-seen red unread badges.
    const latest = res.messages[res.messages.length - 1];
    if (latest && isUuid(latest.id)) {
      const cur = get();
      const isActiveRoom =
        (cur.viewMode === 'servers' && cur.activeChannelId === channelId) ||
        (cur.viewMode === 'dms' && cur.activeDmId === channelId) ||
        Boolean(cur.unreadClearedChannels[channelId]);
      if (isActiveRoom) {
        void markChannelReadRemote(channelId, latest.id);
      }
    }
  },

  createLiveServer: async (name, description = '') => {
    const id = await createServerRemote(name, description);
    if (id) {
      await get().refreshWorkspace();
      get().selectServer(id);
    }
    return id;
  },

  redeemLiveInvite: async (code) => {
    const id = await redeemInviteRemote(code);
    await get().refreshWorkspace();
    get().selectServer(id);
    return id;
  },

  createLiveDmOrGroup: async (name, memberIds, isGroup) => {
    const id = await createDmOrGroupRemote(name, memberIds, isGroup);
    if (id) {
      await get().refreshWorkspace();
      get().selectDm(id);
    }
    return id;
  },

  leaveGroupDm: async (channelId) => {
    const ok = await leaveGroupDmRemote(channelId);
    if (ok) {
      if (get().activeCall?.channelId === channelId) get().leaveCall();
      set({ activeDmId: null, activeVoiceViewChannelId: null });
      await get().refreshWorkspace();
      get().addToast('Left group chat');
    }
    return ok;
  },

  renameGroupDm: async (channelId, name) => {
    const ok = await renameGroupDmRemote(channelId, name);
    if (ok) await get().refreshWorkspace();
    return ok;
  },

  acceptFriend: async (userId) => {
    if (!get().authUserId) return false;
    const ok = await updateFriendshipStatusRemote(userId, 'accepted');
    if (ok) await get().refreshWorkspace();
    return ok;
  },

  removeOrDeclineFriend: async (userId) => {
    if (!get().authUserId) return false;
    const ok = await removeFriendshipRemote(userId);
    if (ok) await get().refreshWorkspace();
    return ok;
  },

  blockFriend: async (userId) => {
    if (!get().authUserId) return false;
    const ok = await updateFriendshipStatusRemote(userId, 'blocked');
    if (ok) await get().refreshWorkspace();
    return ok;
  },

  unblockFriend: async (userId) => {
    if (!get().authUserId) return false;
    const ok = await removeFriendshipRemote(userId);
    if (ok) await get().refreshWorkspace();
    return ok;
  },

  appendRemoteMessage: (msg) => {
    set((s) => {
      const existing = s.messagesByChannel[msg.channelId] ?? [];
      if (existing.some((m) => m.id === msg.id)) return s;
      return {
        messagesByChannel: {
          ...s.messagesByChannel,
          [msg.channelId]: capMessages([...existing, msg]),
        },
      };
    });
  },

  applyRemoteMessageEvent: (rec, eventType) => {
    const id = rec.id as string | undefined;
    const channelId = rec.channel_id as string | undefined;
    if (!id || !channelId) return;

    // Never leak thread replies into the main channel stream
    if (
      rec.thread_parent_id !== null &&
      rec.thread_parent_id !== undefined &&
      rec.thread_parent_id !== ''
    ) {
      return;
    }

    const st = get();
    const uid = st.authUserId;

    if (eventType === 'UPDATE' && rec.deleted_at) {
      set((s) => ({
        messagesByChannel: {
          ...s.messagesByChannel,
          [channelId]: (s.messagesByChannel[channelId] ?? []).filter((m) => m.id !== id),
        },
      }));
      if (uid) void dbDeleteMessage(id, uid).catch(() => {});
      return;
    }

    const rawAttachments = Array.isArray(rec.attachments) ? (rec.attachments as { name?: string }[]) : undefined;
    const replyToId = typeof rec.reply_to_id === 'string' && rec.reply_to_id ? rec.reply_to_id : null;
    const resolveReply = (): ChatMessage['replyTo'] => {
      if (!replyToId) return undefined;
      const target = (st.messagesByChannel[channelId] ?? []).find((m) => m.id === replyToId);
      if (target) {
        return {
          messageId: replyToId,
          authorName: st.usersById[target.authorId]?.displayName || 'Member',
          snippet: target.content.slice(0, 90),
        };
      }
      return { messageId: replyToId, authorName: 'Message', snippet: '' };
    };

    if (eventType === 'UPDATE') {
      set((s) => ({
        messagesByChannel: {
          ...s.messagesByChannel,
          [channelId]: (s.messagesByChannel[channelId] ?? []).map((m) =>
            m.id === id
              ? {
                  ...m,
                  content: typeof rec.content === 'string' ? rec.content : m.content,
                  isPinned: typeof rec.is_pinned === 'boolean' ? rec.is_pinned : m.isPinned,
                  isEdited: Boolean(rec.edited_at) || m.isEdited,
                  replyTo: m.replyTo ?? resolveReply(),
                  attachmentsJson: rawAttachments ?? m.attachmentsJson,
                  hasAttachment: rawAttachments ? rawAttachments.length > 0 : m.hasAttachment,
                  attachmentName: rawAttachments ? rawAttachments[0]?.name : m.attachmentName,
                  threadParentId: null,
                }
              : m,
          ),
        },
      }));
      return;
    }

    if (eventType === 'INSERT' && typeof rec.content === 'string' && typeof rec.author_id === 'string') {
      const d = typeof rec.created_at === 'string' ? new Date(rec.created_at) : new Date();
      const mentioned = rec.author_id !== uid && isContentMentioningSelf(rec.content, st.remoteProfile);
      const nextMsg: ChatMessage = {
        id,
        channelId,
        authorId: rec.author_id,
        content: rec.content,
        timestamp: d.getTime(),
        timeLabel: formatTimeLabel(d, st.timeFormat24h),
        dateLabel: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        isPinned: Boolean(rec.is_pinned),
        isEdited: Boolean(rec.edited_at),
        hasMention: mentioned,
        replyTo: resolveReply(),
        hasAttachment: Boolean(rawAttachments && rawAttachments.length > 0),
        attachmentName: rawAttachments?.[0]?.name,
        attachmentsJson: rawAttachments && rawAttachments.length > 0 ? rawAttachments : undefined,
        threadParentId: null,
      };
      get().appendRemoteMessage(nextMsg);
      if (uid) {
        void dbUpsertMessages([toCachedMessageDto(nextMsg, uid)], uid).catch(() => {});
        const focusedRoom =
          st.activeVoiceViewChannelId || (st.viewMode === 'dms' ? st.activeDmId : st.activeChannelId);
        const docFocused = typeof document === 'undefined' || (!document.hidden && document.hasFocus());
        if (focusedRoom === channelId && docFocused) {
          persistChannelReadLocal(
            getEffectiveServerConfig()?.supabaseUrl ?? null,
            uid,
            channelId,
            nextMsg.id,
            nextMsg.timestamp,
          );
          if (isUuid(channelId)) void markChannelReadRemote(channelId, nextMsg.id);
        }
      }

      const isDm = st.dms.some((dm) => dm.id === channelId);
      const isHidden = typeof document !== 'undefined' && document.hidden;
      const isMutedChannel = isChannelMutedAt(st.channelMuteUntil, channelId);
      if (
        rec.author_id !== uid &&
        (isDm || mentioned) &&
        isHidden &&
        !isMutedChannel &&
        !st.streamerMode &&
        st.desktopNotifsEnabled &&
        st.userStatus !== 'dnd'
      ) {
        const authorName = st.usersById[rec.author_id]?.displayName || 'New message';
        const chName = st.channels.find((c) => c.id === channelId)?.name;
        const title = isDm ? authorName : `${authorName} in #${chName || 'channel'}`;
        const body = rec.content.slice(0, 140) || (nextMsg.hasAttachment ? `Sent ${nextMsg.attachmentName || 'an attachment'}` : 'New message');
        void sendNativeNotification(title, body);
      }
    }
  },

  registerTypingUser: (name, channelId) => {
    const clean = name.trim();
    if (!clean) return;
    const now = Date.now();
    const st = get();
    const targetRoom = channelId ?? resolveActiveRoomId(st);
    if (!targetRoom) return;
    const existingRoom = st.typingByChannel[targetRoom] ?? {};
    const mergedMap: Record<string, Record<string, number>> = {
      ...st.typingByChannel,
      [targetRoom]: { ...existingRoom, [clean]: now + TYPING_TTL_MS },
    };
    const { nextMap, soonestExpiry } = pruneTypingMap(mergedMap, now);
    const activeRoom = resolveActiveRoomId(st);
    set({
      typingByChannel: nextMap,
      typingUsers: getActiveTypingNames(nextMap, activeRoom, now),
    });
    const runSweep = () => {
      const curr = get();
      const t = Date.now();
      const pruned = pruneTypingMap(curr.typingByChannel, t);
      if (pruned.changed) {
        const room = resolveActiveRoomId(curr);
        set({
          typingByChannel: pruned.nextMap,
          typingUsers: getActiveTypingNames(pruned.nextMap, room, t),
        });
      }
      scheduleTypingSweep(pruned.soonestExpiry, runSweep);
    };
    scheduleTypingSweep(soonestExpiry, runSweep);
  },

  removeTypingUser: (channelId, name) => {
    if (!channelId || !name) return;
    const st = get();
    const existingRoom = st.typingByChannel[channelId];
    if (!existingRoom || !(name in existingRoom)) return;
    const nextRoom = { ...existingRoom };
    delete nextRoom[name];
    const nextMap = { ...st.typingByChannel };
    if (Object.keys(nextRoom).length > 0) nextMap[channelId] = nextRoom;
    else delete nextMap[channelId];
    const activeRoom = resolveActiveRoomId(st);
    set({
      typingByChannel: nextMap,
      typingUsers: getActiveTypingNames(nextMap, activeRoom),
    });
  },

  setTypingUsers: (typingUsers) => {
    if (typingUsers.length > 0) {
      const room = resolveActiveRoomId(get());
      for (const label of typingUsers) {
        get().registerTypingUser(label, room);
      }
      return;
    }
    const now = Date.now();
    const st = get();
    const { nextMap, changed, soonestExpiry } = pruneTypingMap(st.typingByChannel, now);
    if (changed) {
      const room = resolveActiveRoomId(st);
      set({
        typingByChannel: nextMap,
        typingUsers: getActiveTypingNames(nextMap, room, now),
      });
    }
    if (soonestExpiry !== null) {
      scheduleTypingSweep(soonestExpiry, () => get().setTypingUsers([]));
    }
  },

  sendMessage: (channelId, content, poll) => {
    const trimmed = content.trim();
    const uid = get().authUserId;
    if (!uid || !isUuid(channelId) || (!trimmed && !poll)) return;

    const now = new Date();
    const timeLabel = formatTimeLabel(now, get().timeFormat24h);
    const dateLabel = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const reply = get().replyTarget;
    const tempId = `m-tmp-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`;
    const newMsg: ChatMessage = {
      id: tempId,
      channelId,
      authorId: uid,
      content: trimmed.slice(0, 4000),
      timestamp: now.getTime(),
      timeLabel,
      dateLabel,
      poll,
      replyTo: reply
        ? {
            messageId: reply.id,
            authorName: get().usersById[reply.authorId]?.displayName ?? 'Member',
            snippet: reply.content.slice(0, 90),
          }
        : undefined,
    };

    set((s) => ({
      replyTarget: null,
      messagesByChannel: {
        ...s.messagesByChannel,
        [channelId]: capMessages([...(s.messagesByChannel[channelId] ?? []), newMsg]),
      },
    }));

    if (poll) {
      void createPollRemote(channelId, poll)
        .then((saved) => {
          if (!saved) {
            get().addToast('Could not create poll.');
            set((s) => ({
              messagesByChannel: {
                ...s.messagesByChannel,
                [channelId]: (s.messagesByChannel[channelId] ?? []).filter((m) => m.id !== tempId),
              },
            }));
            return;
          }
          set((s) => ({
            messagesByChannel: {
              ...s.messagesByChannel,
              [channelId]: (s.messagesByChannel[channelId] ?? []).map((m) => (m.id === tempId ? saved.message : m)),
            },
          }));
        })
        .catch(() => {
          get().addToast('Could not create poll.');
          set((s) => ({
            messagesByChannel: {
              ...s.messagesByChannel,
              [channelId]: (s.messagesByChannel[channelId] ?? []).filter((m) => m.id !== tempId),
            },
          }));
        });
    } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
      void enqueueOfflineMessage(channelId, trimmed, uid, tempId).then(async () => {
        const q = await listOfflineOutbox(uid);
        useOfflineStore.getState().setOutboxCount(q.length);
      });
      get().addToast('Queued offline — will auto-send when back online.');
    } else {
      const dmItem = get().dms.find((d) => d.id === channelId && !d.isGroup && d.otherUserId);
      const sendTask = dmItem?.otherUserId
        ? maybeEncryptOutgoingDm(uid, channelId, dmItem.otherUserId, trimmed).then(
            async (enc) => {
              if (enc.missingPeerKey) {
                get().addToast('Peer E2EE key missing — sent standard TLS message.');
              }
              return insertRemoteMessage(channelId, enc.content, { replyToId: reply?.id });
            },
          )
        : insertRemoteMessage(channelId, trimmed, { replyToId: reply?.id });

      void sendTask
        .then((saved) => {
          if (!saved) {
            get().addToast('Message failed to send (check permissions or timeout).');
            set((s) => ({
              messagesByChannel: {
                ...s.messagesByChannel,
                [channelId]: (s.messagesByChannel[channelId] ?? []).filter((m) => m.id !== tempId),
              },
            }));
            return;
          }
          // Preserve plaintext locally for sender when outgoing payload was E2EE-encrypted
          const finalMsg: ChatMessage = {
            ...saved,
            content: dmItem?.otherUserId && saved.content.startsWith('lc_e2ee:v1:') ? newMsg.content : saved.content,
            replyTo: saved.replyTo ?? newMsg.replyTo,
          };
          if (!saved.content.startsWith('lc_e2ee:v1:')) {
            void dbUpsertMessages([toCachedMessageDto(finalMsg, uid)], uid).catch(() => {});
          }
          set((s) => ({
            messagesByChannel: {
              ...s.messagesByChannel,
              [channelId]: (s.messagesByChannel[channelId] ?? [])
                .filter((m) => m.id !== saved.id)
                .map((m) => (m.id === tempId ? finalMsg : m)),
            },
          }));
        })
        .catch(() => {
          get().addToast('Message failed to send (check connection or permissions).');
          set((s) => ({
            messagesByChannel: {
              ...s.messagesByChannel,
              [channelId]: (s.messagesByChannel[channelId] ?? []).filter((m) => m.id !== tempId),
            },
          }));
        });
    }
  },

  editMessage: (channelId, messageId, content) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    const prevMsg = (get().messagesByChannel[channelId] ?? []).find((m) => m.id === messageId);
    if (!prevMsg) return;
    const uid = get().authUserId;
    set((s) => {
      const list = s.messagesByChannel[channelId];
      if (!list) return s;
      return {
        messagesByChannel: {
          ...s.messagesByChannel,
          [channelId]: list.map((m) =>
            m.id === messageId ? { ...m, content: trimmed.slice(0, 4000), isEdited: true } : m,
          ),
        },
      };
    });
    if (messageId.startsWith('m-tmp-')) {
      void editOfflineOutbox(messageId, trimmed.slice(0, 4000), uid ?? '');
      return;
    }
    if (uid && isUuid(messageId)) {
      const rollback = () => {
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channelId]: (s.messagesByChannel[channelId] ?? []).map((m) =>
              m.id === messageId ? { ...m, content: prevMsg.content, isEdited: prevMsg.isEdited } : m,
            ),
          },
        }));
        get().addToast('Failed to edit message.');
      };
      void updateRemoteMessage(messageId, trimmed).then((ok) => {
        if (!ok) rollback();
      }).catch(rollback);
    }
  },

  deleteMessage: (channelId, messageId) => {
    const prevList = get().messagesByChannel[channelId] ?? [];
    const prevIndex = prevList.findIndex((m) => m.id === messageId);
    const prevMsg = prevIndex >= 0 ? prevList[prevIndex] : null;
    const uid = get().authUserId;
    set((s) => ({
      messagesByChannel: {
        ...s.messagesByChannel,
        [channelId]: (s.messagesByChannel[channelId] ?? []).filter((m) => m.id !== messageId),
      },
    }));
    if (messageId.startsWith('m-tmp-')) {
      void removeOfflineOutbox(messageId, uid ?? '').then(async () => {
        const q = await listOfflineOutbox(uid ?? '');
        useOfflineStore.getState().setOutboxCount(q.length);
      });
      return;
    }
    if (uid && isUuid(messageId)) {
      const rollback = () => {
        if (!prevMsg) return;
        set((s) => {
          const curr = s.messagesByChannel[channelId] ?? [];
          if (curr.some((m) => m.id === prevMsg.id)) return s;
          const next = [...curr];
          next.splice(Math.min(Math.max(0, prevIndex), next.length), 0, prevMsg);
          return { messagesByChannel: { ...s.messagesByChannel, [channelId]: next } };
        });
        get().addToast('Failed to delete message.');
      };
      void deleteRemoteMessage(messageId).then((ok) => {
        if (ok) void dbDeleteMessage(messageId, uid).catch(() => {});
        else rollback();
      }).catch(rollback);
    }
  },

  setReplyTarget: (replyTarget) => set({ replyTarget }),
  setJumpMessageId: (jumpMessageId) => set({ jumpMessageId }),

  toggleReaction: (channelId, messageId, emoji) => {
    const prevMsg = (get().messagesByChannel[channelId] ?? []).find((m) => m.id === messageId);
    if (!prevMsg) return;
    const prevReactions = prevMsg.reactions ? prevMsg.reactions.map((r) => ({ ...r })) : undefined;
    const uid = get().authUserId;
    let added = false;
    set((s) => {
      const list = s.messagesByChannel[channelId];
      if (!list) return s;
      const next = list.map((m) => {
        if (m.id !== messageId) return m;
        const existing = m.reactions ? [...m.reactions] : [];
        const idx = existing.findIndex((r) => r.emoji === emoji);
        if (idx >= 0) {
          const item = existing[idx];
          if (item.reacted) {
            added = false;
            if (item.count <= 1) existing.splice(idx, 1);
            else existing[idx] = { ...item, count: item.count - 1, reacted: false };
          } else {
            added = true;
            existing[idx] = { ...item, count: item.count + 1, reacted: true };
          }
        } else {
          added = true;
          existing.push({ emoji, count: 1, reacted: true });
        }
        return { ...m, reactions: existing };
      });
      return { messagesByChannel: { ...s.messagesByChannel, [channelId]: next } };
    });
    if (uid && isUuid(messageId)) {
      const rollback = () => {
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channelId]: (s.messagesByChannel[channelId] ?? []).map((m) =>
              m.id === messageId ? { ...m, reactions: prevReactions } : m,
            ),
          },
        }));
        get().addToast('Failed to update reaction.');
      };
      void setRemoteReaction(messageId, emoji, added).then((ok) => {
        if (!ok) rollback();
      }).catch(rollback);
    }
  },

  togglePin: (channelId, messageId) => {
    const prevMsg = (get().messagesByChannel[channelId] ?? []).find((m) => m.id === messageId);
    if (!prevMsg) return;
    const prevPinned = Boolean(prevMsg.isPinned);
    const nextPinned = !prevPinned;
    const uid = get().authUserId;
    set((s) => {
      const list = s.messagesByChannel[channelId];
      if (!list) return s;
      return {
        messagesByChannel: {
          ...s.messagesByChannel,
          [channelId]: list.map((m) => (m.id === messageId ? { ...m, isPinned: nextPinned } : m)),
        },
      };
    });
    if (uid && isUuid(messageId)) {
      const rollback = () => {
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channelId]: (s.messagesByChannel[channelId] ?? []).map((m) =>
              m.id === messageId ? { ...m, isPinned: prevPinned } : m,
            ),
          },
        }));
        get().addToast('Failed to update pin status.');
      };
      void toggleRemotePin(messageId, nextPinned).then((ok) => {
        if (!ok) rollback();
      }).catch(rollback);
    }
  },

  votePoll: (channelId, messageId, optionId) => {
    const prevMsg = (get().messagesByChannel[channelId] ?? []).find((m) => m.id === messageId);
    if (!prevMsg?.poll) return;
    const prevPoll: PollData = {
      ...prevMsg.poll,
      options: prevMsg.poll.options.map((o) => ({ ...o })),
    };
    const allowMulti = Boolean(prevPoll.allowMultiple);
    const previousOptionIds = !allowMulti
      ? prevPoll.options.filter((o) => o.voted && o.id !== optionId).map((o) => o.id)
      : [];
    let remoteCall: { pollId: string; optionId: string; voted: boolean; previousOptionIds: string[] } | null = null;

    set((s) => {
      const list = s.messagesByChannel[channelId];
      if (!list) return s;
      const next = list.map((m) => {
        if (m.id !== messageId || !m.poll) return m;
        const options = m.poll.options.map((o) => {
          if (o.id === optionId) {
            const voted = !o.voted;
            remoteCall = { pollId: m.poll!.id, optionId, voted, previousOptionIds };
            return { ...o, voted, votes: Math.max(0, o.votes + (voted ? 1 : -1)) };
          }
          if (!allowMulti && o.voted) {
            return { ...o, voted: false, votes: Math.max(0, o.votes - 1) };
          }
          return o;
        });
        return { ...m, poll: { ...m.poll, options } };
      });
      return { messagesByChannel: { ...s.messagesByChannel, [channelId]: next } };
    });

    if (remoteCall && get().authUserId) {
      const rc = remoteCall as { pollId: string; optionId: string; voted: boolean; previousOptionIds: string[] };
      if (isUuid(rc.pollId) && isUuid(rc.optionId)) {
        const rollback = () => {
          set((s) => ({
            messagesByChannel: {
              ...s.messagesByChannel,
              [channelId]: (s.messagesByChannel[channelId] ?? []).map((m) =>
                m.id === messageId ? { ...m, poll: prevPoll } : m,
              ),
            },
          }));
          get().addToast('Could not save your poll vote.');
        };
        void togglePollVoteRemote(rc.pollId, rc.optionId, rc.voted, rc.previousOptionIds)
          .then((ok) => {
            if (!ok) rollback();
          })
          .catch(rollback);
      }
    }
  },

  loadBookmarks: async () => {
    const uid = get().authUserId;
    if (!uid) return;
    try {
      const rows = await dbListBookmarks(uid);
      if (rows.length > 0 && get().authUserId === uid) {
        set({
          bookmarks: rows.map((r) => ({
            id: r.id,
            messageId: r.message_id ?? undefined,
            channelId: r.channel_id ?? undefined,
            noteText: r.note_text,
            snippet: r.snippet,
            createdAt: r.created_at,
          })),
        });
      }
    } catch {}
  },

  addBookmark: (noteText, snippet, channelId, messageId) => {
    const uid = get().authUserId;
    const item: BookmarkItem = {
      id: `bm-${Date.now()}`,
      noteText: noteText.trim(),
      snippet: snippet.slice(0, 280),
      channelId,
      messageId,
      createdAt: Date.now(),
    };
    void dbUpsertBookmark(
      {
        id: item.id,
        user_id: uid ?? undefined,
        message_id: item.messageId ?? null,
        channel_id: item.channelId ?? null,
        note_text: item.noteText,
        snippet: item.snippet,
        created_at: item.createdAt,
      },
      uid,
    ).catch(() => {});
    set((s) => ({ bookmarks: [item, ...s.bookmarks] }));
    if (uid) {
      void insertRemoteBookmark(item.noteText, item.snippet, item.channelId, item.messageId).then((saved) => {
        if (!saved) return;
        set((s) => ({ bookmarks: s.bookmarks.map((b) => (b.id === item.id ? saved : b)) }));
      });
    }
    get().addToast('Saved to Notes');
  },

  deleteBookmark: (id) => {
    const uid = get().authUserId;
    void dbDeleteBookmark(id, uid).catch(() => {});
    if (uid && isUuid(id)) void deleteRemoteBookmark(id);
    set((s) => ({ bookmarks: s.bookmarks.filter((b) => b.id !== id) }));
  },

  joinVoiceChannel: (channelId, channelName) => {
    const now = Date.now();
    set((s) => {
      const ch = s.channels.find((c) => c.id === channelId);
      const isDm = s.dms.some((d) => d.id === channelId);
      const nextViewMode: ViewMode = isDm ? 'dms' : ch ? 'servers' : s.viewMode;
      const nextServerId = ch?.serverId ?? s.activeServerId;
      const nextDmId = isDm ? channelId : s.activeDmId;
      const prev: NavHistoryEntry = {
        viewMode: s.viewMode,
        serverId: s.activeServerId,
        channelId: s.activeChannelId,
        dmId: s.activeDmId,
        voiceChannelId: s.activeVoiceViewChannelId,
      };
      const next: NavHistoryEntry = {
        viewMode: nextViewMode,
        serverId: nextServerId,
        channelId: s.activeChannelId,
        dmId: nextDmId,
        voiceChannelId: channelId,
      };
      const hist = pushNavEntry(s.navHistory, s.navHistoryIndex, prev, next);
      const hasOtherOccupants = Object.values(s.presenceByUserId).some(
        (p) => p.status !== 'offline' && p.userId !== s.authUserId && p.voiceChannelId === channelId,
      );
      const earliest = hasOtherOccupants
        ? computeEarliestRoomStart(
            channelId,
            s.presenceByUserId,
            s.voiceRoomStartedAtByChannel,
            now,
          )
        : now;
      return {
        viewMode: nextViewMode,
        activeServerId: nextServerId,
        activeDmId: nextDmId,
        activeCall: {
          channelId,
          channelName,
          muted: s.selfMuted,
          deafened: s.selfDeafened,
          cameraOn: false,
          screenSharing: false,
          collapsed: false,
          joinedAt: now,
        },
        activeVoiceViewChannelId: channelId,
        voiceRoomStartedAtByChannel: {
          ...s.voiceRoomStartedAtByChannel,
          [channelId]: earliest,
        },
        callPanelOpen: false,
        ...hist,
      };
    });
    if (get().authUserId && isUuid(channelId)) {
      void get().loadChannelHistory(channelId);
    }
    get().pushSelfPresence();
  },

  leaveCall: () => {
    const uid = get().authUserId;
    const sb = getSupabase();
    if (sb && uid) {
      void sb
        .from('voice_sessions')
        .update({ left_at: new Date().toISOString() })
        .eq('user_id', uid)
        .is('left_at', null)
        .then(
          () => {},
          () => {},
        );
    }
    set((s) => {
      const leavingId = s.activeCall?.channelId;
      const nextStarted = { ...s.voiceRoomStartedAtByChannel };
      if (leavingId) {
        const othersStillIn = Object.values(s.presenceByUserId).some(
          (p) => p.status !== 'offline' && p.userId !== s.authUserId && p.voiceChannelId === leavingId,
        );
        if (!othersStillIn) {
          delete nextStarted[leavingId];
        }
      }
      return {
        activeCall: null,
        activeVoiceViewChannelId: null,
        voiceRoomStartedAtByChannel: nextStarted,
        callPanelOpen: false,
        soundboardOpen: false,
        activeSpeakers: [],
        watchingStreamOf: null,
      };
    });
    get().pushSelfPresence();
  },

  toggleMute: () => {
    const call = get().activeCall;
    if (!call) return;
    const nextMuted = !call.muted;
    playChime(nextMuted ? 'mute' : 'unmute', get().chimesEnabled, get().chimesVolume);
    set({ activeCall: { ...call, muted: nextMuted, deafened: nextMuted ? call.deafened : false } });
    get().pushSelfPresence();
  },

  toggleDeafen: () => {
    const call = get().activeCall;
    if (!call) return;
    const nextDeaf = !call.deafened;
    if (get().chimesEnabled) {
      playSfx(nextDeaf ? 'deafen' : 'undeafen', { volume: get().chimesVolume });
    }
    set({ activeCall: { ...call, deafened: nextDeaf, muted: nextDeaf } });
    get().pushSelfPresence();
  },

  toggleCamera: () => {
    const call = get().activeCall;
    if (!call) return;
    set({ activeCall: { ...call, cameraOn: !call.cameraOn } });
    get().pushSelfPresence();
  },

  toggleScreenShare: () => {
    const call = get().activeCall;
    if (!call) return;
    set({ activeCall: { ...call, screenSharing: !call.screenSharing } });
    get().pushSelfPresence();
  },

  toggleCallCollapsed: () => {
    const call = get().activeCall;
    if (!call) return;
    set({ activeCall: { ...call, collapsed: !call.collapsed } });
  },

  setCallConnectionLabel: (callConnectionLabel) => set({ callConnectionLabel }),
  setOngoingCallsByChannel: (ongoingCallsByChannel) => set({ ongoingCallsByChannel }),
  setOngoingCallForChannel: (channelId, info) =>
    set((s) => {
      const next = { ...s.ongoingCallsByChannel };
      if (!info) delete next[channelId];
      else next[channelId] = info;
      return { ongoingCallsByChannel: next };
    }),
  setActiveSpeakers: (activeSpeakers) => set({ activeSpeakers }),
  setWatchingStreamOf: (watchingStreamOf) => {
    set({ watchingStreamOf });
    get().pushSelfPresence();
  },
  setUserVolume: (userId, volume) => set((s) => ({ userVolumes: { ...s.userVolumes, [userId]: volume } })),
  setPingSample: (pingMs, jitterMs, packetLoss) => set({ pingMs, jitterMs, packetLoss }),
  setHudTelemetry: (ramMb, cpuPct) => set({ ramMb, cpuPct }),
  setPingPopoverOpen: (pingPopoverOpen) => set({ pingPopoverOpen }),
}));
