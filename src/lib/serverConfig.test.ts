import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearServerConfig,
  decodeLockedServerInviteCode,
  decodeServerInviteCode,
  encodeLockedServerInviteCode,
  encodeServerInviteCode,
  getEffectiveServerConfig,
  INVITE_CODE_PREFIX,
  isLockedInviteCode,
  listSavedServers,
  LOCKED_INVITE_CODE_PREFIX,
  normalizeSupabaseUrl,
  removeSavedServer,
  saveServerConfig,
  testServerConnection,
  validateServerConfig,
} from './serverConfig';

// Fake test-only JWT payload builders (no real credentials)
function makeFakeJwt(role: string): string {
  const b64 = (obj: object) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role, iss: 'test' })}.test_sig_placeholder_123456`;
}

describe('BYOB serverConfig, Locked Invite Codes & Saved Servers', () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearServerConfig();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalizes valid https and localhost URLs, rejects plain http remote URLs', () => {
    expect(normalizeSupabaseUrl('https://demo-proj.supabase.co///')).toBe('https://demo-proj.supabase.co');
    expect(normalizeSupabaseUrl('http://localhost:54321/')).toBe('http://localhost:54321');
    expect(normalizeSupabaseUrl('http://example.com')).toBeNull();
    expect(normalizeSupabaseUrl('ftp://demo.supabase.co')).toBeNull();
    expect(normalizeSupabaseUrl('not-a-url')).toBeNull();
  });

  it('blocks service_role JWTs and sb_secret_ keys and accepts sb_publishable_ keys', () => {
    const res1 = validateServerConfig({
      name: 'Evil',
      supabaseUrl: 'https://demo-proj.supabase.co',
      supabaseAnonKey: makeFakeJwt('service_role'),
    });
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.error).toContain('Secret / service_role key');
      expect(res1.error).toContain('sb_publishable_');
    }

    const res2 = validateServerConfig({
      name: 'Evil',
      supabaseUrl: 'https://demo-proj.supabase.co',
      supabaseAnonKey: ['sb', 'secret', 'fake_placeholder_value_12345678'].join('_'),
    });
    expect(res2.ok).toBe(false);
    if (!res2.ok) {
      expect(res2.error).toContain('Secret / service_role key');
      expect(res2.error).toContain('sb_publishable_');
    }

    const pubKey = ['sb', 'publishable', 'demo_public_key_placeholder_1234'].join('_');
    const res3 = validateServerConfig({
      name: 'Modern Squad',
      supabaseUrl: 'https://modern-squad.supabase.co/',
      supabaseAnonKey: pubKey,
    });
    expect(res3.ok).toBe(true);
    if (res3.ok) {
      expect(res3.config.supabaseUrl).toBe('https://modern-squad.supabase.co');
      expect(res3.config.supabaseAnonKey).toBe(pubKey);
    }
  });

  it('sends sb_publishable_ key strictly in apikey header (never Authorization Bearer) during health check', async () => {
    const pubKey = ['sb', 'publishable', 'health_check_demo_key_123456'].join('_');
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response('{"status":"ok"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await testServerConnection('https://modern-squad.supabase.co', pubKey);
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.apikey).toBe(pubKey);
    expect(headers.Authorization).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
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

  it('encrypts & decrypts litecord-locked codes via AES-GCM-256 + PBKDF2 and rejects wrong passphrase', async () => {
    const anonKey = makeFakeJwt('anon');
    const locked = await encodeLockedServerInviteCode(
      {
        name: 'Private Vault',
        supabaseUrl: 'https://private-example.supabase.co/',
        supabaseAnonKey: anonKey,
      },
      'correct horse 2027',
    );
    expect(locked.startsWith(LOCKED_INVITE_CODE_PREFIX)).toBe(true);
    expect(isLockedInviteCode(locked)).toBe(true);
    // Zero plaintext URL leakage inside encrypted payload!
    expect(locked).not.toContain('private-example.supabase.co');

    // Wrapped multi-line paste still decrypts cleanly
    const wrapped = `  ${locked.slice(0, 60)}\r\n  ${locked.slice(60, 120)}\n  ${locked.slice(120)}  `;
    const okRes = await decodeLockedServerInviteCode(wrapped, 'correct horse 2027');
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.config.name).toBe('Private Vault');
      expect(okRes.config.supabaseUrl).toBe('https://private-example.supabase.co');
      expect(okRes.config.supabaseAnonKey).toBe(anonKey);
    }

    // Wrong passphrase strictly rejected
    const badPass = await decodeLockedServerInviteCode(locked, 'wrong passphrase');
    expect(badPass.ok).toBe(false);
    if (!badPass.ok) expect(badPass.error.toLowerCase()).toContain('wrong passphrase');

    // Plain decoder directs user to passphrase input
    const plainAttempt = decodeServerInviteCode(locked);
    expect(plainAttempt.ok).toBe(false);
    if (!plainAttempt.ok) expect(plainAttempt.error.toLowerCase()).toContain('passphrase');
  });

  it('rejects short passphrase and blocks service_role keys when encrypting', async () => {
    await expect(
      encodeLockedServerInviteCode(
        { name: 'Test', supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: makeFakeJwt('anon') },
        '12',
      ),
    ).rejects.toThrow();

    await expect(
      encodeLockedServerInviteCode(
        { name: 'Evil', supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: makeFakeJwt('service_role') },
        'validpass',
      ),
    ).rejects.toThrow(/service_role/i);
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
    const scriptJson = JSON.stringify({
      name: 'Squad HQ',
      supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co',
      supabaseAnonKey: anonKey,
    });
    const rawB64Url = btoa(scriptJson).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const wrapped = `  ${INVITE_CODE_PREFIX}${rawB64Url.slice(0, 48)}\r\n  ${rawB64Url.slice(48, 96)}\n  ${rawB64Url.slice(96)}  `;
    const decoded = decodeServerInviteCode(wrapped);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.config.name).toBe('Squad HQ');
      expect(decoded.config.supabaseUrl).toBe('https://abcdefghijklmnopqrst.supabase.co');
      expect(decoded.config.supabaseAnonKey).toBe(anonKey);
    }
  });

  it('manages Saved Servers add, switch, cache clear, and remove cleanly', async () => {
    const keyA = makeFakeJwt('anon');
    const keyB = makeFakeJwt('anon');
    await saveServerConfig({
      name: 'Server A',
      supabaseUrl: 'https://server-a-example.supabase.co',
      supabaseAnonKey: keyA,
    });
    localStorage.setItem('sb-server-a-auth-token', 'stale-token-a');
    localStorage.setItem('lc.offlineOutbox.v1', '["stale"]');

    await saveServerConfig({
      name: 'Server B',
      supabaseUrl: 'https://server-b-example.supabase.co',
      supabaseAnonKey: keyB,
    });

    expect(localStorage.getItem('sb-server-a-auth-token')).toBeNull();
    expect(localStorage.getItem('lc.offlineOutbox.v1')).toBeNull();
    expect(getEffectiveServerConfig()?.name).toBe('Server B');
    expect(listSavedServers().map((s) => s.name)).toEqual(['Server B', 'Server A']);

    await removeSavedServer('https://server-a-example.supabase.co');
    expect(listSavedServers().map((s) => s.name)).toEqual(['Server B']);

    await clearServerConfig({ clearLocalCache: true });
    expect(localStorage.getItem('lc.serverConfig.v1')).toBeNull();
  });

  it('handles connection test success, 404 fallback, 401 bad key, and AbortError timeout cleanly', async () => {
    const anonKey = makeFakeJwt('anon');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    // 1. OK on /auth/v1/health
    fetchMock.mockResolvedValueOnce(new Response('{"status":"ok"}', { status: 200 }));
    const okRes = await testServerConnection('https://demo.supabase.co', anonKey);
    expect(okRes.ok).toBe(true);
    expect(okRes.latencyMs).toBeGreaterThanOrEqual(1);

    // 2. 404 fallback to /rest/v1/
    fetchMock.mockResolvedValueOnce(new Response('not found', { status: 404 }));
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }));
    const fbRes = await testServerConnection('https://demo.supabase.co', anonKey);
    expect(fbRes.ok).toBe(true);
    expect(fetchMock).toHaveBeenLastCalledWith('https://demo.supabase.co/rest/v1/', expect.anything());

    // 3. 401 rejected key
    fetchMock.mockResolvedValueOnce(new Response('unauthorized', { status: 401 }));
    const badKey = await testServerConnection('https://demo.supabase.co', anonKey);
    expect(badKey.ok).toBe(false);
    expect(badKey.error).toContain('Publishable key');

    // 4. Timeout AbortError (includes Smart Paused-Project Tip when online!)
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    const timeoutRes = await testServerConnection('https://demo.supabase.co', anonKey);
    expect(timeoutRes.ok).toBe(false);
    expect(timeoutRes.error).toContain('7s');
    expect(timeoutRes.error).toContain('may be paused');

    // 5. HTTP 540 / 503 / 522 include Smart Paused-Project Tip
    for (const code of [540, 503, 522]) {
      fetchMock.mockResolvedValueOnce(new Response('paused', { status: code }));
      const pRes = await testServerConnection('https://demo.supabase.co', anonKey);
      expect(pRes.ok).toBe(false);
      expect(pRes.error).toContain('Restore');
    }
  });
});
