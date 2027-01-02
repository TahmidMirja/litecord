// Local Message Reminders Scheduler (zero polling overhead: checks only active timers / 15s tick when queue non-empty)
import { sendNativeNotification } from './tauri';

const REMINDERS_KEY = 'litecord.reminders.v1';

export interface MessageReminder {
  id: string;
  channelId: string;
  messageId: string;
  snippet: string;
  dueAt: number;
}

export function loadReminders(): MessageReminder[] {
  try {
    const raw = localStorage.getItem(REMINDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MessageReminder[]) : [];
  } catch {
    return [];
  }
}

export function saveReminders(list: MessageReminder[]): void {
  try {
    localStorage.setItem(REMINDERS_KEY, JSON.stringify(list));
  } catch {}
}

export function addMessageReminder(channelId: string, messageId: string, snippet: string, delayMs: number): MessageReminder {
  const item: MessageReminder = {
    id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    channelId,
    messageId,
    snippet: snippet.trim().slice(0, 120) || 'Saved message',
    dueAt: Date.now() + Math.max(5_000, delayMs),
  };
  const next = [...loadReminders(), item];
  saveReminders(next);
  return item;
}

export function popDueReminders(now = Date.now()): MessageReminder[] {
  const all = loadReminders();
  if (all.length === 0) return [];
  const due = all.filter((r) => r.dueAt <= now);
  if (due.length === 0) return [];
  const remaining = all.filter((r) => r.dueAt > now);
  saveReminders(remaining);
  for (const r of due) {
    void sendNativeNotification('LiteCord Reminder', r.snippet);
  }
  return due;
}
