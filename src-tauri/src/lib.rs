mod db;
mod game_mode;
mod hotkeys;
mod lan;
mod media_cache;
mod media_perms;
mod overlay;
mod ping;
mod screen_preview;
mod telemetry;
mod tray;
mod updater;
mod window_sleep;

use db::{BookmarkRow, CacheStats, CachedMessage, LocalDb, OutboxRow};
use lan::{LanState, LanStatusSnapshot};
use media_cache::MediaCache;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_notification::NotificationExt;
use telemetry::{TelemetrySnapshot, TelemetryState};

pub struct AppPreferences {
    pub minimize_to_tray: AtomicBool,
    pub potato_mode: AtomicBool,
}

impl Default for AppPreferences {
    fn default() -> Self {
        Self {
            minimize_to_tray: AtomicBool::new(true),
            potato_mode: AtomicBool::new(false),
        }
    }
}

#[derive(Serialize)]
struct StorageSummary {
    sqlite_messages: i64,
    sqlite_bytes: u64,
    media_cache_bytes: u64,
    db_path: String,
}

#[tauri::command]
fn set_minimize_to_tray(enabled: bool, state: State<'_, AppPreferences>) {
    state.minimize_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn set_potato_mode_state(enabled: bool, state: State<'_, AppPreferences>) {
    state.potato_mode.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) {
    window_sleep::enter_tray_sleep(&app);
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    hotkeys::unregister_all(&app);
    app.exit(0);
}

#[tauri::command]
fn cmd_win_minimize(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|e| format!("minimize: {e}"))
}

#[tauri::command]
fn cmd_win_toggle_maximize(window: tauri::WebviewWindow) -> Result<bool, String> {
    let currently_max = window.is_maximized().unwrap_or(false);
    if currently_max {
        window.unmaximize().map_err(|e| format!("unmaximize: {e}"))?;
        Ok(false)
    } else {
        window.maximize().map_err(|e| format!("maximize: {e}"))?;
        Ok(true)
    }
}

#[tauri::command]
fn cmd_win_close(app: AppHandle, window: tauri::WebviewWindow, minimize_to_tray: bool) {
    if minimize_to_tray {
        window_sleep::enter_tray_sleep(&app);
    } else {
        hotkeys::unregister_all(&app);
        if window.close().is_err() {
            let _ = window.destroy();
        }
    }
}

#[tauri::command]
fn minimize_window(window: tauri::WebviewWindow) -> Result<(), String> {
    cmd_win_minimize(window)
}

#[tauri::command]
fn toggle_maximize_window(window: tauri::WebviewWindow) -> Result<bool, String> {
    cmd_win_toggle_maximize(window)
}

#[tauri::command]
fn close_window(app: AppHandle, window: tauri::WebviewWindow, minimize_to_tray: bool) {
    cmd_win_close(app, window, minimize_to_tray);
}

