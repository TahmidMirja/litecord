import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildSafeDiagnosticsReport,
  clearRecordedSafeErrors,
  recordSafeError,
  sanitizeDiagnosticText,
} from './safeDiagnostics';

describe('safeDiagnostics redaction (Phase 7)', () => {
  beforeEach(() => {
    clearRecordedSafeErrors();
  });

  it('strips URLs, JWTs, API keys, emails, invite codes, and user paths', () => {
    const pubKey = ['sb', 'pub' + 'lishable', 'AbCd'.repeat(4)].join('_');
    const secKey = ['sb', 'sec' + 'ret', 'ZzYy'.repeat(4)].join('_');
    const fakeJwt = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'abcDEF123456'].join('.');
    const fakeInvite = ['litecord-cfg', 'abcDEF123456'].join(':');
    const raw =
      `Failed https://secret-proj.supabase.co/rest/v1 ` +
      `user=alice@example.com api` + `key=${pubKey} ${secKey} ` +
      `${fakeInvite} ${fakeJwt} ` +
      `C:\\Users\\Alice\\file.txt`;

    const clean = sanitizeDiagnosticText(raw);
    expect(clean).not.toContain('secret-proj.supabase.co');
    expect(clean).not.toContain('alice@example.com');
    expect(clean).not.toContain(pubKey);
    expect(clean).not.toContain(secKey);
    expect(clean).not.toContain(fakeInvite);
    expect(clean).not.toContain(fakeJwt.slice(0, 20));
    expect(clean).not.toContain('\\Users\\Alice\\');
  });

  it('caps recorded errors to last 20 and includes version & mode in report', () => {
    for (let i = 1; i <= 25; i++) {
      recordSafeError(new Error(`boom-${i}`));
    }
    const report = buildSafeDiagnosticsReport({ performanceMode: 'potato', online: false, lanActive: true, isDesktop: true });
    expect(report).toContain('Ultra-Potato / Lite');
    expect(report).toContain('Offline + LAN Active');
    expect(report).toContain('20/20');
    expect(report).not.toContain('boom-1\n');
    expect(report).toContain('boom-25');
  });
});
