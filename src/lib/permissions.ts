// Bitmask permissions — mirrors supabase/migrations/0002_rls_and_storage.sql & 0005_v1_rbac_moderation_webhooks_templates.sql

export const PERM = {
  VIEW_CHANNEL: 1n,             // 1 << 0
  SEND_MESSAGES: 2n,            // 1 << 1
  ATTACH_FILES: 4n,             // 1 << 2
  MANAGE_MESSAGES: 8n,          // 1 << 3
  MENTION_EVERYONE: 16n,        // 1 << 4
  CONNECT_VOICE: 32n,           // 1 << 5
  SPEAK: 64n,                   // 1 << 6
  STREAM_VIDEO: 128n,           // 1 << 7
  KICK_MEMBERS: 256n,           // 1 << 8
  BAN_MEMBERS: 512n,            // 1 << 9
  TIMEOUT_MEMBERS: 1024n,       // 1 << 10
  MANAGE_CHANNELS: 2048n,       // 1 << 11
  MANAGE_ROLES: 4096n,          // 1 << 12
  MANAGE_SERVER: 8192n,         // 1 << 13
  MANAGE_EMOJIS: 16384n,        // 1 << 14
  VIEW_AUDIT_LOG: 32768n,       // 1 << 15
  ADMINISTRATOR: 65536n,        // 1 << 16
  EMBED_LINKS: 131072n,         // 1 << 17
  ADD_REACTIONS: 262144n,       // 1 << 18
  CREATE_INVITE: 524288n,       // 1 << 19
  MUTE_MEMBERS: 1048576n,       // 1 << 20
  DEAFEN_MEMBERS: 2097152n,     // 1 << 21
  MOVE_MEMBERS: 4194304n,       // 1 << 22
  DISCONNECT_MEMBERS: 8388608n, // 1 << 23
  MANAGE_WEBHOOKS: 16777216n,   // 1 << 24
} as const;

export const ALL_PERMS: bigint = Object.values(PERM).reduce((acc, bit) => acc | bit, 0n);

export const PERM_LABELS: { key: keyof typeof PERM; label: string; group: string }[] = [
  { key: 'VIEW_CHANNEL', label: 'View Channels', group: 'General' },
  { key: 'CREATE_INVITE', label: 'Create Invite', group: 'General' },
  { key: 'SEND_MESSAGES', label: 'Send Messages (4,000 chars)', group: 'Text' },
  { key: 'ATTACH_FILES', label: 'Attach Files (up to 50 MB)', group: 'Text' },
  { key: 'EMBED_LINKS', label: 'Embed Links', group: 'Text' },
  { key: 'ADD_REACTIONS', label: 'Add Reactions', group: 'Text' },
  { key: 'MENTION_EVERYONE', label: 'Mention @everyone', group: 'Text' },
  { key: 'MANAGE_MESSAGES', label: 'Pin & Delete Messages', group: 'Moderation' },
  { key: 'CONNECT_VOICE', label: 'Connect to Voice', group: 'Voice' },
  { key: 'SPEAK', label: 'Speak & Push-to-Talk', group: 'Voice' },
  { key: 'STREAM_VIDEO', label: 'Camera & 1080p60 Screen Share', group: 'Voice' },
  { key: 'MUTE_MEMBERS', label: 'Mute Members in Voice', group: 'Voice' },
  { key: 'DEAFEN_MEMBERS', label: 'Deafen Members in Voice', group: 'Voice' },
  { key: 'MOVE_MEMBERS', label: 'Move Members Between Voice Channels', group: 'Voice' },
  { key: 'DISCONNECT_MEMBERS', label: 'Disconnect Members from Voice', group: 'Voice' },
  { key: 'KICK_MEMBERS', label: 'Kick Members', group: 'Moderation' },
  { key: 'BAN_MEMBERS', label: 'Ban Members', group: 'Moderation' },
  { key: 'TIMEOUT_MEMBERS', label: 'Timeout Members', group: 'Moderation' },
  { key: 'VIEW_AUDIT_LOG', label: 'View Audit Log', group: 'Moderation' },
  { key: 'MANAGE_CHANNELS', label: 'Manage Channels', group: 'Server' },
  { key: 'MANAGE_ROLES', label: 'Manage Roles', group: 'Server' },
  { key: 'MANAGE_WEBHOOKS', label: 'Manage Webhooks', group: 'Server' },
  { key: 'MANAGE_SERVER', label: 'Manage Server', group: 'Server' },
  { key: 'MANAGE_EMOJIS', label: 'Manage Custom Emojis', group: 'Server' },
  { key: 'ADMINISTRATOR', label: 'Administrator (All Access)', group: 'Server' },
];

export interface RoleLike {
  id: string;
  position: number;
  permissions: bigint;
}

