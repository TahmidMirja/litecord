// Voice participant menu (Dropdown & Right-Click ContextMenu):
// - Everyone: View Profile, Message, Start a Call, Private Note, 0–200% GainNode volume slider,
//   Local Mute checkbox, Remove Friend, Block.
// - Authorized moderators ONLY (canModerate === true; defaults to false!):
//   Move to VC submenu, Server Mute/Deafen, Timeout (10 min), Disconnect from Voice,
//   Kick from Server, Ban from Server — all backed by live Supabase RLS + livekit-mod Edge Function.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as ContextMenu from '@radix-ui/react-context-menu';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  ArrowRightLeft,
  Check,
  ChevronRight,
  Clock,
  Gavel,
  HeadphoneOff,
  Headphones,
  MessageSquare,
  Mic,
  MicOff,
  MoreVertical,
  Phone,
  PhoneOff,
  Shield,
  ShieldBan,
  StickyNote,
  UserMinus,
  UserRound,
  UserX,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  computeBasePermissions,
  computeMemberModCapabilities,
  PERM,
  type MemberModCapabilities,
  type RoleLike,
} from '../../lib/permissions';
import { getSupabase } from '../../lib/supabase';
import {
  banMemberRemote,
  createDmOrGroupRemote,
  invokeVoiceModRemote,
  isUuid,
  kickMemberRemote,
  timeoutMemberRemote,
} from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import { useVoiceStore } from '../../stores/useVoiceStore';
import { ConfirmDialog, LcSlider } from '../ui/primitives';

const USER_NOTES_KEY = 'litecord.userNotes.v1';

function readUserNote(uid: string): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem(USER_NOTES_KEY);
    if (!raw) return '';
    const map = JSON.parse(raw) as Record<string, unknown>;
    return typeof map[uid] === 'string' ? (map[uid] as string) : '';
  } catch {
    return '';
  }
}

function saveUserNote(uid: string, note: string): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(USER_NOTES_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const clean = note.trim().slice(0, 240);
    if (clean) map[uid] = clean;
    else delete map[uid];
    window.localStorage.setItem(USER_NOTES_KEY, JSON.stringify(map));
  } catch {}
}

export interface VoiceChannelOption {
  id: string;
  name: string;
}

export interface ModVoiceMenuProps {
  userId: string;
  displayName: string;
  currentChannelId?: string;
  voiceChannels?: VoiceChannelOption[];
  isServerMuted?: boolean;
  isServerDeafened?: boolean;
  /** Strictly defaults to false for safety. Only pass true after verifying server mod perms. */
  canModerate?: boolean;
  isSelf?: boolean;
  volume?: number;
  localMuted?: boolean;
  onVolumeChange?: (userId: string, volume: number) => void;
  onLocalMuteToggle?: (userId: string, muted: boolean) => void;
  onServerMute?: (userId: string, muted: boolean) => void;
  onServerDeafen?: (userId: string, deafened: boolean) => void;
  onMoveToChannel?: (userId: string, channelId: string, channelName: string) => void;
  onDisconnect?: (userId: string) => void;
  trigger?: ReactNode;
  /** When true, wraps `children` in a right-click Radix ContextMenu instead of a button DropdownMenu. */
  asContextMenu?: boolean;
  children?: ReactNode;
  align?: 'start' | 'center' | 'end';
}

async function extractFunctionError(error: unknown, fallback: string): Promise<string> {
  if (!error) return fallback;
  if (typeof error === 'object' && 'context' in error) {
    const ctx = (error as { context?: unknown }).context;
    if (ctx instanceof Response) {
      try {
        const text = await ctx.clone().text();
        if (text) {
          try {
            const json = JSON.parse(text) as { error?: unknown; message?: unknown; details?: unknown };
            if (typeof json.error === 'string' && json.error.trim()) return json.error.trim();
            if (typeof json.message === 'string' && json.message.trim()) return json.message.trim();
            if (typeof json.details === 'string' && json.details.trim()) return json.details.trim();
          } catch {
            if (text.length <= 200) return text.trim();
          }
        }
        if (ctx.status) return `${fallback} (HTTP ${ctx.status})`;
      } catch {
        if (ctx.status) return `${fallback} (HTTP ${ctx.status})`;
      }
    }
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  if (typeof error === 'string' && error.trim()) {
    return error.trim();
  }
  return fallback;
}

async function invokeVoiceModAction(
  channelId: string,
  targetUserId: string,
  action: 'mute' | 'deafen' | 'disconnect' | 'move',
  opts?: { muted?: boolean; targetChannelId?: string },
): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  if (!sb || !isUuid(channelId) || !isUuid(targetUserId)) {
    return { ok: false, error: 'Sign in and select a live voice channel first.' };
  }
  if (action === 'move' && (!opts?.targetChannelId || !isUuid(opts.targetChannelId))) {
    return { ok: false, error: 'Select a live target voice channel first.' };
  }
  const { data, error } = await sb.functions.invoke<{ ok?: boolean; error?: string }>('livekit-mod', {
    body: {
      channelId,
      targetUserId,
      action,
      ...(opts?.muted !== undefined ? { muted: opts.muted } : {}),
      ...(opts?.targetChannelId ? { targetChannelId: opts.targetChannelId } : {}),
    },
    headers: { 'x-region': 'ap-south-1' },
  });
  if (error) {
    return { ok: false, error: await extractFunctionError(error, `Voice ${action} failed`) };
  }
  if (!data?.ok) {
    return { ok: false, error: data?.error || `Voice ${action} failed` };
  }
  return { ok: true };
}

