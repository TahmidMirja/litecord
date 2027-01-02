// Lightweight Win32 fullscreen game/app detector for Auto "Game Mode".
// Uses existing windows-sys imports only (0 extra crates, <1us call, 0% idle CPU).

#[derive(serde::Serialize)]
pub struct FullscreenCheckResult {
    pub fullscreen_active: bool,
}

#[tauri::command]
pub fn is_foreground_fullscreen() -> FullscreenCheckResult {
    #[cfg(target_os = "windows")]
    {
        FullscreenCheckResult {
            fullscreen_active: detect_windows_fullscreen(),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        FullscreenCheckResult {
            fullscreen_active: false,
        }
    }
}

#[tauri::command]
pub fn get_active_game() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        detect_active_game_title()
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

#[cfg(target_os = "windows")]
fn detect_active_game_title() -> Option<String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetDesktopWindow, GetForegroundWindow, GetShellWindow, GetWindowTextW,
        GetWindowThreadProcessId,
    };

    let fg = unsafe { GetForegroundWindow() };
    if fg.is_null() {
        return None;
    }
    if fg == unsafe { GetDesktopWindow() } || fg == unsafe { GetShellWindow() } {
        return None;
    }
    let mut fg_pid: u32 = 0;
    unsafe { GetWindowThreadProcessId(fg, &mut fg_pid) };
    if fg_pid == std::process::id() {
        return None;
    }

    let mut buf = [0u16; 256];
    let len = unsafe { GetWindowTextW(fg, buf.as_mut_ptr(), buf.len() as i32) };
    if len <= 0 {
        return None;
    }
    let title = String::from_utf16_lossy(&buf[..len as usize]);
    let lower = title.to_ascii_lowercase();

    // Known game title matching (privacy-safe: NEVER sends non-game window titles like browser tabs or docs!)
    const KNOWN_GAMES: &[(&str, &str)] = &[
        ("minecraft", "Minecraft"),
        ("valorant", "VALORANT"),
        ("roblox", "Roblox"),
        ("counter-strike 2", "Counter-Strike 2"),
        ("cs2", "Counter-Strike 2"),
        ("grand theft auto v", "GTA V"),
        ("fivem", "FiveM"),
        ("fortnite", "Fortnite"),
        ("dota 2", "Dota 2"),
        ("league of legends", "League of Legends"),
        ("apex legends", "Apex Legends"),
        ("pubg", "PUBG"),
        ("call of duty", "Call of Duty"),
        ("elden ring", "Elden Ring"),
        ("genshin impact", "Genshin Impact"),
        ("rocket league", "Rocket League"),
        ("among us", "Among Us"),
        ("terraria", "Terraria"),
        ("stardew valley", "Stardew Valley"),
        ("euro truck simulator 2", "Euro Truck Simulator 2"),
        ("cyberpunk 2077", "Cyberpunk 2077"),
        ("overwatch", "Overwatch 2"),
        ("ea sports fc", "EA SPORTS FC"),
        ("phasmophobia", "Phasmophobia"),
        ("rust", "Rust"),
    ];
    for (needle, label) in KNOWN_GAMES {
        if lower.contains(needle) {
            return Some((*label).to_string());
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn detect_windows_fullscreen() -> bool {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetDesktopWindow, GetForegroundWindow, GetShellWindow, GetSystemMetrics, GetWindowRect,
        GetWindowThreadProcessId, SM_CXSCREEN, SM_CYSCREEN,
    };

    unsafe {
        let fg = GetForegroundWindow();
        if fg.is_null() {
            return false;
        }
        // Ignore desktop and shell taskbar
        if fg == GetDesktopWindow() || fg == GetShellWindow() {
            return false;
        }
        // Ignore LiteCord itself when focused
        let mut fg_pid: u32 = 0;
        GetWindowThreadProcessId(fg, &mut fg_pid);
        if fg_pid == std::process::id() {
            return false;
        }

        let mut rect = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        if GetWindowRect(fg, &mut rect) == 0 {
            return false;
        }

        let screen_w = GetSystemMetrics(SM_CXSCREEN);
        let screen_h = GetSystemMetrics(SM_CYSCREEN);
        if screen_w <= 0 || screen_h <= 0 {
            return false;
        }

        let w = rect.right - rect.left;
        let h = rect.bottom - rect.top;
        // Fullscreen / borderless game matches or slightly exceeds screen dimensions
        w >= screen_w && h >= screen_h && rect.left <= 0 && rect.top <= 0
    }
}
