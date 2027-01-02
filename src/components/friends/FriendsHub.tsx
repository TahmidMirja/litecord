import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  MessageSquare,
  MonitorUp,
  PhoneCall,
  Radio,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type { AvatarFrame } from '../../config/brand';
import { ILLUSTRATION_ASSETS } from '../../config/assets';
import type { FriendsTab, UserStatus } from '../../types/models';
import { useAppStore } from '../../stores/useAppStore';
import { FadeScrollArea } from '../ui/FadeScrollArea';
import { RollingNumber } from '../ui/RollingNumber';
import { SmoothInput } from '../ui/SmoothCaret';
import { useVoiceStore } from '../../stores/useVoiceStore';
import { getSupabase } from '../../lib/supabase';
import {
  findUserByHandleRemote,
  sendFriendRequestRemote,
  type RemoteHandleMatch,
} from '../../lib/supabaseData';
import { Avatar } from '../ui/Avatar';
import { StatusIcon } from '../ui/StatusIcon';
import { ConfirmDialog, EmptyState, LcTooltip } from '../ui/primitives';

type HubTab = FriendsTab | 'add';

interface HydratedFriendProfile {
  avatarUrl: string | null;
  avatarFrame: AvatarFrame;
  preferredStatus: UserStatus;
  customStatus?: string;
}

const TABS: { id: HubTab; label: string }[] = [
  { id: 'online', label: 'Online' },
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'add', label: 'Add Friend' },
];

