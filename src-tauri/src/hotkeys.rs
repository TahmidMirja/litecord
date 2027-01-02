use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub fn register_hotkeys(
    app: &AppHandle,
    ptt_key: &str,
    mute_key: &str,
    deafen_key: &str,
) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let bind = |key: &str, mode: &'static str| -> Result<(), String> {
        let trimmed = key.trim();
        if trimmed.is_empty() {
            return Ok(());
        }
        let shortcut: Shortcut = trimmed
            .parse()
            .map_err(|e| format!("invalid shortcut '{trimmed}': {e}"))?;
        gs.on_shortcut(shortcut, move |app_handle, _sc, event| {
            match mode {
                "ptt" => {
                    let pressed = event.state == ShortcutState::Pressed;
                    let _ = app_handle.emit("litecord://ptt-state", pressed);
                }
                "mute" if event.state == ShortcutState::Pressed => {
                    let _ = app_handle.emit("litecord://toggle-mute", ());
                }
                "deafen" if event.state == ShortcutState::Pressed => {
                    let _ = app_handle.emit("litecord://toggle-deafen", ());
                }
                _ => {}
            }
        })
        .map_err(|e| format!("register '{trimmed}': {e}"))?;
        Ok(())
    };

    bind(ptt_key, "ptt")?;
    bind(mute_key, "mute")?;
    bind(deafen_key, "deafen")?;
    Ok(())
}

pub fn unregister_all(app: &AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}
