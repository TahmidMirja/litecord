// Bring-Your-Own-Backend (BYOB) runtime server config, 1-Click Friend Invite Code,
// Password-Protected Encrypted Invite Code (AES-GCM-256 + PBKDF2), and Saved Servers Quick-Switcher.
// Priority order:
//   1) User-saved runtime config (localStorage + Tauri app-data server_config.json)
//   2) Optional build-time .env (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY) — dev builds ONLY
// Public release builds ship with NO personal backend credentials baked in.
// SECURITY: Never accepts or embeds service_role JWTs, sb_secret_ keys, or LiveKit secrets!
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from './tauri';

export const SERVER_CONFIG_STORAGE_KEY = 'lc.serverConfig.v1';
export const SAVED_SERVERS_STORAGE_KEY = 'lc.savedServers.v1';
export const INVITE_CODE_PREFIX = 'litecord-cfg:';
export const LOCKED_INVITE_CODE_PREFIX = 'litecord-locked:';
export const OFFLINE_MODE_PREF_KEY = 'lc.standaloneOffline.v1';
export const PBKDF2_ITERATIONS = 100_000;
const HEALTH_CHECK_TIMEOUT_MS = 7_000;

export interface ServerConfig {
  name: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export interface SavedServerEntry extends ServerConfig {
  lastConnectedAt: number;
}

interface TauriConfigEnvelope {
  active: ServerConfig | null;
  saved: SavedServerEntry[];
}

export interface ConnectionTestResult {
  ok: boolean;
  status: number;
  latencyMs: number;
  error?: string;
}

const listeners = new Set<() => void>();
let hydratedFromTauri = false;

export function subscribeServerConfig(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function emitServerConfigChange() {
  for (const fn of listeners) fn();
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  let norm = input.replace(/-/g, '+').replace(/_/g, '/');
  while (norm.length % 4 !== 0) norm += '=';
  const binary = atob(norm);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function base64UrlEncode(input: string): string {
  return bytesToBase64Url(new TextEncoder().encode(input));
}

function base64UrlDecode(input: string): string {
  return new TextDecoder().decode(base64UrlToBytes(input));
}

export function normalizeSupabaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const isLocalDev = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  // Reject embedded user:pass@ credentials in URL
  if (parsed.username || parsed.password) return null;
  if (parsed.protocol === 'https:') {
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
  }
  if (parsed.protocol === 'http:' && isLocalDev) {
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
  }
  return null;
}

function detectJwtRole(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(parts[1])) as { role?: unknown };
    return typeof payload.role === 'string' ? payload.role : null;
  } catch {
    return null;
  }
}

export function validateServerConfig(raw: Partial<ServerConfig>): {
  ok: true;
  config: ServerConfig;
} | {
  ok: false;
  error: string;
} {
  const name = (raw.name ?? '').trim().slice(0, 60) || 'My LiteCord Server';
  const normalizedUrl = normalizeSupabaseUrl(raw.supabaseUrl ?? '');
  if (!normalizedUrl) {
    return {
      ok: false,
      error: 'Enter a valid https:// Supabase URL (e.g. https://your-project.supabase.co).',
    };
  }
  const anonKey = (raw.supabaseAnonKey ?? '').trim();
  if (!anonKey || anonKey.length < 20 || /\s/.test(anonKey)) {
    return {
      ok: false,
      error: 'Enter a valid Supabase Publishable Key (sb_publishable_...) or Legacy Anon Key.',
    };
  }
  // Reject privileged Secret / service_role keys immediately!
  const jwtRole = detectJwtRole(anonKey);
  if (jwtRole === 'service_role' || anonKey.startsWith('sb_secret_')) {
    return {
      ok: false,
      error: 'That is a Secret / service_role key! Copy your Publishable key (sb_publishable_...) instead.',
    };
  }
  return { ok: true, config: { name, supabaseUrl: normalizedUrl, supabaseAnonKey: anonKey } };
}

export function isLockedInviteCode(raw: string): boolean {
  return raw.trim().startsWith(LOCKED_INVITE_CODE_PREFIX);
}

export function encodeServerInviteCode(config: ServerConfig): string {
  const validated = validateServerConfig(config);
  if (!validated.ok) throw new Error(validated.error);
  // Strictly allow ONLY the 3 public fields
  const minimal = {
    name: validated.config.name,
    supabaseUrl: validated.config.supabaseUrl,
    supabaseAnonKey: validated.config.supabaseAnonKey,
  };
  return `${INVITE_CODE_PREFIX}${base64UrlEncode(JSON.stringify(minimal))}`;
}