export interface OverrideLike {
  allow: bigint;
  deny: bigint;
}

export function hasPerm(bits: bigint, perm: bigint): boolean {
  return (bits & PERM.ADMINISTRATOR) !== 0n || (bits & perm) === perm;
}

export function togglePerm(bits: bigint, perm: bigint): bigint {
  return (bits & perm) !== 0n ? bits & ~perm : bits | perm;
}

function applyOverrides(bits: bigint, overrides?: OverrideLike[]): bigint {
  if (!overrides || overrides.length === 0) return bits;
  let allow = 0n;
  let deny = 0n;
  for (const ov of overrides) {
    allow |= ov.allow;
    deny |= ov.deny;
  }
  // Overrides cannot escalate a non-admin to server-wide ADMINISTRATOR.
  const safeAllow = allow & ~PERM.ADMINISTRATOR;
  return (bits & ~deny) | safeAllow;
}

export function computeBasePermissions(isOwner: boolean, roles: RoleLike[]): bigint {
  if (isOwner) return ALL_PERMS;
  let bits = 0n;
  for (const role of roles) {
    bits |= role.permissions;
  }
  if ((bits & PERM.ADMINISTRATOR) !== 0n) return ALL_PERMS;
  return bits;
}

export function resolveChannelPermissions(args: {
  isOwner: boolean;
  roles: RoleLike[];
  categoryOverrides?: OverrideLike[];
  channelOverrides?: OverrideLike[];
}): bigint {
  const base = computeBasePermissions(args.isOwner, args.roles);
  if (args.isOwner || (base & PERM.ADMINISTRATOR) !== 0n) return ALL_PERMS;

  let bits = applyOverrides(base, args.categoryOverrides);
  bits = applyOverrides(bits, args.channelOverrides);
  return bits;
}

export function canModifyRole(
  actorIsOwner: boolean,
  actorHighestPos: number,
  actorPerms: bigint,
  targetRolePos: number,
): boolean {
  if (actorIsOwner) return true;
  if (!hasPerm(actorPerms, PERM.MANAGE_ROLES)) return false;
  if (!Number.isFinite(actorHighestPos) || !Number.isFinite(targetRolePos)) return false;
  return actorHighestPos > targetRolePos;
}

export function canActOnMember(
  actorIsOwner: boolean,
  actorHighestPos: number,
  actorPerms: bigint,
  targetIsOwner: boolean,
  targetHighestPos: number,
  requiredPerm: bigint,
): boolean {
  if (targetIsOwner) return false;
  if (actorIsOwner) return true;
  if (!hasPerm(actorPerms, requiredPerm)) return false;
  if (!Number.isFinite(actorHighestPos) || !Number.isFinite(targetHighestPos)) return false;
  return actorHighestPos > targetHighestPos;
}

export interface MemberModCapabilities {
  canMute: boolean;
  canDeafen: boolean;
  canMove: boolean;
  canDisconnect: boolean;
  canTimeout: boolean;
  canKick: boolean;
  canBan: boolean;
}

export interface ComputeMemberModCapabilitiesArgs {
  actorIsOwner: boolean;
  actorHighestPos: number;
  actorPerms: bigint;
  targetIsOwner: boolean;
  targetHighestPos: number;
}

export function computeMemberModCapabilities(
  args: ComputeMemberModCapabilitiesArgs,
): MemberModCapabilities {
  const { actorIsOwner, actorHighestPos, actorPerms, targetIsOwner, targetHighestPos } = args;
  return {
    canMute: canActOnMember(actorIsOwner, actorHighestPos, actorPerms, targetIsOwner, targetHighestPos, PERM.MUTE_MEMBERS),
    canDeafen: canActOnMember(actorIsOwner, actorHighestPos, actorPerms, targetIsOwner, targetHighestPos, PERM.DEAFEN_MEMBERS),
    canMove: canActOnMember(actorIsOwner, actorHighestPos, actorPerms, targetIsOwner, targetHighestPos, PERM.MOVE_MEMBERS),
    canDisconnect: canActOnMember(actorIsOwner, actorHighestPos, actorPerms, targetIsOwner, targetHighestPos, PERM.DISCONNECT_MEMBERS),
    canTimeout: canActOnMember(actorIsOwner, actorHighestPos, actorPerms, targetIsOwner, targetHighestPos, PERM.TIMEOUT_MEMBERS),
    canKick: canActOnMember(actorIsOwner, actorHighestPos, actorPerms, targetIsOwner, targetHighestPos, PERM.KICK_MEMBERS),
    canBan: canActOnMember(actorIsOwner, actorHighestPos, actorPerms, targetIsOwner, targetHighestPos, PERM.BAN_MEMBERS),
  };
}
