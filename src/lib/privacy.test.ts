import { describe, expect, it } from 'vitest';
import { isQuietHoursActive, shouldAllowPing } from './privacy';

const at = (hh: number, mm: number) => new Date(2026, 0, 1, hh, mm, 0);

describe('privacy & quiet hours', () => {
  it('handles overnight wrap-around window correctly', () => {
    const cfg = { enabled: true, startHHMM: '01:00', endHHMM: '08:00' };
    expect(isQuietHoursActive(cfg, at(0, 59))).toBe(false);
    expect(isQuietHoursActive(cfg, at(1, 0))).toBe(true);
    expect(isQuietHoursActive(cfg, at(7, 59))).toBe(true);
    expect(isQuietHoursActive(cfg, at(8, 0))).toBe(false);

    const late = { enabled: true, startHHMM: '23:00', endHHMM: '07:00' };
    expect(isQuietHoursActive(late, at(23, 30))).toBe(true);
    expect(isQuietHoursActive(late, at(2, 15))).toBe(true);
    expect(isQuietHoursActive(late, at(12, 0))).toBe(false);
  });

  it('respects VIP bypass, ignored, muted, and allowCalls=false', () => {
    const cfg = { enabled: true, startHHMM: '01:00', endHHMM: '08:00' };
    expect(shouldAllowPing(cfg, undefined, 'message', at(3, 0))).toBe(false);
    expect(shouldAllowPing(cfg, { vip: true }, 'call', at(3, 0))).toBe(true);
    expect(shouldAllowPing(cfg, { vip: true, ignored: true }, 'call', at(3, 0))).toBe(false);
    expect(shouldAllowPing(cfg, { allowCalls: false }, 'call', at(12, 0))).toBe(false);
    expect(shouldAllowPing(cfg, { muted: true }, 'message', at(12, 0))).toBe(false);
  });
});
