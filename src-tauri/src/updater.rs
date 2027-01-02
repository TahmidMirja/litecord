// Graceful auto-updater commands backed by tauri-plugin-updater v2.
//
// Pubkey setup note:
// `src-tauri/tauri.conf.json` leaves `plugins.updater.pubkey` empty until a
// maintainer generates a signing keypair via `npx tauri signer generate` and
// pastes the public key string into `plugins.updater.pubkey`. While empty,
// `updater_check` cleanly reports `status: "unconfigured"` instead of failing.
use serde::Serialize;
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

const CHECK_TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Default)]
pub struct UpdaterCache {
    pending: Mutex<Option<Update>>,
    downloading: AtomicBool,
}

struct BusyGuard<'a>(&'a AtomicBool);
impl Drop for BusyGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdaterStatus {
    pub configured: bool,
    pub current_version: String,
    pub endpoint: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResponse {
    pub status: &'static str,
    pub current_version: String,
    pub version: Option<String>,
    pub body: Option<String>,
    pub date: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "event", content = "data", rename_all = "lowercase")]
pub enum UpdateProgressEvent {
    Started {
        content_length: Option<u64>,
    },
    Progress {
        downloaded_bytes: u64,
        total_bytes: Option<u64>,
        percent: Option<f64>,
    },
    Installing,
    Finished,
}

fn inspect_updater_config(config: Option<&Value>) -> (bool, Option<String>, Option<String>) {
    let Some(cfg) = config.and_then(|v| v.as_object()) else {
        return (
            false,
            None,
            Some("Updater plugin configuration is missing in tauri.conf.json.".to_string()),
        );
    };

    let endpoint = cfg
        .get("endpoints")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.iter().find_map(|item| item.as_str()))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    if endpoint.is_none() {
        return (
            false,
            None,
            Some("No update endpoint URL is configured in tauri.conf.json.".to_string()),
        );
    }

    let pubkey = cfg
        .get("pubkey")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");

    if pubkey.is_empty() {
        return (
            false,
            endpoint,
            Some(
                "Auto-updates require a Tauri minisign public key in src-tauri/tauri.conf.json (plugins.updater.pubkey)."
                    .to_string(),
            ),
        );
    }

    (true, endpoint, None)
}

fn classify_error_message(raw: &str) -> (&'static str, String) {
    let lower = raw.to_lowercase();
    if lower.contains("release json")
        || lower.contains("404")
        || lower.contains("not found")
        || lower.contains("no endpoints")
        || lower.contains("pubkey")
        || lower.contains("public key")
    {
        let msg = if lower.contains("release json") || lower.contains("404") || lower.contains("not found") {
            "Running the latest local build (no signed GitHub Release published yet).".to_string()
        } else {
            "Auto-updates are not configured in this build yet.".to_string()
        };
        return ("unconfigured", msg);
    }

    if lower.contains("dns")
        || lower.contains("connect")
        || lower.contains("timed out")
        || lower.contains("timeout")
        || lower.contains("network")
        || lower.contains("error sending request")
    {
        return (
            "offline",
            "Could not reach the update server while offline.".to_string(),
        );
    }

    ("error", raw.to_string())
}

fn classify_updater_error(err: &tauri_plugin_updater::Error) -> (&'static str, String) {
    match err {
        tauri_plugin_updater::Error::EmptyEndpoints => (
            "unconfigured",
            "No update endpoint URL is configured.".to_string(),
        ),
        tauri_plugin_updater::Error::ReleaseNotFound => (
            "unconfigured",
            "Running the latest local build (no signed GitHub Release published yet).".to_string(),
        ),
        tauri_plugin_updater::Error::TargetNotFound(_)
        | tauri_plugin_updater::Error::TargetsNotFound(_) => (
            "unconfigured",
            "No update artifact is published for this platform yet.".to_string(),
        ),
        tauri_plugin_updater::Error::Reqwest(req_err) => {
            if let Some(status) = req_err.status() {
                if status.as_u16() == 404 {
                    return (
                        "unconfigured",
                        "Running the latest local build (no signed GitHub Release published yet).".to_string(),
                    );
                }
            }
            if req_err.is_connect() || req_err.is_timeout() {
                return (
                    "offline",
                    "Could not reach the update server while offline.".to_string(),
                );
            }
            classify_error_message(&err.to_string())
        }
        other => classify_error_message(&other.to_string()),
    }
}

#[tauri::command]
pub fn updater_get_status(app: AppHandle) -> UpdaterStatus {
    let raw_cfg = app.config().plugins.0.get("updater");
    let (configured, endpoint, reason) = inspect_updater_config(raw_cfg);
    UpdaterStatus {
        configured,
        current_version: app.package_info().version.to_string(),
        endpoint,
        reason,
    }
}

