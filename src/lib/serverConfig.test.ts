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

  it('rejects malformed invite codes', () => {
    expect(decodeServerInviteCode('wrong-prefix:abc').ok).toBe(false);
    expect(decodeServerInviteCode(`${INVITE_CODE_PREFIX}!!!not-base64!!!`).ok).toBe(false);
  });

  it('saves and clears runtime server config in priority over empty env', async () => {
    const anonKey = makeFakeJwt('anon');
    await saveServerConfig({
      name: 'Friend Server',
      supabaseUrl: 'https://friend-example.supabase.co',
      supabaseAnonKey: anonKey,
    });
    const eff = getEffectiveServerConfig();
    expect(eff?.name).toBe('Friend Server');
    expect(eff?.supabaseUrl).toBe('https://friend-example.supabase.co');

    await clearServerConfig();
    expect(localStorage.getItem('lc.serverConfig.v1')).toBeNull();
  });
});
