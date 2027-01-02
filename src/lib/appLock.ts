// App Lock (4-6 Digit PIN via salted PBKDF2-SHA256, NEVER plaintext!) + Privacy Blur helper
const PIN_STORAGE_KEY = 'lc.appLock.pin.v1';
const LOCK_CFG_KEY = 'lc.appLock.cfg.v1';
const FAIL_KEY = 'lc.appLock.fails.v1';
const PRIVACY_BLUR_KEY = 'lc.privacyBlur.v1';

const PBKDF2_ITERS = 120_000;
const MAX_FREE_ATTEMPTS = 5;

export interface StoredPinRecord {
  saltHex: string;
  hashHex: string;
  iters: number;
  updatedAt: string;
}

export interface AppLockConfig {
  enabled: boolean;
  idleMinutes: number; // 0 = manual only, else 1/5/15/30
  privacyHotkey: string;
  lockHotkey: string;
}

export interface LockoutState {
  failures: number;
  lockedUntilMs: number;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,6}$/.test(pin.trim());
}

export async function hashPin(pin: string, saltHex?: string, iters = PBKDF2_ITERS): Promise<StoredPinRecord> {
  const clean = pin.trim();
  if (!isValidPinFormat(clean)) {
    throw new Error('PIN must be 4 to 6 digits.');
  }
  const saltBytes = saltHex
    ? hexToBytes(saltHex)
    : crypto.getRandomValues(new Uint8Array(16));
  const saltBuf = new Uint8Array(saltBytes).buffer;
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(clean), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBuf, iterations: iters },
    baseKey,
    256,
  );
  return {
    saltHex: bytesToHex(saltBytes),
    hashHex: bytesToHex(new Uint8Array(bits)),
    iters,
    updatedAt: new Date().toISOString(),
  };
}

export async function verifyPinRecord(pin: string, record: StoredPinRecord): Promise<boolean> {
  if (!isValidPinFormat(pin)) return false;
  if (!record?.saltHex || !record?.hashHex || !Number.isFinite(record.iters) || record.iters < 10_000) {
    return false;
  }
  const derived = await hashPin(pin, record.saltHex, record.iters);
  return timingSafeEqualHex(derived.hashHex, record.hashHex);
}

export function computeLockoutAfterFailure(prev: LockoutState, nowMs = Date.now()): LockoutState {
  const failures = prev.failures + 1;
  if (failures < MAX_FREE_ATTEMPTS) {
    return { failures, lockedUntilMs: 0 };
  }
  const extra = failures - MAX_FREE_ATTEMPTS;
  const delaySec = Math.min(300, 15 * Math.pow(2, extra));
  return { failures, lockedUntilMs: nowMs + delaySec * 1000 };
}

export function loadStoredPin(): StoredPinRecord | null {
  try {
    const raw = localStorage.getItem(PIN_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<StoredPinRecord>;
    if (typeof p.saltHex === 'string' && typeof p.hashHex === 'string' && typeof p.iters === 'number') {
      return { saltHex: p.saltHex, hashHex: p.hashHex, iters: p.iters, updatedAt: String(p.updatedAt ?? '') };
    }
  } catch {}
  return null;
}

export function saveStoredPin(record: StoredPinRecord): void {
  try { localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(record)); } catch {}
}

export function clearStoredPin(): void {
  try {
    localStorage.removeItem(PIN_STORAGE_KEY);
    localStorage.removeItem(FAIL_KEY);
  } catch {}
}

export function loadAppLockConfig(): AppLockConfig {
  try {
    const raw = localStorage.getItem(LOCK_CFG_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<AppLockConfig>;
      return {
        enabled: Boolean(p.enabled),
        idleMinutes: typeof p.idleMinutes === 'number' && Number.isFinite(p.idleMinutes) ? Math.max(0, Math.min(120, p.idleMinutes)) : 15,
        privacyHotkey: typeof p.privacyHotkey === 'string' && p.privacyHotkey ? p.privacyHotkey : 'Ctrl+Shift+B',
        lockHotkey: typeof p.lockHotkey === 'string' && p.lockHotkey ? p.lockHotkey : 'Ctrl+Shift+L',
      };
    }
  } catch {}
  return { enabled: false, idleMinutes: 15, privacyHotkey: 'Ctrl+Shift+B', lockHotkey: 'Ctrl+Shift+L' };
}

export function saveAppLockConfig(cfg: AppLockConfig): void {
  try { localStorage.setItem(LOCK_CFG_KEY, JSON.stringify(cfg)); } catch {}
}

export function loadLockoutState(): LockoutState {
  try {
    const raw = localStorage.getItem(FAIL_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<LockoutState>;
      return {
        failures: typeof p.failures === 'number' ? Math.max(0, p.failures) : 0,
        lockedUntilMs: typeof p.lockedUntilMs === 'number' ? Math.max(0, p.lockedUntilMs) : 0,
      };
    }
  } catch {}
  return { failures: 0, lockedUntilMs: 0 };
}

export function saveLockoutState(state: LockoutState): void {
  try { localStorage.setItem(FAIL_KEY, JSON.stringify(state)); } catch {}
}

export function loadPrivacyBlur(): boolean {
  try { return localStorage.getItem(PRIVACY_BLUR_KEY) === '1'; } catch { return false; }
}

export function savePrivacyBlur(active: boolean): void {
  try { localStorage.setItem(PRIVACY_BLUR_KEY, active ? '1' : '0'); } catch {}
}
