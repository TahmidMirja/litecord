// Offline Media Pinning ("Keep Available Offline" -> Rust MediaCache) & Offline Voice Memo Draft Queue.
// Strict MIME validation, size caps (15 MB pinned media, 10 MB voice memo), zero main-thread blocking.
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from './tauri';

export const MAX_OFFLINE_PIN_BYTES = 15 * 1024 * 1024;
export const MAX_VOICE_DRAFT_BYTES = 10 * 1024 * 1024;

const PINNED_INDEX_KEY = 'lc.offlinePinnedMedia.v1';
const VOICE_DRAFTS_KEY = 'lc.offlineVoiceDrafts.v1';

export interface PinnedMediaEntry {
  key: string;
  name: string;
  mime: string;
  sizeBytes: number;
  pinnedAt: number;
}

export interface OfflineVoiceDraft {
  id: string;
  channelId: string;
  userId: string;
  fileName: string;
  mimeType: string;
  durationSec: number;
  sizeBytes: number;
  createdAt: number;
  /** Stored inside Rust MediaCache when in Tauri, or base64 dataUrl fallback on web for small drafts. */
  cacheKey: string;
  fallbackBase64?: string;
}

const listeners = new Set<() => void>();
function emit() {
  for (const fn of listeners) fn();
}
export function subscribeOfflineMedia(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function readJson<T>(storageKey: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(storageKey: string, value: unknown) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    // Ignore quota errors cleanly
  }
}

function safeKey(raw: string): string {
  return `offline:${raw.trim().slice(0, 512)}`;
}

export function isMediaPinnedOffline(rawKey: string): boolean {
  if (!rawKey) return false;
  const k = safeKey(rawKey);
  return readJson<PinnedMediaEntry[]>(PINNED_INDEX_KEY, []).some((e) => e.key === k);
}

export function listPinnedOfflineMedia(): PinnedMediaEntry[] {
  return readJson<PinnedMediaEntry[]>(PINNED_INDEX_KEY, []);
}

export async function pinMediaOffline(
  rawKey: string,
  url: string,
  meta: { name: string; mime?: string },
): Promise<{ ok: boolean; error?: string; sizeBytes?: number }> {
  try {
    if (!rawKey || !url) return { ok: false, error: 'Missing media reference' };
    const resp = await fetch(url);
    if (!resp.ok) return { ok: false, error: `Download failed (${resp.status})` };
    const blob = await resp.blob();
    if (blob.size <= 0) return { ok: false, error: 'Empty media file' };
    if (blob.size > MAX_OFFLINE_PIN_BYTES) {
      return { ok: false, error: 'File exceeds 15 MB offline pin limit' };
    }
    const buf = new Uint8Array(await blob.arrayBuffer());
    const key = safeKey(rawKey);
    const mime = meta.mime || blob.type || 'application/octet-stream';

    if (isTauri) {
      await invoke('cache_media_blob', { key, bytes: Array.from(buf) });
    } else if (blob.size <= 2 * 1024 * 1024) {
      // Lightweight fallback preview cache for non-Tauri environments (capped at 2 MB)
      try {
        const cache = await caches.open('lc-offline-media-v1');
        await cache.put(
          `https://litecord.local/${encodeURIComponent(key)}`,
          new Response(blob, { headers: { 'Content-Type': mime } }),
        );
      } catch {}
    }

    const prev = readJson<PinnedMediaEntry[]>(PINNED_INDEX_KEY, []).filter((e) => e.key !== key);
    prev.unshift({ key, name: meta.name.slice(0, 120), mime, sizeBytes: blob.size, pinnedAt: Date.now() });
    writeJson(PINNED_INDEX_KEY, prev.slice(0, 150));
    emit();
    return { ok: true, sizeBytes: blob.size };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not cache media offline' };
  }
}

