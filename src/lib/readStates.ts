// Persistent, monotonic read-state tracker scoped by serverUrl + userId + channelId.
// Prevents already-seen channels/DMs from turning red again on app reopen/reconnect,
// while guaranteeing genuinely newer messages still trigger unread badges.

export interface ReadStateRecord {
  lastReadMessageId?: string | null;
  lastReadAt: number; // epoch ms
  explicitlyUnread?: boolean;
}

export type ReadStateMap = Record<string, ReadStateRecord>;

const KEY_PREFIX = 'lc.read_states.v1';

function normalizeScope(serverUrl?: string | null): string {
  if (!serverUrl) return 'default';
  return serverUrl.trim().replace(/\/+$/, '').toLowerCase() || 'default';
}

export function getReadStatesStorageKey(serverUrl: string | null | undefined, userId: string): string {
  return `${KEY_PREFIX}::${normalizeScope(serverUrl)}::${userId}`;
}

export function loadLocalReadStates(serverUrl: string | null | undefined, userId: string): ReadStateMap {
  if (!userId) return {};
  try {
    const raw = localStorage.getItem(getReadStatesStorageKey(serverUrl, userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: ReadStateMap = {};
    for (const [chId, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const v = val as Record<string, unknown>;
      const ts = typeof v.lastReadAt === 'number' && Number.isFinite(v.lastReadAt) ? v.lastReadAt : 0;
      out[chId] = {
        lastReadMessageId: typeof v.lastReadMessageId === 'string' ? v.lastReadMessageId : null,
        lastReadAt: ts,
        explicitlyUnread: v.explicitlyUnread === true,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveLocalReadStates(
  serverUrl: string | null | undefined,
  userId: string,
  map: ReadStateMap,
): void {
  if (!userId) return;
  try {
    localStorage.setItem(getReadStatesStorageKey(serverUrl, userId), JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeReadState(
  local: ReadStateRecord | undefined,
  remote: ReadStateRecord | undefined,
): ReadStateRecord | undefined {
  if (!local && !remote) return undefined;
  if (!local) return remote;
  if (!remote) return local;

  // Monotonic MAX comparison: never regress lastReadAt to an older timestamp
  if (local.lastReadAt >= remote.lastReadAt) {
    return {
      lastReadMessageId: local.lastReadMessageId ?? remote.lastReadMessageId ?? null,
      lastReadAt: local.lastReadAt,
      explicitlyUnread: local.explicitlyUnread === true && local.lastReadAt === remote.lastReadAt,
    };
  }
  return {
    lastReadMessageId: remote.lastReadMessageId ?? local.lastReadMessageId ?? null,
    lastReadAt: remote.lastReadAt,
    explicitlyUnread: false,
  };
}

export function mergeReadStateMaps(local: ReadStateMap, remote: ReadStateMap): ReadStateMap {
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  const merged: ReadStateMap = {};
  for (const k of keys) {
    const rec = mergeReadState(local[k], remote[k]);
    if (rec) merged[k] = rec;
  }
  return merged;
}

export function persistChannelReadLocal(
  serverUrl: string | null | undefined,
  userId: string,
  channelId: string,
  lastReadMessageId?: string | null,
  readAtMs: number = Date.now(),
): ReadStateRecord {
  const current = loadLocalReadStates(serverUrl, userId);
  const prev = current[channelId];
  const nextTs = Math.max(prev?.lastReadAt ?? 0, readAtMs);
  const next: ReadStateRecord = {
    lastReadMessageId: lastReadMessageId ?? prev?.lastReadMessageId ?? null,
    lastReadAt: nextTs,
    explicitlyUnread: false,
  };
  current[channelId] = next;
  saveLocalReadStates(serverUrl, userId, current);
  return next;
}

export function persistChannelUnreadLocal(
  serverUrl: string | null | undefined,
  userId: string,
  channelId: string,
): void {
  const current = loadLocalReadStates(serverUrl, userId);
  const prev = current[channelId];
  current[channelId] = {
    lastReadMessageId: prev?.lastReadMessageId ?? null,
    lastReadAt: prev?.lastReadAt ?? 0,
    explicitlyUnread: true,
  };
  saveLocalReadStates(serverUrl, userId, current);
}

export function isMessageUnreadForReadState(params: {
  lastMessageAtMs?: number | null;
  lastMessageId?: string | null;
  readState?: ReadStateRecord;
}): boolean {
  const { lastMessageAtMs, lastMessageId, readState } = params;
  if (readState?.explicitlyUnread) return true;
  if (!lastMessageAtMs || !Number.isFinite(lastMessageAtMs)) return false;
  if (!readState) return false;
  if (lastMessageId && readState.lastReadMessageId && lastMessageId === readState.lastReadMessageId) {
    return false;
  }
  return lastMessageAtMs > readState.lastReadAt;
}

export function resolveChannelUnread(params: {
  remoteUnread: number;
  lastMessageAtMs?: number | null;
  lastMessageId?: string | null;
  readState?: ReadStateRecord;
}): number {
  const { remoteUnread, lastMessageAtMs, lastMessageId, readState } = params;
  if (readState?.explicitlyUnread) return Math.max(1, remoteUnread);
  if (readState && lastMessageId && readState.lastReadMessageId === lastMessageId) {
    return 0;
  }
  if (readState && lastMessageAtMs && Number.isFinite(lastMessageAtMs)) {
    if (lastMessageAtMs <= readState.lastReadAt) return 0;
    return Math.max(1, remoteUnread);
  }
  if (readState && readState.lastReadAt > 0 && !lastMessageAtMs) {
    return 0;
  }
  return Math.max(0, remoteUnread);
}