interface CachedRole extends RoleLike {
  isDefault: boolean;
  name: string;
  color: string | null;
}

interface ServerRbacSnapshot {
  fetchedAt: number;
  roles: CachedRole[];
  rolesById: Map<string, CachedRole>;
  memberRoleIds: Map<string, string[]>;
}

const NO_MOD_CAPS: MemberModCapabilities = {
  canMute: false,
  canDeafen: false,
  canMove: false,
  canDisconnect: false,
  canTimeout: false,
  canKick: false,
  canBan: false,
};

const ALL_MOD_CAPS: MemberModCapabilities = {
  canMute: true,
  canDeafen: true,
  canMove: true,
  canDisconnect: true,
  canTimeout: true,
  canKick: true,
  canBan: true,
};

const RBAC_CACHE_TTL_MS = 30_000;
const serverRbacCache = new Map<string, ServerRbacSnapshot>();
const serverRbacInFlight = new Map<string, Promise<ServerRbacSnapshot | null>>();

function parsePermBits(raw: unknown): bigint {
  if (typeof raw === 'bigint') return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) return BigInt(Math.trunc(raw));
  if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) {
    try {
      return BigInt(raw.trim());
    } catch {
      return 0n;
    }
  }
  return 0n;
}

function getFreshServerRbac(serverId: string): ServerRbacSnapshot | null {
  const cached = serverRbacCache.get(serverId);
  if (!cached) return null;
  if (Date.now() - cached.fetchedAt >= RBAC_CACHE_TTL_MS) return null;
  return cached;
}

async function fetchServerRbacCached(serverId: string): Promise<ServerRbacSnapshot | null> {
  const fresh = getFreshServerRbac(serverId);
  if (fresh) return fresh;

  const existing = serverRbacInFlight.get(serverId);
  if (existing) return existing;

  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return null;

  const promise = (async (): Promise<ServerRbacSnapshot | null> => {
    const [rolesRes, mrRes] = await Promise.all([
      sb
        .from('roles')
        .select('id,name,color,position,permissions,is_default')
        .eq('server_id', serverId),
      sb
        .from('member_roles')
        .select('user_id,role_id')
        .eq('server_id', serverId),
    ]);

    if (rolesRes.error || mrRes.error || !Array.isArray(rolesRes.data) || !Array.isArray(mrRes.data)) {
      return null;
    }

    const roles: CachedRole[] = rolesRes.data.map((r) => ({
      id: String(r.id),
      name: String(r.name ?? 'Role'),
      color: typeof r.color === 'string' ? r.color : null,
      position: Number(r.position ?? 0),
      permissions: parsePermBits(r.permissions),
      isDefault: Boolean(r.is_default),
    }));
    const rolesById = new Map<string, CachedRole>();
    for (const r of roles) rolesById.set(r.id, r);

    const memberRoleIds = new Map<string, string[]>();
    for (const row of mrRes.data) {
      const uid = String(row.user_id);
      const rid = String(row.role_id);
      const list = memberRoleIds.get(uid);
      if (list) list.push(rid);
      else memberRoleIds.set(uid, [rid]);
    }

    const snapshot: ServerRbacSnapshot = {
      fetchedAt: Date.now(),
      roles,
      rolesById,
      memberRoleIds,
    };
    serverRbacCache.set(serverId, snapshot);
    return snapshot;
  })();

  serverRbacInFlight.set(serverId, promise);
  try {
    return await promise;
  } finally {
    serverRbacInFlight.delete(serverId);
  }
}

function collectEffectiveRoles(snapshot: ServerRbacSnapshot, uid: string): CachedRole[] {
  const seen = new Set<string>();
  const out: CachedRole[] = [];
  for (const r of snapshot.roles) {
    if (r.isDefault && !seen.has(r.id)) {
      seen.add(r.id);
      out.push(r);
    }
  }
  const assigned = snapshot.memberRoleIds.get(uid);
  if (assigned) {
    for (const rid of assigned) {
      if (seen.has(rid)) continue;
      const role = snapshot.rolesById.get(rid);
      if (role) {
        seen.add(rid);
        out.push(role);
      }
    }
  }
  return out;
}

function highestRolePosition(roles: CachedRole[]): number {
  let max = 0;
  for (const r of roles) {
    if (Number.isFinite(r.position) && r.position > max) {
      max = r.position;
    }
  }
  return max;
}

type ConfirmKind = 'block' | 'remove-friend' | 'kick' | 'ban' | null;

