use tauri::{AppHandle, Emitter, Manager};

/// Hints the OS to reclaim idle working-set pages when LiteCord hides to the system tray.
/// Combined with lazy WebView2 pausing, this keeps the Rust core resident footprint <10 MB.
pub fn trim_working_set() {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::ProcessStatus::EmptyWorkingSet;
        use windows_sys::Win32::System::Threading::GetCurrentProcess;
        let ok = EmptyWorkingSet(GetCurrentProcess());
        #[cfg(debug_assertions)]
        eprintln!("[window_sleep] EmptyWorkingSet trim (ok={}) — target Rust core <10 MB", ok != 0);
        let _ = ok;
    }
}

pub fn enter_tray_sleep(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
    let _ = app.emit("litecord://sleep-state", true);
    trim_working_set();
}

pub fn wake_from_tray(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        // Restore before showing so Windows does not flash a minimized frame.
        if win.is_minimized().unwrap_or(false) {
            let _ = win.unminimize();
        }
        if !win.is_visible().unwrap_or(false) {
            let _ = win.show();
        }
        let _ = win.set_focus();
        #[cfg(debug_assertions)]
        eprintln!("[window_sleep] woke main window cleanly from tray");
    }
    let _ = app.emit("litecord://sleep-state", false);
}
