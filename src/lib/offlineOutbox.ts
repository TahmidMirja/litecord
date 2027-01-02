// Offline Smart Outbox (FIFO + Idempotency Key + Exponential Retry)
// Uses parameterized Rust SQLite in Tauri desktop runtime with safe localStorage fallback on web.
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from './tauri';

export interface OutboxEntry {
  idempotency_key: string;
  user_id: string;
  channel_id: string;
  content: string;
  created_at: number;
  retry_count: number;
}

const FALLBACK_KEY = 'lc.offlineOutbox.v1';

function readFallback(): OutboxEntry[] {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    const parsed = raw ? (JSON.parse(raw) as OutboxEntry[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallback(items: OutboxEntry[]) {
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(items.slice(0, 200)));
  } catch {}
}

export async function enqueueOfflineMessage(
  channelId: string,
  content: string,
  userId = '',
  idempotencyKey?: string,
): Promise<OutboxEntry> {
  const entry: OutboxEntry = {
    idempotency_key:
      idempotencyKey ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `out_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`),
    user_id: userId,
    channel_id: channelId,
    content,
    created_at: Date.now(),
    retry_count: 0,
  };

  if (isTauri) {
    try {
      await invoke('db_outbox_enqueue', { row: entry });
      return entry;
    } catch {}
  }
  const cur = readFallback();
  if (!cur.some((x) => x.idempotency_key === entry.idempotency_key)) {
    writeFallback([...cur, entry].sort((a, b) => a.created_at - b.created_at));
  }
  return entry;
}

export async function listOfflineOutbox(userId?: string): Promise<OutboxEntry[]> {
  if (isTauri) {
    try {
      return await invoke<OutboxEntry[]>('db_outbox_list', { userId: userId ?? null });
    } catch {}
  }
  const cur = readFallback();
  return cur
    .filter((x) => !userId || !x.user_id || x.user_id === userId)
    .sort((a, b) => a.created_at - b.created_at);
}

export async function editOfflineOutbox(key: string, content: string, userId?: string): Promise<void> {
  if (isTauri) {
    try {
      await invoke('db_outbox_update', { key, content, userId: userId ?? null });
      return;
    } catch {}
  }
  writeFallback(readFallback().map((x) => (x.idempotency_key === key ? { ...x, content } : x)));
}

export async function removeOfflineOutbox(key: string, userId?: string): Promise<void> {
  if (isTauri) {
    try {
      await invoke('db_outbox_remove', { key, userId: userId ?? null });
      return;
    } catch {}
  }
  writeFallback(readFallback().filter((x) => x.idempotency_key !== key));
}

export async function flushOfflineOutbox(
  sender: (entry: OutboxEntry) => Promise<boolean>,
  userId?: string,
): Promise<{ sent: number; remaining: number }> {
  const queue = await listOfflineOutbox(userId);
  let sent = 0;
  for (const entry of queue) {
    let ok = false;
    try {
      ok = await sender(entry);
    } catch {
      ok = false;
    }
    if (ok) {
      await removeOfflineOutbox(entry.idempotency_key, userId);
      sent++;
    } else {
      break; // preserve strict FIFO ordering on transient error
    }
  }
  const left = await listOfflineOutbox(userId);
  return { sent, remaining: left.length };
}