#[tauri::command]
async fn copy_image_dib_to_clipboard(dib_bytes: Vec<u8>) -> Result<(), String> {
    const MAX_DIB_BYTES: usize = 64 * 1024 * 1024;
    if dib_bytes.len() < 40 {
        return Err("Invalid image bitmap header.".to_string());
    }
    if dib_bytes.len() > MAX_DIB_BYTES {
        return Err("Image is too large to copy (64 MB limit).".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || write_dib_to_clipboard(&dib_bytes))
        .await
        .map_err(|e| format!("clipboard task: {e}"))?
}

#[cfg(windows)]
fn write_dib_to_clipboard(dib_bytes: &[u8]) -> Result<(), String> {
    use windows_sys::Win32::Foundation::GlobalFree;
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    const CF_DIB: u32 = 8;

    unsafe {
        let mut opened = false;
        for _ in 0..5 {
            if OpenClipboard(std::ptr::null_mut()) != 0 {
                opened = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
        if !opened {
            return Err("Could not open Windows clipboard.".to_string());
        }
        EmptyClipboard();
        let hmem = GlobalAlloc(GMEM_MOVEABLE, dib_bytes.len());
        if hmem.is_null() {
            CloseClipboard();
            return Err("Out of memory allocating clipboard buffer.".to_string());
        }
        let ptr = GlobalLock(hmem) as *mut u8;
        if ptr.is_null() {
            GlobalFree(hmem);
            CloseClipboard();
            return Err("Could not lock clipboard buffer.".to_string());
        }
        std::ptr::copy_nonoverlapping(dib_bytes.as_ptr(), ptr, dib_bytes.len());
        GlobalUnlock(hmem);
        if SetClipboardData(CF_DIB, hmem).is_null() {
            GlobalFree(hmem);
            CloseClipboard();
            return Err("Windows rejected clipboard bitmap.".to_string());
        }
        CloseClipboard();
        Ok(())
    }
}

#[cfg(not(windows))]
fn write_dib_to_clipboard(_dib_bytes: &[u8]) -> Result<(), String> {
    Err("Native DIB clipboard is only supported on Windows.".to_string())
}

fn sanitize_download_name(raw: &str) -> String {
    let leaf = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("download")
        .trim();
    let cleaned: String = leaf
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'))
        .take(140)
        .collect();
    let trimmed = cleaned.trim_matches(['.', ' ']);
    if trimmed.is_empty() {
        "litecord-download".to_string()
    } else {
        trimmed.to_string()
    }
}

#[tauri::command]
async fn save_download_file(app: AppHandle, filename: String, bytes: Vec<u8>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        const MAX_DOWNLOAD_BYTES: usize = 52 * 1024 * 1024;
        if bytes.is_empty() {
            return Err("Empty file data.".to_string());
        }
        if bytes.len() > MAX_DOWNLOAD_BYTES {
            return Err("File exceeds 52 MB download safety limit.".to_string());
        }
        let downloads_dir = app
            .path()
            .download_dir()
            .map_err(|e| format!("downloads folder unavailable: {e}"))?;
        std::fs::create_dir_all(&downloads_dir)
            .map_err(|e| format!("create downloads dir: {e}"))?;

        let safe_name = sanitize_download_name(&filename);
        let mut target = downloads_dir.join(&safe_name);
        if target.exists() {
            let p = std::path::Path::new(&safe_name);
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("download");
            let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("");
            for idx in 1..1000u32 {
                let candidate = if ext.is_empty() {
                    format!("{stem} ({idx})")
                } else {
                    format!("{stem} ({idx}).{ext}")
                };
                let path = downloads_dir.join(candidate);
                if !path.exists() {
                    target = path;
                    break;
                }
            }
        }
        std::fs::write(&target, &bytes).map_err(|e| format!("write file: {e}"))?;
        Ok(target.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("download task: {e}"))?
}

#[tauri::command]
async fn db_upsert_messages(app: AppHandle, items: Vec<CachedMessage>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LocalDb>().upsert_messages(items))
        .await
        .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn db_get_messages(
    app: AppHandle,
    channel_id: String,
    before_ts: Option<i64>,
    limit: i64,
    user_id: Option<String>,
) -> Result<Vec<CachedMessage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<LocalDb>()
            .get_messages(&channel_id, before_ts, limit, user_id.as_deref())
    })
    .await
    .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn db_search_messages(
    app: AppHandle,
    channel_id: Option<String>,
    query: String,
    limit: i64,
    user_id: Option<String>,
) -> Result<Vec<CachedMessage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<LocalDb>()
            .search_fts(channel_id.as_deref(), &query, limit, user_id.as_deref())
    })
    .await
    .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn db_delete_message(
    app: AppHandle,
    id: String,
    user_id: Option<String>,
) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<LocalDb>().delete_message(&id, user_id.as_deref())
    })
    .await
    .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn db_stats(app: AppHandle) -> Result<CacheStats, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LocalDb>().stats())
        .await
        .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn db_upsert_bookmark(app: AppHandle, row: BookmarkRow) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LocalDb>().upsert_bookmark(row))
        .await
        .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn db_outbox_enqueue(app: AppHandle, row: OutboxRow) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LocalDb>().enqueue_outbox(row))
        .await
        .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn db_outbox_list(app: AppHandle, user_id: Option<String>) -> Result<Vec<OutboxRow>, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LocalDb>().list_outbox(user_id.as_deref()))
        .await
        .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn db_outbox_update(
    app: AppHandle,
    key: String,
    content: String,
    user_id: Option<String>,
) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<LocalDb>().update_outbox_content(&key, &content, user_id.as_deref())
    })
    .await
    .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn db_outbox_remove(
    app: AppHandle,
    key: String,
    user_id: Option<String>,
) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<LocalDb>().remove_outbox(&key, user_id.as_deref())
    })
    .await
    .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn db_list_bookmarks(app: AppHandle, user_id: Option<String>) -> Result<Vec<BookmarkRow>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<LocalDb>().list_bookmarks(user_id.as_deref())
    })
    .await
    .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn db_delete_bookmark(app: AppHandle, id: String, user_id: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<LocalDb>().delete_bookmark(&id, user_id.as_deref())
    })
    .await
    .map_err(|e| format!("db task: {e}"))?
}

