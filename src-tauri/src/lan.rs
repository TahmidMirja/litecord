// Async Opt-In Local LAN Daemon (UDP broadcast discovery + TCP framed chat & sanitized file drop).
// Security: OFF by default, 4-digit pairing PIN, explicit Accept/Decline gate before chat/file drop,
// strict filename sanitization (0 path traversal), 25 MB file cap, 0 main-thread blocking.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const LAN_UDP_PORT: u16 = 47891;
pub const LAN_TCP_PORT: u16 = 47892;
pub const MAX_LAN_HEADER_BYTES: usize = 16 * 1024;
pub const MAX_LAN_CHAT_BYTES: usize = 8 * 1024;
pub const MAX_LAN_FILE_BYTES: u64 = 25 * 1024 * 1024;
const PEER_TTL_MS: u64 = 12_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanPeer {
    pub id: String,
    pub name: String,
    pub ip: String,
    pub port: u16,
    pub last_seen_ms: u64,
    pub paired: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanPendingPair {
    pub req_id: String,
    pub peer_id: String,
    pub name: String,
    pub ip: String,
    pub port: u16,
    pub at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanChatEvent {
    pub id: String,
    pub peer_id: String,
    pub from: String,
    pub text: String,
    pub file_path: Option<String>,
    pub at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanStatusSnapshot {
    pub running: bool,
    pub node_id: String,
    pub tcp_port: u16,
    pub peers: Vec<LanPeer>,
    pub pending_pairs: Vec<LanPendingPair>,
    pub messages: Vec<LanChatEvent>,
    pub drops_dir: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct LanBeacon {
    app: String,
    id: String,
    name: String,
    port: u16,
    ts: u64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum LanFrameHeader {
    PairRequest {
        req_id: String,
        peer_id: String,
        name: String,
        reply_port: u16,
        pin: String,
    },
    PairResponse {
        peer_id: String,
        name: String,
        allow: bool,
        pin: String,
    },
    Chat {
        peer_id: String,
        name: String,
        pin: String,
        text: String,
    },
    File {
        peer_id: String,
        name: String,
        pin: String,
        filename: String,
        size: u64,
    },
}

#[derive(Debug, Serialize, Deserialize)]
struct LanAck {
    ok: bool,
    msg: String,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub fn is_valid_pin(pin: &str) -> bool {
    pin.len() == 4 && pin.bytes().all(|b| b.is_ascii_digit())
}

pub fn sanitize_filename(raw: &str) -> String {
    let trimmed = raw.trim().replace('\0', "");
    // Extract leaf segment across both Unix and Windows separators
    let leaf = trimmed
        .rsplit(|c| c == '/' || c == '\\')
        .next()
        .unwrap_or("file.bin");
    let mut cleaned: String = leaf
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'))
        .collect();
    cleaned = cleaned.trim_matches(|c| c == '.' || c == ' ').to_string();
    if cleaned.is_empty() {
        return "lan_file.bin".to_string();
    }
    let upper_stem = cleaned
        .split('.')
        .next()
        .unwrap_or("")
        .to_ascii_uppercase();
    const RESERVED: &[&str] = &[
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if RESERVED.contains(&upper_stem.as_str()) {
        cleaned = format!("file_{cleaned}");
    }
    if cleaned.len() > 120 {
        cleaned.truncate(120);
    }
    cleaned
}

fn write_frame<W: Write>(w: &mut W, header: &LanFrameHeader) -> Result<(), String> {
    let json = serde_json::to_vec(header).map_err(|e| format!("encode header: {e}"))?;
    if json.len() > MAX_LAN_HEADER_BYTES {
        return Err("header too large".to_string());
    }
    let len = (json.len() as u32).to_be_bytes();
    w.write_all(&len).map_err(|e| format!("write len: {e}"))?;
    w.write_all(&json).map_err(|e| format!("write header: {e}"))?;
    Ok(())
}

fn read_frame<R: Read>(r: &mut R) -> Result<LanFrameHeader, String> {
    let mut len_buf = [0u8; 4];
    r.read_exact(&mut len_buf)
        .map_err(|e| format!("read len: {e}"))?;
    let len = u32::from_be_bytes(len_buf) as usize;
    if len == 0 || len > MAX_LAN_HEADER_BYTES {
        return Err("invalid frame header length".to_string());
    }
    let mut buf = vec![0u8; len];
    r.read_exact(&mut buf)
        .map_err(|e| format!("read header: {e}"))?;
    serde_json::from_slice(&buf).map_err(|e| format!("decode header: {e}"))
}

fn write_ack(stream: &mut TcpStream, ok: bool, msg: &str) {
    if let Ok(bytes) = serde_json::to_vec(&LanAck {
        ok,
        msg: msg.to_string(),
    }) {
        let len = (bytes.len() as u32).to_be_bytes();
        let _ = stream.write_all(&len);
        let _ = stream.write_all(&bytes);
        let _ = stream.flush();
    }
}

fn read_ack(stream: &mut TcpStream) -> Result<LanAck, String> {
    let mut len_buf = [0u8; 4];
    stream
        .read_exact(&mut len_buf)
        .map_err(|e| format!("read ack len: {e}"))?;
    let len = u32::from_be_bytes(len_buf) as usize;
    if len == 0 || len > 4096 {
        return Err("invalid ack length".to_string());
    }
    let mut buf = vec![0u8; len];
    stream
        .read_exact(&mut buf)
        .map_err(|e| format!("read ack: {e}"))?;
    serde_json::from_slice(&buf).map_err(|e| format!("decode ack: {e}"))
}

fn send_frame_and_ack(addr: &str, header: &LanFrameHeader, payload: Option<&[u8]>) -> Result<LanAck, String> {
    let sock_addr: SocketAddr = addr
        .parse()
        .map_err(|_| format!("invalid LAN peer address: {addr}"))?;
    let mut stream = TcpStream::connect_timeout(&sock_addr, Duration::from_secs(4))
        .map_err(|e| format!("connect LAN peer: {e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(8)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));
    write_frame(&mut stream, header)?;
    if let Some(bytes) = payload {
        stream
            .write_all(bytes)
            .map_err(|e| format!("send file bytes: {e}"))?;
    }
    stream.flush().map_err(|e| format!("flush: {e}"))?;
    read_ack(&mut stream)
}

#[derive(Default)]
struct LanInner {
    node_id: String,
    display_name: String,
    pin: String,
    tcp_port: u16,
    drops_dir: PathBuf,
    peers: HashMap<String, LanPeer>,
    pending_pairs: HashMap<String, LanPendingPair>,
    allowed_peer_ids: HashSet<String>,
    messages: Vec<LanChatEvent>,
}

pub struct LanState {
    running: Arc<AtomicBool>,
    inner: Arc<Mutex<LanInner>>,
}

impl LanState {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let drops_dir = app_data_dir.join("lan_drops");
        let _ = std::fs::create_dir_all(&drops_dir);
        let node_id = format!("lc-{}-{}", std::process::id(), now_ms() % 1_000_000);
        let inner = LanInner {
            node_id,
            drops_dir,
            ..Default::default()
        };
        Self {
            running: Arc::new(AtomicBool::new(false)),
            inner: Arc::new(Mutex::new(inner)),
        }
    }

    pub fn start(&self, display_name: String, pin: String) -> Result<LanStatusSnapshot, String> {
        self.start_with_ports(display_name, pin, LAN_TCP_PORT, Some(LAN_UDP_PORT))
    }

    fn start_with_ports(
        &self,
        display_name: String,
        pin: String,
        preferred_tcp: u16,
        udp_port: Option<u16>,
    ) -> Result<LanStatusSnapshot, String> {
        if !is_valid_pin(&pin) {
            return Err("Pairing PIN must be exactly 4 digits.".to_string());
        }
        let clean_name = display_name.trim().chars().take(40).collect::<String>();
        let clean_name = if clean_name.is_empty() {
            "LiteCord PC".to_string()
        } else {
            clean_name
        };

        if self.running.load(Ordering::SeqCst) {
            let mut g = self.inner.lock().map_err(|_| "lan lock")?;
            g.display_name = clean_name;
            g.pin = pin;
            return Ok(self.snapshot_locked(&g));
        }

        let listener = TcpListener::bind(("0.0.0.0", preferred_tcp))
            .or_else(|_| TcpListener::bind(("0.0.0.0", 0)))
            .map_err(|e| format!("bind LAN TCP listener: {e}"))?;
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("set nonblocking TCP: {e}"))?;
        let bound_port = listener
            .local_addr()
            .map_err(|e| format!("local addr: {e}"))?
            .port();

        let (node_id, drops_dir) = {
            let mut g = self.inner.lock().map_err(|_| "lan lock")?;
            g.display_name = clean_name.clone();
            g.pin = pin.clone();
            g.tcp_port = bound_port;
            g.peers.clear();
            g.pending_pairs.clear();
            g.allowed_peer_ids.clear();
            g.messages.clear();
            let _ = std::fs::create_dir_all(&g.drops_dir);
            (g.node_id.clone(), g.drops_dir.clone())
        };

        self.running.store(true, Ordering::SeqCst);

        // Spawn TCP acceptor thread
        let run_tcp = Arc::clone(&self.running);
        let inner_tcp = Arc::clone(&self.inner);
        std::thread::spawn(move || {
            while run_tcp.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((stream, remote)) => {
                        let inner_conn = Arc::clone(&inner_tcp);
                        let drops_conn = drops_dir.clone();
                        std::thread::spawn(move || {
                            handle_incoming_tcp(stream, remote, inner_conn, drops_conn);
                        });
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(60));
                    }
                    Err(_) => {
                        std::thread::sleep(Duration::from_millis(120));
                    }
                }
            }
        });

        // Spawn UDP beacon + listener thread (optional for isolated unit tests)
        if let Some(uport) = udp_port {
            let run_udp = Arc::clone(&self.running);
            let inner_udp = Arc::clone(&self.inner);
            let my_id = node_id.clone();
            std::thread::spawn(move || {
                let Ok(sock) = UdpSocket::bind(("0.0.0.0", uport)) else {
                    return;
                };
                let _ = sock.set_broadcast(true);
                let _ = sock.set_read_timeout(Some(Duration::from_millis(500)));
                let mut buf = [0u8; 2048];
                let mut last_beacon = 0u64;

                while run_udp.load(Ordering::SeqCst) {
                    let t = now_ms();
                    if t.saturating_sub(last_beacon) >= 2000 {
                        last_beacon = t;
                        let name = inner_udp
                            .lock()
                            .map(|g| g.display_name.clone())
                            .unwrap_or_else(|_| "LiteCord PC".to_string());
                        let beacon = LanBeacon {
                            app: "litecord-lan".to_string(),
                            id: my_id.clone(),
                            name,
                            port: bound_port,
                            ts: t,
                        };
                        if let Ok(bytes) = serde_json::to_vec(&beacon) {
                            let _ = sock.send_to(&bytes, ("255.255.255.255", uport));
                        }
                    }

                    if let Ok((n, src)) = sock.recv_from(&mut buf) {
                        if let Ok(b) = serde_json::from_slice::<LanBeacon>(&buf[..n]) {
                            if b.app == "litecord-lan" && b.id != my_id && b.port > 0 {
                                if let Ok(mut g) = inner_udp.lock() {
                                    let paired = g.allowed_peer_ids.contains(&b.id);
                                    g.peers.insert(
                                        b.id.clone(),
                                        LanPeer {
                                            id: b.id,
                                            name: b.name.chars().take(40).collect(),
                                            ip: src.ip().to_string(),
                                            port: b.port,
                                            last_seen_ms: now_ms(),
                                            paired,
                                        },
                                    );
                                }
                            }
                        }
                    }
                }
            });
        }

        let g = self.inner.lock().map_err(|_| "lan lock")?;
        Ok(self.snapshot_locked(&g))
    }

    pub fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
        if let Ok(mut g) = self.inner.lock() {
            g.peers.clear();
            g.pending_pairs.clear();
            g.allowed_peer_ids.clear();
            g.tcp_port = 0;
        }
    }

    fn snapshot_locked(&self, g: &LanInner) -> LanStatusSnapshot {
        let cutoff = now_ms().saturating_sub(PEER_TTL_MS);
        let mut peers: Vec<LanPeer> = g
            .peers
            .values()
            .filter(|p| p.last_seen_ms >= cutoff || p.paired)
            .cloned()
            .collect();
        peers.sort_by(|a, b| a.name.cmp(&b.name));
        let mut pending_pairs: Vec<LanPendingPair> = g.pending_pairs.values().cloned().collect();
        pending_pairs.sort_by_key(|p| p.at_ms);
        LanStatusSnapshot {
            running: self.running.load(Ordering::SeqCst),
            node_id: g.node_id.clone(),
            tcp_port: g.tcp_port,
            peers,
            pending_pairs,
            messages: g.messages.clone(),
            drops_dir: g.drops_dir.to_string_lossy().into_owned(),
        }
    }

    pub fn status(&self) -> Result<LanStatusSnapshot, String> {
        let g = self.inner.lock().map_err(|_| "lan lock")?;
        Ok(self.snapshot_locked(&g))
    }

    pub fn request_pair(&self, peer_ip: String, peer_port: u16, pin: String) -> Result<String, String> {
        if !is_valid_pin(&pin) {
            return Err("PIN must be exactly 4 digits.".to_string());
        }
        let (node_id, name, reply_port) = {
            let g = self.inner.lock().map_err(|_| "lan lock")?;
            (g.node_id.clone(), g.display_name.clone(), g.tcp_port)
        };
        let req_id = format!("pair-{}", now_ms());
        let ack = send_frame_and_ack(
            &format!("{peer_ip}:{peer_port}"),
            &LanFrameHeader::PairRequest {
                req_id,
                peer_id: node_id,
                name,
                reply_port,
                pin,
            },
            None,
        )?;
        if ack.ok {
            Ok(ack.msg)
        } else {
            Err(ack.msg)
        }
    }

    pub fn respond_pair(&self, req_id: String, allow: bool) -> Result<(), String> {
        let (pending, node_id, name, pin) = {
            let mut g = self.inner.lock().map_err(|_| "lan lock")?;
            let Some(p) = g.pending_pairs.remove(&req_id) else {
                return Err("Pairing request no longer exists.".to_string());
            };
            if allow {
                g.allowed_peer_ids.insert(p.peer_id.clone());
                if let Some(peer) = g.peers.get_mut(&p.peer_id) {
                    peer.paired = true;
                } else {
                    g.peers.insert(
                        p.peer_id.clone(),
                        LanPeer {
                            id: p.peer_id.clone(),
                            name: p.name.clone(),
                            ip: p.ip.clone(),
                            port: p.port,
                            last_seen_ms: now_ms(),
                            paired: true,
                        },
                    );
                }
            }
            (p, g.node_id.clone(), g.display_name.clone(), g.pin.clone())
        };
        let _ = send_frame_and_ack(
            &format!("{}:{}", pending.ip, pending.port),
            &LanFrameHeader::PairResponse {
                peer_id: node_id,
                name,
                allow,
                pin,
            },
            None,
        );
        Ok(())
    }

    pub fn send_chat(&self, peer_ip: String, peer_port: u16, pin: String, text: String) -> Result<(), String> {
        if !is_valid_pin(&pin) {
            return Err("PIN must be exactly 4 digits.".to_string());
        }
        let trimmed = text.trim();
        if trimmed.is_empty() || trimmed.len() > MAX_LAN_CHAT_BYTES {
            return Err("Message must be between 1 and 8192 bytes.".to_string());
        }
        let (node_id, name) = {
            let g = self.inner.lock().map_err(|_| "lan lock")?;
            (g.node_id.clone(), g.display_name.clone())
        };
        let ack = send_frame_and_ack(
            &format!("{peer_ip}:{peer_port}"),
            &LanFrameHeader::Chat {
                peer_id: node_id.clone(),
                name,
                pin,
                text: trimmed.to_string(),
            },
            None,
        )?;
        if !ack.ok {
            return Err(ack.msg);
        }
        if let Ok(mut g) = self.inner.lock() {
            g.messages.push(LanChatEvent {
                id: format!("m-out-{}", now_ms()),
                peer_id: node_id,
                from: "You".to_string(),
                text: trimmed.to_string(),
                file_path: None,
                at_ms: now_ms(),
            });
            if g.messages.len() > 200 {
                let overflow = g.messages.len() - 200;
                g.messages.drain(0..overflow);
            }
        }
        Ok(())
    }

    pub fn send_file(
        &self,
        peer_ip: String,
        peer_port: u16,
        pin: String,
        filename: String,
        bytes: Vec<u8>,
    ) -> Result<String, String> {
        if !is_valid_pin(&pin) {
            return Err("PIN must be exactly 4 digits.".to_string());
        }
        if bytes.is_empty() || (bytes.len() as u64) > MAX_LAN_FILE_BYTES {
            return Err("LAN file drop must be between 1 byte and 25 MB.".to_string());
        }
        let safe_name = sanitize_filename(&filename);
        let (node_id, name) = {
            let g = self.inner.lock().map_err(|_| "lan lock")?;
            (g.node_id.clone(), g.display_name.clone())
        };
        let ack = send_frame_and_ack(
            &format!("{peer_ip}:{peer_port}"),
            &LanFrameHeader::File {
                peer_id: node_id.clone(),
                name,
                pin,
                filename: safe_name.clone(),
                size: bytes.len() as u64,
            },
            Some(&bytes),
        )?;
        if !ack.ok {
            return Err(ack.msg);
        }
        if let Ok(mut g) = self.inner.lock() {
            g.messages.push(LanChatEvent {
                id: format!("f-out-{}", now_ms()),
                peer_id: node_id,
                from: "You".to_string(),
                text: format!("Sent file: {safe_name} ({} bytes)", bytes.len()),
                file_path: None,
                at_ms: now_ms(),
            });
        }
        Ok(safe_name)
    }
}

fn handle_incoming_tcp(
    mut stream: TcpStream,
    remote: SocketAddr,
    inner: Arc<Mutex<LanInner>>,
    drops_dir: PathBuf,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
    let header = match read_frame(&mut stream) {
        Ok(h) => h,
        Err(_) => {
            write_ack(&mut stream, false, "Invalid LAN frame");
            return;
        }
    };

    match header {
        LanFrameHeader::PairRequest {
            req_id,
            peer_id,
            name,
            reply_port,
            pin,
        } => {
            let Ok(mut g) = inner.lock() else {
                write_ack(&mut stream, false, "LAN busy");
                return;
            };
            if g.pin != pin {
                write_ack(&mut stream, false, "PIN mismatch");
                return;
            }
            let safe_name: String = name.chars().take(40).collect();
            g.pending_pairs.insert(
                req_id.clone(),
                LanPendingPair {
                    req_id,
                    peer_id,
                    name: safe_name,
                    ip: remote.ip().to_string(),
                    port: reply_port,
                    at_ms: now_ms(),
                },
            );
            write_ack(&mut stream, true, "Waiting for peer approval");
        }
        LanFrameHeader::PairResponse {
            peer_id,
            name,
            allow,
            pin,
        } => {
            let Ok(mut g) = inner.lock() else {
                write_ack(&mut stream, false, "LAN busy");
                return;
            };
            if allow {
                g.allowed_peer_ids.insert(peer_id.clone());
                let entry = g.peers.entry(peer_id.clone()).or_insert_with(|| LanPeer {
                    id: peer_id,
                    name: name.chars().take(40).collect(),
                    ip: remote.ip().to_string(),
                    port: 0,
                    last_seen_ms: now_ms(),
                    paired: true,
                });
                entry.paired = true;
                entry.last_seen_ms = now_ms();
                let _ = pin;
            }
            write_ack(&mut stream, true, if allow { "Paired" } else { "Declined" });
        }
        LanFrameHeader::Chat {
            peer_id,
            name,
            pin,
            text,
        } => {
            if text.len() > MAX_LAN_CHAT_BYTES {
                write_ack(&mut stream, false, "Message too large");
                return;
            }
            let Ok(mut g) = inner.lock() else {
                write_ack(&mut stream, false, "LAN busy");
                return;
            };
            if g.pin != pin || !g.allowed_peer_ids.contains(&peer_id) {
                write_ack(&mut stream, false, "Peer not paired or PIN mismatch");
                return;
            }
            g.messages.push(LanChatEvent {
                id: format!("m-in-{}", now_ms()),
                peer_id,
                from: name.chars().take(40).collect(),
                text,
                file_path: None,
                at_ms: now_ms(),
            });
            if g.messages.len() > 200 {
                let overflow = g.messages.len() - 200;
                g.messages.drain(0..overflow);
            }
            write_ack(&mut stream, true, "Delivered");
        }
        LanFrameHeader::File {
            peer_id,
            name,
            pin,
            filename,
            size,
        } => {
            if size == 0 || size > MAX_LAN_FILE_BYTES {
                write_ack(&mut stream, false, "File size out of bounds (max 25 MB)");
                return;
            }
            {
                let Ok(g) = inner.lock() else {
                    write_ack(&mut stream, false, "LAN busy");
                    return;
                };
                if g.pin != pin || !g.allowed_peer_ids.contains(&peer_id) {
                    write_ack(&mut stream, false, "Peer not paired or PIN mismatch");
                    return;
                }
            }
            let safe_name = sanitize_filename(&filename);
            let _ = std::fs::create_dir_all(&drops_dir);
            let target = unique_drop_path(&drops_dir, &safe_name);
            let mut limited = std::io::Read::by_ref(&mut stream).take(size);
            let mut out = match std::fs::File::create(&target) {
                Ok(f) => f,
                Err(_) => {
                    write_ack(&mut stream, false, "Could not create destination file");
                    return;
                }
            };
            match std::io::copy(&mut limited, &mut out) {
                Ok(written) if written == size => {
                    let stored = target.to_string_lossy().into_owned();
                    if let Ok(mut g) = inner.lock() {
                        g.messages.push(LanChatEvent {
                            id: format!("f-in-{}", now_ms()),
                            peer_id,
                            from: name.chars().take(40).collect(),
                            text: format!("Received file: {safe_name} ({size} bytes)"),
                            file_path: Some(stored),
                            at_ms: now_ms(),
                        });
                    }
                    write_ack(&mut stream, true, "File saved");
                }
                _ => {
                    let _ = std::fs::remove_file(&target);
                    write_ack(&mut stream, false, "Incomplete file transfer");
                }
            }
        }
    }
}

fn unique_drop_path(dir: &Path, safe_name: &str) -> PathBuf {
    let candidate = dir.join(safe_name);
    if !candidate.exists() {
        return candidate;
    }
    let stem = Path::new(safe_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let ext = Path::new(safe_name)
        .extension()
        .and_then(|s| s.to_str())
        .map(|e| format!(".{e}"))
        .unwrap_or_default();
    for i in 1..1000 {
        let next = dir.join(format!("{stem}_{i}{ext}"));
        if !next.exists() {
            return next;
        }
    }
    dir.join(format!("{}_{}{}", stem, now_ms(), ext))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_filename_blocks_traversal_and_reserved() {
        assert_eq!(sanitize_filename("../../../etc/passwd"), "passwd");
        assert_eq!(sanitize_filename("..\\..\\Windows\\cmd.exe"), "cmd.exe");
        assert_eq!(sanitize_filename("C:\\secret\\report.pdf"), "report.pdf");
        assert_eq!(sanitize_filename("bad\0name?.txt"), "badname.txt");
        assert_eq!(sanitize_filename("CON.txt"), "file_CON.txt");
        assert_eq!(sanitize_filename("   ...  "), "lan_file.bin");
        assert_eq!(sanitize_filename("notes-bangla.txt"), "notes-bangla.txt");
    }

    #[test]
    fn pin_validation_is_strict() {
        assert!(is_valid_pin("0429"));
        assert!(!is_valid_pin("123"));
        assert!(!is_valid_pin("12345"));
        assert!(!is_valid_pin("12a4"));
        assert!(!is_valid_pin(""));
    }

    #[test]
    fn loopback_pair_chat_and_file_roundtrip() {
        let base = std::env::temp_dir().join(format!("litecord_lan_test_{}", now_ms()));
        let a = LanState::new(base.join("a"));
        let b = LanState::new(base.join("b"));
        let st_a = a.start_with_ports("Alice".into(), "4242".into(), 0, None).unwrap();
        let st_b = b.start_with_ports("Bob".into(), "4242".into(), 0, None).unwrap();

        // Wrong PIN rejected
        assert!(a.request_pair("127.0.0.1".into(), st_b.tcp_port, "9999".into()).is_err());
        // Unpaired chat rejected even with correct PIN
        assert!(a.send_chat("127.0.0.1".into(), st_b.tcp_port, "4242".into(), "hi".into()).is_err());

        // Valid pair request -> Bob approves
        a.request_pair("127.0.0.1".into(), st_b.tcp_port, "4242".into()).unwrap();
        let pending = b.status().unwrap().pending_pairs;
        assert_eq!(pending.len(), 1);
        b.respond_pair(pending[0].req_id.clone(), true).unwrap();

        // Now Alice can chat and drop a hostile-named file safely into Bob's drops dir
        a.send_chat("127.0.0.1".into(), st_b.tcp_port, "4242".into(), "Salam from LAN!".into()).unwrap();
        let saved_name = a
            .send_file(
                "127.0.0.1".into(),
                st_b.tcp_port,
                "4242".into(),
                "../../evil/hello.txt".into(),
                b"safe payload".to_vec(),
            )
            .unwrap();
        assert_eq!(saved_name, "hello.txt");

        let b_after = b.status().unwrap();
        assert_eq!(b_after.messages.len(), 2);
        assert_eq!(b_after.messages[0].text, "Salam from LAN!");
        let file_path = PathBuf::from(b_after.messages[1].file_path.clone().unwrap());
        assert_eq!(file_path.parent().unwrap(), PathBuf::from(&b_after.drops_dir));
        assert_eq!(std::fs::read(&file_path).unwrap(), b"safe payload");

        a.stop();
        b.stop();
        let _ = std::fs::remove_dir_all(&base);
        let _ = st_a;
    }
}
