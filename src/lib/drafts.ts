// Safe per-channel unsent message draft persistence backed by localStorage.
// Enforces auto-cleanup on empty/whitespace drafts and a 4,000 character cap.

export const DRAFT_MAX_LENGTH = 4000;
const DRAFT_KEY_PREFIX = 'lc.draft.';

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function makeKey(channelId: string): string {
  return `${DRAFT_KEY_PREFIX}${channelId}`;
}

/**
 * Returns the persisted unsent draft for a channel, or `''` if none exists.
 */
export function getDraft(channelId: string): string {
  if (!channelId) return '';
  const storage = getStorage();
  if (!storage) return '';
  try {
    const raw = storage.getItem(makeKey(channelId));
    if (!raw || raw.trim().length === 0) return '';
    return raw.length > DRAFT_MAX_LENGTH ? raw.slice(0, DRAFT_MAX_LENGTH) : raw;
  } catch {
    return '';
  }
}

/**
 * Persists an unsent draft capped at `DRAFT_MAX_LENGTH` characters.
 * Empty or whitespace-only values automatically remove the stored draft entry.
 */
export function setDraft(channelId: string, content: string): void {
  if (!channelId) return;
  const storage = getStorage();
  if (!storage) return;
  try {
    if (!content || content.trim().length === 0) {
      storage.removeItem(makeKey(channelId));
      return;
    }
    const capped = content.length > DRAFT_MAX_LENGTH ? content.slice(0, DRAFT_MAX_LENGTH) : content;
    storage.setItem(makeKey(channelId), capped);
  } catch {
    // Gracefully ignore storage quota / privacy mode errors
  }
}

/**
 * Removes any persisted draft for a channel.
 */
export function clearDraft(channelId: string): void {
  if (!channelId) return;
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(makeKey(channelId));
  } catch {
    // Gracefully ignore storage errors
  }
}

/**
 * Lists all channel IDs that currently have a non-empty persisted draft.
 */
export function listDraftChannelIds(): string[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const ids: string[] = [];
    const staleEmptyKeys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !key.startsWith(DRAFT_KEY_PREFIX)) continue;
      const channelId = key.slice(DRAFT_KEY_PREFIX.length);
      if (!channelId) continue;
      const val = storage.getItem(key);
      if (!val || val.trim().length === 0) {
        staleEmptyKeys.push(key);
        continue;
      }
      ids.push(channelId);
    }
    for (const stale of staleEmptyKeys) {
      storage.removeItem(stale);
    }
    ids.sort();
    return ids;
  } catch {
    return [];
  }
}
