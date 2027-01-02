import { describe, expect, it } from 'vitest';
import {
  ALL_PERMS,
  PERM,
  PERM_LABELS,
  canActOnMember,
  canModifyRole,
  computeBasePermissions,
  hasPerm,
  resolveChannelPermissions,
  togglePerm,
  type RoleLike,
} from './permissions';

const role = (id: string, position: number, permissions: bigint): RoleLike => ({
  id,
  position,
  permissions,
});

describe('PERM constants & backward compatibility', () => {
  it('preserves all 17 original bit positions matching 0002_rls_and_storage.sql', () => {
    expect(PERM.VIEW_CHANNEL).toBe(1n);
    expect(PERM.SEND_MESSAGES).toBe(2n);
    expect(PERM.ATTACH_FILES).toBe(4n);
    expect(PERM.MANAGE_MESSAGES).toBe(8n);
    expect(PERM.MENTION_EVERYONE).toBe(16n);
    expect(PERM.CONNECT_VOICE).toBe(32n);
    expect(PERM.SPEAK).toBe(64n);
    expect(PERM.STREAM_VIDEO).toBe(128n);
    expect(PERM.KICK_MEMBERS).toBe(256n);
    expect(PERM.BAN_MEMBERS).toBe(512n);
    expect(PERM.TIMEOUT_MEMBERS).toBe(1024n);
    expect(PERM.MANAGE_CHANNELS).toBe(2048n);
    expect(PERM.MANAGE_ROLES).toBe(4096n);
    expect(PERM.MANAGE_SERVER).toBe(8192n);
    expect(PERM.MANAGE_EMOJIS).toBe(16384n);
    expect(PERM.VIEW_AUDIT_LOG).toBe(32768n);
    expect(PERM.ADMINISTRATOR).toBe(65536n);
  });

  it('assigns unique single-bit values to all 25 Discord-class permissions', () => {
    const keys = Object.keys(PERM) as (keyof typeof PERM)[];
    expect(keys).toHaveLength(25);

    const seen = new Set<bigint>();
    for (const key of keys) {
      const bit = PERM[key];
      expect(bit > 0n).toBe(true);
      expect((bit & (bit - 1n)) === 0n).toBe(true);
      expect(seen.has(bit)).toBe(false);
      seen.add(bit);
    }

    expect(ALL_PERMS).toBe((1n << BigInt(keys.length)) - 1n);
    expect(new Set(PERM_LABELS.map((entry) => entry.key))).toEqual(new Set(keys));
  });
});

describe('hasPerm & togglePerm', () => {
  it('checks individual and composite permissions accurately', () => {
    const bits = PERM.VIEW_CHANNEL | PERM.SEND_MESSAGES | PERM.EMBED_LINKS;
    expect(hasPerm(bits, PERM.VIEW_CHANNEL)).toBe(true);
    expect(hasPerm(bits, PERM.VIEW_CHANNEL | PERM.SEND_MESSAGES)).toBe(true);
    expect(hasPerm(bits, PERM.ATTACH_FILES)).toBe(false);
    expect(hasPerm(bits, PERM.VIEW_CHANNEL | PERM.ATTACH_FILES)).toBe(false);
  });

  it('grants every permission when ADMINISTRATOR is set', () => {
    for (const bit of Object.values(PERM)) {
      expect(hasPerm(PERM.ADMINISTRATOR, bit)).toBe(true);
    }
    expect(hasPerm(PERM.ADMINISTRATOR, ALL_PERMS)).toBe(true);
  });

  it('toggles individual bits without affecting sibling flags', () => {
    let bits = PERM.VIEW_CHANNEL | PERM.SPEAK;
    bits = togglePerm(bits, PERM.MANAGE_WEBHOOKS);
    expect(bits).toBe(PERM.VIEW_CHANNEL | PERM.SPEAK | PERM.MANAGE_WEBHOOKS);

    bits = togglePerm(bits, PERM.SPEAK);
    expect(bits).toBe(PERM.VIEW_CHANNEL | PERM.MANAGE_WEBHOOKS);

    bits = togglePerm(bits, PERM.VIEW_CHANNEL);
    expect(bits).toBe(PERM.MANAGE_WEBHOOKS);
  });
});

