import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { disable as autostartDisable, enable as autostartEnable, isEnabled as autostartIsEnabled } from '@tauri-apps/plugin-autostart';
import { openUrl } from '@tauri-apps/plugin-opener';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface CachedMessageDto {
  id: string;
  user_id?: string;
  channel_id: string;
  author_id: string;
  content: string;
  timestamp: number;
  time_label: string;
  date_label: string;
  is_pinned: boolean;
  is_edited: boolean;
  has_mention: boolean;
  reply_json: string | null;
  reactions_json: string | null;
  code_block_json: string | null;
}

export interface StorageSummaryDto {
  sqlite_messages: number;
  sqlite_bytes: number;
  media_cache_bytes: number;
  db_path: string;
}

export interface BookmarkDto {
  id: string;
  user_id?: string;
  message_id: string | null;
  channel_id: string | null;
  note_text: string;
  snippet: string;
  created_at: number;
}

export interface TelemetryDto {
  ram_private_mb: number;
  ram_ws_mb: number;
  cpu_pct: number;
}

export async function winMinimize() {
  if (!isTauri) return;
  try {
    await getCurrentWindow().minimize();
  } catch {
    try {
      await invoke('minimize_window');
    } catch {}
  }
}

export async function winToggleMaximize(): Promise<boolean> {
  if (!isTauri) return false;
  try {
    const win = getCurrentWindow();
    await win.toggleMaximize();
    return await win.isMaximized();
  } catch {
    try {
      return await invoke<boolean>('toggle_maximize_window');
    } catch {
      return false;
    }
  }
}

export async function winIsMaximized(): Promise<boolean> {
  if (!isTauri) return false;
  try {
    return await getCurrentWindow().isMaximized();
  } catch {
    return false;
  }
}

export async function winToggleFullscreen(): Promise<boolean> {
  if (!isTauri) return false;
  try {
    const win = getCurrentWindow();
    const next = !(await win.isFullscreen());
    await win.setFullscreen(next);
    return next;
  } catch {
    return false;
  }
}

export async function winSetZoom(scaleFactor: number): Promise<void> {
  if (!isTauri) return;
  try {
    await getCurrentWebview().setZoom(scaleFactor);
  } catch {
    // Graceful fallback if webview zoom permission isn't available yet
  }
}

export async function winClose(minimizeToTray: boolean) {
  if (!isTauri) return;
  try {
    await invoke('close_window', { minimizeToTray });
  } catch {
    try {
      if (minimizeToTray) {
        await invoke('hide_to_tray');
      } else {
        await invoke('quit_app');
      }
    } catch {
      try {
        const win = getCurrentWindow();
        if (minimizeToTray) await win.hide();
        else await win.close();
      } catch {}
    }
  }
}

/**
 * Reliable file saver for Windows WebView2 (Tauri v2) + browser fallback.
 * Writes directly into the user's OS Downloads folder via validated Rust command.
 */
