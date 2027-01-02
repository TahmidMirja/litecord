import { describe, expect, it } from 'vitest';
import {
  BUILTIN_BADGES,
  resolveMemberBadges,
  shouldAutoGrantEarlyTester,
  slugifyBadgeName,
} from './badges';

describe('Badge Studio & Early Tester rules (Phase 4)', () => {
  it('provides 12 curated clean-room SVG built-in badges including Developer & Early Tester', () => {
    expect(BUILTIN_BADGES.length).toBe(12);
    expect(BUILTIN_BADGES.some((b) => b.slug === 'developer')).toBe(true);
    expect(BUILTIN_BADGES.some((b) => b.slug === 'early-tester')).toBe(true);
  });

  it('auto-grants Early Tester only when enabled and within configured N limit (default 10)', () => {
    expect(shouldAutoGrantEarlyTester(1, true, 10)).toBe(true);
    expect(shouldAutoGrantEarlyTester(10, true, 10)).toBe(true);
    expect(shouldAutoGrantEarlyTester(11, true, 10)).toBe(false);
    expect(shouldAutoGrantEarlyTester(1, false, 10)).toBe(false);
    expect(shouldAutoGrantEarlyTester(1, true, 0)).toBe(false);
  });

  it('resolves member badges cleanly without duplicates (supporting revoke)', () => {
    const dev = BUILTIN_BADGES.find((b) => b.slug === 'developer')!;
    const et = BUILTIN_BADGES.find((b) => b.slug === 'early-tester')!;
    const list = resolveMemberBadges('u1', BUILTIN_BADGES, [
      { id: 'a1', badgeId: dev.id, userId: 'u1', serverId: 's1' },
      { id: 'a2', badgeId: dev.id, userId: 'u1', serverId: 's1' },
      { id: 'a3', badgeId: et.id, userId: 'u1', serverId: 's1' },
    ]);
    expect(list.map((b) => b.slug)).toEqual(['developer', 'early-tester']);

    // Simulate owner revoking Early Tester from self
    const afterRevoke = resolveMemberBadges('u1', BUILTIN_BADGES, [
      { id: 'a1', badgeId: dev.id, userId: 'u1', serverId: 's1' },
    ]);
    expect(afterRevoke.map((b) => b.slug)).toEqual(['developer']);
  });

  it('slugifies custom badge names safely', () => {
    expect(slugifyBadgeName('  Pro Raider!! #1  ')).toBe('pro-raider-1');
  });
});