describe('computeBasePermissions', () => {
  it('returns ALL_PERMS for the server owner even with no roles', () => {
    expect(computeBasePermissions(true, [])).toBe(ALL_PERMS);
  });

  it('returns 0n for a non-owner with no roles', () => {
    expect(computeBasePermissions(false, [])).toBe(0n);
  });

  it('unions permissions across all assigned roles', () => {
    const bits = computeBasePermissions(false, [
      role('everyone', 0, PERM.VIEW_CHANNEL | PERM.SEND_MESSAGES),
      role('voice', 2, PERM.CONNECT_VOICE | PERM.SPEAK | PERM.MOVE_MEMBERS),
    ]);
    expect(bits).toBe(
      PERM.VIEW_CHANNEL | PERM.SEND_MESSAGES | PERM.CONNECT_VOICE | PERM.SPEAK | PERM.MOVE_MEMBERS,
    );
  });

  it('expands to ALL_PERMS when any assigned role grants ADMINISTRATOR', () => {
    const bits = computeBasePermissions(false, [
      role('everyone', 0, PERM.VIEW_CHANNEL),
      role('admin', 5, PERM.ADMINISTRATOR),
    ]);
    expect(bits).toBe(ALL_PERMS);
  });
});

describe('resolveChannelPermissions', () => {
  it('always returns ALL_PERMS for owner despite category and channel denials', () => {
    const resolved = resolveChannelPermissions({
      isOwner: true,
      roles: [],
      categoryOverrides: [{ allow: 0n, deny: ALL_PERMS }],
      channelOverrides: [{ allow: 0n, deny: ALL_PERMS }],
    });
    expect(resolved).toBe(ALL_PERMS);
  });

  it('always returns ALL_PERMS for ADMINISTRATOR despite category and channel denials', () => {
    const resolved = resolveChannelPermissions({
      isOwner: false,
      roles: [role('admin', 5, PERM.ADMINISTRATOR)],
      categoryOverrides: [{ allow: 0n, deny: ALL_PERMS }],
      channelOverrides: [{ allow: 0n, deny: ALL_PERMS }],
    });
    expect(resolved).toBe(ALL_PERMS);
  });

  it('applies base -> category deny/allow -> channel deny/allow precedence', () => {
    const roles = [
      role('everyone', 0, PERM.VIEW_CHANNEL | PERM.SEND_MESSAGES | PERM.ADD_REACTIONS),
    ];

    // Inherit leaves base untouched
    expect(
      resolveChannelPermissions({
        isOwner: false,
        roles,
        categoryOverrides: [{ allow: 0n, deny: 0n }],
        channelOverrides: [{ allow: 0n, deny: 0n }],
      }),
    ).toBe(PERM.VIEW_CHANNEL | PERM.SEND_MESSAGES | PERM.ADD_REACTIONS);

    // Category denies SEND_MESSAGES & VIEW_CHANNEL, grants ATTACH_FILES;
    // Channel re-allows VIEW_CHANNEL & denies ADD_REACTIONS (SEND_MESSAGES stays denied by category).
    const resolved = resolveChannelPermissions({
      isOwner: false,
      roles,
      categoryOverrides: [
        { allow: PERM.ATTACH_FILES, deny: PERM.VIEW_CHANNEL | PERM.SEND_MESSAGES },
      ],
      channelOverrides: [{ allow: PERM.VIEW_CHANNEL, deny: PERM.ADD_REACTIONS }],
    });

    expect(hasPerm(resolved, PERM.VIEW_CHANNEL)).toBe(true);
    expect(hasPerm(resolved, PERM.ATTACH_FILES)).toBe(true);
    expect(hasPerm(resolved, PERM.SEND_MESSAGES)).toBe(false);
    expect(hasPerm(resolved, PERM.ADD_REACTIONS)).toBe(false);
  });

  it('lets Allow beat Deny across peer overrides at the same tier', () => {
    const resolved = resolveChannelPermissions({
      isOwner: false,
      roles: [role('everyone', 0, PERM.VIEW_CHANNEL)],
      channelOverrides: [
        { allow: 0n, deny: PERM.SEND_MESSAGES | PERM.EMBED_LINKS },
        { allow: PERM.SEND_MESSAGES, deny: 0n },
      ],
    });
    expect(hasPerm(resolved, PERM.SEND_MESSAGES)).toBe(true);
    expect(hasPerm(resolved, PERM.EMBED_LINKS)).toBe(false);
  });

  it('prevents category or channel overrides from granting ADMINISTRATOR', () => {
    const resolved = resolveChannelPermissions({
      isOwner: false,
      roles: [role('everyone', 0, PERM.VIEW_CHANNEL)],
      categoryOverrides: [{ allow: PERM.ADMINISTRATOR, deny: 0n }],
      channelOverrides: [{ allow: PERM.ADMINISTRATOR, deny: 0n }],
    });
    expect(hasPerm(resolved, PERM.ADMINISTRATOR)).toBe(false);
    expect(hasPerm(resolved, PERM.BAN_MEMBERS)).toBe(false);
    expect(hasPerm(resolved, PERM.VIEW_CHANNEL)).toBe(true);
  });
});

