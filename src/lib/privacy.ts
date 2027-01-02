// Pure Privacy & Quiet Hours rules (midnight-wrap safe, VIP bypass) + Supabase sync helper
import { getSupabase } from './supabase';

export interface QuietHoursConfig {
  enabled: boolean;
  startHHMM: string; // e.g. "01:00"
  endHHMM: string;   // e.g. "08:00"
}

export interface ContactPrivacyPref {
  allowCalls: boolean;
  muted: boolean;
  ignored: boolean;
  vip: boolean;
}

const QUIET_HOURS_KEY = 'lc.quietHours.v1';

export function loadQuietHours(): QuietHoursConfig {
  try {
    const raw = localStorage.getItem(QUIET_HOURS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<QuietHoursConfig>;
      return {
        enabled: Boolean(p.enabled),
        startHHMM: typeof p.startHHMM === 'string' && /^\d{2}:\d{2}$/.test(p.startHHMM) ? p.startHHMM : '01:00',
        endHHMM: typeof p.endHHMM === 'string' && /^\d{2}:\d{2}$/.test(p.endHHMM) ? p.endHHMM : '08:00',
      };
    }
  } catch {}
  return { enabled: false, startHHMM: '01:00', endHHMM: '08:00' };
}

export function saveQuietHours(cfg: QuietHoursConfig): void {
  try { localStorage.setItem(QUIET_HOURS_KEY, JSON.stringify(cfg)); } catch {}
}

function hhmmToMins(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => Number.parseInt(n, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return ((h % 24) * 60) + (m % 60);
}

/** Handles both same-day (13:00-17:00) and overnight (23:00-08:00) windows cleanly. */
export function isQuietHoursActive(cfg: QuietHoursConfig, now: Date = new Date()): boolean {
  if (!cfg.enabled) return false;
  const start = hhmmToMins(cfg.startHHMM);
  const end = hhmmToMins(cfg.endHHMM);
  const cur = now.getHours() * 60 + now.getMinutes();
  if (start === end) return false;
  if (start < end) return cur >= start && cur < end;
  return cur >= start || cur < end;
}

export function shouldAllowPing(
  cfg: QuietHoursConfig,
  contact: Partial<ContactPrivacyPref> | undefined,
  kind: 'message' | 'call',
  now: Date = new Date(),
): boolean {
  if (contact?.ignored) return false;
  if (kind === 'call' && contact?.allowCalls === false) return false;
  if (contact?.muted) return false;
  if (contact?.vip) return true;
  if (isQuietHoursActive(cfg, now)) return false;
  return true;
}

export async function saveContactPrivacyPref(
  ownerId: string,
  targetUserId: string,
  pref: ContactPrivacyPref,
): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  const { error } = await sb.from('contact_privacy_prefs').upsert({
    user_id: ownerId,
    target_user_id: targetUserId,
    allow_calls: pref.allowCalls,
    muted: pref.muted,
    ignored: pref.ignored,
    vip: pref.vip,
    updated_at: new Date().toISOString(),
  });
  return !error;
}