#[tauri::command]
pub async fn updater_check(
    app: AppHandle,
    state: State<'_, UpdaterCache>,
) -> Result<UpdateCheckResponse, String> {
    let current_version = app.package_info().version.to_string();
    let (configured, _endpoint, reason) =
        inspect_updater_config(app.config().plugins.0.get("updater"));

    if !configured {
        return Ok(UpdateCheckResponse {
            status: "unconfigured",
            current_version,
            version: None,
            body: None,
            date: None,
            message: reason,
        });
    }

    let updater = match app.updater_builder().timeout(CHECK_TIMEOUT).build() {
        Ok(u) => u,
        Err(err) => {
            let (status, msg) = classify_updater_error(&err);
            return Ok(UpdateCheckResponse {
                status,
                current_version,
                version: None,
                body: None,
                date: None,
                message: Some(msg),
            });
        }
    };

    // Hard 8-second wall-clock deadline via std::thread timer race (zero hanging DNS/TLS sockets!)
    let (tx, rx) = std::sync::mpsc::channel();
    let timer_tx = tx.clone();
    std::thread::spawn(move || {
        std::thread::sleep(CHECK_TIMEOUT);
        let _ = timer_tx.send(None);
    });
    tauri::async_runtime::spawn(async move {
        let res = updater.check().await;
        let _ = tx.send(Some(res));
    });
    let check_result = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .ok()
        .flatten();

    let Some(outcome) = check_result else {
        return Ok(UpdateCheckResponse {
            status: "offline",
            current_version,
            version: None,
            body: None,
            date: None,
            message: Some("Update server timed out (8s) — please try again.".to_string()),
        });
    };

    match outcome {
        Ok(Some(update)) => {
            let version = update.version.clone();
            let body = update.body.clone();
            let date = update.date.map(|d| d.to_string());
            if let Ok(mut guard) = state.pending.lock() {
                *guard = Some(update);
            }
            Ok(UpdateCheckResponse {
                status: "available",
                current_version,
                version: Some(version),
                body,
                date,
                message: None,
            })
        }
        Ok(None) => {
            if let Ok(mut guard) = state.pending.lock() {
                *guard = None;
            }
            Ok(UpdateCheckResponse {
                status: "up-to-date",
                current_version,
                version: None,
                body: None,
                date: None,
                message: None,
            })
        }
        Err(err) => {
            let (status, msg) = classify_updater_error(&err);
            Ok(UpdateCheckResponse {
                status,
                current_version,
                version: None,
                body: None,
                date: None,
                message: Some(msg),
            })
        }
    }
}

#[tauri::command]
pub async fn updater_download_and_install(
    app: AppHandle,
    state: State<'_, UpdaterCache>,
    on_progress: Channel<UpdateProgressEvent>,
) -> Result<(), String> {
    let (configured, _endpoint, reason) =
        inspect_updater_config(app.config().plugins.0.get("updater"));
    if !configured {
        return Err(reason.unwrap_or_else(|| "Auto-updates are not configured.".to_string()));
    }

    if state
        .downloading
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err("An update download is already in progress.".to_string());
    }
    let _guard = BusyGuard(&state.downloading);

    let pending_update = state.pending.lock().ok().and_then(|mut g| g.take());
    let update = match pending_update {
        Some(u) => u,
        None => {
            let updater = app
                .updater_builder()
                .timeout(CHECK_TIMEOUT)
                .build()
                .map_err(|e| classify_updater_error(&e).1)?;
            updater
                .check()
                .await
                .map_err(|e| classify_updater_error(&e).1)?
                .ok_or_else(|| "No update available.".to_string())?
        }
    };

    let mut started = false;
    let mut downloaded_bytes: u64 = 0;
    let progress_channel = on_progress.clone();
    let finish_channel = on_progress.clone();

    // On Windows NSIS, setting restart_after_install(true) passes the relaunch flag
    // directly to the installer so LiteCord automatically reopens after updating
    // (previously false meant NSIS killed the app before JS could call updater_restart).
    update
        .restart_after_install(true)
        .download_and_install(
            move |chunk_length, content_length| {
                if !started {
                    started = true;
                    let _ = progress_channel.send(UpdateProgressEvent::Started { content_length });
                }
                downloaded_bytes = downloaded_bytes.saturating_add(chunk_length as u64);
                let percent = content_length
                    .filter(|len| *len > 0)
                    .map(|len| ((downloaded_bytes as f64 / len as f64) * 100.0).clamp(0.0, 100.0));
                let _ = progress_channel.send(UpdateProgressEvent::Progress {
                    downloaded_bytes,
                    total_bytes: content_length,
                    percent,
                });
            },
            move || {
                let _ = finish_channel.send(UpdateProgressEvent::Installing);
            },
        )
        .await
        .map_err(|e| classify_updater_error(&e).1)?;

    let _ = on_progress.send(UpdateProgressEvent::Finished);
    Ok(())
}

#[tauri::command]
pub fn updater_restart(app: AppHandle) {
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn config_check_rejects_missing_or_empty_pubkey_and_endpoint() {
        assert!(!inspect_updater_config(None).0);

        let no_endpoint = json!({ "pubkey": "RWT123" });
        assert!(!inspect_updater_config(Some(&no_endpoint)).0);

        let empty_pubkey = json!({
            "endpoints": ["https://github.com/tahmidmirja/litecord/releases/latest/download/latest.json"],
            "pubkey": "   "
        });
        let (ok, endpoint, reason) = inspect_updater_config(Some(&empty_pubkey));
        assert!(!ok);
        assert!(endpoint.is_some());
        assert!(reason.unwrap_or_default().contains("pubkey"));

        let valid = json!({
            "endpoints": ["https://github.com/tahmidmirja/litecord/releases/latest/download/latest.json"],
            "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk="
        });
        assert!(inspect_updater_config(Some(&valid)).0);
    }

    #[test]
    fn error_classifier_maps_expected_states() {
        assert_eq!(classify_error_message("HTTP 404 Not Found").0, "unconfigured");
        assert_eq!(
            classify_error_message("Could not fetch a valid release JSON").0,
            "unconfigured"
        );
        assert_eq!(classify_error_message("request timed out").0, "offline");
        assert_eq!(classify_error_message("invalid signature").0, "error");
    }
}