describe('canModifyRole', () => {
  it('allows owner to modify roles at any position without explicit bits', () => {
    expect(canModifyRole(true, 0, 0n, 100)).toBe(true);
    expect(canModifyRole(true, 0, 0n, 0)).toBe(true);
  });

  it('denies non-owner without MANAGE_ROLES even on lower positions', () => {
    expect(canModifyRole(false, 10, PERM.MANAGE_CHANNELS, 1)).toBe(false);
  });

  it('enforces strict role hierarchy for MANAGE_ROLES and ADMINISTRATOR', () => {
    expect(canModifyRole(false, 10, PERM.MANAGE_ROLES, 9)).toBe(true);
    expect(canModifyRole(false, 10, PERM.MANAGE_ROLES, 10)).toBe(false);
    expect(canModifyRole(false, 10, PERM.MANAGE_ROLES, 15)).toBe(false);
    expect(canModifyRole(false, 10, PERM.ADMINISTRATOR, 10)).toBe(false);
    expect(canModifyRole(false, 10, PERM.ADMINISTRATOR, 15)).toBe(false);
    expect(canModifyRole(false, 10, PERM.ADMINISTRATOR, 4)).toBe(true);
  });

  it('rejects non-finite positions for non-owners', () => {
    expect(canModifyRole(false, Number.NaN, PERM.MANAGE_ROLES, 0)).toBe(false);
    expect(canModifyRole(false, 10, PERM.MANAGE_ROLES, Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe('canActOnMember', () => {
  it('blocks anyone from kicking, banning, timing out, or demoting the owner', () => {
    expect(canActOnMember(false, 99, PERM.BAN_MEMBERS, true, 0, PERM.BAN_MEMBERS)).toBe(false);
    expect(canActOnMember(false, 99, PERM.ADMINISTRATOR, true, 0, PERM.KICK_MEMBERS)).toBe(false);
    expect(canActOnMember(true, 100, ALL_PERMS, true, 100, PERM.BAN_MEMBERS)).toBe(false);
  });

  it('allows owner to act on any non-owner regardless of position or perm', () => {
    expect(canActOnMember(true, 0, 0n, false, 50, PERM.BAN_MEMBERS)).toBe(true);
    expect(canActOnMember(true, 0, 0n, false, 0, PERM.TIMEOUT_MEMBERS)).toBe(true);
  });

  it('prevents lower or equal role from acting on higher or equal member', () => {
    expect(canActOnMember(false, 5, PERM.KICK_MEMBERS, false, 5, PERM.KICK_MEMBERS)).toBe(false);
    expect(canActOnMember(false, 5, PERM.BAN_MEMBERS, false, 8, PERM.BAN_MEMBERS)).toBe(false);
    expect(canActOnMember(false, 5, PERM.ADMINISTRATOR, false, 5, PERM.TIMEOUT_MEMBERS)).toBe(false);
    expect(canActOnMember(false, 5, PERM.ADMINISTRATOR, false, 9, PERM.MANAGE_ROLES)).toBe(false);
  });

  it('requires both the matching permission (or ADMINISTRATOR) and higher position', () => {
    expect(canActOnMember(false, 10, PERM.KICK_MEMBERS, false, 3, PERM.KICK_MEMBERS)).toBe(true);
    expect(canActOnMember(false, 10, PERM.KICK_MEMBERS, false, 3, PERM.BAN_MEMBERS)).toBe(false);
    expect(canActOnMember(false, 10, PERM.ADMINISTRATOR, false, 3, PERM.BAN_MEMBERS)).toBe(true);
    expect(canActOnMember(false, 10, PERM.MOVE_MEMBERS, false, 3, PERM.DISCONNECT_MEMBERS)).toBe(false);
    expect(canActOnMember(false, 10, PERM.TIMEOUT_MEMBERS, false, 0, PERM.TIMEOUT_MEMBERS)).toBe(true);
  });

  it('rejects non-finite positions safely', () => {
    expect(canActOnMember(false, Number.NaN, PERM.KICK_MEMBERS, false, 0, PERM.KICK_MEMBERS)).toBe(false);
    expect(canActOnMember(false, 10, PERM.KICK_MEMBERS, false, Number.NEGATIVE_INFINITY, PERM.KICK_MEMBERS)).toBe(false);
  });
});
