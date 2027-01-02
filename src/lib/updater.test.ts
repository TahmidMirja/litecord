import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();
let lastChannel: { onmessage: ((evt: unknown) => void) | null } | null = null;

vi.mock('@tauri-apps/api/core', () => {
  class MockChannel {
    onmessage: ((evt: unknown) => void) | null = null;
    constructor() {
      lastChannel = this;
    }
  }
  return {
    Channel: MockChannel,
    invoke: (...args: unknown[]) => invokeMock(...args),
  };
});

import {
  APP_VERSION,
  checkForAppUpdate,
  classifyUpdaterError,
  compareSemver,
  downloadAndInstallUpdate,
  type UpdateProgress,
} from './updater';

const origWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
const origNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function setWindow(val: Record<string, unknown> | undefined) {
  Object.defineProperty(globalThis, 'window', {
    value: val,
    configurable: true,
    writable: true,
  });
}

function setOnline(online: boolean) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: online },
    configurable: true,
    writable: true,
  });
}

describe('compareSemver', () => {
  it('orders standard major, minor, and patch versions', () => {
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.0', '1.0.1')).toBe(-1);
    expect(compareSemver('1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('2.0.0', '1.9.9')).toBe(1);
    expect(compareSemver('v1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.2', '1.2.0')).toBe(0);
  });

  it('orders prerelease tags and ignores build metadata', () => {
    expect(compareSemver('1.0.0-alpha.1', '1.0.0-alpha.2')).toBe(-1);
    expect(compareSemver('1.0.0-alpha.2', '1.0.0-alpha.10')).toBe(-1);
    expect(compareSemver('1.0.0-alpha.1', '1.0.0-beta.1')).toBe(-1);
    expect(compareSemver('1.0.0-rc.1', '1.0.0')).toBe(-1);
    expect(compareSemver('1.0.0+build.123', '1.0.0+build.456')).toBe(0);
    expect(compareSemver('not-a-semver', 'also-bad')).toBe(0);
  });
});

describe('classifyUpdaterError', () => {
  it('classifies unconfigured, missing manifest, offline, and generic errors', () => {
    expect(classifyUpdaterError('Updater pubkey is empty').state).toBe('unconfigured');
    expect(classifyUpdaterError('404 Not Found: latest.json').state).toBe('unconfigured');
    expect(classifyUpdaterError('Could not fetch a valid release JSON').state).toBe('unconfigured');
    expect(classifyUpdaterError('dns error: failed to resolve').state).toBe('offline');
    expect(classifyUpdaterError('request timed out').state).toBe('offline');
    expect(classifyUpdaterError('signature verification failed').state).toBe('error');
  });
});

describe('updater runtime flows', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    lastChannel = null;
    setWindow(undefined);
    setOnline(true);
  });

  afterEach(() => {
    if (origWindowDesc) {
      Object.defineProperty(globalThis, 'window', origWindowDesc);
    } else {
      delete (globalThis as { window?: unknown }).window;
    }
    if (origNavigatorDesc) {
      Object.defineProperty(globalThis, 'navigator', origNavigatorDesc);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }
  });

  it('returns unconfigured safely in web preview without throwing', async () => {
    const res = await checkForAppUpdate();
    expect(res.state).toBe('unconfigured');
    expect(res.currentVersion).toBe(APP_VERSION);
    expect(res.update).toBeNull();
    expect(invokeMock).not.toHaveBeenCalled();

    const dlState = await downloadAndInstallUpdate();
    expect(dlState).toBe('unconfigured');
  });

  it('returns offline immediately when navigator.onLine is false', async () => {
    setWindow({ __TAURI_INTERNALS__: {} });
    setOnline(false);

    const res = await checkForAppUpdate();
    expect(res.state).toBe('offline');
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('returns available for newer desktop release and guards against downgrades', async () => {
    setWindow({ __TAURI_INTERNALS__: {} });
    invokeMock.mockResolvedValueOnce({
      status: 'available',
      current_version: '1.0.0',
      version: '1.1.0',
      body: 'Faster voice startup',
      date: '2026-12-26T00:00:00Z',
    });

    const avail = await checkForAppUpdate();
    expect(avail.state).toBe('available');
    expect(avail.update?.version).toBe('1.1.0');
    expect(avail.update?.releaseNotes).toBe('Faster voice startup');

    // Downgrade guard
    invokeMock.mockResolvedValueOnce({
      status: 'available',
      current_version: '1.0.0',
      version: '0.9.9',
      body: 'Older build',
    });
    const downgraded = await checkForAppUpdate();
    expect(downgraded.state).toBe('up-to-date');
    expect(downgraded.update).toBeNull();
  });

  it('catches updater invoke errors gracefully without throwing', async () => {
    setWindow({ __TAURI_INTERNALS__: {} });
    invokeMock.mockRejectedValueOnce(new Error('404 Not Found'));
    const missing = await checkForAppUpdate();
    expect(missing.state).toBe('unconfigured');

    invokeMock.mockRejectedValueOnce(new Error('invalid minisign signature'));
    const sigErr = await checkForAppUpdate();
    expect(sigErr.state).toBe('error');
  });

  it('tracks download progress and triggers restart on completion', async () => {
    setWindow({ __TAURI_INTERNALS__: {} });
    const progressLog: UpdateProgress[] = [];

    invokeMock.mockImplementationOnce(async (cmd: string) => {
      expect(cmd).toBe('updater_download_and_install');
      lastChannel?.onmessage?.({ event: 'started', data: { content_length: 1000 } });
      lastChannel?.onmessage?.({
        event: 'progress',
        data: { downloaded_bytes: 500, total_bytes: 1000, percent: 50 },
      });
      lastChannel?.onmessage?.({
        event: 'progress',
        data: { downloaded_bytes: 1200, total_bytes: 1000, percent: 120 },
      });
      lastChannel?.onmessage?.({ event: 'installing' });
      lastChannel?.onmessage?.({ event: 'finished' });
    });
    invokeMock.mockResolvedValueOnce(undefined); // updater_restart

    const state = await downloadAndInstallUpdate((p) => progressLog.push(p));
    expect(state).toBe('ready');
    expect(progressLog.map((p) => p.phase)).toEqual([
      'downloading',
      'downloading',
      'downloading',
      'installing',
      'ready',
      'ready',
    ]);
    expect(progressLog[1].percent).toBe(50);
    expect(progressLog[2].percent).toBe(100);
    expect(invokeMock).toHaveBeenCalledWith('updater_restart');
  });
});
