import { describe, expect, it } from 'vitest';
import { computeLockoutAfterFailure, hashPin, isValidPinFormat, verifyPinRecord } from './appLock';
import { buildSafeCsv, formatDurationCompact, sanitizeCsvCell } from './csvSafe';
import { formatAwayDuration, shouldShowAwayDigest } from './digest';
import { canUserJoinLfg, computeEffectiveLfgStatus, parseLfgSlashCommand } from './lfgLogic';
import { computeDuckedVolume } from './micPresets';
import { buildServerBlueprint, computeBlueprintDiff, parseAndValidateServerBlueprint } from './serverBackup';

describe('App Lock PIN hashing & rate limiting', () => {
  it('validates 4-6 digit PINs and hashes with unique salt', async () => {
    expect(isValidPinFormat('1234')).toBe(true);
    expect(isValidPinFormat('123456')).toBe(true);
    expect(isValidPinFormat('12a4')).toBe(false);
    expect(isValidPinFormat('123')).toBe(false);

    const rec = await hashPin('4829', undefined, 10_000);
    expect(rec.hashHex).not.toContain('4829');
    expect(await verifyPinRecord('4829', rec)).toBe(true);
    expect(await verifyPinRecord('4820', rec)).toBe(false);
  });

  it('triggers exponential lockout after 5 failed attempts', () => {
    const now = 1_000_000;
    let state = { failures: 4, lockedUntilMs: 0 };
    state = computeLockoutAfterFailure(state, now);
    expect(state.failures).toBe(5);
    expect(state.lockedUntilMs).toBe(now + 15_000);
    state = computeLockoutAfterFailure(state, now);
    expect(state.lockedUntilMs).toBe(now + 30_000);
  });
});

describe('CSV formula injection neutralization', () => {
  it('prefixes dangerous spreadsheet formula chars', () => {
    expect(sanitizeCsvCell('=CMD|"/C calc"!A0')).toBe(`"'=CMD|""/C calc""!A0"`);
    expect(sanitizeCsvCell('+1+1')).toBe(`"'+1+1"`);
    expect(sanitizeCsvCell('-5')).toBe(`"'-5"`);
    expect(sanitizeCsvCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
    expect(sanitizeCsvCell('Tahmid')).toBe('"Tahmid"');
    const csv = buildSafeCsv(['Name', 'Note'], [['=evil()', 'safe']]);
    expect(csv).toContain(`"'=evil()","safe"`);
    expect(formatDurationCompact(3661)).toBe('1h 1m');
  });
});

describe('Server Backup schema validation & diff', () => {
  it('exports clean blueprint and rejects disallowed sensitive keys', () => {
    const bp = buildServerBlueprint({
      serverName: 'LiteCrew',
      categories: [{ name: 'Voice' }],
      channels: [{ name: 'general', kind: 'text' }, { name: 'notes', kind: 'wiki' }, { name: 'bad', kind: 'evil' }],
      roles: [{ name: 'Mod', color: '#3B82F6', hoist: true, permissions: '1234' }],
    });
    expect(bp.channels).toHaveLength(2);
    const parsed = parseAndValidateServerBlueprint(JSON.stringify(bp));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const diff = computeBlueprintDiff(parsed.blueprint, { categories: [], channels: ['general'], roles: [] });
      expect(diff.addChannels).toEqual(['notes']);
      expect(diff.addCategories).toEqual(['Voice']);
      expect(diff.addRoles).toEqual(['Mod']);
    }
    const rejected = parseAndValidateServerBlueprint(JSON.stringify({ ...bp, messages: ['secret'] }));
    expect(rejected.ok).toBe(false);
  });
});

describe('LFG slot concurrency & slash parser', () => {
  it('handles open/full/expired transitions accurately', () => {
    const now = Date.now();
    const lobby = {
      slotsTotal: 2,
      memberIds: ['u1'],
      status: 'open' as const,
      expiresAtIso: new Date(now + 60_000).toISOString(),
    };
    expect(canUserJoinLfg(lobby, 'u2', now)).toBe(true);
    expect(canUserJoinLfg(lobby, 'u1', now)).toBe(false);
    expect(computeEffectiveLfgStatus({ ...lobby, memberIds: ['u1', 'u2'] }, now)).toBe('full');
    expect(computeEffectiveLfgStatus(lobby, now + 120_000)).toBe('expired');
  });

  it('parses /lfg slash command', () => {
    const parsed = parseLfgSlashCommand('/lfg Valorant | Gold | 5 | Need smoker');
    expect(parsed).toEqual({ game: 'Valorant', modeRank: 'Gold', slotsTotal: 5, note: 'Need smoker' });
  });
});

describe('Auto audio ducking & away digest', () => {
  it('ducks volume smoothly and detects >30m away', () => {
    expect(computeDuckedVolume(1, 60, true)).toBeCloseTo(0.4);
    expect(computeDuckedVolume(1, 60, false)).toBe(1);
    expect(shouldShowAwayDigest(1_000, 1_000 + 31 * 60_000)).toBe(true);
    expect(shouldShowAwayDigest(1_000, 1_000 + 10 * 60_000)).toBe(false);
    expect(formatAwayDuration(95 * 60_000)).toBe('1h 35m');
  });
});
