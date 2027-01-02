// Bring-Your-Own-Backend (BYOB) runtime server config & 1-Click Friend Invite Code.
// Priority order:
//   1) User-saved runtime config (localStorage + Tauri app-data server_config.json)
//   2) Optional build-time .env (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY) — dev builds ONLY
// Public release builds ship with NO personal backend credentials baked in.
// SECURITY: Never accepts or embeds service_role JWTs or LiveKit secrets!
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from './tauri';

export const SERVER_CONFIG_STORAGE_KEY = 'lc.serverConfig.v1';
export const INVITE_CODE_PREFIX = 'litecord-cfg:';
export const OFFLINE_MODE_PREF_KEY = 'lc.standaloneOffline.v1';

export interface ServerConfig {
  name: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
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

function base64UrlEncode(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input: string): string {
  let norm = input.replace(/-/g, '+').replace(/_/g, '/');
  while (norm.length % 4 !== 0) norm += '=';
  const binary = atob(norm);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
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
      error: 'Enter a valid public Supabase Anon Key (publishable client key).',
    };
  }
  // Reject privileged service_role keys immediately!
  const jwtRole = detectJwtRole(anonKey);
  if (jwtRole === 'service_role') {
    return {
      ok: false,
      error: 'SECURITY BLOCK: Never use a service_role key! Use only the public anon / publishable key.',
    };
  }
  if (anonKey.startsWith('sb_secret_')) {
    return {
      ok: false,
      error: 'SECURITY BLOCK: Never use an sb_secret_ key! Use only the public anon / publishable key.',
    };
  }
  return { ok: true, config: { name, supabaseUrl: normalizedUrl, supabaseAnonKey: anonKey } };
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
  if (!trimmed.startsWith(INVITE_CODE_PREFIX)) {
    return {
      ok: false,
      error: `Invite code must start with "${INVITE_CODE_PREFIX}".`,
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
      const parsed = JSON.parse(raw) as Partial<ServerConfig>;
      const res = validateServerConfig(parsed);
      if (res.ok) {
        try {
          localStorage.setItem(SERVER_CONFIG_STORAGE_KEY, JSON.stringify(res.config));
        } catch {}
        emitServerConfigChange();
        return res.config;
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

export async function saveServerConfig(config: ServerConfig): Promise<ServerConfig> {
  const validated = validateServerConfig(config);
  if (!validated.ok) throw new Error(validated.error);
  const prev = readStoredServerConfig();
  if (prev && prev.supabaseUrl !== validated.config.supabaseUrl) {
    clearSupabaseAuthStorage();
  }
  try {
    localStorage.setItem(SERVER_CONFIG_STORAGE_KEY, JSON.stringify(validated.config));
    localStorage.removeItem(OFFLINE_MODE_PREF_KEY);
  } catch {}
  if (isTauri) {
    try {
      await invoke('save_server_config', { json: JSON.stringify(validated.config) });
    } catch {}
  }
  emitServerConfigChange();
  return validated.config;
}

export async function clearServerConfig(opts?: { clearLocalCache?: boolean }): Promise<void> {
  clearSupabaseAuthStorage();
  try {
    localStorage.removeItem(SERVER_CONFIG_STORAGE_KEY);
    localStorage.removeItem(OFFLINE_MODE_PREF_KEY);
    if (opts?.clearLocalCache) {
      localStorage.removeItem('lc.offlineOutbox.v1');
      localStorage.removeItem('lc.offlinePinnedMedia.v1');
      localStorage.removeItem('lc.offlineVoiceDrafts.v1');
    }
  } catch {}
  if (isTauri) {
    if (opts?.clearLocalCache) {
      try {
        await invoke('clear_local_caches');
      } catch {}
    }
    try {
      await invoke('clear_server_config');
    } catch {}
  }
  emitServerConfigChange();
}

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
  const t0 = performance.now();
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(`${validated.config.supabaseUrl}/auth/v1/health`, {
      method: 'GET',
      headers: { apikey: validated.config.supabaseAnonKey },
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    if (resp.ok) {
      return { ok: true, status: resp.status, latencyMs };
    }
    return {
      ok: false,
      status: resp.status,
      latencyMs,
      error: `Server responded HTTP ${resp.status}. Verify your URL & Anon Key.`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Connection timed out (8s).'
        : 'Could not reach server. Check the URL and your internet connection.';
    return { ok: false, status: 0, latencyMs, error: msg };
  } finally {
    globalThis.clearTimeout(timer);
  }
}