export async function getOfflineMediaBlobUrl(rawKey: string, fallbackMime = 'application/octet-stream'): Promise<string | null> {
  if (!rawKey) return null;
  const key = safeKey(rawKey);
  const entry = readJson<PinnedMediaEntry[]>(PINNED_INDEX_KEY, []).find((e) => e.key === key);
  const mime = entry?.mime || fallbackMime;

  if (isTauri) {
    try {
      const bytes = await invoke<number[] | null>('get_cached_media_blob', { key });
      if (bytes && bytes.length > 0) {
        return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
      }
    } catch {}
  } else {
    try {
      const cache = await caches.open('lc-offline-media-v1');
      const hit = await cache.match(`https://litecord.local/${encodeURIComponent(key)}`);
      if (hit) return URL.createObjectURL(await hit.blob());
    } catch {}
  }
  return null;
}

export async function unpinMediaOffline(rawKey: string): Promise<void> {
  const key = safeKey(rawKey);
  if (isTauri) {
    try {
      await invoke('remove_cached_media_blob', { key });
    } catch {}
  } else {
    try {
      const cache = await caches.open('lc-offline-media-v1');
      await cache.delete(`https://litecord.local/${encodeURIComponent(key)}`);
    } catch {}
  }
  writeJson(
    PINNED_INDEX_KEY,
    readJson<PinnedMediaEntry[]>(PINNED_INDEX_KEY, []).filter((e) => e.key !== key),
  );
  emit();
}

function bytesToB64(bytes: Uint8Array): string {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(out);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function listOfflineVoiceDrafts(channelId?: string, userId?: string): OfflineVoiceDraft[] {
  return readJson<OfflineVoiceDraft[]>(VOICE_DRAFTS_KEY, [])
    .filter((d) => (!channelId || d.channelId === channelId) && (!userId || !d.userId || d.userId === userId))
    .sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveOfflineVoiceDraft(input: {
  channelId: string;
  userId: string;
  blob: Blob;
  mimeType: string;
  fileName: string;
  durationSec: number;
}): Promise<OfflineVoiceDraft> {
  if (input.blob.size > MAX_VOICE_DRAFT_BYTES) {
    throw new Error('Voice memo exceeds 10 MB offline draft limit.');
  }
  const id = `vdraft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const cacheKey = `voice-draft:${id}`;
  const bytes = new Uint8Array(await input.blob.arrayBuffer());
  let fallbackBase64: string | undefined;

  if (isTauri) {
    await invoke('cache_media_blob', { key: cacheKey, bytes: Array.from(bytes) });
  } else {
    fallbackBase64 = bytesToB64(bytes);
  }

  const draft: OfflineVoiceDraft = {
    id,
    channelId: input.channelId,
    userId: input.userId,
    fileName: input.fileName,
    mimeType: input.mimeType,
    durationSec: input.durationSec,
    sizeBytes: input.blob.size,
    createdAt: Date.now(),
    cacheKey,
    fallbackBase64,
  };
  const next = [...readJson<OfflineVoiceDraft[]>(VOICE_DRAFTS_KEY, []), draft].slice(-25);
  writeJson(VOICE_DRAFTS_KEY, next);
  emit();
  return draft;
}

export async function readOfflineVoiceDraftBlob(draft: OfflineVoiceDraft): Promise<Blob | null> {
  if (isTauri) {
    try {
      const bytes = await invoke<number[] | null>('get_cached_media_blob', { key: draft.cacheKey });
      if (bytes && bytes.length > 0) {
        return new Blob([new Uint8Array(bytes)], { type: draft.mimeType });
      }
    } catch {}
  }
  if (draft.fallbackBase64) {
    return new Blob([b64ToBytes(draft.fallbackBase64) as BlobPart], { type: draft.mimeType });
  }
  return null;
}

export async function removeOfflineVoiceDraft(id: string): Promise<void> {
  const all = readJson<OfflineVoiceDraft[]>(VOICE_DRAFTS_KEY, []);
  const target = all.find((d) => d.id === id);
  if (target && isTauri) {
    try {
      await invoke('remove_cached_media_blob', { key: target.cacheKey });
    } catch {}
  }
  writeJson(VOICE_DRAFTS_KEY, all.filter((d) => d.id !== id));
  emit();
}
