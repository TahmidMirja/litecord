// Lightweight, anti-cheat-safe transparent click-through In-Game Voice Overlay (Windows/Desktop).
// Created lazily ONLY when enabled in Rich Mode (zero RAM/CPU overhead when off or in Potato Mode).

use serde_json::Value;
use tauri::{window::Color, AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const OVERLAY_LABEL: &str = "overlay";

#[tauri::command]
pub async fn overlay_set_enabled(app: AppHandle, enabled: bool) -> Result<(), String> {
    if !enabled {
        if let Some(win) = app.get_webview_window(OVERLAY_LABEL) {
            let _ = win.destroy();
        }
        return Ok(());
    }

    if app.get_webview_window(OVERLAY_LABEL).is_some() {
        return Ok(());
    }

    // Async command guarantees WebView2 creation on Windows NEVER deadlocks the main UI thread!
    let win = WebviewWindowBuilder::new(
        &app,
        OVERLAY_LABEL,
        WebviewUrl::App("index.html#/overlay".into()),
    )
    .title("LiteCord Overlay")
    .inner_size(260.0, 360.0)
    .position(16.0, 16.0)
    .transparent(true)
    .background_color(Color(0, 0, 0, 0))
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .focused(false)
    .shadow(false)
    .visible(false)
    .build()
    .map_err(|e| e.to_string())?;

    let _ = win.set_ignore_cursor_events(true);
    Ok(())
}

#[tauri::command]
pub async fn overlay_push_state(app: AppHandle, payload: Value) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(OVERLAY_LABEL) {
        let has_participants = payload
            .get("participants")
            .and_then(|v| v.as_array())
            .map(|a| !a.is_empty())
            .unwrap_or(false);
        let currently_visible = win.is_visible().unwrap_or(false);
        if has_participants && !currently_visible {
            let _ = win.set_ignore_cursor_events(true);
            let _ = win.show();
        } else if !has_participants && currently_visible {
            let _ = win.hide();
        }
        win.emit("litecord://overlay-state", payload)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