#[tauri::command]
async fn get_process_telemetry(app: AppHandle) -> Result<TelemetrySnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || telemetry::sample(&app.state::<TelemetryState>()))
        .await
        .map_err(|e| format!("telemetry task: {e}"))
}

#[tauri::command]
async fn storage_summary(app: AppHandle) -> Result<StorageSummary, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let s = app.state::<LocalDb>().stats()?;
        Ok(StorageSummary {
            sqlite_messages: s.message_count,
            sqlite_bytes: s.db_size_bytes,
            media_cache_bytes: app.state::<MediaCache>().size_bytes(),
            db_path: s.db_path,
        })
    })
    .await
    .map_err(|e| format!("storage task: {e}"))?
}

#[tauri::command]
async fn clear_local_caches(app: AppHandle) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<LocalDb>().clear_all()?;
        app.state::<MediaCache>().clear()
    })
    .await
    .map_err(|e| format!("clear cache task: {e}"))?
}

#[tauri::command]
async fn cache_media_blob(app: AppHandle, key: String, bytes: Vec<u8>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<MediaCache>().put(&key, &bytes))
        .await
        .map_err(|e| format!("cache blob task: {e}"))?
}

#[tauri::command]
async fn get_cached_media_blob(app: AppHandle, key: String) -> Result<Option<Vec<u8>>, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<MediaCache>().get(&key))
        .await
        .map_err(|e| format!("read cached blob task: {e}"))?
}

#[tauri::command]
async fn has_cached_media_blob(app: AppHandle, key: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<MediaCache>().has(&key))
        .await
        .map_err(|e| format!("check cached blob task: {e}"))
}

#[tauri::command]
async fn remove_cached_media_blob(app: AppHandle, key: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<MediaCache>().remove(&key))
        .await
        .map_err(|e| format!("remove cached blob task: {e}"))?
}

#[tauri::command]
async fn lan_start(app: AppHandle, display_name: String, pin: String) -> Result<LanStatusSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LanState>().start(display_name, pin))
        .await
        .map_err(|e| format!("lan start task: {e}"))?
}

#[tauri::command]
async fn lan_stop(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<LanState>().stop();
    })
    .await
    .map_err(|e| format!("lan stop task: {e}"))
}

#[tauri::command]
async fn lan_status(app: AppHandle) -> Result<LanStatusSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LanState>().status())
        .await
        .map_err(|e| format!("lan status task: {e}"))?
}

#[tauri::command]
async fn lan_request_pair(app: AppHandle, peer_ip: String, peer_port: u16, pin: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LanState>().request_pair(peer_ip, peer_port, pin))
        .await
        .map_err(|e| format!("lan pair task: {e}"))?
}

#[tauri::command]
async fn lan_respond_pair(app: AppHandle, req_id: String, allow: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LanState>().respond_pair(req_id, allow))
        .await
        .map_err(|e| format!("lan respond task: {e}"))?
}

#[tauri::command]
async fn lan_send_chat(app: AppHandle, peer_ip: String, peer_port: u16, pin: String, text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LanState>().send_chat(peer_ip, peer_port, pin, text))
        .await
        .map_err(|e| format!("lan chat task: {e}"))?
}