export async function saveDownloadFile(filename: string, blob: Blob): Promise<string> {
  const safeName = (filename || 'litecord-download')
    .replace(/[\r\n\0/\\<>:"|?*]+/g, '_')
    .trim()
    .slice(0, 140) || 'litecord-download';

  if (isTauri) {
    const arr = Array.from(new Uint8Array(await blob.arrayBuffer()));
    return await invoke<string>('save_download_file', { filename: safeName, bytes: arr });
  }

  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = safeName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
  return safeName;
}

export async function syncMinimizeToTray(enabled: boolean) {
  if (!isTauri) return;
  await invoke('set_minimize_to_tray', { enabled });
}

export async function syncPotatoState(enabled: boolean) {
  if (!isTauri) return;
  await invoke('set_potato_mode_state', { enabled });
}

export async function quitApp() {
  if (!isTauri) return;
  await invoke('quit_app');
}

// === SQLite + FTS5 Local Cache (user_id isolated on shared PCs) ===
export async function dbUpsertMessages(items: CachedMessageDto[], userId?: string | null): Promise<number> {
  if (!isTauri || items.length === 0) return 0;
  const scoped = userId ? items.map((m) => ({ ...m, user_id: m.user_id ?? userId })) : items;
  return invoke<number>('db_upsert_messages', { items: scoped });
}

export async function dbGetMessages(
  channelId: string,
  beforeTs: number | null,
  limit = 80,
  userId?: string | null,
): Promise<CachedMessageDto[]> {
  if (!isTauri) return [];
  return invoke<CachedMessageDto[]>('db_get_messages', { channelId, beforeTs, limit, userId: userId ?? null });
}

export async function dbSearchMessages(
  channelId: string | null,
  query: string,
  limit = 25,
  userId?: string | null,
): Promise<CachedMessageDto[]> {
  if (!isTauri) return [];
  return invoke<CachedMessageDto[]>('db_search_messages', { channelId, query, limit, userId: userId ?? null });
}

export async function dbDeleteMessage(id: string, userId?: string | null): Promise<number> {
  if (!isTauri) return 0;
  return invoke<number>('db_delete_message', { id, userId: userId ?? null });
}

export async function getStorageSummary(): Promise<StorageSummaryDto | null> {
  if (!isTauri) return null;
  return invoke<StorageSummaryDto>('storage_summary');
}

export async function clearLocalCaches(): Promise<number> {
  if (!isTauri) return 0;
  return invoke<number>('clear_local_caches');
}

// === Bookmarks / Quick Notes ===
export async function dbUpsertBookmark(row: BookmarkDto, userId?: string | null): Promise<void> {
  if (!isTauri) return;
  const scoped = userId ? { ...row, user_id: row.user_id ?? userId } : row;
  await invoke('db_upsert_bookmark', { row: scoped });
}

export async function dbListBookmarks(userId?: string | null): Promise<BookmarkDto[]> {
  if (!isTauri) return [];
  return invoke<BookmarkDto[]>('db_list_bookmarks', { userId: userId ?? null });
}

export async function dbDeleteBookmark(id: string, userId?: string | null): Promise<void> {
  if (!isTauri) return;
  await invoke('db_delete_bookmark', { id, userId: userId ?? null });
}

// === Live Process RAM/CPU HUD ===
export async function getProcessTelemetry(): Promise<TelemetryDto | null> {
  if (!isTauri) return null;
  try {
    return await invoke<TelemetryDto>('get_process_telemetry');
  } catch {
    return null;
  }
}

// === Zero-dependency TCP Ping Probe ===
export async function probePingMs(host: string, port = 443): Promise<number | null> {
  if (!isTauri) return null;
  try {
    return await invoke<number>('probe_ping_ms', { host, port });
  } catch {
    return null;
  }
}

// === Global Hotkeys (PTT / Mute / Deafen) ===
export async function setGlobalHotkeys(pttKey: string, muteKey: string, deafenKey: string): Promise<void> {
  if (!isTauri) return;
  await invoke('set_global_hotkeys', { pttKey, muteKey, deafenKey });
}

export async function clearGlobalHotkeys(): Promise<void> {
  if (!isTauri) return;
  await invoke('clear_global_hotkeys');
}

// === Native OS Toast Notification ===
export async function sendNativeNotification(title: string, body: string): Promise<void> {
  if (!isTauri) return;
  try {
    await invoke('send_native_notification', { title, body });
  } catch {
    // Graceful no-op if OS notification denied
  }
}

// === Native Taskbar Flash & Fallback Attention Chime ===
export async function flashTaskbar(critical = false): Promise<void> {
  if (!isTauri) return;
  try {
    await invoke('flash_taskbar', { critical });
  } catch {
    // Graceful no-op if unavailable
  }
}

export async function clearTaskbarFlash(): Promise<void> {
  if (!isTauri) return;
  try {
    await invoke('clear_taskbar_flash');
  } catch {
    // Graceful no-op if unavailable
  }
}

export async function nativeAttentionBeep(): Promise<void> {
  if (!isTauri) return;
  try {
    await invoke('native_attention_beep');
  } catch {
    // Graceful no-op if unavailable
  }
}

// === Autostart (OFF by default) ===
export async function getAutostartEnabled(): Promise<boolean> {
  if (!isTauri) return false;
  try {
    return await autostartIsEnabled();
  } catch {
    return false;
  }
}

export async function setAutostartEnabled(enabled: boolean): Promise<void> {
  if (!isTauri) return;
  if (enabled) await autostartEnable();
  else await autostartDisable();
}

// === Safe External URL Opener (http/https allowlist only) ===
export async function openSafeUrl(raw: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
  if (isTauri) {
    try {
      await openUrl(parsed.toString());
      return;
    } catch (err) {
      console.warn('[LiteCord] Tauri openUrl failed, falling back to window.open:', err);
    }
  }
  window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
}

// === Tauri Event Listeners ===
export async function onTrayTogglePotato(cb: () => void): Promise<UnlistenFn | null> {
  if (!isTauri) return null;
  return listen('litecord://toggle-potato', () => cb());
}

export async function onHotkeyToggleMute(cb: () => void): Promise<UnlistenFn | null> {
  if (!isTauri) return null;
  return listen('litecord://toggle-mute', () => cb());
}

export async function onHotkeyToggleDeafen(cb: () => void): Promise<UnlistenFn | null> {
  if (!isTauri) return null;
  return listen('litecord://toggle-deafen', () => cb());
}

export async function onPttState(cb: (pressed: boolean) => void): Promise<UnlistenFn | null> {
  if (!isTauri) return null;
  return listen<boolean>('litecord://ptt-state', (e) => cb(Boolean(e.payload)));
}

export async function onSleepState(cb: (sleeping: boolean) => void): Promise<UnlistenFn | null> {
  if (!isTauri) return null;
  return listen<boolean>('litecord://sleep-state', (e) => cb(Boolean(e.payload)));
}

export async function listenDeepLinks(cb: (url: string) => void): Promise<UnlistenFn | null> {
  if (!isTauri) return null;
  return listen<string>('litecord://deep-link', (e) => {
    if (typeof e.payload === 'string' && e.payload.startsWith('litecord://')) {
      cb(e.payload);
    }
  });
}

export async function allowWebviewMediaPermissions(): Promise<string | null> {
  if (!isTauri) return null;
  try {
    return await invoke<string>('allow_webview_media_permissions');
  } catch {
    return null;
  }
}

export async function openWindowsMicSettings(): Promise<boolean> {
  if (!isTauri) return false;
  try {
    await invoke('open_windows_mic_settings');
    return true;
  } catch {
    return false;
  }
}

export async function openWindowsSoundSettings(): Promise<boolean> {
  if (!isTauri) return false;
  try {
    await invoke('open_windows_sound_settings');
    return true;
  } catch {
    return false;
  }
}

// === Rich-Mode-Only Transparent Click-Through In-Game Overlay ===
export async function setOverlayEnabled(enabled: boolean): Promise<void> {
  if (!isTauri) return;
  try {
    await invoke('overlay_set_enabled', { enabled });
  } catch {
    // Non-fatal if OS/platform does not support transparent overlay windows
  }
}

export async function pushOverlayState(payload: {
  channelName: string;
  opacity?: number;
  participants: Array<{
    id: string;
    name: string;
    initials: string;
    avatarUrl?: string | null;
    avatarColor?: string;
    speaking?: boolean;
    muted?: boolean;
    deafened?: boolean;
    streaming?: boolean;
    watching?: boolean;
  }>;
}): Promise<void> {
  if (!isTauri) return;
  try {
    await invoke('overlay_push_state', { payload });
  } catch {
    // Ignore when overlay window is closed
  }
}

export async function isForegroundFullscreen(): Promise<boolean> {
  if (!isTauri) return false;
  try {
    const res = await invoke<{ fullscreen_active: boolean }>('is_foreground_fullscreen');
    return Boolean(res?.fullscreen_active);
  } catch {
    return false;
  }
}

export interface ScreenPreviewItemDto {
  id: string;
  label: string;
  width: number;
  height: number;
  primary: boolean;
  thumbnail_data_url: string;
}

export interface AppWindowItemDto {
  pid: number;
  process_name: string;
  title: string;
}

export interface ScreenPreviewSnapshotDto {
  screens: ScreenPreviewItemDto[];
  windows: AppWindowItemDto[];
}

export async function captureScreenPreviews(
  includeThumbnails: boolean,
): Promise<ScreenPreviewSnapshotDto> {
  if (!isTauri) return { screens: [], windows: [] };
  try {
    return await invoke<ScreenPreviewSnapshotDto>('capture_screen_previews', {
      includeThumbnails,
    });
  } catch {
    return { screens: [], windows: [] };
  }
}
