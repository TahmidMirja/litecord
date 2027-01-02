// Graceful desktop auto-updater client for LiteCord v1.0+.
// Wraps Rust commands backed by tauri-plugin-updater so web previews,
// offline sessions, missing release manifests, and unsigned dev builds never throw.
import { Channel, invoke } from '@tauri-apps/api/core';

export const APP_VERSION = '1.4.2';

export type UpdateState =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'offline'
  | 'unconfigured'
  | 'error';

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  releaseNotes: string;
  publishedAt: string | null;
}

export interface UpdateCheckResult {
  state: UpdateState;
  currentVersion: string;
  update: UpdateInfo | null;
  message: string | null;
}

export interface UpdateProgress {
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  phase: 'downloading' | 'installing' | 'ready';
}

interface RawUpdateCheckResponse {
  status: 'up-to-date' | 'available' | 'offline' | 'unconfigured' | 'error';
  current_version: string;
  version?: string | null;
  body?: string | null;
  date?: string | null;
  message?: string | null;
}

type RawProgressEvent =
  | { event: 'started'; data: { content_length: number | null } }
  | { event: 'progress'; data: { downloaded_bytes: number; total_bytes: number | null; percent: number | null } }
  | { event: 'installing' }
  | { event: 'finished' };

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^[vV]/, '').split('+')[0];
  if (!cleaned) return null;

  const dashIdx = cleaned.indexOf('-');
  const corePart = dashIdx === -1 ? cleaned : cleaned.slice(0, dashIdx);
  const prePart = dashIdx === -1 ? '' : cleaned.slice(dashIdx + 1);

  const segments = corePart.split('.');
  if (segments.length < 1 || segments.length > 3) return null;
  const nums: number[] = [];
  for (const seg of segments) {
    if (!/^\d+$/.test(seg)) return null;
    nums.push(Number.parseInt(seg, 10));
  }

  return {
    major: nums[0] ?? 0,
    minor: nums[1] ?? 0,
    patch: nums[2] ?? 0,
    prerelease: prePart ? prePart.split('.') : [],
  };
}