export function decodeServerInviteCode(raw: string): {
  ok: true;
  config: ServerConfig;
} | {
  ok: false;
  error: string;
} {
  const trimmed = raw.trim();
  if (trimmed.startsWith(LOCKED_INVITE_CODE_PREFIX)) {
    return {
      ok: false,
      error: 'This is a password-locked server code. Enter your passphrase to unlock it.',
    };
  }
  if (!trimmed.startsWith(INVITE_CODE_PREFIX)) {
    return {
      ok: false,
      error: `Invite code must start with "${INVITE_CODE_PREFIX}" or "${LOCKED_INVITE_CODE_PREFIX}".`,
    };
  }
  // Strip accidental line wraps / spaces inside pasted codes from terminals or chat
  const payload = trimmed.slice(INVITE_CODE_PREFIX.length).replace(/\s+/g, '');
  if (!payload || payload.length > 4096) {
    return { ok: false, error: 'Invite code is empty or too long.' };
  }
  try {
    const parsed: unknown = JSON.parse(base64UrlDecode(payload));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Invalid or corrupted Server Setup Code.' };
    }
    return validateServerConfig(parsed as Partial<ServerConfig>);
  } catch {
    return { ok: false, error: 'Invalid or corrupted Server Setup Code.' };
  }
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Encrypts a validated ServerConfig with WebCrypto PBKDF2-SHA256 (100,000+ iterations) + AES-GCM-256.
 * Random 16-byte salt and random 12-byte IV on every export. Zero plaintext URLs or keys exposed!
 */
export async function encodeLockedServerInviteCode(
  config: ServerConfig,
  passphrase: string,
): Promise<string> {
  const cleanPass = passphrase.trim();
  if (cleanPass.length < 4) {
    throw new Error('Passphrase must be at least 4 characters long.');
  }
  const validated = validateServerConfig(config);
  if (!validated.ok) throw new Error(validated.error);

  const minimal = JSON.stringify({
    name: validated.config.name,
    supabaseUrl: validated.config.supabaseUrl,
    supabaseAnonKey: validated.config.supabaseAnonKey,
  });

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(cleanPass, salt, PBKDF2_ITERATIONS);
  const ctBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(minimal),
  );

  const envelope = {
    v: 1,
    iter: PBKDF2_ITERATIONS,
    salt: bytesToBase64Url(salt),
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(new Uint8Array(ctBuf)),
  };
  return `${LOCKED_INVITE_CODE_PREFIX}${base64UrlEncode(JSON.stringify(envelope))}`;
}

export async function decodeLockedServerInviteCode(
  raw: string,
  passphrase: string,
): Promise<{
  ok: true;
  config: ServerConfig;
} | {
  ok: false;
  error: string;
}> {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(LOCKED_INVITE_CODE_PREFIX)) {
    return { ok: false, error: `Locked code must start with "${LOCKED_INVITE_CODE_PREFIX}".` };
  }
  const cleanPass = passphrase.trim();
  if (cleanPass.length < 4) {
    return { ok: false, error: 'Enter the passphrase (at least 4 characters) to unlock this server.' };
  }
  const payload = trimmed.slice(LOCKED_INVITE_CODE_PREFIX.length).replace(/\s+/g, '');
  if (!payload || payload.length > 8192) {
    return { ok: false, error: 'Locked server code is empty or too long.' };
  }
  try {
    const envelope = JSON.parse(base64UrlDecode(payload)) as {
      v?: unknown;
      iter?: unknown;
      salt?: unknown;
      iv?: unknown;
      ct?: unknown;
    };
    if (
      !envelope ||
      typeof envelope !== 'object' ||
      envelope.v !== 1 ||
      typeof envelope.salt !== 'string' ||
      typeof envelope.iv !== 'string' ||
      typeof envelope.ct !== 'string'
    ) {
      return { ok: false, error: 'Invalid or corrupted locked server code.' };
    }
    const iter =
      typeof envelope.iter === 'number' && envelope.iter >= PBKDF2_ITERATIONS && envelope.iter <= 1_000_000
        ? Math.floor(envelope.iter)
        : PBKDF2_ITERATIONS;
    const salt = base64UrlToBytes(envelope.salt);
    const iv = base64UrlToBytes(envelope.iv);
    const ct = base64UrlToBytes(envelope.ct);
    if (salt.length < 12 || iv.length !== 12 || ct.length < 16) {
      return { ok: false, error: 'Invalid or corrupted locked server code.' };
    }
    const key = await deriveAesKey(cleanPass, salt, iter);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ct as BufferSource,
    );
    const parsed: unknown = JSON.parse(new TextDecoder().decode(plainBuf));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Unlocked payload is corrupted.' };
    }
    return validateServerConfig(parsed as Partial<ServerConfig>);
  } catch {
    return { ok: false, error: 'Wrong passphrase or corrupted locked server code.' };
  }
}

