// Obsidian Slate Profile Popover — Radix Dialog focus trap, Esc close, viewport clamping.
// Real data only: Supabase connected_accounts, member_xp, server_profiles, live voice presence,
// store-computed mutuals, generated WebP frame rings / nameplate strips / badges. Zero fake counts.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  BellOff,
  Check,
  Copy,
  ExternalLink,
  EyeOff,
  Gamepad2,
  Github,
  HeadphoneOff,
  MicOff,
  MonitorUp,
  PhoneOff,
  Radio,
  Send,
  ShieldBan,
  ShieldCheck,
  Sparkles,
  Star,
  Twitch,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
  Youtube,
} from 'lucide-react';
import {
  BADGE_ASSETS,
  FRAME_ASSETS,
  NAMEPLATE_ASSETS,
  type BadgeAssetKey,
  type FrameAssetKey,
  type NameplateAssetKey,
  useGeneratedAsset,
} from '../../config/assets';
import type { AvatarFrame } from '../../config/brand';
import { getSupabase } from '../../lib/supabase';
import { normalizeBioText } from '../../lib/bio';
import { saveContactPrivacyPref, type ContactPrivacyPref } from '../../lib/privacy';
import {
  fetchServerBadges,
  fetchServerMemberBadges,
  resolveMemberBadges,
  type BadgeItem,
} from '../../lib/badges';
import { BadgePill } from './BadgePill';
import { createDmOrGroupRemote, isUuid, sendFriendRequestRemote } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import { useVoiceStore } from '../../stores/useVoiceStore';
import { ProfileBannerEffect } from '../effects/MotionEffects';
import { Avatar } from './Avatar';
import { RichText } from './RichText';
import { LightboxModal } from '../chat/LightboxModal';
import { StatusIcon } from './StatusIcon';
import { ConfirmDialog, LcSlider, LcTooltip } from './primitives';
import { DecoratedAvatar, ProfileCardShell } from '../cosmetics/ZeroDriftWrappers';
import { useCosmeticsStore } from '../../stores/useCosmeticsStore';

const NAMEPLATE_STORAGE_KEY = 'lc.nameplate.v1';

const FRAME_ASSET_MAP: Partial<Record<AvatarFrame, FrameAssetKey>> = {
  'water-shimmer': 'water-ring',
  'ember-glow': 'ember-ring',
  'aurora-halo': 'aurora-ring',
  'minimal-ring': 'obsidian-geo-ring',
};

const DEVELOPER_HANDLES = new Set(['tahmidmirja', 'tahmid_mirja', 'tahmid.mirja']);
const EARLY_TESTER_CUTOFF_MS = Date.UTC(2027, 0, 1);

interface ConnectedAccountRow {
  id: string;
  provider: 'youtube' | 'twitch' | 'steam' | 'github';
  handle: string;
  url: string | null;
}

interface MemberXpRow {
  xp: number;
  level: number;
  weekly_xp: number;
}

interface ServerProfileOverride {
  nickname: string | null;
  bio: string | null;
  avatar_url: string | null;
  banner_color: string | null;
}

interface ProfileSupplement {
  createdAt: string | null;
  customStatusExpiresAt: string | null;
  connectedAccounts: ConnectedAccountRow[];
  memberXp: MemberXpRow | null;
  serverProfile: ServerProfileOverride | null;
}

const EMPTY_SUPPLEMENT: ProfileSupplement = {
  createdAt: null,
  customStatusExpiresAt: null,
  connectedAccounts: [],
  memberXp: null,
  serverProfile: null,
};

function isSafeHttpsUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return /^https:\/\/[^\s]+$/i.test(url.trim());
}

