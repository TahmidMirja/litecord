// Collapsible Right Panel (240px wide):
// Auto-hides cleanly below 1024px when showing Members; slides over cleanly on <1024px for Threads/Pins/Notes/Search.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  HeadphoneOff,
  Loader2,
  MessageSquareText,
  MicOff,
  PhoneCall,
  Pin,
  Plus,
  Search,
  Trash2,
  User,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { ChatMessage, ThreadSummary, UserProfile, UserStatus } from '../../types/models';
import { fetchChannelThreadsRemote, isUuid } from '../../lib/supabaseData';
import { getSupabase } from '../../lib/supabase';
import { useAppStore } from '../../stores/useAppStore';
import { normalizeBioText } from '../../lib/bio';
import { dbSearchMessages, isTauri } from '../../lib/tauri';
import { ProfileBannerEffect } from '../effects/MotionEffects';
import { ModVoiceMenu } from '../call/ModVoiceMenu';
import { Avatar } from '../ui/Avatar';
import { DecoratedAvatar, NameplateRow, ProfileCardShell } from '../cosmetics/ZeroDriftWrappers';
import { useCosmeticsStore } from '../../stores/useCosmeticsStore';
import { RichText } from '../ui/RichText';
import { FadeScrollArea } from '../ui/FadeScrollArea';
import { SmoothInput } from '../ui/SmoothCaret';
import { EmptyState } from '../ui/primitives';

const EMPTY_MSGS: ChatMessage[] = [];
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;
const URL_RE = /https?:\/\/\S+/i;

interface ParsedSearchQuery {
  text: string;
  fromToken: string | null;
  inToken: string | null;
  hasImage: boolean;
  hasLink: boolean;
  hasFile: boolean;
  beforeMs: number | null;
  afterMs: number | null;
  pinnedFilter: boolean | null;
}

interface SearchHitRow {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  timestamp: number;
  timeLabel: string;
  isPinned?: boolean;
  hasAttachment?: boolean;
  hasImage?: boolean;
}

function parseSearchDate(raw: string, endOfDay: boolean): number | null {
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = endOfDay ? new Date(y, mo - 1, d, 23, 59, 59, 999) : new Date(y, mo - 1, d, 0, 0, 0, 0);
  if (Number.isNaN(dt.getTime()) || dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) {
    return null;
  }
  return dt.getTime();
}

