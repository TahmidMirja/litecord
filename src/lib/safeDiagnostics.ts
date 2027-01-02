// Safe, strictly sanitized diagnostic bundle builder for GitHub bug reports.
// Captures version, OS/platform, performance tier, online/LAN state, and last 20 errors
// with ALL URLs, tokens, API keys, JWTs, emails, and invite codes scrubbed cleanly.
import { APP_VERSION } from './updater';

const MAX_ERRORS = 20;
const MAX_MESSAGE_LEN = 220;

const errorRing: { ts: string; message: string }[] = [];
let installed = false;

export function sanitizeDiagnosticText(input: string): string {
  return String(input || '')
    // Strip Supabase/LiteCord invite codes & locked codes
    .replace(/litecord-(?:cfg|locked):[A-Za-z0-9+/_=-]+/gi, '[INVITE_CODE]')
    // Strip JWTs (3 dot-separated base64url segments)
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/g, '[JWT_REDACTED]')
    // Strip Supabase publishable / secret / Bearer tokens
    .replace(/\bsb_(?:publishable|secret)_[A-Za-z0-9_-]+/gi, '[KEY_REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+/gi, 'Bearer [REDACTED]')
    // Strip API key query params / assignments
    .replace(/\b(?:apikey|api_key|token|secret|password|passphrase)\s*[:=]\s*['"]?[^\s&'",}]+/gi, '$&'.split(/[:=]/)[0] + '=[REDACTED]')
    // Strip all URLs (http, https, ws, wss, file)
    .replace(/\b(?:https?|wss?|file):\/\/[^\s'"<>)]+/gi, '[URL_REDACTED]')
    // Strip emails
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL_REDACTED]')
    // Strip Windows/Unix user paths
    .replace(/[A-Za-z]:\\Users\\[^\\\s]+/gi, 'C:\\Users\\[USER]')
    .replace(/\/Users\/[^/\s]+/g, '/Users/[USER]')
    .replace(/\/home\/[^/\s]+/g, '/home/[USER]')
    .slice(0, MAX_MESSAGE_LEN);
}

export function recordSafeError(raw: unknown): void {
  const msg = raw instanceof Error ? `${raw.name}: ${raw.message}` : String(raw ?? 'Unknown error');
  const clean = sanitizeDiagnosticText(msg).trim();
  if (!clean) return;
  errorRing.push({ ts: new Date().toISOString(), message: clean });
  if (errorRing.length > MAX_ERRORS) {
    errorRing.splice(0, errorRing.length - MAX_ERRORS);
  }
}

export function getRecordedSafeErrors(): { ts: string; message: string }[] {
  return [...errorRing];
}

export function clearRecordedSafeErrors(): void {
  errorRing.length = 0;
}

export function installSafeErrorCapture(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (ev) => {
    recordSafeError(ev.error ?? ev.message);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    recordSafeError(ev.reason);
  });
}

export interface DiagnosticSnapshotOptions {
  performanceMode: 'rich' | 'potato';
  online?: boolean;
  lanActive?: boolean;
  isDesktop?: boolean;
}

export function buildSafeDiagnosticsReport(opts: DiagnosticSnapshotOptions): string {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const platform = nav?.platform || 'unknown';
  const online = opts.online ?? (nav?.onLine ?? true);
  const lines = [
    `LiteCord Safe Diagnostics Report`,
    `App Version: v${APP_VERSION}`,
    `Platform: ${platform}${opts.isDesktop ? ' (Tauri Desktop)' : ' (Web)'}`,
    `Performance Mode: ${opts.performanceMode === 'potato' ? 'Ultra-Potato / Lite' : 'Rich / Glass'}`,
    `Network State: ${online ? 'Online' : 'Offline'}${opts.lanActive ? ' + LAN Active' : ''}`,
    `Captured Errors (last ${errorRing.length}/${MAX_ERRORS}):`,
  ];
  if (errorRing.length === 0) {
    lines.push('  - None recorded in this session');
  } else {
    for (const e of errorRing) {
      lines.push(`  - [${e.ts}] ${e.message}`);
    }
  }
  return lines.join('\n');
}
