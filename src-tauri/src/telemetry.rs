// Zero-dependency process RAM & CPU telemetry for LiteCord's live topbar HUD pill.
use serde::Serialize;
use std::sync::Mutex;
use std::time::Instant;

#[derive(Debug, Clone, Serialize)]
pub struct TelemetrySnapshot {
    pub ram_private_mb: f64,
    pub ram_ws_mb: f64,
    pub cpu_pct: f64,
}

pub struct TelemetryState {
    prev_cpu_100ns: Mutex<(u64, Instant)>,
}

impl Default for TelemetryState {
    fn default() -> Self {
        Self {
            prev_cpu_100ns: Mutex::new((read_process_cpu_100ns(), Instant::now())),
        }
    }
}

#[cfg(windows)]
fn read_process_cpu_100ns() -> u64 {
    use windows_sys::Win32::Foundation::FILETIME;
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
    unsafe {
        let mut create = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
        let mut exit = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
        let mut kernel = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
        let mut user = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
        if GetProcessTimes(GetCurrentProcess(), &mut create, &mut exit, &mut kernel, &mut user) != 0 {
            let k = ((kernel.dwHighDateTime as u64) << 32) | (kernel.dwLowDateTime as u64);
            let u = ((user.dwHighDateTime as u64) << 32) | (user.dwLowDateTime as u64);
            return k.saturating_add(u);
        }
    }
    0
}

#[cfg(not(windows))]
fn read_process_cpu_100ns() -> u64 {
    0
}

#[cfg(windows)]
fn read_memory_mb() -> (f64, f64) {
    use std::mem::size_of;
    use windows_sys::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX};
    use windows_sys::Win32::System::Threading::GetCurrentProcess;
    unsafe {
        let mut pmc = std::mem::zeroed::<PROCESS_MEMORY_COUNTERS_EX>();
        pmc.cb = size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
        if GetProcessMemoryInfo(
            GetCurrentProcess(),
            &mut pmc as *mut _ as *mut _,
            size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32,
        ) != 0
        {
            let priv_mb = (pmc.PrivateUsage as f64) / (1024.0 * 1024.0);
            let ws_mb = (pmc.WorkingSetSize as f64) / (1024.0 * 1024.0);
            return (priv_mb, ws_mb);
        }
    }
    (0.0, 0.0)
}

#[cfg(not(windows))]
fn read_memory_mb() -> (f64, f64) {
    (0.0, 0.0)
}

pub fn sample(state: &TelemetryState) -> TelemetrySnapshot {
    let (priv_mb, ws_mb) = read_memory_mb();
    let now_cpu = read_process_cpu_100ns();
    let now = Instant::now();
    let cpus = std::thread::available_parallelism().map(|n| n.get() as f64).unwrap_or(1.0);

    let mut cpu_pct = 0.0;
    if let Ok(mut guard) = state.prev_cpu_100ns.lock() {
        let (prev_cpu, prev_time) = *guard;
        let elapsed_ms = now.duration_since(prev_time).as_secs_f64() * 1000.0;
        if elapsed_ms >= 200.0 {
            let delta_ms = (now_cpu.saturating_sub(prev_cpu) as f64) / 10_000.0;
            cpu_pct = ((delta_ms / elapsed_ms) / cpus * 100.0).clamp(0.0, 100.0);
            *guard = (now_cpu, now);
        }
    }

    TelemetrySnapshot {
        ram_private_mb: (priv_mb * 10.0).round() / 10.0,
        ram_ws_mb: (ws_mb * 10.0).round() / 10.0,
        cpu_pct: (cpu_pct * 10.0).round() / 10.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_cpu_and_ram_stay_within_bounds() {
        let state = TelemetryState::default();
        let initial = sample(&state);
        assert!(initial.cpu_pct.is_finite());
        assert!((0.0..=100.0).contains(&initial.cpu_pct), "cpu_pct out of bounds: {}", initial.cpu_pct);
        assert!(initial.ram_private_mb.is_finite() && initial.ram_private_mb >= 0.0);
        assert!(initial.ram_ws_mb.is_finite() && initial.ram_ws_mb >= 0.0);

        std::thread::sleep(std::time::Duration::from_millis(220));
        let mut sink = 0u64;
        for i in 0..50_000 {
            sink = sink.wrapping_add(i);
        }
        std::hint::black_box(sink);

        let after = sample(&state);
        assert!(after.cpu_pct.is_finite());
        assert!((0.0..=100.0).contains(&after.cpu_pct), "cpu_pct out of bounds: {}", after.cpu_pct);
        assert!(after.ram_private_mb.is_finite() && after.ram_private_mb >= 0.0);
        assert!(after.ram_ws_mb.is_finite() && after.ram_ws_mb >= 0.0);
    }
}