export function readStoredServerConfig(): ServerConfig | null {
  try {
    const raw = localStorage.getItem(SERVER_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ServerConfig>;
    const res = validateServerConfig(parsed);
    return res.ok ? res.config : null;
  } catch {
    return null;
  }
}

export function listSavedServers(): SavedServerEntry[] {
  try {
    const raw = localStorage.getItem(SAVED_SERVERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: SavedServerEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<SavedServerEntry>;
      const valid = validateServerConfig(rec);
      if (valid.ok && !out.some((x) => x.supabaseUrl === valid.config.supabaseUrl)) {
        out.push({
          ...valid.config,
          lastConnectedAt: typeof rec.lastConnectedAt === 'number' ? rec.lastConnectedAt : 0,
        });
      }
    }
    return out.sort((a, b) => b.lastConnectedAt - a.lastConnectedAt).slice(0, 12);
  } catch {
    return [];
  }
}

function writeSavedServersLocal(list: SavedServerEntry[]) {
  try {
    localStorage.setItem(SAVED_SERVERS_STORAGE_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {}
}

async function persistEnvelopeToTauri(active: ServerConfig | null, saved: SavedServerEntry[]) {
  if (!isTauri) return;
  try {
    const payload: TauriConfigEnvelope = { active, saved: saved.slice(0, 12) };
    await invoke('save_server_config', { json: JSON.stringify(payload) });
  } catch {}
}

export function upsertSavedServer(config: ServerConfig): SavedServerEntry[] {
  const validated = validateServerConfig(config);
  if (!validated.ok) return listSavedServers();
  const prev = listSavedServers().filter((x) => x.supabaseUrl !== validated.config.supabaseUrl);
  const next: SavedServerEntry[] = [
    { ...validated.config, lastConnectedAt: Date.now() },
    ...prev,
  ].slice(0, 12);
  writeSavedServersLocal(next);
  return next;
}

export async function removeSavedServer(supabaseUrl: string): Promise<SavedServerEntry[]> {
  const normalized = normalizeSupabaseUrl(supabaseUrl) ?? supabaseUrl.trim();
  const next = listSavedServers().filter((x) => x.supabaseUrl !== normalized);
  writeSavedServersLocal(next);
  const active = readStoredServerConfig();
  await persistEnvelopeToTauri(active, next);
  emitServerConfigChange();
  return next;
}

export function readEnvServerConfig(): ServerConfig | null {
  const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  if (!url || !key) return null;
  const res = validateServerConfig({
    name: (import.meta.env.VITE_SERVER_NAME ?? '').trim() || 'Default Dev Server',
    supabaseUrl: url,
    supabaseAnonKey: key,
  });
  return res.ok ? res.config : null;
}

export function getEffectiveServerConfig(): ServerConfig | null {
  return readStoredServerConfig() ?? readEnvServerConfig();
}

export function getServerConfigSource(): 'runtime' | 'env' | 'none' {
  if (readStoredServerConfig()) return 'runtime';
  if (readEnvServerConfig()) return 'env';
  return 'none';
}

export function isStandaloneOfflineMode(): boolean {
  try {
    return localStorage.getItem(OFFLINE_MODE_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function setStandaloneOfflineMode(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(OFFLINE_MODE_PREF_KEY, '1');
    else localStorage.removeItem(OFFLINE_MODE_PREF_KEY);
  } catch {}
  emitServerConfigChange();
}

export async function hydrateServerConfigFromTauri(): Promise<ServerConfig | null> {
  if (hydratedFromTauri) return getEffectiveServerConfig();
  hydratedFromTauri = true;
  if (!isTauri) return getEffectiveServerConfig();
  try {
    const raw = await invoke<string | null>('load_server_config');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TauriConfigEnvelope & ServerConfig>;
      // Support both v1.4.1 { active, saved } envelope AND legacy flat v1.4.0 object
      let activeCfg: ServerConfig | null = null;
      if (parsed && typeof parsed === 'object' && ('active' in parsed || 'saved' in parsed)) {
        if (parsed.active) {
          const r = validateServerConfig(parsed.active);
          if (r.ok) activeCfg = r.config;
        }
        if (Array.isArray(parsed.saved)) {
          const validSaved: SavedServerEntry[] = [];
          for (const item of parsed.saved) {
            if (!item || typeof item !== 'object') continue;
            const r = validateServerConfig(item as Partial<ServerConfig>);
            if (r.ok && !validSaved.some((x) => x.supabaseUrl === r.config.supabaseUrl)) {
              validSaved.push({
                ...r.config,
                lastConnectedAt:
                  typeof (item as Partial<SavedServerEntry>).lastConnectedAt === 'number'
                    ? (item as SavedServerEntry).lastConnectedAt
                    : 0,
              });
            }
          }
          if (validSaved.length > 0) writeSavedServersLocal(validSaved);
        }
      } else {
        const res = validateServerConfig(parsed);
        if (res.ok) activeCfg = res.config;
      }
      if (activeCfg) {
        try {
          localStorage.setItem(SERVER_CONFIG_STORAGE_KEY, JSON.stringify(activeCfg));
        } catch {}
        upsertSavedServer(activeCfg);
        emitServerConfigChange();
        return activeCfg;
      }
    }
  } catch {}
  return getEffectiveServerConfig();
}

function clearSupabaseAuthStorage() {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('sb-') || k.includes('supabase.auth.token'))) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) localStorage.removeItem(k);
  } catch {}
}