export function ModVoiceMenu({
  userId,
  displayName,
  currentChannelId,
  voiceChannels,
  isServerMuted = false,
  isServerDeafened = false,
  canModerate = false,
  isSelf = false,
  volume: volumeProp,
  localMuted: localMutedProp,
  onVolumeChange,
  onLocalMuteToggle,
  onServerMute,
  onServerDeafen,
  onMoveToChannel,
  onDisconnect,
  trigger,
  asContextMenu = false,
  children,
  align = 'end',
}: ModVoiceMenuProps) {
  const storeVolume = useVoiceStore((s) => s.perUserVolume[userId] ?? 100);
  const storeLocalMuted = useVoiceStore((s) => Boolean(s.localMutedUsers[userId]));
  const setVoiceVolume = useVoiceStore((s) => s.setUserVolume);
  const setVoiceLocalMuted = useVoiceStore((s) => s.setLocalMuted);

  const storeChannels = useAppStore((s) => s.channels);
  const authUserId = useAppStore((s) => s.authUserId);
  const serverOwners = useAppStore((s) => s.serverOwners);
  const friends = useAppStore((s) => s.friends);
  const setLegacyUserVolume = useAppStore((s) => s.setUserVolume);
  const setProfilePopoverUserId = useAppStore((s) => s.setProfilePopoverUserId);
  const blockFriend = useAppStore((s) => s.blockFriend);
  const removeOrDeclineFriend = useAppStore((s) => s.removeOrDeclineFriend);
  const refreshWorkspace = useAppStore((s) => s.refreshWorkspace);
  const addToast = useAppStore((s) => s.addToast);

  const [confirmKind, setConfirmKind] = useState<ConfirmKind>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [customTimeoutOpen, setCustomTimeoutOpen] = useState(false);
  const [customTimeoutVal, setCustomTimeoutVal] = useState('15');
  const [customTimeoutUnit, setCustomTimeoutUnit] = useState<'min' | 'hr' | 'day'>('min');

  const lastNonZeroRef = useRef(100);
  const currentVolume = volumeProp ?? storeVolume;
  const isLocalMuted = localMutedProp ?? storeLocalMuted;
  const effectiveSelf = isSelf || (Boolean(authUserId) && authUserId === userId);

  const currentChannel = useMemo(
    () => storeChannels.find((c) => c.id === currentChannelId),
    [storeChannels, currentChannelId],
  );
  const serverId = currentChannel?.serverId ?? null;
  const isServerChannel = Boolean(serverId && isUuid(serverId));
  const ownerId = isServerChannel && serverId ? (serverOwners[serverId] ?? null) : null;
  const targetIsOwner = Boolean(ownerId && userId === ownerId);
  const actorIsOwner = Boolean(ownerId && authUserId && authUserId === ownerId);

  const [rbacSnapshot, setRbacSnapshot] = useState<ServerRbacSnapshot | null>(() =>
    isServerChannel && serverId ? getFreshServerRbac(serverId) : null,
  );

  useEffect(() => {
    if (!isServerChannel || !serverId || effectiveSelf || !authUserId || targetIsOwner) {
      return;
    }
    const fresh = getFreshServerRbac(serverId);
    if (fresh) {
      setRbacSnapshot(fresh);
      return;
    }
    let cancelled = false;
    void fetchServerRbacCached(serverId).then((snap) => {
      if (!cancelled && snap) setRbacSnapshot(snap);
    });
    return () => {
      cancelled = true;
    };
  }, [isServerChannel, serverId, effectiveSelf, authUserId, targetIsOwner, actorIsOwner]);

  const caps = useMemo<MemberModCapabilities>(() => {
    if (effectiveSelf) return NO_MOD_CAPS;
    if (isServerChannel) {
      if (!authUserId || !serverId) return NO_MOD_CAPS;
      if (targetIsOwner) return NO_MOD_CAPS;
      if (actorIsOwner) return ALL_MOD_CAPS;
      if (!rbacSnapshot) return NO_MOD_CAPS;
      const actorRoles = collectEffectiveRoles(rbacSnapshot, authUserId);
      const targetRoles = collectEffectiveRoles(rbacSnapshot, userId);
      const actorHighestPos = highestRolePosition(actorRoles);
      const targetHighestPos = highestRolePosition(targetRoles);
      const actorPerms = computeBasePermissions(false, actorRoles);
      return computeMemberModCapabilities({
        actorIsOwner: false,
        actorHighestPos,
        actorPerms,
        targetIsOwner: false,
        targetHighestPos,
      });
    }
    // Non-server channel fallback (DMs / non-UUID mock channels)
    return {
      canMute: canModerate,
      canDeafen: canModerate,
      canMove: canModerate,
      canDisconnect: canModerate,
      canTimeout: false,
      canKick: false,
      canBan: false,
    };
  }, [effectiveSelf, isServerChannel, authUserId, serverId, targetIsOwner, actorIsOwner, rbacSnapshot, userId, canModerate]);

  const refreshRbacOnOpen = (open: boolean) => {
    if (!open || !isServerChannel || !serverId || effectiveSelf || !authUserId || targetIsOwner) {
      return;
    }
    const fresh = getFreshServerRbac(serverId);
    if (fresh) {
      if (fresh !== rbacSnapshot) setRbacSnapshot(fresh);
      return;
    }
    void fetchServerRbacCached(serverId).then((snap) => {
      if (snap) setRbacSnapshot(snap);
    });
  };

  const friendRecord = useMemo(
    () => (effectiveSelf ? undefined : friends.find((f) => f.user.id === userId)),
    [effectiveSelf, friends, userId],
  );
  const isFriend = friendRecord?.relation === 'online' || friendRecord?.relation === 'all';
  const isBlocked = friendRecord?.relation === 'blocked';

  const moveTargets = useMemo(() => {
    if (voiceChannels) {
      return voiceChannels.filter((c) => c.id !== currentChannelId);
    }
    const sameServer = currentChannel
      ? storeChannels.filter((c) => c.serverId === currentChannel.serverId)
      : storeChannels;
    return sameServer
      .filter((c) => (c.kind === 'voice' || (c.kind as string) === 'stage') && c.id !== currentChannelId)
      .map((c) => ({ id: c.id, name: c.name }));
  }, [voiceChannels, storeChannels, currentChannel, currentChannelId]);

  const applyVolume = (val: number) => {
    const clamped = Math.max(0, Math.min(200, Math.round(val)));
    if (clamped > 0) {
      lastNonZeroRef.current = clamped;
      setVoiceLocalMuted(userId, false);
    }
    if (onVolumeChange) {
      onVolumeChange(userId, clamped);
    } else {
      setVoiceVolume(userId, clamped);
      setLegacyUserVolume(userId, clamped);
    }
  };

  const handleToggleLocalMute = () => {
    const nextMuted = !isLocalMuted;
    if (nextMuted && currentVolume > 0) {
      lastNonZeroRef.current = currentVolume;
    }
    if (onLocalMuteToggle) {
      onLocalMuteToggle(userId, nextMuted);
    } else {
      setVoiceLocalMuted(userId, nextMuted);
      if (!nextMuted && currentVolume === 0) {
        const restore = lastNonZeroRef.current || 100;
        setVoiceVolume(userId, restore);
        setLegacyUserVolume(userId, restore);
      }
    }
  };

  const handleViewProfile = () => {
    setProfilePopoverUserId(userId);
  };

  const ensureDmId = async (): Promise<string | null> => {
    const st = useAppStore.getState();
    const existingDm = st.dms.find((d) => !d.isGroup && d.otherUserId === userId);
    if (existingDm) return existingDm.id;
    const dmId = await createDmOrGroupRemote(displayName, [userId], false);
    if (dmId) {
      await useAppStore.getState().refreshWorkspace();
      return dmId;
    }
    return null;
  };

  const handleOpenDm = async () => {
    if (effectiveSelf) return;
    const dmId = await ensureDmId();
    if (!dmId) {
      addToast('Could not start DM with this user.');
      return;
    }
    useAppStore.getState().selectDm(dmId);
  };

  const handleStartCall = async () => {
    if (effectiveSelf) return;
    const dmId = await ensureDmId();
    if (!dmId) {
      addToast('Could not start call with this user.');
      return;
    }
    const st = useAppStore.getState();
    st.selectDm(dmId);
    st.joinVoiceChannel(dmId, displayName);
  };

  const handleOpenNote = () => {
    setNoteDraft(readUserNote(userId));
    setNoteOpen(true);
  };

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    saveUserNote(userId, noteDraft);
    setNoteOpen(false);
    addToast(noteDraft.trim() ? `Saved private note for ${displayName}` : 'Cleared note');
  };

  const canAssignRoles = useMemo(() => {
    if (!isServerChannel || !serverId || effectiveSelf || !authUserId) return false;
    if (actorIsOwner) return true;
    if (!rbacSnapshot) return false;
    const actorRoles = collectEffectiveRoles(rbacSnapshot, authUserId);
    const actorPerms = computeBasePermissions(false, actorRoles);
    return (actorPerms & PERM.MANAGE_ROLES) !== 0n || (actorPerms & PERM.ADMINISTRATOR) !== 0n;
  }, [isServerChannel, serverId, effectiveSelf, authUserId, actorIsOwner, rbacSnapshot]);

  const assignableRoles = useMemo(() => {
    if (!canAssignRoles || !rbacSnapshot) return [] as CachedRole[];
    const actorHighestPos = actorIsOwner
      ? Number.MAX_SAFE_INTEGER
      : highestRolePosition(collectEffectiveRoles(rbacSnapshot, authUserId ?? ''));
    return rbacSnapshot.roles
      .filter((r) => !r.isDefault && r.position < actorHighestPos)
      .sort((a, b) => b.position - a.position);
  }, [canAssignRoles, rbacSnapshot, actorIsOwner, authUserId]);

  const handleToggleRole = async (role: CachedRole, currentlyHas: boolean) => {
    if (!serverId || !isUuid(serverId) || !isUuid(userId) || !canAssignRoles) return;
    const sb = getSupabase();
    if (!sb) return;
    const op = currentlyHas
      ? sb.from('member_roles').delete().eq('server_id', serverId).eq('user_id', userId).eq('role_id', role.id)
      : sb.from('member_roles').insert({ server_id: serverId, user_id: userId, role_id: role.id });
    const { error } = await op;
    if (error) {
      addToast(error.message || 'Could not update role');
      return;
    }
    serverRbacCache.delete(serverId);
    const refreshed = await fetchServerRbacCached(serverId);
    if (refreshed) setRbacSnapshot(refreshed);
    void useAppStore.getState().refreshWorkspace();
    addToast(currentlyHas ? `Removed role from ${displayName}` : `Assigned role to ${displayName}`);
  };

  const handleServerMute = () => {
    if (targetIsOwner || !caps.canMute) return;
    const next = !isServerMuted;
    if (onServerMute) {
      onServerMute(userId, next);
      return;
    }
    if (!currentChannelId || !isUuid(currentChannelId) || !isUuid(userId)) {
      addToast('Server mute requires a live voice channel.');
      return;
    }
    void invokeVoiceModAction(currentChannelId, userId, 'mute', { muted: next }).then((res) => {
      addToast(
        res.ok
          ? `${next ? 'Server muted' : 'Server unmuted'} ${displayName}`
          : res.error || 'Server mute failed',
      );
    });
  };

  const handleServerDeafen = () => {
    if (targetIsOwner || !caps.canDeafen) return;
    const next = !isServerDeafened;
    if (onServerDeafen) {
      onServerDeafen(userId, next);
      return;
    }
    if (!currentChannelId || !isUuid(currentChannelId) || !isUuid(userId)) {
      addToast('Server deafen requires a live voice channel.');
      return;
    }
    void invokeVoiceModAction(currentChannelId, userId, 'deafen', { muted: next }).then(async (res) => {
      if (res.ok && !next) {
        // Undeafening automatically lifts server mute too (exact user expectation)
        await invokeVoiceModAction(currentChannelId, userId, 'mute', { muted: false });
      }
      addToast(
        res.ok
          ? `${next ? 'Server deafened' : 'Server undeafened & unmuted'} ${displayName}`
          : res.error || 'Server deafen failed',
      );
    });
  };

  const handleMove = (ch: VoiceChannelOption) => {
    if (targetIsOwner || !caps.canMove) return;
    if (onMoveToChannel) {
      onMoveToChannel(userId, ch.id, ch.name);
      return;
    }
    if (!currentChannelId || !isUuid(currentChannelId) || !isUuid(userId) || !isUuid(ch.id)) {
      addToast('Move requires live server voice channels.');
      return;
    }
    void invokeVoiceModAction(currentChannelId, userId, 'move', { targetChannelId: ch.id }).then((res) => {
      addToast(res.ok ? `Moved ${displayName} to ${ch.name}` : res.error || 'Move failed');
    });
  };

  const handleDisconnect = () => {
    if (targetIsOwner || !caps.canDisconnect) return;
    if (onDisconnect) {
      onDisconnect(userId);
      return;
    }
    if (!currentChannelId || !isUuid(currentChannelId) || !isUuid(userId)) {
      addToast('Disconnect requires a live voice channel.');
      return;
    }
    void invokeVoiceModAction(currentChannelId, userId, 'disconnect').then((res) => {
      addToast(res.ok ? `Disconnected ${displayName}` : res.error || 'Disconnect failed');
    });
  };

  const handleTimeout = (durationMs: number, label: string) => {
    if (targetIsOwner || !caps.canTimeout) return;
    if (!serverId || !isUuid(serverId) || !isUuid(userId)) {
      addToast('Timeout requires a live server member.');
      return;
    }
    const clampedMs = Math.max(10_000, Math.min(28 * 24 * 60 * 60 * 1000, Math.round(durationMs)));
    void timeoutMemberRemote(serverId, userId, clampedMs, `Timed out (${label}) from voice call`).then((ok) => {
      addToast(ok ? `Timed out ${displayName} for ${label}` : 'Could not timeout member (check permissions).');
    });
  };

  const handleSubmitCustomTimeout = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(customTimeoutVal);
    if (!Number.isFinite(num) || num <= 0) {
      addToast('Enter a valid positive duration.');
      return;
    }
    const mult = customTimeoutUnit === 'day' ? 86_400_000 : customTimeoutUnit === 'hr' ? 3_600_000 : 60_000;
    const unitLabel = customTimeoutUnit === 'day' ? 'd' : customTimeoutUnit === 'hr' ? 'h' : 'm';
    setCustomTimeoutOpen(false);
    handleTimeout(num * mult, `${num}${unitLabel}`);
  };

  const handleConfirmAction = async () => {
    const kind = confirmKind;
    setConfirmKind(null);
    if (!kind) return;

    if (kind === 'remove-friend') {
      const ok = await removeOrDeclineFriend(userId);
      addToast(ok ? `Removed ${displayName} from friends.` : 'Could not remove friend.');
      return;
    }

    if (kind === 'block') {
      if (friendRecord) {
        const ok = await blockFriend(userId);
        addToast(ok ? `Blocked ${displayName}` : 'Could not block user.');
        return;
      }
      const sb = getSupabase();
      if (!sb || !authUserId || !isUuid(userId) || !isUuid(authUserId)) {
        addToast('Could not block user right now.');
        return;
      }
      const [low, high] = authUserId < userId ? [authUserId, userId] : [userId, authUserId];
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
      addToast(`Blocked ${displayName}`);
      return;
    }

    if (kind === 'kick') {
      if (!serverId || !isUuid(serverId) || targetIsOwner || !caps.canKick) return;
      if (currentChannelId && isUuid(currentChannelId)) {
        void invokeVoiceModRemote(currentChannelId, userId, 'disconnect');
      }
      const ok = await kickMemberRemote(serverId, userId, 'Kicked from voice call');
      if (ok) {
        addToast(`Kicked ${displayName} from server`);
        void refreshWorkspace();
      } else {
        addToast('Could not kick member (check permissions or role hierarchy).');
      }
      return;
    }

    if (kind === 'ban') {
      if (!serverId || !isUuid(serverId) || targetIsOwner || !caps.canBan) return;
      if (currentChannelId && isUuid(currentChannelId)) {
        void invokeVoiceModRemote(currentChannelId, userId, 'disconnect');
      }
      const ok = await banMemberRemote(serverId, userId, 'Banned from voice call');
      if (ok) {
        addToast(`Banned ${displayName} from server`);
        void refreshWorkspace();
      } else {
        addToast('Could not ban member (check permissions or role hierarchy).');
      }
    }
  };

  const hasVoiceModItems =
    caps.canMove ||
    caps.canMute ||
    caps.canDeafen ||
    (isServerChannel && caps.canTimeout) ||
    caps.canDisconnect;
  const hasServerModItems = isServerChannel && (caps.canKick || caps.canBan);
  const showModSection = !effectiveSelf && !targetIsOwner && (hasVoiceModItems || hasServerModItems);
  const existingNote = readUserNote(userId);

  const menuContentClass = 'lc-pop-in z-[70] w-64 max-h-[calc(100vh-24px)] overflow-y-auto lc-scroll p-1.5 rounded-[10px] focus:outline-none';
  const menuContentStyle = {
    backgroundColor: 'var(--surface-3)',
    border: '1px solid var(--border-default)',
    boxShadow: 'var(--shadow-popover)',
  };
  const itemClass =
    'flex items-center justify-between gap-2 px-2.5 min-h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)] data-[disabled]:opacity-45 data-[disabled]:cursor-not-allowed';

  const volumeControlBlock = !effectiveSelf && (
    <div
      className="px-2.5 py-2 space-y-2"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between text-[12px]">
        <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
          User Volume
        </span>
        <span
          className="mono-font text-[11.5px] font-medium tabular-nums"
          style={{ color: isLocalMuted ? 'var(--status-dnd)' : 'var(--text-primary)' }}
        >
          {isLocalMuted ? 'Muted' : `${currentVolume}%`}
        </span>
      </div>
      <LcSlider
        value={isLocalMuted ? 0 : currentVolume}
        min={0}
        max={200}
        step={5}
        onValueChange={applyVolume}
        ariaLabel={`${displayName} volume`}
      />
      <div className="flex justify-between text-[10.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
        <span>0%</span>
        <span>100%</span>
        <span>200%</span>
      </div>
    </div>
  );

  const checkboxPill = (checked: boolean) => (
    <span
      className="w-4 h-4 rounded-[4px] flex items-center justify-center shrink-0"
      style={{
        backgroundColor: checked ? 'var(--accent)' : 'transparent',
        border: `1.5px solid ${checked ? 'var(--accent)' : 'var(--border-strong)'}`,
        color: 'var(--accent-ink)',
      }}
    >
      {checked && <Check size={11} strokeWidth={2.5} />}
    </span>
  );

  const renderMenuBody = (Menu: typeof ContextMenu | typeof DropdownMenu) => (
    <>
      <div className="px-2.5 pt-1 pb-1.5">
        <div className="text-[12px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
          {displayName}
        </div>
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {effectiveSelf ? 'Your voice tile' : 'Voice participant controls'}
        </div>
      </div>

      <Menu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <Menu.Item onSelect={handleViewProfile} className={itemClass} style={{ color: 'var(--text-primary)' }}>
        <span className="flex items-center gap-2">
          <UserRound size={15} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
          <span>Profile</span>
        </span>
      </Menu.Item>

      {!effectiveSelf && (
        <>
          <Menu.Item onSelect={() => void handleOpenDm()} className={itemClass} style={{ color: 'var(--text-primary)' }}>
            <span className="flex items-center gap-2">
              <MessageSquare size={15} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              <span>Message</span>
            </span>
          </Menu.Item>

          <Menu.Item onSelect={() => void handleStartCall()} className={itemClass} style={{ color: 'var(--text-primary)' }}>
            <span className="flex items-center gap-2">
              <Phone size={15} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              <span>Start a Call</span>
            </span>
          </Menu.Item>

          <Menu.Item onSelect={handleOpenNote} className={itemClass} style={{ color: 'var(--text-primary)' }}>
            <span className="flex items-center gap-2 min-w-0">
              <StickyNote size={15} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--text-secondary)' }} />
              <span className="flex flex-col leading-tight min-w-0">
                <span>{existingNote ? 'Edit Note' : 'Add Note'}</span>
                <span className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                  Only visible to you
                </span>
              </span>
            </span>
          </Menu.Item>

          <Menu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

          {volumeControlBlock}

          <Menu.Item
            onSelect={(e) => {
              e.preventDefault();
              handleToggleLocalMute();
            }}
            className={itemClass}
            style={{ color: isLocalMuted ? 'var(--status-dnd)' : 'var(--text-primary)' }}
          >
            <span className="flex items-center gap-2">
              {isLocalMuted ? (
                <VolumeX size={15} strokeWidth={1.75} />
              ) : (
                <Volume2 size={15} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              )}
              <span>Mute</span>
            </span>
            {checkboxPill(isLocalMuted)}
          </Menu.Item>

          {(isFriend || !isBlocked) && (
            <>
              <Menu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
              {isFriend && (
                <Menu.Item
                  onSelect={() => window.setTimeout(() => setConfirmKind('remove-friend'), 0)}
                  className={itemClass}
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span className="flex items-center gap-2">
                    <UserMinus size={15} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                    <span>Remove Friend</span>
                  </span>
                </Menu.Item>
              )}
              {!isBlocked && (
                <Menu.Item
                  onSelect={() => window.setTimeout(() => setConfirmKind('block'), 0)}
                  className={itemClass}
                  style={{ color: 'var(--status-dnd)' }}
                >
                  <span className="flex items-center gap-2">
                    <ShieldBan size={15} strokeWidth={1.75} />
                    <span>Block</span>
                  </span>
                </Menu.Item>
              )}
            </>
          )}
        </>
      )}

      {showModSection && (
        <>
          <Menu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
          <div
            className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.05em]"
            style={{ color: 'var(--text-muted)' }}
          >
            Moderation
          </div>

          {caps.canMove && (
            <Menu.Sub>
              <Menu.SubTrigger disabled={moveTargets.length === 0} className={itemClass} style={{ color: 'var(--text-primary)' }}>
                <span className="flex items-center gap-2">
                  <ArrowRightLeft size={15} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                  <span>Move to</span>
                </span>
                <ChevronRight size={14} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
              </Menu.SubTrigger>
              <Menu.Portal>
                <Menu.SubContent
                  sideOffset={6}
                  className="lc-pop-in z-[75] min-w-[180px] p-1.5 rounded-[10px] focus:outline-none"
                  style={menuContentStyle}
                >
                  {moveTargets.map((ch) => (
                    <Menu.Item
                      key={ch.id}
                      onSelect={() => handleMove(ch)}
                      className={itemClass}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Volume2 size={14} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
                        <span className="truncate">{ch.name}</span>
                      </span>
                    </Menu.Item>
                  ))}
                </Menu.SubContent>
              </Menu.Portal>
            </Menu.Sub>
          )}

          {caps.canMute && (
            <Menu.Item onSelect={handleServerMute} className={itemClass} style={{ color: isServerMuted ? 'var(--status-online)' : 'var(--status-dnd)' }}>
              <span className="flex items-center gap-2">
                {isServerMuted ? (
                  <Mic size={15} strokeWidth={1.75} />
                ) : (
                  <MicOff size={15} strokeWidth={1.75} />
                )}
                <span>{isServerMuted ? 'Remove Server Mute' : 'Server Mute'}</span>
              </span>
              {checkboxPill(isServerMuted)}
            </Menu.Item>
          )}

          {canAssignRoles && assignableRoles.length > 0 && (
            <Menu.Sub>
              <Menu.SubTrigger className={itemClass} style={{ color: 'var(--text-primary)' }}>
                <span className="flex items-center gap-2">
                  <Shield size={15} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
                  <span>Roles</span>
                </span>
                <ChevronRight size={14} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
              </Menu.SubTrigger>
              <Menu.Portal>
                <Menu.SubContent
                  sideOffset={6}
                  className="lc-pop-in z-[75] min-w-[180px] max-h-64 overflow-y-auto lc-scroll p-1.5 rounded-[10px] focus:outline-none"
                  style={menuContentStyle}
                >
                  {assignableRoles.map((r) => {
                    const hasIt = Boolean(rbacSnapshot?.memberRoleIds.get(userId)?.includes(r.id));
                    return (
                      <Menu.Item
                        key={r.id}
                        onSelect={() => void handleToggleRole(r, hasIt)}
                        className={itemClass}
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: r.color || 'var(--accent)' }}
                          />
                          <span className="truncate">{r.name || 'Role'}</span>
                        </span>
                        {checkboxPill(hasIt)}
                      </Menu.Item>
                    );
                  })}
                </Menu.SubContent>
              </Menu.Portal>
            </Menu.Sub>
          )}

          {caps.canDeafen && (
            <Menu.Item onSelect={handleServerDeafen} className={itemClass} style={{ color: isServerDeafened ? 'var(--status-online)' : 'var(--status-dnd)' }}>
              <span className="flex items-center gap-2">
                {isServerDeafened ? (
                  <Headphones size={15} strokeWidth={1.75} />
                ) : (
                  <HeadphoneOff size={15} strokeWidth={1.75} />
                )}
                <span>{isServerDeafened ? 'Remove Server Deafen' : 'Server Deafen'}</span>
              </span>
              {checkboxPill(isServerDeafened)}
            </Menu.Item>
          )}

          {isServerChannel && caps.canTimeout && (
            <Menu.Sub>
              <Menu.SubTrigger className={itemClass} style={{ color: 'var(--status-idle)' }}>
                <span className="flex items-center gap-2">
                  <Clock size={15} strokeWidth={1.75} />
                  <span>Timeout</span>
                </span>
                <ChevronRight size={14} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
              </Menu.SubTrigger>
              <Menu.Portal>
                <Menu.SubContent
                  sideOffset={6}
                  className="lc-pop-in z-[75] min-w-[164px] p-1.5 rounded-[10px] focus:outline-none"
                  style={menuContentStyle}
                >
                  {[
                    { label: '60 sec', ms: 60_000 },
                    { label: '5 min', ms: 5 * 60_000 },
                    { label: '10 min', ms: 10 * 60_000 },
                    { label: '1 hour', ms: 60 * 60_000 },
                    { label: '1 day', ms: 24 * 60 * 60_000 },
                    { label: '1 week', ms: 7 * 24 * 60 * 60_000 },
                  ].map((opt) => (
                    <Menu.Item
                      key={opt.label}
                      onSelect={() => handleTimeout(opt.ms, opt.label)}
                      className={itemClass}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <span>{opt.label}</span>
                    </Menu.Item>
                  ))}
                  <Menu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                  <Menu.Item
                    onSelect={() => {
                      window.setTimeout(() => {
                        setCustomTimeoutVal('15');
                        setCustomTimeoutUnit('min');
                        setCustomTimeoutOpen(true);
                      }, 0);
                    }}
                    className={itemClass}
                    style={{ color: 'var(--status-idle)' }}
                  >
                    <span>Custom duration…</span>
                  </Menu.Item>
                </Menu.SubContent>
              </Menu.Portal>
            </Menu.Sub>
          )}

          {caps.canDisconnect && (
            <Menu.Item
              onSelect={handleDisconnect}
              className={`${itemClass} font-medium`}
              style={{ color: 'var(--status-dnd)' }}
            >
              <span className="flex items-center gap-2">
                <PhoneOff size={15} strokeWidth={1.75} />
                <span>Disconnect</span>
              </span>
            </Menu.Item>
          )}

          {hasServerModItems && (
            <>
              {hasVoiceModItems && (
                <Menu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
              )}
              {caps.canKick && (
                <Menu.Item
                  onSelect={() => window.setTimeout(() => setConfirmKind('kick'), 0)}
                  className={`${itemClass} font-medium`}
                  style={{ color: 'var(--status-dnd)' }}
                >
                  <span className="flex items-center gap-2">
                    <UserX size={15} strokeWidth={1.75} />
                    <span>Kick {displayName}</span>
                  </span>
                </Menu.Item>
              )}
              {caps.canBan && (
                <Menu.Item
                  onSelect={() => window.setTimeout(() => setConfirmKind('ban'), 0)}
                  className={`${itemClass} font-medium`}
                  style={{ color: 'var(--status-dnd)' }}
                >
                  <span className="flex items-center gap-2">
                    <Gavel size={15} strokeWidth={1.75} />
                    <span>Ban {displayName}</span>
                  </span>
                </Menu.Item>
              )}
            </>
          )}
        </>
      )}
    </>
  );

  const confirmConfig =
    confirmKind === 'block'
      ? {
          title: `Block ${displayName}?`,
          description: 'They will no longer be able to send you direct messages or call you directly.',
          confirmLabel: 'Block User',
        }
      : confirmKind === 'remove-friend'
        ? {
            title: `Remove ${displayName} from friends?`,
            description: 'You can always send them another friend request later.',
            confirmLabel: 'Remove Friend',
          }
        : confirmKind === 'kick'
          ? {
              title: `Kick ${displayName}?`,
              description: 'They will be removed from this server and disconnected from voice. They can rejoin with a new invite.',
              confirmLabel: 'Kick Member',
            }
          : confirmKind === 'ban'
            ? {
                title: `Ban ${displayName}?`,
                description: 'They will be disconnected from voice and blocked from rejoining this server until unbanned.',
                confirmLabel: 'Ban Member',
              }
            : null;

  return (
    <>
      {asContextMenu ? (
        <ContextMenu.Root onOpenChange={refreshRbacOnOpen}>
          <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
          <ContextMenu.Portal>
            <ContextMenu.Content className={menuContentClass} style={menuContentStyle}>
              {renderMenuBody(ContextMenu)}
            </ContextMenu.Content>
          </ContextMenu.Portal>
        </ContextMenu.Root>
      ) : (
        <DropdownMenu.Root onOpenChange={refreshRbacOnOpen}>
          <DropdownMenu.Trigger asChild>
            {trigger ?? (
              <button
                type="button"
                aria-label={`Voice controls for ${displayName}`}
                className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
                style={{ color: 'var(--text-secondary)' }}
              >
                <MoreVertical size={15} strokeWidth={1.75} />
              </button>
            )}
          </DropdownMenu.Trigger>

          <DropdownMenu.Portal>
            <DropdownMenu.Content align={align} sideOffset={6} className={menuContentClass} style={menuContentStyle}>
              {renderMenuBody(DropdownMenu)}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}

      {/* Private Note Dialog (Only visible to you — outside Menu Portal!) */}
      <Dialog.Root open={noteOpen} onOpenChange={setNoteOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[95]" style={{ backgroundColor: 'var(--backdrop-modal)' }} />
          <Dialog.Content
            aria-describedby={undefined}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[96] w-[92vw] max-w-[360px] rounded-[12px] p-5 space-y-3 focus:outline-none"
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <Dialog.Title className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Note for {displayName}
                </Dialog.Title>
                <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  Only visible to you on this device
                </p>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close"
                  className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X size={15} strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>
            <form onSubmit={handleSaveNote} className="space-y-3">
              <textarea
                autoFocus
                rows={3}
                maxLength={240}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Write a private reminder..."
                className="w-full p-2.5 rounded-[8px] text-[13px]"
                style={{
                  backgroundColor: 'var(--surface-0)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              />
              {/* Negative LEFT, Positive RIGHT */}
              <div className="flex items-center justify-end gap-2">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="h-9 px-3.5 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  className="lc-press h-9 px-4 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  Save Note
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Custom Timeout Duration Dialog (outside Menu Portal!) */}
      <Dialog.Root open={customTimeoutOpen} onOpenChange={setCustomTimeoutOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[95]" style={{ backgroundColor: 'var(--backdrop-modal)' }} />
          <Dialog.Content
            aria-describedby={undefined}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[96] w-[92vw] max-w-[340px] rounded-[12px] p-5 space-y-3 focus:outline-none"
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <Dialog.Title className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Timeout {displayName}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close"
                  className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X size={15} strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>
            <form onSubmit={handleSubmitCustomTimeout} className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  autoFocus
                  type="number"
                  min={1}
                  max={28 * 24 * 60}
                  value={customTimeoutVal}
                  onChange={(e) => setCustomTimeoutVal(e.target.value)}
                  className="flex-1 min-w-0 h-9 px-3 rounded-[8px] text-[13.5px]"
                  style={{
                    backgroundColor: 'var(--surface-0)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                />
                <select
                  value={customTimeoutUnit}
                  onChange={(e) => setCustomTimeoutUnit(e.target.value as 'min' | 'hr' | 'day')}
                  className="h-9 px-2.5 rounded-[8px] text-[13px]"
                  style={{
                    backgroundColor: 'var(--surface-0)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="min">Minutes</option>
                  <option value="hr">Hours</option>
                  <option value="day">Days</option>
                </select>
              </div>
              <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Max duration: 28 days (enforced server-side by RLS).
              </p>
              <div className="flex items-center justify-end gap-2">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="h-9 px-3.5 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  className="lc-press h-9 px-4 rounded-[8px] text-[12.5px] font-semibold cursor-pointer text-white"
                  style={{ backgroundColor: 'var(--status-idle)' }}
                >
                  Apply Timeout
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Sibling ConfirmDialog outside menu portals so closing the menu never unmounts it */}
      {confirmConfig && (
        <ConfirmDialog
          open={confirmKind !== null}
          onOpenChange={(o) => { if (!o) setConfirmKind(null); }}
          title={confirmConfig.title}
          description={confirmConfig.description}
          confirmLabel={confirmConfig.confirmLabel}
          destructive
          onConfirm={() => void handleConfirmAction()}
        />
      )}
    </>
  );
}