/** Normalizes any raw status (including DB 'invisible') so invisible users appear offline to others. */
function normalizeVisibleStatus(raw: string | null | undefined): UserStatus {
  if (raw === 'online' || raw === 'idle' || raw === 'dnd') return raw;
  return 'offline';
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatStatusLabel(status: UserStatus): string {
  if (status === 'dnd') return 'Do Not Disturb';
  if (status === 'idle') return 'Idle';
  if (status === 'online') return 'Online';
  return 'Offline';
}

export function FriendsHub() {
  const friends = useAppStore((s) => s.friends);
  const authUserId = useAppStore((s) => s.authUserId);
  const remoteProfile = useAppStore((s) => s.remoteProfile);
  const usersById = useAppStore((s) => s.usersById);
  const presenceByUserId = useAppStore((s) => s.presenceByUserId);
  const channels = useAppStore((s) => s.channels);
  const dms = useAppStore((s) => s.dms);
  const servers = useAppStore((s) => s.servers);
  const activeCall = useAppStore((s) => s.activeCall);
  const friendsTab = useAppStore((s) => s.friendsTab);
  const setFriendsTab = useAppStore((s) => s.setFriendsTab);
  const refreshWorkspace = useAppStore((s) => s.refreshWorkspace);
  const createLiveDmOrGroup = useAppStore((s) => s.createLiveDmOrGroup);
  const acceptFriend = useAppStore((s) => s.acceptFriend);
  const removeOrDeclineFriend = useAppStore((s) => s.removeOrDeclineFriend);
  const blockFriend = useAppStore((s) => s.blockFriend);
  const unblockFriend = useAppStore((s) => s.unblockFriend);
  const selectServer = useAppStore((s) => s.selectServer);
  const selectDm = useAppStore((s) => s.selectDm);
  const joinVoiceChannel = useAppStore((s) => s.joinVoiceChannel);
  const setProfilePopoverUserId = useAppStore((s) => s.setProfilePopoverUserId);
  const addToast = useAppStore((s) => s.addToast);

  const [addMode, setAddMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [addInput, setAddInput] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupResults, setLookupResults] = useState<RemoteHandleMatch[] | null>(null);
  const [sendingToId, setSendingToId] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [hydratedProfiles, setHydratedProfiles] = useState<Record<string, HydratedFriendProfile>>({});
  const [confirmAction, setConfirmAction] = useState<{
    kind: 'remove' | 'block';
    userId: string;
    displayName: string;
  } | null>(null);

  const lookupInFlightRef = useRef(false);
  const actionInFlightRef = useRef(false);
  const addInputRef = useRef<HTMLInputElement | null>(null);

  // If another part of the shell updates friendsTab, leave the Add Friend tab cleanly.
  useEffect(() => {
    setAddMode(false);
  }, [friendsTab]);

  // Focus handle input when switching to the Add Friend tab.
  useEffect(() => {
    if (addMode) {
      addInputRef.current?.focus();
    }
  }, [addMode]);

  // Hydrate avatar_url / avatar_frame / preferred_status for friend rows (fetchFriendshipsRemote omits avatar_url).
  const friendIdsKey = useMemo(
    () => friends.map((f) => f.user.id).sort().join(','),
    [friends],
  );

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !authUserId || !friendIdsKey) return;
    const ids = friendIdsKey.split(',').filter(Boolean);
    if (ids.length === 0) return;

    let cancelled = false;
    void sb
      .from('profiles')
      .select('id,avatar_url,avatar_frame,preferred_status,custom_status')
      .in('id', ids)
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        const map: Record<string, HydratedFriendProfile> = {};
        for (const row of data as Array<{
          id: string;
          avatar_url: string | null;
          avatar_frame: AvatarFrame | null;
          preferred_status: string | null;
          custom_status: string | null;
        }>) {
          map[row.id] = {
            avatarUrl: row.avatar_url ?? null,
            avatarFrame: row.avatar_frame ?? 'none',
            preferredStatus: normalizeVisibleStatus(row.preferred_status),
            customStatus: row.custom_status || undefined,
          };
        }
        setHydratedProfiles(map);
      });

    return () => {
      cancelled = true;
    };
  }, [authUserId, friendIdsKey]);

  const activeTab: HubTab = addMode ? 'add' : friendsTab;

  const handleSelectTab = (tab: HubTab) => {
    setNotice(null);
    if (tab === 'add') {
      setAddMode(true);
    } else {
      setAddMode(false);
      setFriendsTab(tab);
    }
  };

  const enriched = useMemo(() => {
    return friends.map((f) => {
      const pres = presenceByUserId[f.user.id];
      const hydrated = hydratedProfiles[f.user.id];
      const cached = usersById[f.user.id];
      // Invisible users always map to 'offline' for others.
      const liveStatus = pres
        ? normalizeVisibleStatus(pres.status)
        : normalizeVisibleStatus(hydrated?.preferredStatus ?? f.user.status);
      const isVisibleOnline = liveStatus !== 'offline';
      const voiceChannelId = isVisibleOnline ? (pres?.voiceChannelId ?? null) : null;
      // Privacy-strict: ONLY match channels or DMs the current user belongs to and can view.
      const voiceChannel = voiceChannelId
        ? channels.find((c) => c.id === voiceChannelId && (c.kind === 'voice' || c.kind === 'stage')) ?? null
        : null;
      const voiceDm =
        voiceChannelId && !voiceChannel
          ? dms.find((d) => d.id === voiceChannelId) ?? null
          : null;
      const mutualVoiceContext = voiceChannel
        ? (servers.find((s) => s.id === voiceChannel.serverId)?.name ?? 'Server')
        : voiceDm
          ? (voiceDm.isGroup ? 'Group Call' : 'Direct Call')
          : null;
      const liveVoiceChannel = isVisibleOnline
        ? (voiceChannel?.name ?? voiceDm?.name ?? null)
        : null;
      const liveVoiceId = voiceChannel?.id ?? voiceDm?.id ?? null;
      const liveVoiceServerId = voiceChannel?.serverId ?? null;
      const liveVoiceKind: 'voice' | 'stage' | 'dm' | null = voiceChannel
        ? (voiceChannel.kind === 'stage' ? 'stage' : 'voice')
        : voiceDm
          ? 'dm'
          : null;
      const liveStreaming = isVisibleOnline && Boolean(pres?.streaming);
      const liveCustomStatus = isVisibleOnline
        ? (pres?.customStatus || hydrated?.customStatus || f.user.customStatus)
        : undefined;

      return {
        ...f,
        avatarUrl: hydrated?.avatarUrl ?? cached?.avatarUrl ?? f.user.avatarUrl ?? null,
        avatarFrame: hydrated?.avatarFrame ?? cached?.avatarFrame ?? f.user.avatarFrame ?? 'none',
        liveStatus,
        liveVoiceChannelId: liveVoiceId,
        liveVoiceServerId,
        liveVoiceKind,
        liveVoiceContext: mutualVoiceContext,
        liveVoiceChannel,
        liveStreaming,
        liveCustomStatus: liveCustomStatus?.trim() || undefined,
        isSpeaking: isVisibleOnline && Boolean(pres?.speaking),
      };
    });
  }, [friends, presenceByUserId, hydratedProfiles, usersById, channels, dms, servers]);

  const acceptedFriends = useMemo(
    () => enriched.filter((f) => f.relation === 'online' || f.relation === 'all'),
    [enriched],
  );

  const pendingIncomingCount = useMemo(
    () => friends.filter((f) => f.relation === 'pending_in').length,
    [friends],
  );
  const pendingTotalCount = useMemo(
    () => friends.filter((f) => f.relation === 'pending_in' || f.relation === 'pending_out').length,
    [friends],
  );

  const tabFiltered = useMemo(() => {
    if (friendsTab === 'online') {
      return acceptedFriends.filter((f) => f.liveStatus !== 'offline');
    }
    if (friendsTab === 'all') {
      return acceptedFriends;
    }
    if (friendsTab === 'pending') {
      return enriched.filter((f) => f.relation === 'pending_in' || f.relation === 'pending_out');
    }
    return enriched.filter((f) => f.relation === 'blocked');
  }, [friendsTab, acceptedFriends, enriched]);

  const list = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^[@#]/, '');
    if (!q) return tabFiltered;
    return tabFiltered.filter(
      (f) =>
        f.user.displayName.toLowerCase().includes(q) ||
        f.user.username.toLowerCase().includes(q) ||
        f.user.friendCode.toLowerCase().includes(q) ||
        (f.liveCustomStatus?.toLowerCase().includes(q) ?? false),
    );
  }, [tabFiltered, searchQuery]);

  // Active Now: strictly privacy-safe accepted friends in a mutual VC / Group DM call (plus online statuses below).
  const activeVoiceFriends = useMemo(
    () =>
      acceptedFriends.filter(
        (f) => f.liveStatus !== 'offline' && Boolean(f.liveVoiceChannelId && f.liveVoiceChannel),
      ),
    [acceptedFriends],
  );

  const activeStatusOnlyFriends = useMemo(
    () =>
      acceptedFriends.filter(
        (f) =>
          f.liveStatus !== 'offline' &&
          !f.liveVoiceChannelId &&
          Boolean(f.liveCustomStatus),
      ),
    [acceptedFriends],
  );

  const activeParticipantsByChannel = useMemo(() => {
    const map = new Map<string, Array<{ id: string; name: string; initials: string; avatarUrl: string | null; color: string; speaking: boolean }>>();
    for (const p of Object.values(presenceByUserId)) {
      if (p.status === 'offline' || !p.voiceChannelId) continue;
      const u = usersById[p.userId];
      const list = map.get(p.voiceChannelId) ?? [];
      list.push({
        id: p.userId,
        name: u?.serverNickname || u?.displayName || 'Member',
        initials: u?.initials || '?',
        avatarUrl: u?.avatarUrl ?? null,
        color: u?.avatarColor || '#4F7DF3',
        speaking: Boolean(p.speaking),
      });
      map.set(p.voiceChannelId, list);
    }
    return map;
  }, [presenceByUserId, usersById]);

  const activeNowCount = activeVoiceFriends.length + activeStatusOnlyFriends.length;

  const getExistingRelation = (targetId: string) =>
    friends.find((f) => f.user.id === targetId)?.relation ?? null;

  const sendRequestToMatch = async (match: RemoteHandleMatch) => {
    if (sendingToId) return;
    if (!authUserId) {
      setNotice({ tone: 'error', text: 'Please sign in first to add friends.' });
      return;
    }
    if (match.id === authUserId) {
      setNotice({ tone: 'error', text: 'You cannot send a friend request to yourself.' });
      return;
    }
    const existing = getExistingRelation(match.id);
    if (existing === 'online' || existing === 'all') {
      setNotice({ tone: 'info', text: `You are already friends with @${match.username}.` });
      return;
    }
    if (existing === 'pending_out') {
      setNotice({ tone: 'info', text: `A friend request to @${match.username} is already pending.` });
      return;
    }
    if (existing === 'pending_in') {
      setNotice({ tone: 'info', text: `@${match.username} already sent you a request. Accept it below or in Pending.` });
      return;
    }
    if (existing === 'blocked') {
      setNotice({ tone: 'error', text: `Cannot send a request while @${match.username} is blocked.` });
      return;
    }

    setSendingToId(match.id);
    try {
      const ok = await sendFriendRequestRemote(match.id);
      if (ok) {
        setNotice({ tone: 'success', text: `Friend request sent to @${match.username}.` });
        setAddInput('');
        await refreshWorkspace();
      } else {
        setNotice({
          tone: 'error',
          text: `Could not send request to @${match.username}. It may already exist or be blocked.`,
        });
      }
    } finally {
      setSendingToId(null);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lookupInFlightRef.current) return;
    const raw = addInput.trim();
    if (!raw) {
      setNotice({ tone: 'error', text: 'Enter an exact @username or 6-character #friend code.' });
      return;
    }
    if (!authUserId) {
      setNotice({ tone: 'error', text: 'Please sign in first to add friends.' });
      return;
    }

    const cleaned = raw.replace(/^[@#]/, '').trim();
    if (cleaned.length < 2) {
      setNotice({ tone: 'error', text: 'Enter a complete @username or 6-character #friend code.' });
      return;
    }

    if (
      remoteProfile &&
      (cleaned.toLowerCase() === remoteProfile.username.toLowerCase() ||
        cleaned.toUpperCase() === remoteProfile.friend_code.toUpperCase())
    ) {
      setLookupResults(null);
      setNotice({ tone: 'error', text: 'You cannot send a friend request to yourself.' });
      return;
    }

    lookupInFlightRef.current = true;
    setLookupBusy(true);
    setNotice(null);
    try {
      const matches = await findUserByHandleRemote(raw);
      setLookupResults(matches);
      if (matches.length === 0) {
        setNotice({ tone: 'error', text: `No LiteCord user found matching "${raw}". Check spelling and try again.` });
        return;
      }
      if (matches.length === 1) {
        // Show the matched user card so the sender manually chooses whether to send a request!
        setNotice({
          tone: 'info',
          text: `Found "${matches[0].display_name}". Click Send Request below to add them.`,
        });
      } else {
        setNotice({
          tone: 'info',
          text: `Found ${matches.length} matching accounts. Select the user you want to add.`,
        });
      }
    } finally {
      lookupInFlightRef.current = false;
      setLookupBusy(false);
    }
  };

  const runFriendAction = async (
    userId: string,
    fn: () => Promise<boolean>,
    successText: string,
    errorText: string,
  ) => {
    if (actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setActionBusyId(userId);
    try {
      const ok = await fn();
      setNotice({ tone: ok ? 'success' : 'error', text: ok ? successText : errorText });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : errorText });
    } finally {
      actionInFlightRef.current = false;
      setActionBusyId(null);
    }
  };

  const handleOpenDm = async (userId: string, displayName: string, startCall: boolean) => {
    if (actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setActionBusyId(userId);
    try {
      const dmId = await createLiveDmOrGroup(displayName, [userId], false);
      if (!dmId) {
        setNotice({
          tone: 'error',
          text: `Could not open a direct message with ${displayName}. Check privacy or block settings.`,
        });
        return;
      }
      if (startCall) {
        joinVoiceChannel(dmId, `${displayName} (Call)`);
      }
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : `Could not open a direct message with ${displayName}.`,
      });
    } finally {
      actionInFlightRef.current = false;
      setActionBusyId(null);
    }
  };

  const handleCopyOwnHandle = async () => {
    if (!remoteProfile) return;
    const text = `@${remoteProfile.username}`;
    try {
      await navigator.clipboard.writeText(text);
      addToast(`Copied ${text}`);
    } catch {
      addToast(`Your handle is ${text}`);
    }
  };

  const noticeStyle =
    notice?.tone === 'success'
      ? { backgroundColor: 'rgba(35,165,89,0.12)', border: '1px solid rgba(35,165,89,0.32)', color: 'var(--text-primary)' }
      : notice?.tone === 'error'
        ? { backgroundColor: 'rgba(218,55,60,0.12)', border: '1px solid rgba(218,55,60,0.32)', color: 'var(--text-primary)' }
        : { backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' };

  const tabHeadingLabel =
    friendsTab === 'online'
      ? 'Online'
      : friendsTab === 'all'
        ? 'All Friends'
        : friendsTab === 'pending'
          ? 'Pending'
          : 'Blocked';

  const showZeroFriendsHero =
    !addMode &&
    !searchQuery.trim() &&
    (friendsTab === 'all' || friendsTab === 'online') &&
    acceptedFriends.length === 0;

  return (
    <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden" style={{ backgroundColor: 'var(--surface-2)' }}>
      {/* Primary Friends Column */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden" style={{ backgroundColor: 'var(--surface-2)' }}>
        {/* Tab Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 shrink-0"
          style={{ borderBottom: '1px solid var(--border-subtle)' }}
        >
          <div role="tablist" aria-label="Friends views" className="flex items-center gap-1 flex-wrap">
            {TABS.map((t) => {
              const active = activeTab === t.id;
              const isAdd = t.id === 'add';
              return (
                <button
                  key={t.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => handleSelectTab(t.id)}
                  className="lc-press flex items-center gap-1.5 px-3 h-8 rounded-[8px] text-[13px] font-medium cursor-pointer"
                  style={
                    isAdd
                      ? {
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--accent)',
                          color: active ? 'var(--accent)' : 'var(--accent-ink)',
                          border: active ? '1px solid var(--accent)' : '1px solid transparent',
                        }
                      : {
                          backgroundColor: active ? 'var(--surface-4)' : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }
                  }
                >
                  {isAdd && <UserPlus size={14} strokeWidth={1.75} />}
                  <span>{t.label}</span>
                  {t.id === 'pending' && pendingTotalCount > 0 && (
                    <span
                      className="tabular-nums text-[11px] font-semibold px-1.5 rounded-full text-white"
                      style={{
                        backgroundColor: pendingIncomingCount > 0 ? 'var(--status-dnd)' : 'var(--surface-4)',
                        color: pendingIncomingCount > 0 ? '#FFFFFF' : 'var(--text-secondary)',
                      }}
                    >
                      {pendingTotalCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {!addMode && acceptedFriends.length > 0 && (
            <span className="hidden sm:inline text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {acceptedFriends.filter((f) => f.liveStatus !== 'offline').length} online · {acceptedFriends.length} total
            </span>
          )}
        </div>

        {/* Inline Feedback Notice */}
        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="mx-4 mt-3 px-3.5 py-2.5 rounded-[8px] flex items-center justify-between gap-3 text-[12.5px] shrink-0"
            style={noticeStyle}
          >
            <span className="min-w-0 break-words">{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="shrink-0 p-0.5 rounded hover:bg-[var(--surface-4)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {addMode ? (
          /* Dedicated Add Friend Tab */
          <div className="flex-1 overflow-y-auto lc-scroll p-5 sm:p-6">
            <div className="max-w-[560px] space-y-5">
              <div className="space-y-1">
                <h2 className="text-[16px] font-semibold tracking-[-0.01em]" style={{ color: 'var(--text-primary)' }}>
                  Add Friend
                </h2>
                <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Enter a friend&apos;s exact <span className="mono-font">@username</span> or 6-character{' '}
                  <span className="mono-font">#friend code</span> to look up their account and send a request.
                </p>
              </div>

              <form onSubmit={(e) => void handleAddSubmit(e)} className="space-y-2.5">
                <div
                  className="flex items-center gap-2 p-1.5 pl-3 rounded-[10px]"
                  style={{
                    backgroundColor: 'var(--surface-1)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <input
                    ref={addInputRef}
                    type="text"
                    value={addInput}
                    onChange={(e) => {
                      setAddInput(e.target.value);
                      if (lookupResults) setLookupResults(null);
                    }}
                    placeholder="Enter @username or #CODE"
                    aria-label="Username or friend code"
                    autoComplete="off"
                    spellCheck={false}
                    className="flex-1 min-w-0 h-9 bg-transparent text-[13.5px] focus:outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                  <button
                    type="submit"
                    disabled={lookupBusy || !addInput.trim()}
                    className="lc-press shrink-0 inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    <UserPlus size={14} strokeWidth={1.75} />
                    <span>{lookupBusy ? 'Checking…' : 'Send Friend Request'}</span>
                  </button>
                </div>
              </form>

              {/* Share Own Handle */}
              {remoteProfile && (
                <div
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[10px]"
                  style={{
                    backgroundColor: 'var(--surface-1)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0 text-[12.5px]">
                    <span style={{ color: 'var(--text-muted)' }}>Your handle: </span>
                    <span className="mono-font font-medium" style={{ color: 'var(--text-primary)' }}>
                      @{remoteProfile.username}
                    </span>
                    {remoteProfile.friend_code && (
                      <span className="mono-font ml-2" style={{ color: 'var(--text-muted)' }}>
                        #{remoteProfile.friend_code}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyOwnHandle()}
                    className="lc-press shrink-0 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] text-[12px] font-medium hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface-3)',
                      color: 'var(--text-secondary)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <Copy size={12} strokeWidth={1.75} />
                    <span>Copy</span>
                  </button>
                </div>
              )}

              {/* Exact DB Lookup Results */}
              {lookupResults && lookupResults.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div
                    className="text-[11px] font-semibold uppercase tracking-[0.06em]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Lookup Result{lookupResults.length === 1 ? '' : 's'} — {lookupResults.length}
                  </div>
                  {lookupResults.map((m) => {
                    const isSelf = m.id === authUserId;
                    const existing = getExistingRelation(m.id);
                    const isBusy = sendingToId === m.id || actionBusyId === m.id;
                    return (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[10px]"
                        style={{
                          backgroundColor: 'var(--surface-1)',
                          border: '1px solid var(--border-default)',
                        }}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar
                            initials={initialsOf(m.display_name || m.username)}
                            imageUrl={m.avatar_url}
                            alt={m.display_name || m.username}
                            color="#4F7DF3"
                            size={36}
                          />
                          <div className="min-w-0">
                            <div className="text-[14px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                              {m.display_name || m.username}
                            </div>
                            <div className="mono-font text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                              @{m.username}
                              {m.friend_code ? ` · #${m.friend_code}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {isSelf ? (
                            <span
                              className="px-2.5 py-1 rounded-[6px] text-[12px] font-medium"
                              style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-muted)' }}
                            >
                              You
                            </span>
                          ) : existing === 'online' || existing === 'all' ? (
                            <span
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] text-[12px] font-medium"
                              style={{ backgroundColor: 'rgba(35,165,89,0.12)', color: 'var(--status-online)' }}
                            >
                              <UserCheck size={13} strokeWidth={1.75} />
                              Friends
                            </span>
                          ) : existing === 'pending_out' ? (
                            <span
                              className="px-2.5 py-1 rounded-[6px] text-[12px] font-medium"
                              style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                            >
                              Pending
                            </span>
                          ) : existing === 'pending_in' ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void runFriendAction(
                                  m.id,
                                  () => acceptFriend(m.id),
                                  `Accepted ${m.display_name || m.username}.`,
                                  `Could not accept ${m.display_name || m.username}.`,
                                )
                              }
                              className="lc-press h-8 px-3 rounded-[8px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
                              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                            >
                              Accept
                            </button>
                          ) : existing === 'blocked' ? (
                            <span
                              className="px-2.5 py-1 rounded-[6px] text-[12px] font-medium"
                              style={{ backgroundColor: 'rgba(218,55,60,0.12)', color: 'var(--status-dnd)' }}
                            >
                              Blocked
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void sendRequestToMatch(m)}
                              className="lc-press h-8 px-3 rounded-[8px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
                              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                            >
                              {sendingToId === m.id ? 'Sending…' : 'Send Request'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Quick note when lookup ran and returned 0 results */}
              {lookupResults && lookupResults.length === 0 && (
                <div
                  className="px-4 py-6 rounded-[10px] text-center text-[13px]"
                  style={{
                    backgroundColor: 'var(--surface-1)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  No account matched that handle. Handles are exact — try checking spelling or asking for their{' '}
                  <span className="mono-font">#friend code</span>.
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Online / All / Pending / Blocked List */
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Search Bar across Online / All / Pending / Blocked */}
            {!showZeroFriendsHero && (
              <div className="px-4 pt-3.5 pb-1 shrink-0">
                <div
                  className="flex items-center gap-2 h-9 px-3 rounded-[8px]"
                  style={{
                    backgroundColor: 'var(--surface-1)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <Search size={14} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
                  <SmoothInput
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`Search ${tabHeadingLabel.toLowerCase()}…`}
                    aria-label={`Search ${tabHeadingLabel}`}
                    className="flex-1 min-w-0 bg-transparent text-[13px] focus:outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="p-0.5 rounded hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>
            )}

            <FadeScrollArea className="flex-1 p-4 space-y-2">
              {!showZeroFriendsHero && (
                <div
                  className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-[0.06em]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {tabHeadingLabel} — <RollingNumber value={list.length} />
                </div>
              )}

              {showZeroFriendsHero ? (
                <div className="py-10">
                  <EmptyState
                    illustration={ILLUSTRATION_ASSETS['empty-friends']}
                    illustrationAlt="No friends yet"
                    title="No friends yet"
                    description="Add someone using their exact @username or #friend code to start direct messages, group chats, and voice calls."
                    action={
                      <button
                        type="button"
                        onClick={() => handleSelectTab('add')}
                        className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        <UserPlus size={15} strokeWidth={1.75} />
                        <span>Add a Friend</span>
                      </button>
                    }
                  />
                </div>
              ) : list.length === 0 && searchQuery.trim() ? (
                <EmptyState
                  compact
                  icon={<Search size={18} strokeWidth={1.75} />}
                  title="No matching friends"
                  description={`No one in ${tabHeadingLabel} matched "${searchQuery.trim()}".`}
                  action={
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="lc-press h-8 px-3 rounded-[8px] text-[12.5px] font-medium hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-3)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border-default)',
                      }}
                    >
                      Clear search
                    </button>
                  }
                />
              ) : list.length === 0 ? (
                <EmptyState
                  compact
                  icon={<Users size={18} strokeWidth={1.75} />}
                  title={
                    friendsTab === 'online'
                      ? 'No friends online right now'
                      : friendsTab === 'pending'
                        ? 'No pending requests'
                        : friendsTab === 'blocked'
                          ? 'No blocked users'
                          : 'No friends here'
                  }
                  description={
                    friendsTab === 'online'
                      ? 'When your friends come online, they will appear here automatically.'
                      : friendsTab === 'pending'
                        ? 'Incoming and outgoing friend requests will show up here.'
                        : friendsTab === 'blocked'
                          ? 'Anyone you block will appear here and can be unblocked anytime.'
                          : 'Add friends to see them listed here.'
                  }
                />
              ) : (
                list.map(
                  ({
                    user,
                    relation,
                    mutualServers,
                    avatarUrl,
                    avatarFrame,
                    liveStatus,
                    liveVoiceChannel,
                    liveCustomStatus,
                    isSpeaking,
                  }) => {
                    const rowBusy = actionBusyId === user.id;
                    return (
                      <div
                        key={user.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[10px] hover:bg-[var(--surface-3)] transition-colors"
                        style={{
                          border: '1px solid var(--border-subtle)',
                          backgroundColor: 'var(--surface-1)',
                        }}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setProfilePopoverUserId(user.id);
                            }}
                            title={`View ${user.displayName}'s profile & ID`}
                            aria-label={`View ${user.displayName}'s profile`}
                            className="shrink-0 rounded-full cursor-pointer hover:brightness-105"
                          >
                            <Avatar
                              initials={user.initials}
                              imageUrl={avatarUrl}
                              alt={user.displayName}
                              color={user.avatarColor}
                              size={36}
                              status={relation === 'blocked' || relation === 'pending_in' || relation === 'pending_out' ? undefined : liveStatus}
                              speaking={isSpeaking}
                              frame={avatarFrame}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (relation === 'blocked' || relation === 'pending_in' || relation === 'pending_out') {
                                setProfilePopoverUserId(user.id);
                              } else {
                                void handleOpenDm(user.id, user.displayName, false);
                              }
                            }}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className="text-[14px] font-medium truncate"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {user.displayName}
                              </span>
                              <span className="mono-font text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                                @{user.username}
                              </span>
                              {liveVoiceChannel && relation !== 'blocked' && relation !== 'pending_in' && relation !== 'pending_out' && (
                                <span
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium"
                                  style={{
                                    backgroundColor: 'rgba(35,165,89,0.12)',
                                    color: 'var(--status-online)',
                                  }}
                                >
                                  <Volume2 size={11} strokeWidth={1.75} />
                                  <span className="truncate max-w-[140px]">{liveVoiceChannel}</span>
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[12px] truncate" style={{ color: 'var(--text-secondary)' }}>
                              {relation === 'pending_in' ? (
                                <span>Incoming friend request</span>
                              ) : relation === 'pending_out' ? (
                                <span>Outgoing friend request</span>
                              ) : relation === 'blocked' ? (
                                <span>Blocked</span>
                              ) : liveCustomStatus ? (
                                <>
                                  <StatusIcon status={liveStatus} size={12} />
                                  <span className="truncate">{liveCustomStatus}</span>
                                </>
                              ) : (
                                <>
                                  <StatusIcon status={liveStatus} size={12} />
                                  <span className="truncate">
                                    {mutualServers > 0
                                      ? `${formatStatusLabel(liveStatus)} · ${mutualServers} mutual`
                                      : formatStatusLabel(liveStatus)}
                                  </span>
                                </>
                              )}
                            </div>
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {relation === 'pending_in' ? (
                            /* Global Button Order: Block/Decline LEFT, Accept RIGHT */
                            <>
                              <LcTooltip label="Block user">
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() =>
                                    setConfirmAction({
                                      kind: 'block',
                                      userId: user.id,
                                      displayName: user.displayName,
                                    })
                                  }
                                  aria-label={`Block ${user.displayName}`}
                                  className="lc-press flex items-center justify-center w-9 h-9 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                                  style={{
                                    backgroundColor: 'var(--surface-3)',
                                    color: 'var(--text-muted)',
                                    border: '1px solid var(--border-subtle)',
                                  }}
                                >
                                  <Ban size={14} strokeWidth={1.75} />
                                </button>
                              </LcTooltip>
                              <LcTooltip label="Decline request">
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() =>
                                    void runFriendAction(
                                      user.id,
                                      () => removeOrDeclineFriend(user.id),
                                      `Declined ${user.displayName}.`,
                                      `Could not decline ${user.displayName}.`,
                                    )
                                  }
                                  aria-label={`Decline ${user.displayName}`}
                                  className="lc-press flex items-center justify-center w-9 h-9 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                                  style={{
                                    backgroundColor: 'var(--surface-3)',
                                    color: 'var(--status-dnd)',
                                    border: '1px solid var(--border-subtle)',
                                  }}
                                >
                                  <X size={16} strokeWidth={1.75} />
                                </button>
                              </LcTooltip>
                              <LcTooltip label="Accept request">
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() =>
                                    void runFriendAction(
                                      user.id,
                                      () => acceptFriend(user.id),
                                      `Accepted ${user.displayName}.`,
                                      `Could not accept ${user.displayName}.`,
                                    )
                                  }
                                  aria-label={`Accept ${user.displayName}`}
                                  className="lc-press flex items-center justify-center w-9 h-9 rounded-[8px] cursor-pointer disabled:opacity-50"
                                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                                >
                                  <Check size={16} strokeWidth={1.75} />
                                </button>
                              </LcTooltip>
                            </>
                          ) : relation === 'pending_out' ? (
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() =>
                                void runFriendAction(
                                  user.id,
                                  () => removeOrDeclineFriend(user.id),
                                  `Canceled request to ${user.displayName}.`,
                                  `Could not cancel request to ${user.displayName}.`,
                                )
                              }
                              className="lc-press px-3 h-8 rounded-[8px] text-[12px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                              style={{
                                backgroundColor: 'var(--surface-3)',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--border-subtle)',
                              }}
                            >
                              Cancel
                            </button>
                          ) : relation === 'blocked' ? (
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() =>
                                void runFriendAction(
                                  user.id,
                                  () => unblockFriend(user.id),
                                  `Unblocked ${user.displayName}.`,
                                  `Could not unblock ${user.displayName}.`,
                                )
                              }
                              className="lc-press px-3 h-8 rounded-[8px] text-[12px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                              style={{
                                backgroundColor: 'var(--surface-3)',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--border-subtle)',
                              }}
                            >
                              Unblock
                            </button>
                          ) : (
                            /* Global Button Order: Block/Remove LEFT, Call/Message RIGHT */
                            <>
                              <LcTooltip label="Block user">
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() =>
                                    setConfirmAction({
                                      kind: 'block',
                                      userId: user.id,
                                      displayName: user.displayName,
                                    })
                                  }
                                  aria-label={`Block ${user.displayName}`}
                                  className="lc-press flex items-center justify-center w-9 h-9 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                                  style={{
                                    backgroundColor: 'var(--surface-3)',
                                    color: 'var(--status-dnd)',
                                    border: '1px solid var(--border-subtle)',
                                  }}
                                >
                                  <Ban size={14} strokeWidth={1.75} />
                                </button>
                              </LcTooltip>
                              <LcTooltip label="Remove friend">
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() =>
                                    setConfirmAction({
                                      kind: 'remove',
                                      userId: user.id,
                                      displayName: user.displayName,
                                    })
                                  }
                                  aria-label={`Remove ${user.displayName}`}
                                  className="lc-press flex items-center justify-center w-9 h-9 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                                  style={{
                                    backgroundColor: 'var(--surface-3)',
                                    color: 'var(--text-muted)',
                                    border: '1px solid var(--border-subtle)',
                                  }}
                                >
                                  <UserMinus size={15} strokeWidth={1.75} />
                                </button>
                              </LcTooltip>
                              <LcTooltip label="Voice call">
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => void handleOpenDm(user.id, user.displayName, true)}
                                  aria-label={`Call ${user.displayName}`}
                                  className="lc-press flex items-center justify-center w-9 h-9 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                                  style={{
                                    backgroundColor: 'var(--surface-3)',
                                    color: 'var(--status-online)',
                                    border: '1px solid var(--border-subtle)',
                                  }}
                                >
                                  <PhoneCall size={15} strokeWidth={1.75} />
                                </button>
                              </LcTooltip>
                              <LcTooltip label="Message">
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => void handleOpenDm(user.id, user.displayName, false)}
                                  aria-label={`Message ${user.displayName}`}
                                  className="lc-press flex items-center justify-center w-9 h-9 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                                  style={{
                                    backgroundColor: 'var(--surface-3)',
                                    color: 'var(--text-primary)',
                                    border: '1px solid var(--border-subtle)',
                                  }}
                                >
                                  <MessageSquare size={15} strokeWidth={1.75} />
                                </button>
                              </LcTooltip>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  },
                )
              )}
            </FadeScrollArea>
          </div>
        )}
      </main>

      {/* Right-side Active Now Panel (272px, shown cleanly on wide viewports xl:flex) — Strictly Privacy-Safe */}
      <aside
        aria-label="Active Now"
        className="hidden xl:flex flex-col w-[272px] shrink-0 overflow-hidden"
        style={{
          backgroundColor: 'var(--surface-1)',
          borderLeft: '1px solid var(--border-subtle)',
        }}
      >
        <div
          className="px-4 py-3.5 shrink-0 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--border-subtle)' }}
        >
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]" style={{ color: 'var(--text-primary)' }}>
            Active Now
          </h2>
          {activeNowCount > 0 && (
            <span className="tabular-nums text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              {activeNowCount}
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto lc-scroll p-3 space-y-3">
          {activeNowCount === 0 ? (
            <div className="px-2 py-8 text-center space-y-1.5">
              <div className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                It&apos;s quiet for now...
              </div>
              <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                When a friend joins a mutual voice channel or group call, they&apos;ll appear here with a quick join button.
              </p>
            </div>
          ) : (
            <>
              {activeVoiceFriends.length > 0 && (
                <div className="space-y-2">
                  <div
                    className="px-1 text-[10.5px] font-semibold uppercase tracking-[0.06em]"
                    style={{ color: 'var(--status-online)' }}
                  >
                    In Mutual Voice — {activeVoiceFriends.length}
                  </div>
                  {activeVoiceFriends.map(
                    ({
                      user,
                      avatarUrl,
                      avatarFrame,
                      liveStatus,
                      liveVoiceChannelId,
                      liveVoiceServerId,
                      liveVoiceKind,
                      liveVoiceContext,
                      liveVoiceChannel,
                      liveStreaming,
                      liveCustomStatus,
                      isSpeaking,
                    }) => {
                      const roomParticipants = liveVoiceChannelId
                        ? (activeParticipantsByChannel.get(liveVoiceChannelId) ?? [])
                        : [];
                      const selfInRoom = Boolean(liveVoiceChannelId && activeCall?.channelId === liveVoiceChannelId);

                      return (
                        <div
                          key={user.id}
                          className="p-3 rounded-[10px] space-y-2.5"
                          style={{
                            backgroundColor: 'var(--surface-2)',
                            border: '1px solid rgba(35,165,89,0.24)',
                          }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setProfilePopoverUserId(user.id)}
                              className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <Avatar
                                initials={user.initials}
                                imageUrl={avatarUrl}
                                alt={user.displayName}
                                color={user.avatarColor}
                                size={32}
                                status={liveStatus}
                                speaking={isSpeaking}
                                frame={avatarFrame}
                                ringBg="var(--surface-2)"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="text-[13px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                  {user.displayName}
                                </div>
                                <div className="flex items-center gap-1 text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                  {liveVoiceContext ? (
                                    <span className="truncate">{liveVoiceContext}</span>
                                  ) : (
                                    <>
                                      <StatusIcon status={liveStatus} size={11} />
                                      <span className="truncate">{formatStatusLabel(liveStatus)}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </button>
                            {liveStreaming && (
                              <span
                                className="shrink-0 px-1.5 py-[1px] rounded text-[9.5px] font-bold uppercase tracking-wide text-white"
                                style={{ backgroundColor: 'var(--status-dnd)' }}
                              >
                                Live
                              </span>
                            )}
                          </div>

                          {liveVoiceChannel && liveVoiceChannelId && (
                            <div
                              className="p-2 rounded-[8px] space-y-2"
                              style={{
                                backgroundColor: 'rgba(35,165,89,0.10)',
                                border: '1px solid rgba(35,165,89,0.22)',
                              }}
                            >
                              <div
                                className="flex items-center gap-1.5 min-w-0 text-[12px] font-medium"
                                style={{ color: 'var(--status-online)' }}
                              >
                                {liveVoiceKind === 'stage' ? (
                                  <Radio size={13} strokeWidth={1.75} className="shrink-0" />
                                ) : (
                                  <Volume2 size={13} strokeWidth={1.75} className="shrink-0" />
                                )}
                                <span className="truncate">{liveVoiceChannel}</span>
                              </div>

                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center -space-x-1.5 min-w-0">
                                  {roomParticipants.slice(0, 4).map((p) => (
                                    <div
                                      key={p.id}
                                      title={p.name}
                                      className="rounded-full shrink-0"
                                      style={{ border: '1.5px solid var(--surface-2)' }}
                                    >
                                      <Avatar
                                        initials={p.initials}
                                        imageUrl={p.avatarUrl}
                                        alt={p.name}
                                        color={p.color}
                                        size={20}
                                        speaking={p.speaking}
                                      />
                                    </div>
                                  ))}
                                  {roomParticipants.length > 4 && (
                                    <span className="tabular-nums pl-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                      +{roomParticipants.length - 4}
                                    </span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    if (liveVoiceServerId) selectServer(liveVoiceServerId);
                                    else selectDm(liveVoiceChannelId);
                                    joinVoiceChannel(liveVoiceChannelId, liveVoiceChannel);
                                    if (liveStreaming) {
                                      const vs = useVoiceStore.getState();
                                      vs.setSpotlightIdentity(user.id);
                                      vs.setLayoutMode('focus');
                                    }
                                  }}
                                  className="lc-press shrink-0 inline-flex items-center gap-1 px-2.5 h-6 rounded-[6px] text-[11px] font-semibold text-white cursor-pointer"
                                  style={{
                                    backgroundColor: liveStreaming ? 'var(--status-dnd)' : 'var(--status-online)',
                                  }}
                                >
                                  {liveStreaming ? (
                                    <>
                                      <MonitorUp size={11} strokeWidth={1.75} />
                                      <span>Watch</span>
                                    </>
                                  ) : (
                                    <span>{selfInRoom ? 'Open' : 'Join Voice'}</span>
                                  )}
                                </button>
                              </div>
                            </div>
                          )}

                          {liveCustomStatus && (
                            <p
                              className="text-[11.5px] leading-snug break-words px-0.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {liveCustomStatus}
                            </p>
                          )}
                        </div>
                      );
                    },
                  )}
                </div>
              )}

              {activeStatusOnlyFriends.length > 0 && (
                <div className="space-y-2">
                  <div
                    className="px-1 text-[10.5px] font-semibold uppercase tracking-[0.06em]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Statuses — {activeStatusOnlyFriends.length}
                  </div>
                  {activeStatusOnlyFriends.map(
                    ({ user, avatarUrl, avatarFrame, liveStatus, liveCustomStatus, isSpeaking }) => (
                      <div
                        key={user.id}
                        className="p-2.5 rounded-[10px] space-y-1.5"
                        style={{
                          backgroundColor: 'var(--surface-2)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setProfilePopoverUserId(user.id)}
                          className="w-full flex items-center gap-2.5 text-left cursor-pointer"
                        >
                          <Avatar
                            initials={user.initials}
                            imageUrl={avatarUrl}
                            alt={user.displayName}
                            color={user.avatarColor}
                            size={28}
                            status={liveStatus}
                            speaking={isSpeaking}
                            frame={avatarFrame}
                            ringBg="var(--surface-2)"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                              {user.displayName}
                            </div>
                            <div className="flex items-center gap-1 text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                              <StatusIcon status={liveStatus} size={11} />
                              <span className="truncate">{formatStatusLabel(liveStatus)}</span>
                            </div>
                          </div>
                        </button>
                        {liveCustomStatus && (
                          <p
                            className="text-[11.5px] leading-snug break-words px-0.5"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {liveCustomStatus}
                          </p>
                        )}
                      </div>
                    ),
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      {/* Accessible Radix Confirmation Dialog for Remove Friend / Block User */}
      <ConfirmDialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
        title={
          confirmAction?.kind === 'block'
            ? `Block ${confirmAction.displayName}?`
            : `Remove ${confirmAction?.displayName ?? 'friend'}?`
        }
        description={
          confirmAction?.kind === 'block'
            ? `Blocking ${confirmAction.displayName} will prevent direct messages and calls between you. You can unblock them anytime in the Blocked tab.`
            : `Are you sure you want to remove ${confirmAction?.displayName ?? 'this user'} from your friends list? You can send another request later.`
        }
        confirmLabel={confirmAction?.kind === 'block' ? 'Block User' : 'Remove Friend'}
        destructive
        onConfirm={async () => {
          if (!confirmAction) return;
          const target = confirmAction;
          if (target.kind === 'block') {
            await runFriendAction(
              target.userId,
              () => blockFriend(target.userId),
              `Blocked ${target.displayName}.`,
              `Could not block ${target.displayName}.`,
            );
          } else {
            await runFriendAction(
              target.userId,
              () => removeOrDeclineFriend(target.userId),
              `Removed ${target.displayName} from friends.`,
              `Could not remove ${target.displayName}.`,
            );
          }
        }}
      />
    </div>
  );
}
