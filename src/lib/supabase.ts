// Supabase client & Auth/Realtime/Token layer (BYOB dynamic runtime configuration!)
// Reads server credentials dynamically from serverConfig.ts:
//   1) User-saved runtime config (localStorage + Tauri server_config.json)
//   2) Optional build-time .env (local developer builds ONLY)
// Never uses any service_role key or LiveKit secrets on the client!

import { createClient, type RealtimeChannel, type SupabaseClient, type User } from '@supabase/supabase-js';
import { getEffectiveServerConfig, subscribeServerConfig } from './serverConfig';

let client: SupabaseClient | null = null;
let clientKey = '';

subscribeServerConfig(() => {
  const cfg = getEffectiveServerConfig();
  const nextKey = cfg ? `${cfg.supabaseUrl}|${cfg.supabaseAnonKey}` : '';
  if (nextKey !== clientKey) {
    client = null;
    clientKey = '';
  }
});

export function isSupabaseConfigured(): boolean {
  return Boolean(getEffectiveServerConfig());
}

export function resetSupabaseClient(): void {
  client = null;
  clientKey = '';
}

const FETCH_TIMEOUT_MS = 18_000;

async function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const timeoutMs = urlStr.includes('/storage/v1/object/') ? 60_000 : FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

export function getSupabase(): SupabaseClient | null {
  const cfg = getEffectiveServerConfig();
  if (!cfg) return null;
  const nextKey = `${cfg.supabaseUrl}|${cfg.supabaseAnonKey}`;
  if (!client || clientKey !== nextKey) {
    client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      global: { fetch: fetchWithTimeout },
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
      realtime: {
        params: { eventsPerSecond: 30 },
      },
    });
    clientKey = nextKey;
  }
  return client;
}

export function getSupabaseHost(): string | null {
  const cfg = getEffectiveServerConfig();
  if (!cfg) return null;
  try {
    return new URL(cfg.supabaseUrl).hostname;
  } catch {
    return null;
  }
}

export function getSupabaseUrl(): string {
  return getEffectiveServerConfig()?.supabaseUrl ?? '';
}

export async function signUpWithEmail(email: string, password: string, username: string, displayName: string) {
  const sb = getSupabase();
  if (!sb) throw new Error('No server connected yet. Complete Server Setup first.');
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: {
      data: { username: username.toLowerCase(), display_name: displayName },
    },
  });
  if (error) throw error;
  return data;
}

export async function signInWithEmail(email: string, password: string) {
  const sb = getSupabase();
  if (!sb) throw new Error('No server connected yet. Complete Server Setup first.');
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function resetPasswordEmail(email: string) {
  const sb = getSupabase();
  if (!sb) throw new Error('No server connected yet. Complete Server Setup first.');
  const { error } = await sb.auth.resetPasswordForEmail(email);
  if (error) throw error;
}

export async function signOutUser() {
  const sb = getSupabase();
  if (!sb) return;
  await sb.auth.signOut();
}

export async function getCurrentSessionUser(): Promise<User | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data } = await sb.auth.getUser();
  return data.user ?? null;
}

export interface LiveKitTokenResponse {
  token: string;
  wsUrl: string;
  roomName: string;
  canSpeak: boolean;
  canStream: boolean;
}

export async function fetchLiveKitToken(channelId: string): Promise<LiveKitTokenResponse> {
  const sb = getSupabase();
  if (!sb) {
    throw new Error('No server connected yet. Complete Server Setup first.');
  }
  const { data, error } = await sb.functions.invoke<LiveKitTokenResponse>('livekit-token', {
    body: { channelId },
    headers: { 'x-region': 'ap-south-1' },
  });
  if (error || !data?.token || !data?.wsUrl) {
    throw new Error(error?.message || 'Could not obtain LiveKit room token.');
  }
  return data;
}

export function subscribeChannelBroadcast(
  channelId: string,
  onMessage: (payload: Record<string, unknown>) => void,
  onTyping: (userId: string) => void,
): RealtimeChannel | null {
  const sb = getSupabase();
  if (!sb) return null;
  const ch = sb
    .channel(`ch:${channelId}`, { config: { private: true } })
    .on('broadcast', { event: 'INSERT' }, ({ payload }) => onMessage(payload as Record<string, unknown>))
    .on('broadcast', { event: 'UPDATE' }, ({ payload }) => onMessage(payload as Record<string, unknown>))
    .on('broadcast', { event: 'typing' }, ({ payload }) => {
      const uid = (payload as { userId?: string })?.userId;
      if (uid) onTyping(uid);
    })
    .subscribe();
  return ch;
}

export function sendTypingEvent(ch: RealtimeChannel | null, userId: string) {
  if (!ch) return;
  void ch.send({ type: 'broadcast', event: 'typing', payload: { userId, at: Date.now() } });
}

export async function uploadAttachment(channelId: string, file: Blob, fileName: string, mimeType: string) {
  const sb = getSupabase();
  if (!sb) throw new Error('No server connected yet. Complete Server Setup first.');
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${channelId}/${Date.now()}_${safeName}`;
  const { error } = await sb.storage.from('attachments').upload(path, file, {
    contentType: mimeType,
    upsert: false,
  });
  if (error) throw error;
  return path;
}