function formatMonthYear(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

function isNameplateKey(v: string | null | undefined): v is NameplateAssetKey {
  return v === 'slate-drift' || v === 'ember-glow' || v === 'steel-lines';
}

function readSelfNameplate(): NameplateAssetKey | null {
  try {
    const raw = localStorage.getItem(NAMEPLATE_STORAGE_KEY);
    return isNameplateKey(raw) ? raw : null;
  } catch {
    return null;
  }
}

function BadgeIcon({ badgeKey, label, detail }: { badgeKey: BadgeAssetKey; label: string; detail: string }) {
  const url = useGeneratedAsset(BADGE_ASSETS[badgeKey]);
  return (
    <LcTooltip label={`${label} — ${detail}`} side="top">
      <span
        tabIndex={0}
        aria-label={`${label}: ${detail}`}
        className="inline-flex items-center justify-center w-6 h-6 rounded-[6px] shrink-0 select-none"
        style={{
          backgroundColor: 'var(--surface-2)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        {url ? (
          <img
            src={url}
            alt={label}
            className="w-4 h-4 object-contain"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <Sparkles size={12} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
        )}
      </span>
    </LcTooltip>
  );
}

function ProviderIcon({ provider }: { provider: ConnectedAccountRow['provider'] }) {
  switch (provider) {
    case 'youtube':
      return <Youtube size={14} strokeWidth={1.75} style={{ color: '#EF4444' }} />;
    case 'twitch':
      return <Twitch size={14} strokeWidth={1.75} style={{ color: '#A855F7' }} />;
    case 'steam':
      return <Gamepad2 size={14} strokeWidth={1.75} style={{ color: '#60A5FA' }} />;
    case 'github':
    default:
      return <Github size={14} strokeWidth={1.75} style={{ color: 'var(--text-primary)' }} />;
  }
}

function providerLabel(provider: ConnectedAccountRow['provider']): string {
  switch (provider) {
    case 'youtube':
      return 'YouTube';
    case 'twitch':
      return 'Twitch';
    case 'steam':
      return 'Steam';
    case 'github':
      return 'GitHub';
  }
}

export function ProfilePopover() {
  const userId = useAppStore((s) => s.profilePopoverUserId);
  const authUserId = useAppStore((s) => s.authUserId);
  const viewMode = useAppStore((s) => s.viewMode);
  const activeServerId = useAppStore((s) => s.activeServerId);
  const servers = useAppStore((s) => s.servers);
  const serverOwners = useAppStore((s) => s.serverOwners);
  const serverMembersById = useAppStore((s) => s.serverMembersById);
  const friends = useAppStore((s) => s.friends);
  const usersById = useAppStore((s) => s.usersById);
  const presenceByUserId = useAppStore((s) => s.presenceByUserId);
  const channels = useAppStore((s) => s.channels);
  const dms = useAppStore((s) => s.dms);
  const activeCall = useAppStore((s) => s.activeCall);
  const voiceUserVolume = useVoiceStore((s) => (userId ? (s.perUserVolume[userId] ?? 100) : 100));
  const voiceUserLocalMuted = useVoiceStore((s) => (userId ? Boolean(s.localMutedUsers[userId]) : false));
  const lastNonZeroVolumeRef = useRef(100);

  const close = () => useAppStore.getState().setProfilePopoverUserId(null);
  const selectServer = useAppStore((s) => s.selectServer);
  const selectDm = useAppStore((s) => s.selectDm);
  const joinVoiceChannel = useAppStore((s) => s.joinVoiceChannel);
  const createLiveDmOrGroup = useAppStore((s) => s.createLiveDmOrGroup);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const acceptFriend = useAppStore((s) => s.acceptFriend);
  const removeOrDeclineFriend = useAppStore((s) => s.removeOrDeclineFriend);
  const blockFriend = useAppStore((s) => s.blockFriend);
  const unblockFriend = useAppStore((s) => s.unblockFriend);
  const refreshWorkspace = useAppStore((s) => s.refreshWorkspace);
  const addToast = useAppStore((s) => s.addToast);

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [quickDm, setQuickDm] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const [mutualTab, setMutualTab] = useState<'servers' | 'friends'>('servers');
  const [selfNameplate, setSelfNameplate] = useState<NameplateAssetKey | null>(() => readSelfNameplate());
  const [supplement, setSupplement] = useState<ProfileSupplement>(EMPTY_SUPPLEMENT);
  const [avatarLightboxOpen, setAvatarLightboxOpen] = useState(false);
  const [liveMemberBadges, setLiveMemberBadges] = useState<BadgeItem[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (!userId || viewMode !== 'servers' || !isUuid(activeServerId) || !isUuid(userId)) {
      setLiveMemberBadges([]);
      return;
    }
    void Promise.all([
      fetchServerBadges(activeServerId),
      fetchServerMemberBadges(activeServerId),
    ]).then(([allBadges, assignments]) => {
      if (cancelled) return;
      setLiveMemberBadges(resolveMemberBadges(userId, allBadges, assignments));
    }).catch(() => {
      if (!cancelled) setLiveMemberBadges([]);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, viewMode, activeServerId]);
  const [privacyPref, setPrivacyPref] = useState<ContactPrivacyPref>({
    allowCalls: true,
    muted: false,
    ignored: false,
    vip: false,
  });

  useEffect(() => {
    const defaultPref: ContactPrivacyPref = { allowCalls: true, muted: false, ignored: false, vip: false };
    if (!userId || !authUserId || userId === authUserId || !isUuid(userId) || !isUuid(authUserId)) {
      setPrivacyPref(defaultPref);
      return;
    }
    const sb = getSupabase();
    if (!sb) return;
    let cancelled = false;
    void sb
      .from('contact_privacy_prefs')
      .select('allow_calls,muted,ignored,vip')
      .eq('user_id', authUserId)
      .eq('target_user_id', userId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        setPrivacyPref({
          allowCalls: data.allow_calls !== false,
          muted: Boolean(data.muted),
          ignored: Boolean(data.ignored),
          vip: Boolean(data.vip),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [userId, authUserId]);

  const handleTogglePrivacy = (key: keyof ContactPrivacyPref) => {
    if (!authUserId || !userId || userId === authUserId) return;
    const next: ContactPrivacyPref = { ...privacyPref, [key]: !privacyPref[key] };
    setPrivacyPref(next);
    if (isUuid(authUserId) && isUuid(userId)) {
      void saveContactPrivacyPref(authUserId, userId, next).then((ok) => {
        if (!ok) {
          setPrivacyPref(privacyPref);
          addToast('Could not save privacy setting.');
        }
      });
    }
  };

  const user = userId ? usersById[userId] : null;
  const equippedCosm = useCosmeticsStore((s) => (userId ? s.byUserId[userId] : undefined));
  const isSelf = Boolean(user && authUserId && user.id === authUserId);
  const inServer = viewMode === 'servers' && Boolean(activeServerId) && isUuid(activeServerId);

  // Sync local nameplate updates immediately when edited in ProfileEffectsSection
  useEffect(() => {
    const onNameplateChange = (e: Event) => {
      const detail = (e as CustomEvent<string | null>).detail;
      setSelfNameplate(isNameplateKey(detail) ? detail : null);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === NAMEPLATE_STORAGE_KEY) setSelfNameplate(readSelfNameplate());
    };
    window.addEventListener('lc:nameplate-change', onNameplateChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('lc:nameplate-change', onNameplateChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Load connected_accounts (visible=true), member_xp, server_profiles, and created_at/expiry
  useEffect(() => {
    lastNonZeroVolumeRef.current = 100;
    setCopiedCode(false);
    setCopiedUid(false);
    setQuickDm('');
    setBlockConfirmOpen(false);
    setRemoveConfirmOpen(false);
    setMutualTab('servers');

    if (!user || !isUuid(user.id)) {
      setSupplement(EMPTY_SUPPLEMENT);
      return;
    }

    const sb = getSupabase();
    if (!sb) {
      setSupplement(EMPTY_SUPPLEMENT);
      return;
    }

    let cancelled = false;

    void (async () => {
      const [profRes, connRes, xpRes, srvProfRes] = await Promise.all([
        sb
          .from('profiles')
          .select('created_at,custom_status_expires_at')
          .eq('id', user.id)
          .maybeSingle(),
        sb
          .from('connected_accounts')
          .select('id,provider,handle,url,visible')
          .eq('user_id', user.id)
          .eq('visible', true)
          .order('created_at', { ascending: true }),
        inServer
          ? sb
              .from('member_xp')
              .select('xp,level,weekly_xp')
              .eq('server_id', activeServerId)
              .eq('user_id', user.id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        inServer
          ? sb
              .from('server_profiles')
              .select('nickname,bio,avatar_url,banner_color')
              .eq('server_id', activeServerId)
              .eq('user_id', user.id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);

      if (cancelled) return;

      const accounts: ConnectedAccountRow[] = !connRes.error && Array.isArray(connRes.data)
        ? connRes.data
            .filter(
              (r) =>
                r.provider === 'youtube' ||
                r.provider === 'twitch' ||
                r.provider === 'steam' ||
                r.provider === 'github',
            )
            .map((r) => ({
              id: String(r.id),
              provider: r.provider as ConnectedAccountRow['provider'],
              handle: String(r.handle ?? ''),
              url: typeof r.url === 'string' ? r.url : null,
            }))
        : [];

      const xpRow: MemberXpRow | null =
        !xpRes.error && xpRes.data
          ? {
              xp: Math.max(0, Number(xpRes.data.xp ?? 0)),
              level: Math.max(0, Number(xpRes.data.level ?? 0)),
              weekly_xp: Math.max(0, Number(xpRes.data.weekly_xp ?? 0)),
            }
          : null;

      const srvProf: ServerProfileOverride | null =
        !srvProfRes.error && srvProfRes.data
          ? {
              nickname: typeof srvProfRes.data.nickname === 'string' ? srvProfRes.data.nickname : null,
              bio: typeof srvProfRes.data.bio === 'string' ? srvProfRes.data.bio : null,
              avatar_url: typeof srvProfRes.data.avatar_url === 'string' ? srvProfRes.data.avatar_url : null,
              banner_color: typeof srvProfRes.data.banner_color === 'string' ? srvProfRes.data.banner_color : null,
            }
          : null;

      setSupplement({
        createdAt: typeof profRes.data?.created_at === 'string' ? profRes.data.created_at : null,
        customStatusExpiresAt:
          typeof profRes.data?.custom_status_expires_at === 'string'
            ? profRes.data.custom_status_expires_at
            : null,
        connectedAccounts: accounts,
        memberXp: xpRow,
        serverProfile: srvProf,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id, inServer, activeServerId]);

  const frameAssetKey = user?.avatarFrame ? FRAME_ASSET_MAP[user.avatarFrame] : undefined;
  const frameOverlayUrl = useGeneratedAsset(frameAssetKey ? FRAME_ASSETS[frameAssetKey] : null);

  const userNameplateKey: NameplateAssetKey | null = useMemo(() => {
    if (!user) return null;
    const maybeExt = (user as unknown as { nameplate?: string | null }).nameplate;
    if (isNameplateKey(maybeExt)) return maybeExt;
    if (isSelf) return selfNameplate;
    return null;
  }, [user, isSelf, selfNameplate]);
  const nameplateUrl = useGeneratedAsset(userNameplateKey ? NAMEPLATE_ASSETS[userNameplateKey] : null);

  // Real store-computed mutuals (zero fake counts!)
  const serverMemberRecord = useMemo(() => {
    if (!user || !inServer) return undefined;
    return (serverMembersById[activeServerId] ?? []).find((m) => m.id === user.id);
  }, [user, inServer, activeServerId, serverMembersById]);

  const mutualServers = useMemo(() => {
    if (!user || !authUserId || isSelf) return [];
    return servers.filter((srv) => {
      const mems = serverMembersById[srv.id] ?? [];
      return mems.some((m) => m.id === user.id) && mems.some((m) => m.id === authUserId);
    });
  }, [user, authUserId, isSelf, servers, serverMembersById]);

  const sharedMutualFriends = useMemo(() => {
    if (!user || isSelf) return [];
    const mutualMemberIds = new Set<string>();
    for (const srv of mutualServers) {
      for (const m of serverMembersById[srv.id] ?? []) {
        mutualMemberIds.add(m.id);
      }
    }
    return friends.filter(
      (f) =>
        (f.relation === 'online' || f.relation === 'all') &&
        f.user.id !== user.id &&
        mutualMemberIds.has(f.user.id),
    );
  }, [user, isSelf, mutualServers, serverMembersById, friends]);

  const friendRecord = useMemo(() => {
    if (!user || isSelf) return undefined;
    return friends.find((f) => f.user.id === user.id);
  }, [user, isSelf, friends]);

  const badges = useMemo(() => {
    if (!user) return [];
    const list: { key: BadgeAssetKey; label: string; detail: string }[] = [];
    if (DEVELOPER_HANDLES.has(user.username.toLowerCase())) {
      list.push({ key: 'developer', label: 'Developer', detail: 'LiteCord creator' });
    }
    if (supplement.createdAt) {
      const createdMs = new Date(supplement.createdAt).getTime();
      if (Number.isFinite(createdMs) && createdMs < EARLY_TESTER_CUTOFF_MS) {
        const joined = formatMonthYear(supplement.createdAt);
        list.push({
          key: 'early-tester',
          label: 'Early Tester',
          detail: joined ? `Joined ${joined}` : 'Early LiteCord member',
        });
      }
    }
    const isOwner = inServer && serverOwners[activeServerId] === user.id;
    if (isOwner) {
      list.push({ key: 'owner', label: 'Server Owner', detail: 'Owner of this server' });
    } else if (
      inServer &&
      /\b(mod|moderator|admin|administrator|staff)\b/i.test(
        serverMemberRecord?.roleLabel ?? user.roleLabel ?? '',
      )
    ) {
      list.push({ key: 'moderator', label: 'Moderator', detail: 'Server moderation role' });
    }
    return list;
  }, [user, supplement.createdAt, inServer, activeServerId, serverOwners, serverMemberRecord?.roleLabel]);

  const livePres = user ? presenceByUserId[user.id] : undefined;
  const liveStatus = user ? (livePres?.status ?? (isSelf ? user.status : 'offline')) : 'offline';

  // Privacy-strict mutual VC lookup: ONLY matches channels/DMs the current user belongs to and can view.
  // MUST stay above any early `return null` to obey React's Rules of Hooks (fixes Error #310 black screen!).
  const mutualVoice = useMemo(() => {
    const vcId = user && liveStatus !== 'offline' ? livePres?.voiceChannelId : null;
    if (!user || !vcId) return null;

    const srvCh = channels.find((c) => c.id === vcId && (c.kind === 'voice' || c.kind === 'stage'));
    const dmMatch = !srvCh ? dms.find((d) => d.id === vcId) : undefined;
    if (!srvCh && !dmMatch) return null;

    const contextLabel = srvCh
      ? (servers.find((s) => s.id === srvCh.serverId)?.name ?? 'Mutual Server')
      : dmMatch?.isGroup
        ? 'Group Call'
        : 'Direct Message Call';
    const roomName = srvCh ? srvCh.name : (dmMatch?.name ?? 'Call');
    const kind: 'voice' | 'stage' | 'dm' = srvCh
      ? (srvCh.kind === 'stage' ? 'stage' : 'voice')
      : 'dm';

    const participantIds = new Set<string>();
    for (const p of Object.values(presenceByUserId)) {
      if (p.status !== 'offline' && p.voiceChannelId === vcId) participantIds.add(p.userId);
    }
    if (activeCall?.channelId === vcId && authUserId) participantIds.add(authUserId);
    participantIds.add(user.id);

    const participants = Array.from(participantIds)
      .map((uid) => {
        const u = usersById[uid];
        return {
          id: uid,
          name: u?.serverNickname || u?.displayName || 'Member',
          initials: u?.initials || '?',
          avatarUrl: u?.avatarUrl ?? null,
          avatarColor: u?.avatarColor || '#4F7DF3',
          speaking: Boolean(presenceByUserId[uid]?.speaking),
        };
      });

    return {
      channelId: vcId,
      serverId: srvCh?.serverId ?? null,
      contextLabel,
      roomName,
      kind,
      selfInRoom: activeCall?.channelId === vcId,
      participants,
    };
  }, [user, liveStatus, livePres?.voiceChannelId, channels, dms, servers, presenceByUserId, activeCall?.channelId, authUserId, usersById]);

  if (!user) return null;

  const statusExpired = Boolean(
    supplement.customStatusExpiresAt &&
      new Date(supplement.customStatusExpiresAt).getTime() <= Date.now(),
  );
  const activeCustomStatus = statusExpired ? '' : (livePres?.customStatus || user.customStatus || '');

  const displayNickname =
    (inServer ? supplement.serverProfile?.nickname || serverMemberRecord?.serverNickname : undefined) ||
    user.serverNickname ||
    user.displayName;
  const displayAvatarUrl =
    (inServer ? supplement.serverProfile?.avatar_url : null) || user.avatarUrl || null;
  const displayBannerColor =
    (inServer ? supplement.serverProfile?.banner_color : null) || user.bannerColor || '#252A36';
  const displayBio = normalizeBioText(
    (inServer && supplement.serverProfile?.bio ? supplement.serverProfile.bio : '') || user.bio || '',
  );
  const hasServerOverride = Boolean(
    inServer &&
      (supplement.serverProfile?.nickname ||
        supplement.serverProfile?.bio ||
        supplement.serverProfile?.avatar_url),
  );
  // Strictly show server role ONLY when viewing inside that server — zero leak into DMs or other servers!
  const displayRoleLabel = inServer ? serverMemberRecord?.roleLabel : undefined;
  const displayRoleColor = inServer ? serverMemberRecord?.roleColor : undefined;

  // XP bar math matching private.calc_xp_level(xp) = floor(sqrt(xp / 100))
  const xpInfo = supplement.memberXp;
  const xpFloor = xpInfo ? xpInfo.level * xpInfo.level * 100 : 0;
  const xpNext = xpInfo ? (xpInfo.level + 1) * (xpInfo.level + 1) * 100 : 100;
  const xpSpan = Math.max(1, xpNext - xpFloor);
  const xpProgress = xpInfo ? Math.max(0, Math.min(1, (xpInfo.xp - xpFloor) / xpSpan)) : 0;

  const isBlocked = friendRecord?.relation === 'blocked';
  const isFriend = friendRecord?.relation === 'online' || friendRecord?.relation === 'all';
  const isPendingOut = friendRecord?.relation === 'pending_out';
  const isPendingIn = friendRecord?.relation === 'pending_in';

  const handleCopyFriendCode = () => {
    if (!user.friendCode) return;
    void navigator.clipboard?.writeText(`#${user.friendCode}`);
    setCopiedCode(true);
    addToast(`Copied #${user.friendCode}`);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  const handleCopyUserId = () => {
    void navigator.clipboard?.writeText(user.id);
    setCopiedUid(true);
    addToast('Copied User ID');
    window.setTimeout(() => setCopiedUid(false), 1600);
  };

  const handleUserVolumeChange = (val: number) => {
    const clamped = Math.max(0, Math.min(200, Math.round(val)));
    if (clamped > 0) {
      lastNonZeroVolumeRef.current = clamped;
      useVoiceStore.getState().setLocalMuted(user.id, false);
    }
    useVoiceStore.getState().setUserVolume(user.id, clamped);
    useAppStore.getState().setUserVolume(user.id, clamped);
  };

  const handleToggleUserLocalMute = () => {
    const nextMuted = !voiceUserLocalMuted;
    if (nextMuted && voiceUserVolume > 0) {
      lastNonZeroVolumeRef.current = voiceUserVolume;
    }
    useVoiceStore.getState().setLocalMuted(user.id, nextMuted);
    if (!nextMuted && voiceUserVolume === 0) {
      const restore = lastNonZeroVolumeRef.current || 100;
      useVoiceStore.getState().setUserVolume(user.id, restore);
      useAppStore.getState().setUserVolume(user.id, restore);
    }
  };

  const handleOpenDm = async () => {
    if (isSelf || isBlocked || actionBusy) return;
    setActionBusy(true);
    try {
      const dmId = await createLiveDmOrGroup(user.displayName, [user.id], false);
      if (dmId) {
        close();
      } else {
        addToast('Could not open DM (user may restrict DMs or be blocked).');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleQuickDm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSelf || isBlocked || !quickDm.trim() || actionBusy) return;
    const text = quickDm.trim();
    setQuickDm('');
    setActionBusy(true);
    try {
      const existingDm = dms.find((d) => !d.isGroup && d.otherUserId === user.id);
      let dmId: string | null = existingDm?.id ?? null;
      if (!dmId) {
        dmId = await createDmOrGroupRemote(user.displayName, [user.id], false);
        if (dmId) {
          await refreshWorkspace();
        }
      }
      if (dmId) {
        selectDm(dmId);
        sendMessage(dmId, text);
        close();
      } else {
        setQuickDm(text);
        addToast('Could not open DM (user may restrict DMs or be blocked).');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleJoinMutualVoice = (watchStream: boolean) => {
    if (!mutualVoice) return;
    if (mutualVoice.serverId) selectServer(mutualVoice.serverId);
    else selectDm(mutualVoice.channelId);
    joinVoiceChannel(mutualVoice.channelId, mutualVoice.roomName);
    if (watchStream) {
      const vs = useVoiceStore.getState();
      vs.setSpotlightIdentity(user.id);
      vs.setLayoutMode('focus');
    }
    close();
  };

  const handleConfirmRemoveFriend = async () => {
    if (isSelf) return;
    const ok = await removeOrDeclineFriend(user.id);
    addToast(ok ? `Removed ${user.displayName} from friends.` : 'Could not remove friend.');
  };

  const handleFriendAction = async () => {
    if (isSelf || actionBusy) return;
    setActionBusy(true);
    try {
      if (isBlocked) {
        const ok = await unblockFriend(user.id);
        addToast(ok ? `Unblocked ${user.displayName}` : 'Could not unblock user.');
      } else if (isPendingIn) {
        const ok = await acceptFriend(user.id);
        addToast(ok ? `You are now friends with ${user.displayName}` : 'Could not accept request.');
      } else if (!isFriend && !isPendingOut) {
        const ok = await sendFriendRequestRemote(user.id);
        if (ok) {
          await refreshWorkspace();
          addToast(`Friend request sent to ${user.displayName}`);
        } else {
          addToast('Could not send friend request.');
        }
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmBlock = async () => {
    if (!authUserId || isSelf) return;
    if (friendRecord) {
      const ok = await blockFriend(user.id);
      addToast(ok ? `Blocked ${user.displayName}` : 'Could not block user.');
      return;
    }
    const sb = getSupabase();
    if (!sb || !isUuid(user.id) || !isUuid(authUserId)) {
      addToast('Could not block user right now.');
      return;
    }
    const [low, high] = authUserId < user.id ? [authUserId, user.id] : [user.id, authUserId];
    const { error } = await sb.from('friendships').insert({
      user_low_id: low,
      user_high_id: high,
      requester_id: authUserId,
      status: 'blocked',
      blocked_by_id: authUserId,
    });
    if (error) {
      addToast(error.message || 'Could not block user.');
      return;
    }
    await refreshWorkspace();
    addToast(`Blocked ${user.displayName}`);
  };

  return (
    <>
      <Dialog.Root
        open
        onOpenChange={(next) => {
          if (!next && !avatarLightboxOpen && !blockConfirmOpen && !removeConfirmOpen) close();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay
            className="fixed inset-0 z-50"
            style={{ backgroundColor: 'rgba(0, 0, 0, 0.56)' }}
          />
          <Dialog.Content
            aria-describedby={undefined}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              (e.currentTarget as HTMLElement | null)?.scrollTo?.({ top: 0 });
            }}
            className={`lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 ${
              isSelf ? 'w-[min(440px,calc(100vw-28px))]' : 'w-[min(680px,calc(100vw-28px))]'
            } max-h-[calc(100vh-36px)] overflow-y-auto overscroll-contain lc-scroll rounded-[16px] bg-transparent focus:outline-none p-[10px]`}
          >
            <ProfileCardShell
              effectId={equippedCosm?.profileEffectId}
              frameId={equippedCosm?.profileFrameId}
              className="bg-[var(--surface-3)] border border-[var(--border-strong)] shadow-[var(--shadow-popover)]"
            >
            {/* Fixed-height Profile Banner (compact balanced height so BOTH self & other fit without scrolling!) */}
            <ProfileBannerEffect
              style={user.bannerStyle}
              baseColor={displayBannerColor}
              imageUrl={user.bannerUrl}
              heightClass={isSelf ? 'h-[116px]' : 'h-[96px]'}
            >
              <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-20">
                <LcTooltip label={copiedUid ? 'Copied User ID' : 'Copy User ID'} side="left">
                  <button
                    type="button"
                    onClick={handleCopyUserId}
                    aria-label="Copy User ID"
                    className="lc-press w-7 h-7 rounded-full flex items-center justify-center text-white cursor-pointer hover:opacity-95 backdrop-blur-sm"
                    style={{ backgroundColor: 'rgba(0, 0, 0, 0.65)', border: '1px solid rgba(255,255,255,0.16)' }}
                  >
                    {copiedUid ? <Check size={13} strokeWidth={2} style={{ color: '#4ADE80' }} /> : <Copy size={13} strokeWidth={1.75} />}
                  </button>
                </LcTooltip>
                <Dialog.Close asChild>
                  <button
                    type="button"
                    aria-label="Close profile"
                    className="lc-press w-7 h-7 rounded-full flex items-center justify-center text-white cursor-pointer hover:opacity-95 backdrop-blur-sm"
                    style={{ backgroundColor: 'rgba(0, 0, 0, 0.65)', border: '1px solid rgba(255,255,255,0.16)' }}
                  >
                    <X size={14} strokeWidth={1.75} />
                  </button>
                </Dialog.Close>
              </div>
            </ProfileBannerEffect>

            <div className="relative z-10 px-4 pb-4">
              {/* Avatar (76px circular with crisp cutout ring — clickable for full-screen view & copy) */}
              <div className="flex items-end justify-between gap-3 -mt-[38px] mb-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (displayAvatarUrl) setAvatarLightboxOpen(true);
                  }}
                  title={displayAvatarUrl ? 'Click to view full avatar & copy' : undefined}
                  aria-label={displayAvatarUrl ? `View ${displayNickname}'s full avatar` : `${displayNickname} avatar`}
                  className={`relative rounded-full shrink-0 ${displayAvatarUrl ? 'cursor-pointer hover:brightness-105' : 'cursor-default'}`}
                  style={{
                    padding: '4px',
                    backgroundColor: 'var(--surface-3)',
                  }}
                >
                  <div className="relative w-[76px] h-[76px]">
                    {equippedCosm?.avatarDecorationId ? (
                      <DecoratedAvatar
                        size={76}
                        initials={user.initials}
                        imageUrl={displayAvatarUrl}
                        alt={`${displayNickname} avatar`}
                        color={user.avatarColor}
                        status={liveStatus}
                        speaking={livePres?.speaking}
                        decorationId={equippedCosm.avatarDecorationId}
                        ringBg="var(--surface-3)"
                      />
                    ) : (
                      <>
                        <Avatar
                          initials={user.initials}
                          imageUrl={displayAvatarUrl}
                          alt={`${displayNickname} avatar`}
                          color={user.avatarColor}
                          size={76}
                          speaking={livePres?.speaking}
                          frame={frameOverlayUrl ? 'none' : user.avatarFrame}
                          ringBg="var(--surface-3)"
                        />
                        {frameOverlayUrl && (
                          <img
                            src={frameOverlayUrl}
                            alt=""
                            aria-hidden="true"
                            className="pointer-events-none select-none object-contain"
                            style={{
                              position: 'absolute',
                              top: -10,
                              left: -10,
                              width: 96,
                              height: 96,
                              maxWidth: 'none',
                              zIndex: 12,
                            }}
                          />
                        )}
                        {/* Always render status badge cleanly ON TOP of both avatar circle and frame ring */}
                        <span
                          className="pointer-events-none absolute -bottom-[2px] -right-[2px] inline-flex items-center justify-center rounded-full"
                          style={{
                            zIndex: 25,
                            boxShadow: '0 1px 4px rgba(0,0,0,0.45)',
                          }}
                        >
                          <StatusIcon
                            status={liveStatus}
                            size={19}
                            ringBg="var(--surface-3)"
                            badge
                          />
                        </span>
                      </>
                    )}
                  </div>
                </button>

                <div className="flex flex-wrap items-center justify-end gap-1.5 pb-0.5">
                  {liveMemberBadges.map((b) => (
                    <BadgePill key={b.id} badge={b} compact />
                  ))}
                  {badges.map((b) => (
                    <BadgeIcon
                      key={b.key}
                      badgeKey={b.key}
                      label={b.label}
                      detail={b.detail}
                    />
                  ))}
                  {displayRoleLabel && (
                    <span
                      className="text-[11px] font-medium px-2 py-0.5 rounded-[6px]"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px solid var(--border-subtle)',
                        color: displayRoleColor || 'var(--text-secondary)',
                      }}
                    >
                      {displayRoleLabel}
                    </span>
                  )}
                </div>
              </div>

              {/* Nameplate Strip + Identity Header */}
              <div
                className="relative rounded-[10px] overflow-hidden px-3 py-2 -mx-3"
                style={
                  nameplateUrl
                    ? {
                        backgroundColor: 'var(--surface-2)',
                        border: '1px solid var(--border-subtle)',
                      }
                    : undefined
                }
              >
                {nameplateUrl && (
                  <img
                    src={nameplateUrl}
                    alt=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-35 select-none"
                  />
                )}
                <div className="relative z-10 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Dialog.Title
                      className="text-[18px] font-semibold leading-tight"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {displayNickname}
                    </Dialog.Title>
                    {hasServerOverride && (
                      <span
                        className="text-[10px] font-medium uppercase tracking-[0.04em] px-1.5 py-0.5 rounded-[4px]"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent)',
                        }}
                      >
                        Server profile
                      </span>
                    )}
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-1.5 text-[12px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(`@${user.username}`);
                        addToast(`Copied @${user.username}`);
                      }}
                      title="Copy @username"
                      className="mono-font inline-flex items-center gap-1 hover:underline cursor-pointer"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>@{user.username}</span>
                      <Copy size={10} />
                    </button>
                    {user.pronouns && <span>· {user.pronouns}</span>}
                    <span className="inline-flex items-center gap-1">
                      <span>·</span>
                      <StatusIcon status={liveStatus} size={12} />
                      <span>
                        {liveStatus === 'dnd'
                          ? 'Do Not Disturb'
                          : liveStatus === 'idle'
                            ? 'Idle'
                            : liveStatus === 'online'
                              ? 'Online'
                              : 'Offline'}
                      </span>
                    </span>
                    {user.friendCode && (
                      <button
                        type="button"
                        onClick={handleCopyFriendCode}
                        aria-label={`Copy friend code #${user.friendCode}`}
                        className="mono-font inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] hover:bg-[var(--surface-4)] cursor-pointer"
                        style={{ color: copiedCode ? 'var(--status-online)' : 'var(--text-secondary)' }}
                      >
                        <span>#{user.friendCode}</span>
                        {copiedCode ? <Check size={11} /> : <Copy size={11} />}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className={isSelf ? 'space-y-3' : 'grid grid-cols-1 md:grid-cols-[1.05fr_1fr] gap-4 items-start mt-1'}>
                <div className="min-w-0 space-y-2.5">
              {/* Custom Status */}
              {activeCustomStatus && (
                <div
                  className="mt-3 px-3 py-2 rounded-[8px] text-[12.5px] leading-snug"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {activeCustomStatus}
                </div>
              )}

              {/* Live "In Voice" Mutual-VC Join Card (fixed height — zero speaking flicker/layout shift!) */}
              {mutualVoice && (
                <div
                  className="mt-3 p-3.5 rounded-[12px] space-y-2.5"
                  style={{
                    backgroundColor: 'rgba(18, 32, 26, 0.88)',
                    border: '1px solid rgba(35, 165, 89, 0.28)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: '#4ADE80' }}>
                        {mutualVoice.kind === 'stage' ? (
                          <Radio size={12} strokeWidth={1.75} />
                        ) : (
                          <Volume2 size={12} strokeWidth={1.75} />
                        )}
                        <span>In voice</span>
                        <span style={{ color: 'rgba(255,255,255,0.3)' }}>·</span>
                        <span className="truncate font-normal" style={{ color: 'var(--text-secondary)' }}>
                          {mutualVoice.contextLabel}
                        </span>
                      </div>
                      <div className="text-[14px] font-semibold truncate mt-0.5" style={{ color: 'var(--text-primary)' }}>
                        {mutualVoice.roomName}
                      </div>
                    </div>
                    {livePres?.streaming ? (
                      <span
                        className="shrink-0 px-2 py-0.5 rounded-[5px] text-[10px] font-semibold text-white"
                        style={{ backgroundColor: 'var(--status-dnd)' }}
                      >
                        Live
                      </span>
                    ) : (
                      <span
                        className="shrink-0 inline-flex items-center justify-center h-[20px] min-w-[68px] px-2 rounded-[5px] text-[10.5px] font-medium transition-colors"
                        style={{
                          backgroundColor: livePres?.speaking ? 'rgba(35, 165, 89, 0.22)' : 'rgba(255,255,255,0.06)',
                          color: livePres?.speaking ? '#4ADE80' : 'var(--text-muted)',
                        }}
                      >
                        {livePres?.speaking ? 'Speaking' : 'Connected'}
                      </span>
                    )}
                  </div>

                  {/* Fixed-height indicator row so speaking/muting NEVER changes card height */}
                  <div className="flex items-center justify-between gap-2 h-[28px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="flex items-center -space-x-1.5 shrink-0">
                        {mutualVoice.participants.slice(0, 5).map((p) => (
                          <div
                            key={p.id}
                            title={p.name}
                            className="rounded-full shrink-0"
                            style={{ border: '2px solid rgba(18, 32, 26, 0.96)' }}
                          >
                            <Avatar
                              initials={p.initials}
                              imageUrl={p.avatarUrl}
                              alt={p.name}
                              color={p.avatarColor}
                              size={24}
                              speaking={p.speaking}
                            />
                          </div>
                        ))}
                      </div>
                      <span className="tabular-nums text-[11px] font-medium truncate" style={{ color: 'var(--text-muted)' }}>
                        {mutualVoice.participants.length} {mutualVoice.participants.length === 1 ? 'member' : 'members'}
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0" style={{ color: 'var(--text-secondary)' }}>
                        {livePres?.muted && <MicOff size={12} />}
                        {livePres?.deafened && <HeadphoneOff size={12} />}
                        {livePres?.camera && <Video size={12} />}
                        {livePres?.streaming && <MonitorUp size={12} />}
                      </span>
                    </div>

                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => handleJoinMutualVoice(Boolean(livePres?.streaming))}
                        className="lc-press shrink-0 inline-flex items-center gap-1.5 h-7 px-3 rounded-[7px] text-[11.5px] font-semibold text-white cursor-pointer"
                        style={{
                          backgroundColor: livePres?.streaming ? 'var(--status-dnd)' : 'var(--status-online)',
                        }}
                      >
                        {livePres?.streaming ? (
                          <>
                            <MonitorUp size={12} strokeWidth={1.75} />
                            <span>Watch</span>
                          </>
                        ) : (
                          <>
                            <Volume2 size={12} strokeWidth={1.75} />
                            <span>{mutualVoice.selfInRoom ? 'Open' : 'Join'}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Bio / About Me (clean organized surface card) */}
              <div
                className="relative z-10 mt-2.5 p-3 rounded-[10px] space-y-1"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div
                  className="text-[10.5px] font-semibold uppercase tracking-[0.06em]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  About Me
                </div>
                {displayBio ? (
                  <div
                    className="text-[12.5px] leading-[1.5] whitespace-pre-wrap break-words [overflow-wrap:anywhere] selectable max-h-[144px] overflow-y-auto lc-scroll pr-1"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <RichText text={displayBio} />
                  </div>
                ) : (
                  <p className="text-[12px] italic" style={{ color: 'var(--text-muted)' }}>
                    No bio set yet.
                  </p>
                )}
              </div>

              {/* Server XP / Level Bar (real public.member_xp row when in a server) */}
              {xpInfo && (
                <div
                  className="mt-3 p-3 rounded-[10px] space-y-2"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between text-[11.5px] tabular-nums">
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Level {xpInfo.level}
                    </span>
                    <span className="mono-font text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {xpInfo.xp.toLocaleString()} / {xpNext.toLocaleString()} XP
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Server level progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(xpProgress * 100)}
                    className="h-2 w-full rounded-full overflow-hidden"
                    style={{ backgroundColor: 'var(--surface-0)' }}
                  >
                    <div
                      className="h-full w-full origin-left rounded-full"
                      style={{
                        transform: `scaleX(${xpProgress.toFixed(4)})`,
                        backgroundColor: 'var(--accent)',
                        transition: 'transform 180ms var(--ease-out-calm)',
                      }}
                    />
                  </div>
                  {xpInfo.weekly_xp > 0 && (
                    <div className="text-[10.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      +{xpInfo.weekly_xp.toLocaleString()} XP this week
                    </div>
                  )}
                </div>
              )}
                </div>

              {/* Right Column (Other User Only): Mutuals, Volume, Notification Privacy, Actions & Quick DM */}
              {!isSelf && (
                <div className="min-w-0 space-y-2.5 md:pl-4 md:border-l" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="space-y-2">
                  <div
                    role="tablist"
                    aria-label="Mutual connections"
                    className="grid grid-cols-2 gap-1 p-0.5 rounded-[8px]"
                    style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                  >
                    <button
                      role="tab"
                      type="button"
                      aria-selected={mutualTab === 'servers'}
                      onClick={() => setMutualTab('servers')}
                      className="lc-press inline-flex items-center justify-center gap-1.5 h-7 rounded-[6px] text-[11.5px] font-medium cursor-pointer tabular-nums"
                      style={{
                        backgroundColor: mutualTab === 'servers' ? 'var(--surface-4)' : 'transparent',
                        color: mutualTab === 'servers' ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      <Users size={12} strokeWidth={1.75} />
                      <span>Servers ({mutualServers.length})</span>
                    </button>
                    <button
                      role="tab"
                      type="button"
                      aria-selected={mutualTab === 'friends'}
                      onClick={() => setMutualTab('friends')}
                      className="lc-press inline-flex items-center justify-center gap-1.5 h-7 rounded-[6px] text-[11.5px] font-medium cursor-pointer tabular-nums"
                      style={{
                        backgroundColor: mutualTab === 'friends' ? 'var(--surface-4)' : 'transparent',
                        color: mutualTab === 'friends' ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      <UserCheck size={12} strokeWidth={1.75} />
                      <span>Friends ({sharedMutualFriends.length})</span>
                    </button>
                  </div>

                  {mutualTab === 'servers' ? (
                    mutualServers.length === 0 ? (
                      <div className="px-2 py-2 text-[11.5px] italic" style={{ color: 'var(--text-muted)' }}>
                        No mutual servers yet.
                      </div>
                    ) : (
                      <div className="space-y-1 max-h-[124px] overflow-y-auto lc-scroll pr-0.5">
                        {mutualServers.map((srv) => (
                          <button
                            key={srv.id}
                            type="button"
                            onClick={() => {
                              selectServer(srv.id);
                              close();
                            }}
                            className="lc-press w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-[7px] hover:bg-[var(--surface-4)] text-left cursor-pointer"
                            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-6 h-6 rounded-[7px] text-[10px] font-bold text-white flex items-center justify-center shrink-0 overflow-hidden"
                                style={{ backgroundColor: srv.color }}
                              >
                                {srv.iconUrl ? (
                                  <img src={srv.iconUrl} alt="" className="w-full h-full object-cover" />
                                ) : (
                                  srv.short.slice(0, 2)
                                )}
                              </span>
                              <span className="text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                {srv.name}
                              </span>
                            </span>
                            <span className="text-[10.5px] tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                              {srv.memberCount}
                            </span>
                          </button>
                        ))}
                      </div>
                    )
                  ) : sharedMutualFriends.length === 0 ? (
                    <div className="px-2 py-2 text-[11.5px] italic" style={{ color: 'var(--text-muted)' }}>
                      No mutual friends yet.
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-[124px] overflow-y-auto lc-scroll pr-0.5">
                      {sharedMutualFriends.map((mf) => {
                        const mfPres = presenceByUserId[mf.user.id];
                        return (
                          <button
                            key={mf.user.id}
                            type="button"
                            onClick={() => useAppStore.getState().setProfilePopoverUserId(mf.user.id)}
                            className="lc-press w-full flex items-center gap-2 px-2 py-1.5 rounded-[7px] hover:bg-[var(--surface-4)] text-left cursor-pointer"
                            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                          >
                            <Avatar
                              initials={mf.user.initials}
                              imageUrl={mf.user.avatarUrl}
                              alt={mf.user.displayName}
                              color={mf.user.avatarColor}
                              size={22}
                              status={mfPres?.status ?? mf.user.status}
                              ringBg="var(--surface-2)"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                {mf.user.displayName}
                              </div>
                              <div className="mono-font text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                                @{mf.user.username}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  </div>

              {/* Connected Accounts (public.connected_accounts where visible = true) */}
              {supplement.connectedAccounts.length > 0 && (
                <div
                  className="mt-3 pt-3 space-y-1.5"
                  style={{ borderTop: '1px solid var(--border-subtle)' }}
                >
                  <div
                    className="text-[10.5px] font-semibold uppercase tracking-[0.06em]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Connected Accounts
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {supplement.connectedAccounts.map((acc) => {
                      const safeUrl = isSafeHttpsUrl(acc.url) ? acc.url : null;
                      const inner = (
                        <>
                          <span className="flex items-center gap-2 min-w-0">
                            <ProviderIcon provider={acc.provider} />
                            <span className="min-w-0">
                              <span
                                className="block text-[12px] font-medium truncate"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {acc.handle}
                              </span>
                              <span className="block text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                                {providerLabel(acc.provider)}
                              </span>
                            </span>
                          </span>
                          {safeUrl && (
                            <ExternalLink
                              size={12}
                              strokeWidth={1.75}
                              className="shrink-0"
                              style={{ color: 'var(--text-muted)' }}
                            />
                          )}
                        </>
                      );

                      return safeUrl ? (
                        <a
                          key={acc.id}
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="lc-press flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px] hover:bg-[var(--surface-4)]"
                          style={{
                            backgroundColor: 'var(--surface-2)',
                            border: '1px solid var(--border-subtle)',
                          }}
                        >
                          {inner}
                        </a>
                      ) : (
                        <div
                          key={acc.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px]"
                          style={{
                            backgroundColor: 'var(--surface-2)',
                            border: '1px solid var(--border-subtle)',
                          }}
                        >
                          {inner}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Per-User Volume Slider (0-200%) */}
              {!isSelf && (
                <div
                  className="mt-3 p-3 rounded-[10px] space-y-2"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[10.5px] font-semibold uppercase tracking-[0.06em]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      User Volume
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className="mono-font text-[11.5px] font-medium tabular-nums"
                        style={{
                          color: voiceUserLocalMuted || voiceUserVolume === 0 ? 'var(--status-dnd)' : 'var(--text-primary)',
                        }}
                      >
                        {voiceUserLocalMuted ? 'Muted' : `${voiceUserVolume}%`}
                      </span>
                      <LcTooltip
                        label={voiceUserLocalMuted ? `Unmute ${displayNickname}` : `Mute ${displayNickname}`}
                        side="top"
                      >
                        <button
                          type="button"
                          onClick={handleToggleUserLocalMute}
                          aria-label={voiceUserLocalMuted ? `Unmute ${displayNickname}` : `Mute ${displayNickname}`}
                          aria-pressed={voiceUserLocalMuted}
                          className="lc-press inline-flex items-center justify-center w-6 h-6 rounded-[6px] cursor-pointer hover:bg-[var(--surface-4)]"
                          style={{
                            backgroundColor: voiceUserLocalMuted ? 'rgba(218, 55, 60, 0.14)' : 'var(--surface-3)',
                            border: `1px solid ${voiceUserLocalMuted ? 'rgba(218, 55, 60, 0.35)' : 'var(--border-subtle)'}`,
                            color: voiceUserLocalMuted ? 'var(--status-dnd)' : 'var(--text-secondary)',
                          }}
                        >
                          {voiceUserLocalMuted ? (
                            <VolumeX size={12} strokeWidth={1.75} />
                          ) : (
                            <Volume2 size={12} strokeWidth={1.75} />
                          )}
                        </button>
                      </LcTooltip>
                    </div>
                  </div>
                  <LcSlider
                    value={voiceUserLocalMuted ? 0 : voiceUserVolume}
                    min={0}
                    max={200}
                    step={5}
                    onValueChange={handleUserVolumeChange}
                    ariaLabel={`${displayNickname} user volume`}
                  />
                  <div
                    className="flex justify-between text-[10px] tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span>0%</span>
                    <span>100%</span>
                    <span>200%</span>
                  </div>
                </div>
              )}

              {/* Per-Contact Privacy & Quiet-Hours Controls */}
              {!isSelf && (
                <div
                  className="mt-2.5 p-2.5 rounded-[10px] space-y-2"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="text-[10.5px] font-semibold uppercase tracking-[0.06em]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Notification Privacy
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTogglePrivacy('allowCalls')}
                      aria-pressed={!privacyPref.allowCalls}
                      className="lc-press inline-flex items-center gap-1.5 h-7 px-2 rounded-[6px] text-[11px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: !privacyPref.allowCalls ? 'rgba(218, 55, 60, 0.14)' : 'var(--surface-3)',
                        color: !privacyPref.allowCalls ? 'var(--status-dnd)' : 'var(--text-secondary)',
                        border: `1px solid ${!privacyPref.allowCalls ? 'rgba(218, 55, 60, 0.35)' : 'var(--border-subtle)'}`,
                      }}
                    >
                      <PhoneOff size={12} strokeWidth={1.75} />
                      <span>{privacyPref.allowCalls ? 'Calls Allowed' : 'Calls Blocked'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePrivacy('muted')}
                      aria-pressed={privacyPref.muted}
                      className="lc-press inline-flex items-center gap-1.5 h-7 px-2 rounded-[6px] text-[11px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: privacyPref.muted ? 'rgba(240, 178, 50, 0.14)' : 'var(--surface-3)',
                        color: privacyPref.muted ? '#F0B232' : 'var(--text-secondary)',
                        border: `1px solid ${privacyPref.muted ? 'rgba(240, 178, 50, 0.35)' : 'var(--border-subtle)'}`,
                      }}
                    >
                      <BellOff size={12} strokeWidth={1.75} />
                      <span>{privacyPref.muted ? 'Muted' : 'Mute Pings'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePrivacy('vip')}
                      aria-pressed={privacyPref.vip}
                      className="lc-press inline-flex items-center gap-1.5 h-7 px-2 rounded-[6px] text-[11px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: privacyPref.vip ? 'var(--accent-soft)' : 'var(--surface-3)',
                        color: privacyPref.vip ? 'var(--accent)' : 'var(--text-secondary)',
                        border: `1px solid ${privacyPref.vip ? 'var(--accent)' : 'var(--border-subtle)'}`,
                      }}
                    >
                      <Star size={12} strokeWidth={1.75} />
                      <span>{privacyPref.vip ? 'VIP (Rings in Quiet)' : 'Mark VIP'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePrivacy('ignored')}
                      aria-pressed={privacyPref.ignored}
                      className="lc-press inline-flex items-center gap-1.5 h-7 px-2 rounded-[6px] text-[11px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: privacyPref.ignored ? 'rgba(218, 55, 60, 0.14)' : 'var(--surface-3)',
                        color: privacyPref.ignored ? 'var(--status-dnd)' : 'var(--text-secondary)',
                        border: `1px solid ${privacyPref.ignored ? 'rgba(218, 55, 60, 0.35)' : 'var(--border-subtle)'}`,
                      }}
                    >
                      <EyeOff size={12} strokeWidth={1.75} />
                      <span>{privacyPref.ignored ? 'Ignored' : 'Ignore'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Permission-aware Actions — Global Button Order: Negative LEFT, Positive RIGHT */}
              {!isSelf && (
                <div className="mt-4 pt-3 space-y-2.5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    {/* LEFT: Negative / Destructive actions */}
                    <div className="flex items-center gap-1.5">
                      {!isBlocked && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => setBlockConfirmOpen(true)}
                          aria-label={`Block ${displayNickname}`}
                          className="lc-press inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-[8px] text-[12px] font-medium cursor-pointer disabled:opacity-55"
                          style={{
                            backgroundColor: 'rgba(218, 55, 60, 0.12)',
                            border: '1px solid rgba(218, 55, 60, 0.28)',
                            color: 'var(--status-dnd)',
                          }}
                        >
                          <ShieldBan size={13} strokeWidth={1.75} />
                          <span>Block</span>
                        </button>
                      )}
                      {isFriend && (
                        <LcTooltip label="Remove Friend" side="top">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => setRemoveConfirmOpen(true)}
                            aria-label={`Remove ${displayNickname} from friends`}
                            className="lc-press inline-flex items-center justify-center w-8 h-8 rounded-[8px] cursor-pointer hover:bg-[var(--surface-4)] disabled:opacity-55"
                            style={{
                              backgroundColor: 'var(--surface-2)',
                              border: '1px solid var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <UserMinus size={13} strokeWidth={1.75} />
                          </button>
                        </LcTooltip>
                      )}
                    </div>

                    {/* RIGHT: Positive actions */}
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {isFriend ? (
                        <span
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[8px] text-[12px] font-medium"
                          style={{
                            backgroundColor: 'var(--surface-2)',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--status-online)',
                          }}
                        >
                          <UserCheck size={13} strokeWidth={1.75} />
                          <span>Friends</span>
                        </span>
                      ) : isPendingOut ? (
                        <span
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[8px] text-[12px] font-medium"
                          style={{
                            backgroundColor: 'var(--surface-2)',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          <span>Request Sent</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleFriendAction()}
                          className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer disabled:opacity-55"
                          style={{
                            backgroundColor: isBlocked ? 'var(--accent)' : 'var(--surface-2)',
                            border: isBlocked ? '1px solid transparent' : '1px solid var(--border-default)',
                            color: isBlocked ? 'var(--accent-ink)' : 'var(--text-primary)',
                          }}
                        >
                          {isBlocked ? (
                            <>
                              <ShieldCheck size={13} strokeWidth={1.75} />
                              <span>Unblock</span>
                            </>
                          ) : isPendingIn ? (
                            <>
                              <UserCheck size={13} strokeWidth={1.75} />
                              <span>Accept</span>
                            </>
                          ) : (
                            <>
                              <UserPlus size={13} strokeWidth={1.75} />
                              <span>Add Friend</span>
                            </>
                          )}
                        </button>
                      )}

                      {!isBlocked && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleOpenDm()}
                          className="lc-press inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-semibold cursor-pointer disabled:opacity-55"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          <Send size={13} strokeWidth={1.75} />
                          <span>Message</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {!isBlocked && (
                    <form onSubmit={handleQuickDm} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={quickDm}
                        onChange={(e) => setQuickDm(e.target.value)}
                        placeholder={`Message @${user.username}`}
                        aria-label={`Message ${displayNickname}`}
                        className="flex-1 min-w-0 h-9 px-3 rounded-[8px] text-[12.5px]"
                        style={{
                          backgroundColor: 'var(--surface-1)',
                          border: '1px solid var(--border-default)',
                          color: 'var(--text-primary)',
                        }}
                      />
                      <button
                        type="submit"
                        disabled={actionBusy || !quickDm.trim()}
                        aria-label="Send direct message"
                        className="lc-press flex items-center justify-center w-9 h-9 rounded-[8px] shrink-0 cursor-pointer disabled:opacity-45"
                        style={{ backgroundColor: 'var(--surface-4)', color: 'var(--text-primary)' }}
                      >
                        <Send size={13} strokeWidth={1.75} />
                      </button>
                    </form>
                  )}
                </div>
              )}
              </div>
              )}
              </div>
            </div>
            </ProfileCardShell>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {avatarLightboxOpen && displayAvatarUrl && (
        <LightboxModal
          open={avatarLightboxOpen}
          attachment={{
            url: displayAvatarUrl,
            filename: `${user.username || displayNickname}-avatar.png`,
            contentType: 'image/png',
          }}
          onClose={() => setAvatarLightboxOpen(false)}
        />
      )}

      {!isSelf && (
        <>
          <ConfirmDialog
            open={blockConfirmOpen}
            onOpenChange={setBlockConfirmOpen}
            title={`Block ${displayNickname}?`}
            description="They will no longer be able to send you direct messages or call you directly. You can unblock them anytime."
            confirmLabel="Block User"
            destructive
            onConfirm={handleConfirmBlock}
          />
          <ConfirmDialog
            open={removeConfirmOpen}
            onOpenChange={setRemoveConfirmOpen}
            title={`Remove ${displayNickname} from friends?`}
            description="You can always send them another friend request later."
            confirmLabel="Remove Friend"
            destructive
            onConfirm={handleConfirmRemoveFriend}
          />
        </>
      )}
    </>
  );
}