#[tauri::command]
async fn lan_send_file(app: AppHandle, peer_ip: String, peer_port: u16, pin: String, filename: String, bytes: Vec<u8>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LanState>().send_file(peer_ip, peer_port, pin, filename, bytes))
        .await
        .map_err(|e| format!("lan file task: {e}"))?
}

#[tauri::command]
async fn lan_clear_messages(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<LanState>().clear_messages())
        .await
        .map_err(|e| format!("lan clear task: {e}"))?
}

#[tauri::command]
async fn lan_open_drops_dir(app: AppHandle) -> Result<String, String> {
    let app_clone = app.clone();
    let dir = tauri::async_runtime::spawn_blocking(move || {
        let d = app_clone.state::<LanState>().drops_dir();
        let _ = std::fs::create_dir_all(&d);
        d
    })
    .await
    .map_err(|e| format!("lan drops dir task: {e}"))?;
    let path_str = dir.to_string_lossy().into_owned();
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(&path_str)
            .spawn()
            .map_err(|e| format!("open drops folder: {e}"))?;
    }
    #[cfg(not(windows))]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .open_path(&path_str, None::<&str>)
            .map_err(|e| format!("open drops folder: {e}"))?;
    }
    Ok(path_str)
}

#[tauri::command]
async fn probe_ping_ms(host: String, port: u16) -> Result<u64, String> {
    // CRITICAL: Run DNS + TCP handshake OFF the main UI thread so slow/offline networks
    // can NEVER freeze Windows window controls (Close / Minimize / Maximize / Settings).
    tauri::async_runtime::spawn_blocking(move || ping::probe_tcp_rtt(&host, port))
        .await
        .map_err(|e| format!("ping task: {e}"))?
}

#[tauri::command]
async fn load_server_config(app: AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = app.path().app_data_dir().map_err(|e| format!("app_data_dir: {e}"))?;
        let path = dir.join("server_config.json");
        if !path.exists() {
            return Ok(None);
        }
        let meta = std::fs::metadata(&path).map_err(|e| format!("stat server_config: {e}"))?;
        if meta.len() > 8192 {
            return Err("server_config.json exceeds size cap".to_string());
        }
        std::fs::read_to_string(&path).map(Some).map_err(|e| format!("read server_config: {e}"))
    })
    .await
    .map_err(|e| format!("load config task: {e}"))?
}

#[tauri::command]
async fn save_server_config(app: AppHandle, json: String) -> Result<(), String> {
    if json.len() > 8192 {
        return Err("server config exceeds 8 KB cap".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let dir = app.path().app_data_dir().map_err(|e| format!("app_data_dir: {e}"))?;
        std::fs::create_dir_all(&dir).map_err(|e| format!("create app_data_dir: {e}"))?;
        let path = dir.join("server_config.json");
        std::fs::write(&path, json).map_err(|e| format!("write server_config: {e}"))
    })
    .await
    .map_err(|e| format!("save config task: {e}"))?
}

#[tauri::command]
async fn clear_server_config(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = app.path().app_data_dir().map_err(|e| format!("app_data_dir: {e}"))?;
        let path = dir.join("server_config.json");
        if path.exists() {
            std::fs::remove_file(&path).map_err(|e| format!("remove server_config: {e}"))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("clear config task: {e}"))?
}

#[tauri::command]
fn set_global_hotkeys(
    app: AppHandle,
    ptt_key: String,
    mute_key: String,
    deafen_key: String,
) -> Result<(), String> {
    hotkeys::register_hotkeys(&app, &ptt_key, &mute_key, &deafen_key)
}

#[tauri::command]
fn clear_global_hotkeys(app: AppHandle) {
    hotkeys::unregister_all(&app);
}

#[tauri::command]
fn send_native_notification(app: AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification()
        .builder()
        .title(&title)
        .body(&body)
        .show()
        .map_err(|e| format!("notification: {e}"))
}

#[tauri::command]
fn flash_taskbar(window: tauri::WebviewWindow, critical: bool) {
    let attention = if critical {
        tauri::UserAttentionType::Critical
    } else {
        tauri::UserAttentionType::Informational
    };
    let _ = window.request_user_attention(Some(attention));
}

