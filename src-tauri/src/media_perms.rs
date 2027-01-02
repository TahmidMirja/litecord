// Windows WebView2 media permission recovery & OS settings launchers.
// Strictly scoped to LiteCord's own local origins — never relaxes permissions for external sites.

#[cfg(windows)]
fn is_allowed_app_origin(origin: &str) -> bool {
    matches!(
        origin,
        "http://tauri.localhost"
            | "https://tauri.localhost"
            | "http://localhost:1420"
            | "http://127.0.0.1:1420"
            | "http://localhost:5173"
            | "http://localhost:4173"
            | "http://127.0.0.1:5173"
            | "http://127.0.0.1:4173"
    )
}

#[cfg(windows)]
fn extract_origin(url: &str) -> Option<String> {
    let scheme_end = url.find("://")?;
    let rest = &url[scheme_end + 3..];
    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let origin = &url[..scheme_end + 3 + authority_end];
    if is_allowed_app_origin(origin) {
        Some(origin.to_string())
    } else {
        None
    }
}

/// Attaches a native WebView2 `PermissionRequested` handler so LiteCord's own
/// local origins never show the Chromium `"tauri.localhost wants to use your microphone"`
/// bar for mic, camera, notifications, or autoplay. External origins are never altered.
pub fn attach_permission_handler(window: &tauri::WebviewWindow) {
    #[cfg(windows)]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2PermissionRequestedEventArgs2,
            ICoreWebView2PermissionRequestedEventArgs3,
            COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY,
            COREWEBVIEW2_PERMISSION_KIND_CAMERA,
            COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
            COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS,
            COREWEBVIEW2_PERMISSION_KIND_UNKNOWN_PERMISSION,
            COREWEBVIEW2_PERMISSION_STATE_ALLOW,
        };
        use webview2_com::{take_pwstr, PermissionRequestedEventHandler};
        use windows_core::{Interface, PWSTR};

        let _ = window.with_webview(|webview| unsafe {
            let Ok(core) = webview.controller().CoreWebView2() else {
                return;
            };
            let handler = PermissionRequestedEventHandler::create(Box::new(|_sender, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let mut uri_ptr = PWSTR::null();
                if args.Uri(&mut uri_ptr).is_err() {
                    return Ok(());
                }
                let uri = take_pwstr(uri_ptr);
                let Some(_origin) = extract_origin(&uri) else {
                    return Ok(());
                };
                let mut kind = COREWEBVIEW2_PERMISSION_KIND_UNKNOWN_PERMISSION;
                if args.PermissionKind(&mut kind).is_err() {
                    return Ok(());
                }
                let should_allow = matches!(
                    kind,
                    COREWEBVIEW2_PERMISSION_KIND_MICROPHONE
                        | COREWEBVIEW2_PERMISSION_KIND_CAMERA
                        | COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS
                        | COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY
                );
                if should_allow {
                    let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
                    if let Ok(args2) = args.cast::<ICoreWebView2PermissionRequestedEventArgs2>() {
                        let _ = args2.SetHandled(true);
                    }
                    if let Ok(args3) = args.cast::<ICoreWebView2PermissionRequestedEventArgs3>() {
                        let _ = args3.SetSavesInProfile(true);
                    }
                }
                Ok(())
            }));
            let mut token: i64 = 0;
            let _ = core.add_PermissionRequested(&handler, &mut token);
        });
    }

    #[cfg(not(windows))]
    {
        let _ = window;
    }
}

#[tauri::command]
pub fn allow_webview_media_permissions(window: tauri::WebviewWindow) -> Result<String, String> {
    #[cfg(windows)]
    {
        use std::sync::mpsc;
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2Profile4, ICoreWebView2_13, COREWEBVIEW2_PERMISSION_KIND_CAMERA,
            COREWEBVIEW2_PERMISSION_KIND_MICROPHONE, COREWEBVIEW2_PERMISSION_STATE_ALLOW,
        };
        use windows_core::{Interface, HSTRING};

        let (tx, rx) = mpsc::channel::<Result<String, String>>();
        let current_url = window.url().map(|u| u.to_string()).unwrap_or_default();
        let target_origin = extract_origin(&current_url)
            .unwrap_or_else(|| "http://tauri.localhost".to_string());

        let origin_list: Vec<String> = {
            let mut v = vec![
                target_origin.clone(),
                "http://tauri.localhost".to_string(),
                "https://tauri.localhost".to_string(),
            ];
            v.sort();
            v.dedup();
            v
        };

        window
            .with_webview(move |webview| {
                let res: Result<String, String> = (|| unsafe {
                    let controller = webview.controller();
                    let core = controller
                        .CoreWebView2()
                        .map_err(|e| format!("CoreWebView2 unavailable: {e}"))?;
                    let core13: ICoreWebView2_13 = core
                        .cast()
                        .map_err(|e| format!("WebView2 runtime too old for Profile API: {e}"))?;
                    let profile = core13
                        .Profile()
                        .map_err(|e| format!("WebView2 Profile unavailable: {e}"))?;
                    let profile4: ICoreWebView2Profile4 = profile
                        .cast()
                        .map_err(|e| format!("WebView2 Profile4 unavailable: {e}"))?;

                    for origin in &origin_list {
                        let w_origin = HSTRING::from(origin.as_str());
                        let _ = profile4.SetPermissionState(
                            COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                            &w_origin,
                            COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                            None,
                        );
                        let _ = profile4.SetPermissionState(
                            COREWEBVIEW2_PERMISSION_KIND_CAMERA,
                            &w_origin,
                            COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                            None,
                        );
                    }
                    Ok(format!(
                        "Allowed microphone and camera permissions for {}",
                        target_origin
                    ))
                })();
                let _ = tx.send(res);
            })
            .map_err(|e| format!("with_webview failed: {e}"))?;

        return rx
            .recv_timeout(std::time::Duration::from_secs(3))
            .map_err(|_| "Timed out updating WebView2 media permissions".to_string())?;
    }

    #[cfg(not(windows))]
    {
        let _ = window;
        Ok("Media permission reset is only required on Windows WebView2.".to_string())
    }
}

#[tauri::command]
pub fn open_windows_mic_settings() -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg("ms-settings:privacy-microphone")
            .spawn()
            .map_err(|e| format!("Could not open Windows Microphone Settings: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("Windows Settings is only available on Windows.".to_string())
    }
}

#[tauri::command]
pub fn open_windows_sound_settings() -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg("ms-settings:sound")
            .spawn()
            .map_err(|e| format!("Could not open Windows Sound Settings: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("Windows Sound Settings is only available on Windows.".to_string())
    }
}