/**
 * Pure SemVer 2.0.0 comparator returning -1 (a < b), 0 (a == b), or 1 (a > b).
 * Accepts optional leading `v`, omits build metadata, and never throws on malformed input.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;

  for (const key of ['major', 'minor', 'patch'] as const) {
    if (pa[key] < pb[key]) return -1;
    if (pa[key] > pb[key]) return 1;
  }

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const idA = aPre[i];
    const idB = bPre[i];
    if (idA === undefined) return -1;
    if (idB === undefined) return 1;
    if (idA === idB) continue;

    const numA = /^\d+$/.test(idA);
    const numB = /^\d+$/.test(idB);
    if (numA && numB) {
      const nA = Number.parseInt(idA, 10);
      const nB = Number.parseInt(idB, 10);
      if (nA < nB) return -1;
      if (nA > nB) return 1;
      continue;
    }
    if (numA) return -1;
    if (numB) return 1;
    return idA < idB ? -1 : 1;
  }

  return 0;
}

export function classifyUpdaterError(raw: unknown): {
  state: 'offline' | 'unconfigured' | 'error';
  message: string;
} {
  const text = raw instanceof Error ? raw.message : String(raw ?? 'Unknown updater error');
  const lower = text.toLowerCase();

  if (
    lower.includes('pubkey') ||
    lower.includes('public key') ||
    lower.includes('unconfigured') ||
    lower.includes('no update endpoint') ||
    lower.includes('404') ||
    lower.includes('not found') ||
    lower.includes('valid release json')
  ) {
    return {
      state: 'unconfigured',
      message:
        lower.includes('404') || lower.includes('not found') || lower.includes('valid release json')
          ? 'No signed release manifest (latest.json) is published yet.'
          : 'Auto-updates are not configured in this build yet.',
    };
  }

  if (
    lower.includes('offline') ||
    lower.includes('dns') ||
    lower.includes('network') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('connection') ||
    lower.includes('failed to send request') ||
    lower.includes('could not resolve')
  ) {
    return {
      state: 'offline',
      message: 'Could not reach the update server while offline.',
    };
  }

  return {
    state: 'error',
    message: text || 'Update check failed.',
  };
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  if (!isTauriRuntime()) {
    return {
      state: 'unconfigured',
      currentVersion: APP_VERSION,
      update: null,
      message: 'Desktop auto-updates are unavailable in web preview.',
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      state: 'offline',
      currentVersion: APP_VERSION,
      update: null,
      message: 'You appear to be offline.',
    };
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      invoke<RawUpdateCheckResponse>('updater_check'),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('Update check timed out (8.5s).')), 8500);
      }),
    ]);
    const currentVersion = res.current_version || APP_VERSION;

    if (res.status === 'available' && res.version) {
      if (compareSemver(res.version, currentVersion) <= 0) {
        return {
          state: 'up-to-date',
          currentVersion,
          update: null,
          message: null,
        };
      }
      return {
        state: 'available',
        currentVersion,
        update: {
          version: res.version,
          currentVersion,
          releaseNotes: res.body?.trim() || 'Bug fixes and performance improvements.',
          publishedAt: res.date ?? null,
        },
        message: null,
      };
    }

    return {
      state: res.status,
      currentVersion,
      update: null,
      message: res.message ?? null,
    };
  } catch (err) {
    const classified = classifyUpdaterError(err);
    return {
      state: classified.state,
      currentVersion: APP_VERSION,
      update: null,
      message: classified.message,
    };
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

export async function restartAppToUpdate(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    await invoke('updater_restart');
    return true;
  } catch {
    return false;
  }
}

export async function downloadAndInstallUpdate(
  onProgress?: (progress: UpdateProgress) => void,
  options?: { autoRestart?: boolean },
): Promise<UpdateState> {
  if (!isTauriRuntime()) {
    return 'unconfigured';
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'offline';
  }

  const autoRestart = options?.autoRestart ?? true;
  let totalBytes: number | null = null;
  let downloadedBytes = 0;

  try {
    const channel = new Channel<RawProgressEvent>();
    channel.onmessage = (evt) => {
      if (!evt || typeof evt !== 'object') return;
      if (evt.event === 'started') {
        totalBytes = evt.data.content_length;
        downloadedBytes = 0;
        onProgress?.({
          downloadedBytes: 0,
          totalBytes,
          percent: totalBytes && totalBytes > 0 ? 0 : null,
          phase: 'downloading',
        });
      } else if (evt.event === 'progress') {
        downloadedBytes = evt.data.downloaded_bytes;
        totalBytes = evt.data.total_bytes ?? totalBytes;
        const pct =
          evt.data.percent !== null && Number.isFinite(evt.data.percent)
            ? Math.min(100, Math.max(0, evt.data.percent))
            : totalBytes && totalBytes > 0
              ? Math.min(100, Math.max(0, (downloadedBytes / totalBytes) * 100))
              : null;
        onProgress?.({
          downloadedBytes,
          totalBytes,
          percent: pct,
          phase: 'downloading',
        });
      } else if (evt.event === 'installing') {
        onProgress?.({
          downloadedBytes,
          totalBytes,
          percent: 100,
          phase: 'installing',
        });
      } else if (evt.event === 'finished') {
        onProgress?.({
          downloadedBytes,
          totalBytes,
          percent: 100,
          phase: 'ready',
        });
      }
    };

    await invoke('updater_download_and_install', { onProgress: channel });
    onProgress?.({
      downloadedBytes,
      totalBytes,
      percent: 100,
      phase: 'ready',
    });

    if (autoRestart) {
      await restartAppToUpdate();
    }
    return 'ready';
  } catch (err) {
    return classifyUpdaterError(err).state;
  }
}