#[tauri::command]
fn clear_taskbar_flash(window: tauri::WebviewWindow) {
    let _ = window.request_user_attention(None);
}

#[tauri::command]
fn native_attention_beep() {
    #[cfg(windows)]
    unsafe {
        let _ = windows_sys::Win32::System::Diagnostics::Debug::MessageBeep(
            windows_sys::Win32::UI::WindowsAndMessaging::MB_ICONASTERISK,
        );
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            window_sleep::wake_from_tray(app);
            for arg in args.into_iter().skip(1) {
                if arg.starts_with("litecord://") {
                    let _ = app.emit("litecord://deep-link", arg);
                }
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AppPreferences::default())
        .manage(TelemetryState::default())
        .manage(updater::UpdaterCache::default())
        .setup(|app| {
            let app_data = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("resolve app_data_dir: {e}"))?;
            let local_db = LocalDb::open(app_data.clone())?;
            let media_cache = MediaCache::open(app_data.clone())?;
            let lan_state = LanState::new(app_data);
            app.manage(local_db);
            app.manage(media_cache);
            app.manage(lan_state);
            tray::setup_tray(app.handle())?;

            if let Some(main_window) = app.get_webview_window("main") {
                media_perms::attach_permission_handler(&main_window);
                let _ = main_window.set_background_color(Some(tauri::window::Color(17, 19, 23, 255)));
                let _ = main_window.unminimize();
                let _ = main_window.show();
                let _ = main_window.set_focus();
            }

            let dl_handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                let urls: Vec<String> = event
                    .urls()
                    .into_iter()
                    .filter(|u| u.scheme() == "litecord")
                    .map(|u| u.to_string())
                    .collect();
                if !urls.is_empty() {
                    window_sleep::wake_from_tray(&dl_handle);
                    for url in urls {
                        let _ = dl_handle.emit("litecord://deep-link", url);
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // Strictly scope tray-hide interception to the "main" window!
            // Without this guard, closing "overlay" prevents close and hides the entire app to tray.
            if window.label() != "main" {
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppPreferences>();
                if state.minimize_to_tray.load(Ordering::Relaxed) {
                    api.prevent_close();
                    window_sleep::enter_tray_sleep(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            set_minimize_to_tray,
            set_potato_mode_state,
            hide_to_tray,
            quit_app,
            cmd_win_minimize,
            cmd_win_toggle_maximize,
            cmd_win_close,
            minimize_window,
            toggle_maximize_window,
            close_window,
            copy_image_dib_to_clipboard,
            save_download_file,
            db_upsert_messages,
            db_get_messages,
            db_search_messages,
            db_delete_message,
            db_stats,
            db_upsert_bookmark,
            db_list_bookmarks,
            db_delete_bookmark,
            db_outbox_enqueue,
            db_outbox_list,
            db_outbox_update,
            db_outbox_remove,
            get_process_telemetry,
            storage_summary,
            clear_local_caches,
            cache_media_blob,
            get_cached_media_blob,
            has_cached_media_blob,
            remove_cached_media_blob,
            lan_start,
            lan_stop,
            lan_status,
            lan_request_pair,
            lan_respond_pair,
            lan_send_chat,
            lan_send_file,
            lan_clear_messages,
            lan_open_drops_dir,
            probe_ping_ms,
            load_server_config,
            save_server_config,
            clear_server_config,
            set_global_hotkeys,
            clear_global_hotkeys,
            send_native_notification,
            flash_taskbar,
            clear_taskbar_flash,
            native_attention_beep,
            media_perms::allow_webview_media_permissions,
            media_perms::open_windows_mic_settings,
            overlay::overlay_set_enabled,
            overlay::overlay_push_state,
            game_mode::is_foreground_fullscreen,
            game_mode::get_active_game,
            screen_preview::capture_screen_previews,
            media_perms::open_windows_sound_settings,
            updater::updater_get_status,
            updater::updater_check,
            updater::updater_download_and_install,
            updater::updater_restart,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LiteCord");
}