export async function clearOfflineServerCaches() {
  try {
    localStorage.removeItem('lc.offlineOutbox.v1');
    localStorage.removeItem('lc.offlinePinnedMedia.v1');
    localStorage.removeItem('lc.offlineVoiceDrafts.v1');
  } catch {}
  if (isTauri) {
    try {
      await invoke('clear_local_caches');
    } catch {}
  }
}

export async function saveServerConfig(
  config: ServerConfig,
  opts?: { clearCacheIfSwitched?: boolean },
): Promise<ServerConfig> {
  const validated = validateServerConfig(config);
  if (!validated.ok) throw new Error(validated.error);
  const prev = readStoredServerConfig();
  const switched = Boolean(prev && prev.supabaseUrl !== validated.config.supabaseUrl);
  if (switched) {
    clearSupabaseAuthStorage();
    if (opts?.clearCacheIfSwitched !== false) {
      await clearOfflineServerCaches();
    }
  }
  const savedList = upsertSavedServer(validated.config);
  try {
    localStorage.setItem(SERVER_CONFIG_STORAGE_KEY, JSON.stringify(validated.config));
    localStorage.removeItem(OFFLINE_MODE_PREF_KEY);
  } catch {}
  await persistEnvelopeToTauri(validated.config, savedList);
  emitServerConfigChange();
  return validated.config;
}

export async function clearServerConfig(opts?: { clearLocalCache?: boolean }): Promise<void> {
  clearSupabaseAuthStorage();
  try {
    localStorage.removeItem(SERVER_CONFIG_STORAGE_KEY);
    localStorage.removeItem(OFFLINE_MODE_PREF_KEY);
  } catch {}
  if (opts?.clearLocalCache) {
    await clearOfflineServerCaches();
  }
  const savedList = listSavedServers();
  if (isTauri) {
    if (savedList.length > 0) {
      await persistEnvelopeToTauri(null, savedList);
    } else {
      try {
        await invoke('clear_server_config');
      } catch {}
    }
  }
  emitServerConfigChange();
}

const PAUSED_PROJECT_TIP =
  'Your Supabase project may be paused (Free Tier pauses after 7 days of inactivity) — open Supabase Dashboard, click Restore, and retry.';

export async function testServerConnection(
  supabaseUrl: string,
  supabaseAnonKey: string,
): Promise<ConnectionTestResult> {
  const validated = validateServerConfig({
    name: 'Connection Test',
    supabaseUrl,
    supabaseAnonKey,
  });
  if (!validated.ok) {
    return { ok: false, status: 0, latencyMs: 0, error: validated.error };
  }
  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (!isOnline) {
    return {
      ok: false,
      status: 0,
      latencyMs: 0,
      error: 'You appear to be offline. Reconnect to the internet or use Offline / Local LAN Mode.',
    };
  }
  const t0 = performance.now();
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);
  try {
    const reqInit: RequestInit = {
      method: 'GET',
      headers: { apikey: validated.config.supabaseAnonKey },
      signal: controller.signal,
    };
    let resp = await fetch(`${validated.config.supabaseUrl}/auth/v1/health`, reqInit);
    // Fallback for custom reverse proxies exposing PostgREST root instead of /auth/v1/health
    if (resp.status === 404) {
      resp = await fetch(`${validated.config.supabaseUrl}/rest/v1/`, reqInit);
    }
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    if (resp.ok) {
      return { ok: true, status: resp.status, latencyMs };
    }
    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        status: resp.status,
        latencyMs,
        error: `Rejected by server (HTTP ${resp.status}). Double-check your Publishable key (sb_publishable_...) or legacy anon key.`,
      };
    }
    if (resp.status === 540 || resp.status === 503 || resp.status === 522) {
      return {
        ok: false,
        status: resp.status,
        latencyMs,
        error: `Server responded HTTP ${resp.status}. ${PAUSED_PROJECT_TIP}`,
      };
    }
    return {
      ok: false,
      status: resp.status,
      latencyMs,
      error: `Server responded HTTP ${resp.status}. Verify your Supabase Project URL & Publishable key.`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? `Connection timed out (7s). ${PAUSED_PROJECT_TIP}`
        : `Could not reach server. ${PAUSED_PROJECT_TIP}`;
    return { ok: false, status: 0, latencyMs, error: msg };
  } finally {
    globalThis.clearTimeout(timer);
  }
}