function parseSearchQuery(raw: string): ParsedSearchQuery {
  const fromMatch = raw.match(/\bfrom:(\S+)/i);
  const inMatch = raw.match(/\bin:(\S+)/i);
  const beforeMatch = raw.match(/\bbefore:(\S+)/i);
  const afterMatch = raw.match(/\bafter:(\S+)/i);
  const pinnedMatch = raw.match(/\bpinned:(true|false)\b/i);
  const hasImage = /\bhas:image\b/i.test(raw);
  const hasLink = /\bhas:link\b/i.test(raw);
  const hasFile = /\bhas:file\b/i.test(raw);
  const text = raw
    .replace(/\b(from|in|has|before|after|pinned):\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    text,
    fromToken: fromMatch ? fromMatch[1].replace(/^@/, '').toLowerCase() : null,
    inToken: inMatch ? inMatch[1].replace(/^#/, '').toLowerCase() : null,
    hasImage,
    hasLink,
    hasFile,
    beforeMs: beforeMatch ? parseSearchDate(beforeMatch[1], true) : null,
    afterMs: afterMatch ? parseSearchDate(afterMatch[1], false) : null,
    pinnedFilter: pinnedMatch ? pinnedMatch[1].toLowerCase() === 'true' : null,
  };
}

function attachmentsContainImage(raw: unknown): boolean {
  if (!Array.isArray(raw)) return false;
  return raw.some((item) => {
    if (!item || typeof item !== 'object') return false;
    const att = item as Record<string, unknown>;
    if (att.kind === 'image') return true;
    if (typeof att.mime === 'string' && att.mime.toLowerCase().startsWith('image/')) return true;
    const label = `${String(att.name ?? '')} ${String(att.path ?? '')}`;
    return IMAGE_EXT_RE.test(label);
  });
}

function renderHighlightedSnippet(content: string, queryText: string) {
  const clean = queryText.trim();
  if (!clean) return content;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = content.split(new RegExp(`(${escaped})`, 'gi'));
  if (parts.length <= 1) return content;
  const lowerClean = clean.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === lowerClean ? (
      <mark
        key={idx}
        className="px-0.5 rounded-[3px] font-medium"
        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--text-primary)' }}
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

const STATUS_DOT_COLOR: Record<UserStatus, string> = {
  online: 'var(--status-online)',
  idle: 'var(--status-idle)',
  dnd: 'var(--status-dnd)',
  offline: 'var(--status-offline)',
};

const STATUS_TEXT_LABEL: Record<UserStatus, string> = {
  online: 'Online',
  idle: 'Idle',
  dnd: 'Do not disturb',
  offline: 'Offline',
};

const TITLES: Record<string, string> = {
  members: 'Members',
  threads: 'Threads',
  pins: 'Pinned messages',
  notes: 'Saved notes',
  search: 'Search',
};

function formatShortTime(iso: string): { timestamp: number; timeLabel: string; dateLabel: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { timestamp: Date.now(), timeLabel: '', dateLabel: '' };
  }
  const hh = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  return {
    timestamp: d.getTime(),
    timeLabel: `${hh % 12 || 12}:${mm} ${hh >= 12 ? 'PM' : 'AM'}`,
    dateLabel: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
  };
}

const DRAWER_WIDTH_KEY = 'litecord.drawerWidth.v2';
const DRAWER_MIN_W = 240;
const DRAWER_MAX_W = 440;
const DRAWER_DEFAULT_W = 304;

function loadDrawerWidth(): number {
  try {
    const raw = Number(localStorage.getItem(DRAWER_WIDTH_KEY));
    if (Number.isFinite(raw)) return Math.min(DRAWER_MAX_W, Math.max(DRAWER_MIN_W, raw));
  } catch {}
  return DRAWER_DEFAULT_W;
}

export function RightDrawer() {
  const drawerTab = useAppStore((s) => s.drawerTab);
  const viewMode = useAppStore((s) => s.viewMode);
  const activeDmId = useAppStore((s) => s.activeDmId);
  const channels = useAppStore((s) => s.channels);
  const dms = useAppStore((s) => s.dms);
  const usersById = useAppStore((s) => s.usersById);
  const authUserId = useAppStore((s) => s.authUserId);
  const cosmByUserId = useCosmeticsStore((s) => s.byUserId);
  const setDrawerTab = useAppStore((s) => s.setDrawerTab);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const selectServer = useAppStore((s) => s.selectServer);
  const selectChannel = useAppStore((s) => s.selectChannel);
  const selectDm = useAppStore((s) => s.selectDm);
  const activeChannelId = useAppStore((s) => s.activeChannelId);
  const targetChannelId = viewMode === 'dms' ? (activeDmId ?? '') : activeChannelId;
  const messages = useAppStore((s) => (targetChannelId ? s.messagesByChannel[targetChannelId] : undefined)) ?? EMPTY_MSGS;
  const messagesByChannel = useAppStore((s) => s.messagesByChannel);
  const bookmarks = useAppStore((s) => s.bookmarks);
  const addBookmark = useAppStore((s) => s.addBookmark);
  const deleteBookmark = useAppStore((s) => s.deleteBookmark);
  const setProfilePopoverUserId = useAppStore((s) => s.setProfilePopoverUserId);
  const setActiveThreadMessage = useAppStore((s) => s.setActiveThreadMessage);
  const setJumpMessageId = useAppStore((s) => s.setJumpMessageId);
  const joinVoiceChannel = useAppStore((s) => s.joinVoiceChannel);
  const addToast = useAppStore((s) => s.addToast);

  const activeDm = useMemo(
    () => (viewMode === 'dms' && activeDmId ? dms.find((d) => d.id === activeDmId) ?? null : null),
    [viewMode, activeDmId, dms],
  );
  const isDmProfile =
    drawerTab === 'members' &&
    viewMode === 'dms' &&
    Boolean(activeDm && !activeDm.isGroup && activeDm.otherUserId);

  const [query, setQuery] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [copiedHandle, setCopiedHandle] = useState(false);
  const [remoteThreads, setRemoteThreads] = useState<ThreadSummary[]>([]);
  const [openingThreadId, setOpeningThreadId] = useState<string | null>(null);
  const [rpcHits, setRpcHits] = useState<SearchHitRow[]>([]);
  const [rpcLoading, setRpcLoading] = useState(false);
  const [ftsHits, setFtsHits] = useState<SearchHitRow[]>([]);
  const [drawerWidth, setDrawerWidth] = useState<number>(() => loadDrawerWidth());
  const latestDrawerWidthRef = useRef(drawerWidth);
  const [resizing, setResizing] = useState(false);
  const resizeStartRef = useRef<{ x: number; width: number } | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    resizeStartRef.current = { x: e.clientX, width: drawerWidth };
    setResizing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = resizeStartRef.current;
    if (!start) return;
    const next = Math.min(DRAWER_MAX_W, Math.max(DRAWER_MIN_W, Math.round(start.width + (start.x - e.clientX))));
    latestDrawerWidthRef.current = next;
    setDrawerWidth(next);
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeStartRef.current) return;
    resizeStartRef.current = null;
    setResizing(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    try {
      localStorage.setItem(DRAWER_WIDTH_KEY, String(latestDrawerWidthRef.current));
    } catch {}
  };

  const resetDrawerWidth = () => {
    latestDrawerWidthRef.current = DRAWER_DEFAULT_W;
    setDrawerWidth(DRAWER_DEFAULT_W);
    try {
      localStorage.setItem(DRAWER_WIDTH_KEY, String(DRAWER_DEFAULT_W));
    } catch {}
  };

  useEffect(() => {
    if (drawerTab !== 'threads' || !authUserId || !isUuid(targetChannelId)) {
      setRemoteThreads([]);
      return;
    }
    let cancelled = false;
    void fetchChannelThreadsRemote(targetChannelId).then((rows) => {
      if (!cancelled) setRemoteThreads(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [drawerTab, authUserId, targetChannelId]);

  const activeServerId = useAppStore((s) => s.activeServerId);
  const servers = useAppStore((s) => s.servers);
  const serverMembersById = useAppStore((s) => s.serverMembersById);
  const presenceByUserId = useAppStore((s) => s.presenceByUserId);
  const potatoMode = useAppStore((s) => s.potatoMode);
  const setGroupDmSettingsOpen = useAppStore((s) => s.setGroupDmSettingsOpen);

  // Accept live search queries forwarded from Topbar's expanding Search input
  useEffect(() => {
    const consumePending = () => {
      try {
        const pending = sessionStorage.getItem('lc.pendingSearchQuery');
        if (pending !== null) {
          sessionStorage.removeItem('lc.pendingSearchQuery');
          if (pending) setQuery(pending);
        }
      } catch {}
    };
    if (drawerTab === 'search') consumePending();

    const onTopbarSearch = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (typeof detail === 'string') setQuery(detail);
    };
    window.addEventListener('lc:search-query', onTopbarSearch);
    return () => window.removeEventListener('lc:search-query', onTopbarSearch);
  }, [drawerTab]);

  const parsedQuery = useMemo(() => parseSearchQuery(query.trim()), [query]);

  const resolvedFromUserId = useMemo(() => {
    const token = parsedQuery.fromToken;
    if (!token) return null;
    if (isUuid(token)) return token;
    const pool = [...(serverMembersById[activeServerId] ?? []), ...Object.values(usersById)];
    const exact = pool.find(
      (u) =>
        u.username.toLowerCase() === token ||
        u.displayName.toLowerCase() === token ||
        (u.serverNickname && u.serverNickname.toLowerCase() === token),
    );
    if (exact && isUuid(exact.id)) return exact.id;
    const partial = pool.find(
      (u) =>
        u.username.toLowerCase().includes(token) ||
        u.displayName.toLowerCase().includes(token),
    );
    return partial && isUuid(partial.id) ? partial.id : null;
  }, [parsedQuery.fromToken, serverMembersById, activeServerId, usersById]);

  const resolvedInChannelId = useMemo(() => {
    const token = parsedQuery.inToken;
    if (!token) return null;
    if (isUuid(token)) return token;
    const serverExact = channels.find((c) => c.serverId === activeServerId && c.name.toLowerCase() === token);
    if (serverExact) return serverExact.id;
    const anyCh = channels.find((c) => c.name.toLowerCase() === token);
    if (anyCh) return anyCh.id;
    const dmMatch = dms.find((d) => d.name.toLowerCase().includes(token));
    return dmMatch ? dmMatch.id : null;
  }, [parsedQuery.inToken, channels, dms, activeServerId]);

  // Live Supabase search_messages_safe RPC (with seamless SQLite FTS + in-memory fallback)
  useEffect(() => {
    const raw = query.trim();
    const canInvokeRpc =
      drawerTab === 'search' &&
      Boolean(authUserId) &&
      raw.length >= 2 &&
      (parsedQuery.text.length >= 2 || Boolean(resolvedFromUserId) || parsedQuery.hasFile || parsedQuery.hasImage);

    if (!canInvokeRpc) {
      setRpcHits([]);
      setRpcLoading(false);
      return;
    }

    const sb = getSupabase();
    if (!sb) {
      setRpcHits([]);
      setRpcLoading(false);
      return;
    }

    let cancelled = false;
    setRpcLoading(true);

    const timer = window.setTimeout(() => {
      const rpcChannelId =
        resolvedInChannelId && isUuid(resolvedInChannelId)
          ? resolvedInChannelId
          : viewMode === 'dms' && isUuid(targetChannelId)
            ? targetChannelId
            : null;
      const rpcServerId =
        !rpcChannelId && viewMode === 'servers' && isUuid(activeServerId)
          ? activeServerId
          : null;

      void (async () => {
        try {
          const { data, error } = await sb.rpc('search_messages_safe', {
            p_query: parsedQuery.text,
            p_server_id: rpcServerId,
            p_channel_id: rpcChannelId,
            p_author_id: resolvedFromUserId,
            p_has_attachments: parsedQuery.hasFile || parsedQuery.hasImage,
            p_limit: 25,
            p_offset: 0,
          });
          if (cancelled) return;
          if (error || !Array.isArray(data)) {
            setRpcHits([]);
            return;
          }
          const rows: SearchHitRow[] = data.map((row: Record<string, unknown>) => {
            const iso = String(row.created_at ?? '');
            const t = formatShortTime(iso);
            const atts = row.attachments;
            const hasAtt = Array.isArray(atts) && atts.length > 0;
            return {
              id: String(row.id ?? ''),
              channelId: String(row.channel_id ?? ''),
              authorId: String(row.author_id ?? ''),
              content: String(row.content ?? ''),
              timestamp: t.timestamp,
              timeLabel: t.timeLabel,
              isPinned: Boolean(row.is_pinned),
              hasAttachment: hasAtt,
              hasImage: attachmentsContainImage(atts),
            };
          });
          setRpcHits(rows);
        } catch {
          if (!cancelled) setRpcHits([]);
        } finally {
          if (!cancelled) setRpcLoading(false);
        }
      })();
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    drawerTab,
    query,
    authUserId,
    parsedQuery.text,
    parsedQuery.hasFile,
    parsedQuery.hasImage,
    resolvedFromUserId,
    resolvedInChannelId,
    viewMode,
    targetChannelId,
    activeServerId,
  ]);

  useEffect(() => {
    const scopeChannelId = resolvedInChannelId ?? targetChannelId;
    if (!isTauri || !authUserId || !scopeChannelId || parsedQuery.text.length < 2) {
      setFtsHits([]);
      return;
    }
    let cancelled = false;
    void dbSearchMessages(scopeChannelId, parsedQuery.text, 25, authUserId)
      .then((rows) => {
        if (!cancelled) {
          setFtsHits(
            rows.map((r) => ({
              id: r.id,
              channelId: scopeChannelId,
              authorId: r.author_id,
              content: r.content,
              timestamp: r.timestamp ?? 0,
              timeLabel: r.time_label,
            })),
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [parsedQuery.text, resolvedInChannelId, targetChannelId, authUserId]);

  const handleOpenThread = async (th: ThreadSummary) => {
    if (openingThreadId) return;
    setOpeningThreadId(th.id);
    try {
      let parent: ChatMessage | undefined;

      if (isUuid(th.id)) {
        const sb = getSupabase();
        if (sb) {
          const { data: threadRow } = await sb
            .from('message_threads')
            .select('parent_message_id')
            .eq('id', th.id)
            .maybeSingle();

          const parentId = threadRow?.parent_message_id as string | undefined;
          if (parentId) {
            parent = messages.find((m) => m.id === parentId);
            if (!parent && isUuid(parentId)) {
              const { data: msgRow } = await sb
                .from('messages')
                .select('id,channel_id,author_id,content,created_at')
                .eq('id', parentId)
                .maybeSingle();
              if (msgRow) {
                const t = formatShortTime(msgRow.created_at as string);
                parent = {
                  id: msgRow.id as string,
                  channelId: msgRow.channel_id as string,
                  authorId: msgRow.author_id as string,
                  content: (msgRow.content as string) || th.title,
                  timestamp: t.timestamp,
                  timeLabel: t.timeLabel,
                  dateLabel: t.dateLabel,
                };
              }
            }
          }
        }
      }

      if (!parent) {
        parent = messages.find(
          (m) => m.id === th.id || m.content.trim().startsWith(th.title.trim()),
        );
      }

      if (!parent) {
        addToast('Original message for this thread is no longer available');
        return;
      }

      setActiveThreadMessage(parent);
    } finally {
      setOpeningThreadId(null);
    }
  };

  const dmOtherUser: UserProfile | null = useMemo(() => {
    if (!activeDm || activeDm.isGroup || !activeDm.otherUserId) return null;
    return usersById[activeDm.otherUserId] ?? null;
  }, [activeDm, usersById]);
  const members = useMemo(() => {
    let raw: UserProfile[];
    if (viewMode === 'dms' && activeDm?.isGroup) {
      if (activeDm.memberIds && activeDm.memberIds.length > 0) {
        raw = activeDm.memberIds
          .map((id) => usersById[id])
          .filter((u): u is UserProfile => Boolean(u));
      } else {
        raw = Object.values(usersById);
      }
    } else {
      raw = serverMembersById[activeServerId] ?? Object.values(usersById);
    }
    return raw.map((m) => {
      const pres = presenceByUserId[m.id];
      return {
        ...m,
        status: pres ? pres.status : (m.id === authUserId ? m.status : ('offline' as const)),
        customStatus: pres?.customStatus ?? m.customStatus,
      };
    });
  }, [viewMode, activeDm, serverMembersById, activeServerId, usersById, presenceByUserId, authUserId]);
  const online = members.filter((m) => m.status !== 'offline');
  const offline = members.filter((m) => m.status === 'offline');

  const pins = useMemo(() => messages.filter((m) => m.isPinned).slice(-30).reverse(), [messages]);

  const searchResults = useMemo<SearchHitRow[]>(() => {
    const raw = query.trim();
    if (raw.length < 2) return [];
    const { text, fromToken, inToken, hasImage, hasLink, hasFile, beforeMs, afterMs, pinnedFilter } = parsedQuery;
    const textLower = text.toLowerCase();

    const seen = new Set<string>();
    const hits: SearchHitRow[] = [];

    const matches = (row: SearchHitRow) => {
      if (inToken) {
        if (resolvedInChannelId) {
          if (row.channelId !== resolvedInChannelId) return false;
        } else {
          const ch = channels.find((c) => c.id === row.channelId);
          if (!ch || !ch.name.toLowerCase().includes(inToken)) return false;
        }
      }
      if (hasFile && !row.hasAttachment) return false;
      if (hasImage && !row.hasImage && !IMAGE_EXT_RE.test(row.content)) return false;
      if (hasLink && !URL_RE.test(row.content)) return false;
      if (pinnedFilter !== null && Boolean(row.isPinned) !== pinnedFilter) return false;
      if (beforeMs !== null && row.timestamp > 0 && row.timestamp > beforeMs) return false;
      if (afterMs !== null && row.timestamp > 0 && row.timestamp < afterMs) return false;
      if (fromToken) {
        if (resolvedFromUserId && row.authorId === resolvedFromUserId) {
          // matched UUID
        } else {
          const u = usersById[row.authorId];
          const ok =
            row.authorId.toLowerCase().includes(fromToken) ||
            u?.username.toLowerCase().includes(fromToken) ||
            u?.displayName.toLowerCase().includes(fromToken) ||
            (u?.serverNickname && u.serverNickname.toLowerCase().includes(fromToken));
          if (!ok) return false;
        }
      }
      if (textLower && !row.content.toLowerCase().includes(textLower)) return false;
      return true;
    };

    for (const h of rpcHits) {
      if (hits.length >= 25) break;
      if (!seen.has(h.id) && matches(h)) {
        seen.add(h.id);
        hits.push(h);
      }
    }
    for (const h of ftsHits) {
      if (hits.length >= 25) break;
      if (!seen.has(h.id) && matches(h)) {
        seen.add(h.id);
        hits.push(h);
      }
    }
    const localSource =
      resolvedInChannelId && messagesByChannel[resolvedInChannelId]
        ? messagesByChannel[resolvedInChannelId]
        : messages;
    for (let i = localSource.length - 1; i >= 0 && hits.length < 25; i--) {
      const m = localSource[i];
      if (seen.has(m.id)) continue;
      const row: SearchHitRow = {
        id: m.id,
        channelId: m.channelId || targetChannelId,
        authorId: m.authorId,
        content: m.content,
        timestamp: m.timestamp,
        timeLabel: m.timeLabel,
        isPinned: m.isPinned,
        hasAttachment: m.hasAttachment,
        hasImage: Boolean(
          (m.attachmentName && IMAGE_EXT_RE.test(m.attachmentName)) ||
            attachmentsContainImage(m.attachmentsJson),
        ),
      };
      if (matches(row)) {
        seen.add(m.id);
        hits.push(row);
      }
    }
    return hits;
  }, [
    query,
    parsedQuery,
    resolvedFromUserId,
    resolvedInChannelId,
    rpcHits,
    ftsHits,
    messages,
    messagesByChannel,
    targetChannelId,
    channels,
    usersById,
  ]);

  const handleJumpToHit = (hit: SearchHitRow) => {
    if (hit.channelId && hit.channelId !== targetChannelId) {
      const dm = dms.find((d) => d.id === hit.channelId);
      if (dm) {
        selectDm(dm.id);
      } else {
        const ch = channels.find((c) => c.id === hit.channelId);
        if (ch) {
          if (ch.serverId !== activeServerId) selectServer(ch.serverId);
          selectChannel(ch.id);
        }
      }
    }
    setJumpMessageId(hit.id);
  };

  const isOverlaySubPanel = drawerTab !== 'members';

  return (
    <>
      {isOverlaySubPanel && (
        <button
          type="button"
          aria-label="Close panel"
          onClick={() => toggleDrawer()}
          className="fixed inset-0 z-[45] lg:hidden cursor-default"
          style={{ backgroundColor: 'rgba(10, 12, 16, 0.5)' }}
        />
      )}

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize right panel"
        data-dragging={resizing}
        title="Drag to resize · Double-click to reset"
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
        onPointerCancel={handleResizePointerUp}
        onLostPointerCapture={handleResizePointerUp}
        onDoubleClick={resetDrawerWidth}
        className="hidden lg:block lc-resize-handle -mr-[2px] -ml-[3px]"
      />
      <aside
        aria-label={isDmProfile ? 'Profile' : (TITLES[drawerTab] ?? 'Details')}
        className={`lc-drawer-in flex-col max-w-[85vw] lg:max-w-[46vw] min-w-0 shrink-0 overflow-hidden ${
          isOverlaySubPanel
            ? 'fixed inset-y-0 right-0 z-[46] flex lg:static lg:z-auto'
            : 'hidden lg:flex'
        }`}
        style={{
          width: `${isDmProfile ? Math.max(drawerWidth, 260) : drawerWidth}px`,
          backgroundColor: 'var(--surface-1)',
          borderLeft: '1px solid var(--border-subtle)',
          boxShadow: isOverlaySubPanel ? 'var(--shadow-popover)' : undefined,
        }}
      >
        {/* Clean Header when viewing non-member sub-panel */}
        {drawerTab !== 'members' && (
          <div
            className="h-12 px-4 flex items-center justify-between shrink-0"
            style={{ borderBottom: '1px solid var(--border-subtle)' }}
          >
            <span className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              {TITLES[drawerTab]}
            </span>
            <button
              type="button"
              onClick={() => setDrawerTab('members')}
              aria-label={viewMode === 'dms' && activeDm && !activeDm.isGroup ? 'Back to profile' : 'Back to members'}
              className="flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>
        )}

        <FadeScrollArea className={isDmProfile ? 'flex-1' : 'flex-1 p-3 space-y-4'}>
          {drawerTab === 'members' && isDmProfile && activeDm && (() => {
            const otherId = activeDm.otherUserId!;
            const pres = presenceByUserId[otherId];
            const liveStatus: UserStatus = pres ? pres.status : (dmOtherUser?.status ?? activeDm.status);
            const liveCustomStatus = pres?.customStatus ?? dmOtherUser?.customStatus;
            const displayName = dmOtherUser?.displayName || activeDm.name;
            const handle = dmOtherUser?.username || '';
            const bioText = normalizeBioText(dmOtherUser?.bio);
            const pronounsText = dmOtherUser?.pronouns?.trim() || '';
            const mutualServerCount = servers.filter((srv) =>
              (serverMembersById[srv.id] ?? []).some((m) => m.id === otherId),
            ).length;
            const userNoteKey = 'litecord.userNotes.v1';
            const savedNote = (() => {
              try {
                const raw = localStorage.getItem(userNoteKey);
                if (!raw) return '';
                const map = JSON.parse(raw) as Record<string, unknown>;
                return typeof map[otherId] === 'string' ? (map[otherId] as string) : '';
              } catch {
                return '';
              }
            })();
            const saveDmNote = (next: string) => {
              try {
                const raw = localStorage.getItem(userNoteKey);
                const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
                const clean = next.trim().slice(0, 240);
                if (clean) map[otherId] = clean;
                else delete map[otherId];
                localStorage.setItem(userNoteKey, JSON.stringify(map));
              } catch {}
            };

            const handleCopyUsername = () => {
              if (!handle) return;
              void navigator.clipboard?.writeText(handle);
              setCopiedHandle(true);
              addToast('Username copied');
              if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
              copyTimerRef.current = window.setTimeout(() => setCopiedHandle(false), 1600);
            };

            const cardFrameStyle = !potatoMode
              ? {
                  background: `linear-gradient(180deg, ${(dmOtherUser?.bannerColor || activeDm.avatarColor || '#4F7DF3')}38 0%, var(--surface-1) 42%, ${(dmOtherUser?.bannerColor || activeDm.avatarColor || '#4F7DF3')}18 100%)`,
                  border: `1.5px solid ${(dmOtherUser?.bannerColor || activeDm.avatarColor || '#4F7DF3')}55`,
                  boxShadow: `inset 0 1px 0 rgba(255,255,255,0.08)`,
                }
              : { backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' };

            return (
              <div className="p-2.5">
                <ProfileCardShell
                  effectId={dmOtherUser ? cosmByUserId[dmOtherUser.id]?.profileEffectId : null}
                  frameId={dmOtherUser ? cosmByUserId[dmOtherUser.id]?.profileFrameId : null}
                  className="flex flex-col pb-3.5 rounded-[14px]"
                  style={cardFrameStyle}
                >
                  <ProfileBannerEffect
                    style={dmOtherUser?.bannerStyle}
                    baseColor={dmOtherUser?.bannerColor || activeDm.avatarColor || '#1E2028'}
                    imageUrl={dmOtherUser?.bannerUrl}
                    heightClass="h-[104px]"
                  />

                  <div className="px-3.5 relative z-10">
                    <div className="-mt-10 mb-2.5 flex items-end justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          const targetId = dmOtherUser?.id ?? activeDm.otherUserId;
                          if (targetId) setProfilePopoverUserId(targetId);
                        }}
                        title="Click to view profile & ID"
                        aria-label={`View ${displayName}'s profile`}
                        className="p-1 rounded-full shrink-0 cursor-pointer hover:brightness-105 transition-[filter]"
                        style={{ backgroundColor: 'var(--surface-1)' }}
                      >
                        <DecoratedAvatar
                          initials={dmOtherUser?.initials || activeDm.initials}
                          imageUrl={dmOtherUser?.avatarUrl ?? activeDm.avatarUrl}
                          alt={`${displayName} avatar`}
                          color={dmOtherUser?.avatarColor || activeDm.avatarColor}
                          size={72}
                          status={liveStatus}
                          speaking={Boolean(pres?.speaking)}
                          decorationId={dmOtherUser ? cosmByUserId[dmOtherUser.id]?.avatarDecorationId : null}
                          ringBg="var(--surface-1)"
                        />
                      </button>
                      {liveCustomStatus && (
                        <span
                          className="mb-1.5 max-w-[140px] truncate px-2 py-1 rounded-[9px] text-[11px] font-medium"
                          title={liveCustomStatus}
                          style={{
                            backgroundColor: 'var(--surface-2)',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {liveCustomStatus}
                        </span>
                      )}
                    </div>

                    <div className="space-y-0.5 mb-3">
                      <h2
                        className="text-[17px] font-bold leading-tight break-words"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {displayName}
                      </h2>
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                        {handle && (
                          <button
                            type="button"
                            onClick={handleCopyUsername}
                            title="Click to copy username"
                            className="inline-flex items-center gap-1 truncate hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <span className="truncate">@{handle}</span>
                            {copiedHandle ? (
                              <Check size={11} style={{ color: 'var(--status-online)' }} />
                            ) : (
                              <Copy size={11} style={{ color: 'var(--text-muted)' }} />
                            )}
                          </button>
                        )}
                        {pronounsText && (
                          <>
                            <span style={{ color: 'var(--text-muted)' }}>·</span>
                            <span className="truncate">{pronounsText}</span>
                          </>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: STATUS_DOT_COLOR[liveStatus] }}
                          />
                          {STATUS_TEXT_LABEL[liveStatus]}
                        </span>
                        {mutualServerCount > 0 && (
                          <>
                            <span style={{ color: 'var(--text-muted)' }}>·</span>
                            <span className="whitespace-nowrap">{mutualServerCount} Mutual Server{mutualServerCount === 1 ? '' : 's'}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 mb-3">
                      <button
                        type="button"
                        onClick={() => joinVoiceChannel(activeDm.id, activeDm.name)}
                        className="lc-press w-full h-9 px-3 rounded-[8px] inline-flex items-center justify-center gap-2 text-[13px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-ink)',
                        }}
                      >
                        <PhoneCall size={14} strokeWidth={1.9} />
                        <span>Voice Call</span>
                      </button>
                    </div>

                    <div
                      className="rounded-[10px] p-3 space-y-3 mb-3"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div className="space-y-1">
                        <div
                          className="text-[11px] font-semibold uppercase tracking-[0.06em]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          About Me
                        </div>
                        <div
                          className="text-[12.5px] leading-[1.5] break-words whitespace-pre-wrap [overflow-wrap:anywhere] max-h-none overflow-y-auto lc-scroll pr-1 selectable"
                          style={{ color: bioText ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                        >
                          {bioText ? <RichText text={bioText} /> : 'No bio added yet.'}
                        </div>
                      </div>

                      <div
                        className="space-y-1 pt-2.5"
                        style={{ borderTop: '1px solid var(--border-subtle)' }}
                      >
                        <label
                          htmlFor={`dm-note-${otherId}`}
                          className="block text-[11px] font-semibold uppercase tracking-[0.06em]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Note (Only visible to you)
                        </label>
                        <textarea
                          key={otherId}
                          id={`dm-note-${otherId}`}
                          defaultValue={savedNote}
                          maxLength={240}
                          rows={2}
                          placeholder="Click to add a private note…"
                          onBlur={(e) => saveDmNote(e.target.value)}
                          className="w-full px-2 py-1.5 rounded-[7px] text-[12px] resize-none focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                          style={{
                            backgroundColor: 'var(--surface-1)',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setProfilePopoverUserId(otherId)}
                      className="lc-press w-full h-9 px-3 rounded-[9px] inline-flex items-center justify-center gap-2 text-[13px] font-semibold hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-3)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <User size={14} strokeWidth={1.85} />
                      <span>View Full Profile</span>
                    </button>
                  </div>
                </ProfileCardShell>
              </div>
            );
          })()}

          {drawerTab === 'members' && !isDmProfile && (() => {
            const hoisted = new Map<string, typeof online>();
            const generalOnline: typeof online = [];
            for (const m of online) {
              if (m.hoistRole && m.roleLabel) {
                const bucket = hoisted.get(m.roleLabel) ?? [];
                bucket.push(m);
                hoisted.set(m.roleLabel, bucket);
              } else {
                generalOnline.push(m);
              }
            }
            const renderMember = (m: typeof online[number], muted = false) => {
              const pres = presenceByUserId[m.id];
              return (
                <ModVoiceMenu
                  key={m.id}
                  asContextMenu
                  userId={m.id}
                  displayName={m.serverNickname || m.displayName}
                  currentChannelId={pres?.voiceChannelId ?? undefined}
                  isSelf={m.id === authUserId}
                  isServerDeafened={Boolean(pres?.deafened)}
                >
                  <button
                    type="button"
                    onClick={() => setProfilePopoverUserId(m.id)}
                    className={`w-full text-left cursor-pointer rounded-[8px] ${muted ? 'opacity-60' : ''}`}
                  >
                    <NameplateRow
                      nameplateId={!muted ? cosmByUserId[m.id]?.nameplateId : null}
                      className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-[8px] hover:bg-[var(--surface-4)]"
                    >
                    <DecoratedAvatar
                      initials={m.initials}
                      imageUrl={m.avatarUrl}
                      color={m.avatarColor}
                      size={34}
                      status={muted ? 'offline' : m.status}
                      speaking={Boolean(pres?.speaking)}
                      decorationId={!muted ? cosmByUserId[m.id]?.avatarDecorationId : null}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className="lc-role-name text-[14px] font-medium truncate"
                          style={{ color: muted ? 'var(--text-secondary)' : (m.roleColor || 'var(--text-primary)') }}
                        >
                          {m.serverNickname || m.displayName}
                        </span>
                        {!muted && pres?.voiceChannelId && (
                          <span className="flex items-center gap-1 shrink-0">
                            {pres.camera && <Video size={11} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />}
                            {pres.muted && <MicOff size={11} strokeWidth={1.75} style={{ color: 'var(--status-dnd)' }} />}
                            {pres.deafened && <HeadphoneOff size={11} strokeWidth={1.75} style={{ color: 'var(--status-dnd)' }} />}
                          </span>
                        )}
                      </div>
                      {!muted && m.customStatus && (
                        <div className="text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {m.customStatus}
                        </div>
                      )}
                    </div>
                    </NameplateRow>
                  </button>
                </ModVoiceMenu>
              );
            };

            return (
              <>
                {members.length === 0 && (
                  <EmptyState
                    compact
                    icon={<Users size={16} strokeWidth={1.75} />}
                    title="No members yet"
                    description="Invite friends to see them listed here."
                  />
                )}
                {Array.from(hoisted.entries()).map(([roleName, list]) => (
                  <div key={roleName}>
                    <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                      {roleName} — {list.length}
                    </div>
                    <div className="space-y-1">{list.map((m) => renderMember(m))}</div>
                  </div>
                ))}
                {generalOnline.length > 0 && (
                  <div>
                    <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                      Online — {generalOnline.length}
                    </div>
                    <div className="space-y-1">{generalOnline.map((m) => renderMember(m))}</div>
                  </div>
                )}
                {offline.length > 0 && (
                  <div>
                    <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                      Offline — {offline.length}
                    </div>
                    <div className="space-y-1">{offline.map((m) => renderMember(m, true))}</div>
                  </div>
                )}
                {viewMode === 'dms' && activeDm?.isGroup && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setGroupDmSettingsOpen(true)}
                      className="lc-press w-full h-9 px-3 rounded-[9px] inline-flex items-center justify-center gap-2 text-[13px] font-semibold cursor-pointer hover:bg-[var(--surface-4)]"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <UserPlus size={15} strokeWidth={1.85} />
                      <span>Invite to Group DM</span>
                    </button>
                  </div>
                )}
              </>
            );
          })()}

          {drawerTab === 'threads' && (
            <div className="space-y-2">
              {remoteThreads.length === 0 && (
                <EmptyState
                  compact
                  icon={<MessageSquareText size={16} strokeWidth={1.75} />}
                  title="No threads yet"
                  description="Start a thread from any message to keep discussions tidy."
                />
              )}
              {remoteThreads.map((th) => {
                const opening = openingThreadId === th.id;
                return (
                  <button
                    key={th.id}
                    type="button"
                    disabled={openingThreadId !== null}
                    onClick={() => void handleOpenThread(th)}
                    className="w-full text-left p-3 rounded-[10px] hover:bg-[var(--surface-4)] cursor-pointer space-y-1 disabled:opacity-60"
                    style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[13px] font-medium leading-snug break-words" style={{ color: 'var(--text-primary)' }}>
                        {th.title}
                      </span>
                      {opening && <Loader2 size={13} strokeWidth={1.75} className="animate-spin shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />}
                    </div>
                    <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      <span>{th.starter}</span>
                      <span className="tabular-nums">{th.replyCount} {th.replyCount === 1 ? 'reply' : 'replies'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {drawerTab === 'pins' && (
            <div className="space-y-2">
              {pins.length === 0 && (
                <EmptyState
                  compact
                  icon={<Pin size={16} strokeWidth={1.75} />}
                  title="No pinned messages"
                  description="Pin important notes or links so everyone can find them fast."
                />
              )}
              {pins.map((p) => {
                const author = usersById[p.authorId];
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setJumpMessageId(p.id)}
                    className="w-full p-3 rounded-[10px] text-left hover:bg-[var(--surface-4)] cursor-pointer space-y-1.5"
                    style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Avatar
                          initials={author?.initials || '?'}
                          imageUrl={author?.avatarUrl}
                          color={author?.avatarColor || '#4F7DF3'}
                          size={18}
                        />
                        <span className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                          {author?.displayName ?? 'Member'}
                        </span>
                      </span>
                      <span className="tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                        {p.dateLabel}
                      </span>
                    </div>
                    <p className="text-[12.5px] leading-relaxed break-words line-clamp-4" style={{ color: 'var(--text-secondary)' }}>
                      {p.content}
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          {drawerTab === 'notes' && (
            <div className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!noteInput.trim()) return;
                  addBookmark(noteInput.trim(), noteInput.trim(), targetChannelId);
                  setNoteInput('');
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Add a note"
                  aria-label="Add quick note"
                  className="flex-1 min-w-0 h-9 px-2.5 rounded-[8px] text-[12.5px]"
                  style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                />
                <button
                  type="submit"
                  aria-label="Save note"
                  className="lc-press flex items-center justify-center w-9 h-9 rounded-[8px] shrink-0 cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  <Plus size={15} strokeWidth={1.75} />
                </button>
              </form>

              {bookmarks.length === 0 && (
                <EmptyState
                  compact
                  icon={<Bookmark size={16} strokeWidth={1.75} />}
                  title="No saved notes"
                  description="Save quick reminders or snippets for later."
                />
              )}

              {bookmarks.map((bm) => (
                <div
                  key={bm.id}
                  className="p-3 rounded-[10px] space-y-1"
                  style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[12.5px] font-medium leading-snug break-words" style={{ color: 'var(--text-primary)' }}>
                      {bm.noteText}
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteBookmark(bm.id)}
                      aria-label="Delete note"
                      className="shrink-0 opacity-60 hover:opacity-100 cursor-pointer"
                      style={{ color: 'var(--status-dnd)' }}
                    >
                      <Trash2 size={13} strokeWidth={1.75} />
                    </button>
                  </div>
                  {bm.snippet && bm.snippet !== bm.noteText && (
                    <p className="text-[12px] break-words line-clamp-3" style={{ color: 'var(--text-secondary)' }}>
                      {bm.snippet}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          {drawerTab === 'search' && (
            <div className="space-y-3">
              <div className="relative">
                <SmoothInput
                  type="text"
                  wrapperClassName="w-full"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search messages…"
                  aria-label="Search messages"
                  className="w-full h-9 pl-3 pr-8 rounded-[8px] text-[13px]"
                  style={{
                    backgroundColor: 'var(--surface-0)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                />
                {rpcLoading && (
                  <Loader2
                    size={13}
                    strokeWidth={1.75}
                    className="animate-spin absolute right-2.5 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--accent)' }}
                  />
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['from:', 'in:', 'has:image', 'has:link', 'has:file', 'before:', 'after:', 'pinned:true'].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() =>
                      setQuery((prev) => {
                        const trimmed = prev.trim();
                        if (!trimmed) return chip;
                        if (trimmed.includes(chip)) return prev;
                        return `${trimmed} ${chip}`;
                      })
                    }
                    className="mono-font text-[10.5px] px-2 h-6 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                  >
                    {chip}
                  </button>
                ))}
              </div>
              {query.trim().length >= 2 && !rpcLoading && searchResults.length === 0 && (
                <EmptyState
                  compact
                  icon={<Search size={16} strokeWidth={1.75} />}
                  title="No matching messages"
                  description="Try a different keyword or filter."
                />
              )}
              <div className="space-y-2">
                {searchResults.map((m) => {
                  const author = usersById[m.authorId];
                  const hitChannel =
                    m.channelId && m.channelId !== targetChannelId
                      ? channels.find((c) => c.id === m.channelId)
                      : undefined;
                  return (
                    <button
                      key={`${m.channelId}:${m.id}`}
                      type="button"
                      onClick={() => handleJumpToHit(m)}
                      className="group w-full p-2.5 rounded-[8px] text-left hover:bg-[var(--surface-4)] cursor-pointer space-y-1"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <Avatar
                            initials={author?.initials || '?'}
                            imageUrl={author?.avatarUrl}
                            color={author?.avatarColor || '#4F7DF3'}
                            size={18}
                          />
                          <span className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                            {author?.displayName ?? 'Member'}
                          </span>
                        </span>
                        <span className="tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                          {m.timeLabel}
                        </span>
                      </div>
                      {(hitChannel || m.isPinned) && (
                        <div className="flex items-center gap-1.5 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                          {hitChannel && <span className="truncate">#{hitChannel.name}</span>}
                          {m.isPinned && (
                            <span className="inline-flex items-center gap-0.5" style={{ color: 'var(--accent-warm)' }}>
                              <Pin size={9} strokeWidth={1.75} /> Pinned
                            </span>
                          )}
                        </div>
                      )}
                      <p className="text-[12px] line-clamp-3 break-words" style={{ color: 'var(--text-secondary)' }}>
                        {renderHighlightedSnippet(m.content || (m.hasAttachment ? '📎 Attachment' : ''), parsedQuery.text)}
                      </p>
                      <div className="text-[10.5px] font-medium opacity-0 group-hover:opacity-100 transition-opacity" style={{ color: 'var(--accent)' }}>
                        Jump to Message
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </FadeScrollArea>
      </aside>
    </>
  );
}
