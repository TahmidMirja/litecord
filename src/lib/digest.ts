// Smart Notification Digest ("While You Were Away") — pure threshold & summary helpers.

const LAST_ACTIVE_KEY = 'lc.lastActiveAt.v1';
export const AWAY_DIGEST_THRESHOLD_MS = 30 * 60 * 1000; // 30 minutes

export function readLastActiveAt(): number {
  try {
    const v = Number(localStorage.getItem(LAST_ACTIVE_KEY));
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

export function touchLastActiveAt(nowMs = Date.now()): void {
  try {
    localStorage.setItem(LAST_ACTIVE_KEY, String(nowMs));
  } catch {}
}

export function shouldShowAwayDigest(lastActiveMs: number, nowMs = Date.now(), thresholdMs = AWAY_DIGEST_THRESHOLD_MS): boolean {
  if (!Number.isFinite(lastActiveMs) || lastActiveMs <= 0) return false;
  return nowMs - lastActiveMs >= thresholdMs;
}

export function formatAwayDuration(ms: number): string {
  const mins = Math.max(1, Math.floor(ms / 60_000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  if (hrs < 24) return remM > 0 ? `${hrs}h ${remM}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}
