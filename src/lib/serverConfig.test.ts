import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearServerConfig,
  decodeServerInviteCode,
  encodeServerInviteCode,
  getEffectiveServerConfig,
  INVITE_CODE_PREFIX,
  normalizeSupabaseUrl,
  saveServerConfig,
  validateServerConfig,
} from './serverConfig';

// Fake test-only JWT payload builders (no real credentials)
function makeFakeJwt(role: string): string {
  const b64 = (obj: object) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role, iss: 'test' })}.test_sig_placeholder_123456`;
}

describe('BYOB serverConfig & 1-Click Invite Code', () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearServerConfig();
  });

  it('normalizes valid https and localhost URLs, rejects plain http remote URLs', () => {
    expect(normalizeSupabaseUrl('https://demo-proj.supabase.co///')).toBe('https://demo-proj.supabase.co');
    expect(normalizeSupabaseUrl('http://localhost:54321/')).toBe('http://localhost:54321');
    expect(normalizeSupabaseUrl('http://example.com')).toBeNull();
    expect(normalizeSupabaseUrl('ftp://demo.supabase.co')).toBeNull();
    expect(normalizeSupabaseUrl('not-a-url')).toBeNull();
  });

  it('blocks service_role JWTs and sb_secret_ keys strictly', () => {
    const res1 = validateServerConfig({
      name: 'Evil',
      supabaseUrl: 'https://demo-proj.supabase.co',
      supabaseAnonKey: makeFakeJwt('service_role'),
    });
    expect(res1.ok).toBe(false);
    if (!res1.ok) expect(res1.error).toContain('service_role');

    const res2 = validateServerConfig({
      name: 'Evil',
      supabaseUrl: 'https://demo-proj.supabase.co',
      supabaseAnonKey: ['sb', 'secret', 'fake_placeholder_value_12345678'].join('_'),
    });
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.error).toContain('sb_secret_');
  });

  it('encodes & decodes litecord-cfg invite codes cleanly', () => {
    const anonKey = makeFakeJwt('anon');
    const code = encodeServerInviteCode({
      name: 'Squad HQ 🇧🇩',
      supabaseUrl: 'https://squad-example.supabase.co/',
      supabaseAnonKey: anonKey,
    });
    expect(code.startsWith(INVITE_CODE_PREFIX)).toBe(true);

    const decoded = decodeServerInviteCode(code);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.config.name).toBe('Squad HQ 🇧🇩');
      expect(decoded.config.supabaseUrl).toBe('https://squad-example.supabase.co');
      expect(decoded.config.supabaseAnonKey).toBe(anonKey);
    }
  });

  it('rejects embedded URL credentials and malformed/non-object invite codes', () => {
    expect(normalizeSupabaseUrl('https://user:pass@demo-proj.supabase.co')).toBeNull();
    expect(normalizeSupabaseUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeSupabaseUrl('data:text/html,hi')).toBeNull();
    expect(normalizeSupabaseUrl('file:///etc/passwd')).toBeNull();
    expect(decodeServerInviteCode('wrong-prefix:abc').ok).toBe(false);
    expect(decodeServerInviteCode(`${INVITE_CODE_PREFIX}!!!not-base64!!!`).ok).toBe(false);
    expect(decodeServerInviteCode(`${INVITE_CODE_PREFIX}${btoa('null')}`).ok).toBe(false);
    expect(decodeServerInviteCode(`${INVITE_CODE_PREFIX}${btoa('[]')}`).ok).toBe(false);
  });

  it('decodes wrapped multi-line invite codes and matches setup-backend.ps1/.sh format', () => {
    const anonKey = makeFakeJwt('anon');
    // Replicate exact compact JSON + unpadded base64url produced by setup-backend.ps1 & setup-backend.sh
    const scriptJson = JSON.stringify({
      name: 'Squad HQ',
      supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co',
      supabaseAnonKey: anonKey,
    });
    const rawB64Url = btoa(scriptJson).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    // Wrap across multiple lines with indentation/CRLF like chat or terminal copy-paste
    const wrapped = `  ${INVITE_CODE_PREFIX}${rawB64Url.slice(0, 48)}\r\n  ${rawB64Url.slice(48, 96)}\n  ${rawB64Url.slice(96)}  `;
    const decoded = decodeServerInviteCode(wrapped);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.config.name).toBe('Squad HQ');
      expect(decoded.config.supabaseUrl).toBe('https://abcdefghijklmnopqrst.supabase.co');
      expect(decoded.config.supabaseAnonKey).toBe(anonKey);
    }
  });

  it('switches cleanly from Server A to Server B clearing old auth tokens', async () => {
    const keyA = makeFakeJwt('anon');
    const keyB = makeFakeJwt('anon');
    await saveServerConfig({
      name: 'Server A',
      supabaseUrl: 'https://server-a-example.supabase.co',
      supabaseAnonKey: keyA,
    });
    localStorage.setItem('sb-server-a-auth-token', 'stale-token-a');
    await saveServerConfig({
      name: 'Server B',
      supabaseUrl: 'https://server-b-example.supabase.co',
      supabaseAnonKey: keyB,
    });
    expect(localStorage.getItem('sb-server-a-auth-token')).toBeNull();
    expect(getEffectiveServerConfig()?.name).toBe('Server B');
    expect(getEffectiveServerConfig()?.supabaseUrl).toBe('https://server-b-example.supabase.co');
  });

  it('saves and clears runtime server config (including offline cache clear option)', async () => {
    const anonKey = makeFakeJwt('anon');
    await saveServerConfig({
      name: 'Friend Server',
      supabaseUrl: 'https://friend-example.supabase.co',
      supabaseAnonKey: anonKey,
    });
    localStorage.setItem('lc.offlineOutbox.v1', '["stale"]');
    localStorage.setItem('lc.offlinePinnedMedia.v1', '["stale"]');
    localStorage.setItem('lc.offlineVoiceDrafts.v1', '["stale"]');
    const eff = getEffectiveServerConfig();
    expect(eff?.name).toBe('Friend Server');
    expect(eff?.supabaseUrl).toBe('https://friend-example.supabase.co');

    await clearServerConfig({ clearLocalCache: true });
    expect(localStorage.getItem('lc.serverConfig.v1')).toBeNull();
    expect(localStorage.getItem('lc.offlineOutbox.v1')).toBeNull();
    expect(localStorage.getItem('lc.offlinePinnedMedia.v1')).toBeNull();
    expect(localStorage.getItem('lc.offlineVoiceDrafts.v1')).toBeNull();
  });
});
