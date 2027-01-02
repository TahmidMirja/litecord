// Async Opt-In Local LAN Daemon (UDP broadcast discovery + TCP framed chat & sanitized file drop).
// Security: OFF by default, 4-digit pairing PIN, explicit Accept/Decline gate before chat/file drop,
// strict filename sanitization (0 path traversal), 25 MB file cap, 0 main-thread blocking.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::hash_map::RandomState;
use std::collections::{HashMap, HashSet};
use std::hash::{BuildHasher, Hasher};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

static TOKEN_SEQ: AtomicU64 = AtomicU64::new(1);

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
    pub pin: String,
    pub tcp_port: u16,
    pub local_ips: Vec<String>,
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
        req_id: String,
        peer_id: String,
        name: String,
        reply_port: u16,
        allow: bool,
        #[serde(default)]
        session_token: String,
    },
    Chat {
        peer_id: String,
        name: String,
        token: String,
        text: String,
    },
    File {
        peer_id: String,
        name: String,
        token: String,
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

/// Detects the machine's active non-loopback LAN IPv4 address(es) without sending packets.
pub fn detect_local_ipv4s() -> Vec<String> {
    let mut found = Vec::new();
    for probe in ["192.168.1.1:80", "192.168.0.1:80", "10.0.0.1:80", "172.16.0.1:80", "8.8.8.8:80"] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(probe).is_ok() {
                if let Ok(local) = sock.local_addr() {
                    if let std::net::IpAddr::V4(v4) = local.ip() {
                        if !v4.is_loopback() && !v4.is_unspecified() && !v4.is_link_local() {
                            let s = v4.to_string();
                            if !found.contains(&s) {
                                found.push(s);
                            }
                        }
                    }
                }
            }
        }
    }
    found
}

/// Computes directed /24 subnet broadcast targets alongside 255.255.255.255 so Windows hotspots
/// and home routers that filter global broadcast still discover same-subnet peers.
pub fn broadcast_targets(local_ips: &[String]) -> Vec<String> {
    let mut targets = vec!["255.255.255.255".to_string()];
    for ip_str in local_ips {
        if let Ok(v4) = ip_str.parse::<Ipv4Addr>() {
            let oct = v4.octets();
            let bcast = Ipv4Addr::new(oct[0], oct[1], oct[2], 255).to_string();
            if !targets.contains(&bcast) {
                targets.push(bcast);
            }
        }
    }
    targets
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() || ab.is_empty() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn generate_session_token() -> String {
    let mut hasher = Sha256::new();
    for _ in 0..4 {
        let h = RandomState::new().build_hasher().finish();
        hasher.update(h.to_le_bytes());
    }
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    hasher.update(nanos.to_le_bytes());
    hasher.update(std::process::id().to_le_bytes());
    hasher.update(TOKEN_SEQ.fetch_add(1, Ordering::Relaxed).to_le_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        hex.push_str(&format!("{b:02x}"));
    }
    hex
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
    local_ips: Vec<String>,
    drops_dir: PathBuf,
    history_path: PathBuf,
    peers: HashMap<String, LanPeer>,
    pending_pairs: HashMap<String, LanPendingPair>,
    /// Tracks outbound PairRequests we initiated: req_id -> (expected_ip, expected_port).
    /// Strictly prevents unrequested/forged PairResponse packets from bypassing Accept/Decline.
    outgoing_pairs: HashMap<String, (String, u16)>,
    /// Cryptographically seeded per-peer session tokens negotiated during approved pairing.
    /// Allows bidirectional chat & file drop even when Alice and Bob hold different 4-digit PINs.
    peer_tokens: HashMap<String, String>,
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
        let history_path = app_data_dir.join("lan_history.json");
        let _ = std::fs::create_dir_all(&drops_dir);
        let loaded_messages = std::fs::read_to_string(&history_path)
            .ok()
            .and_then(|s| serde_json::from_str::<Vec<LanChatEvent>>(&s).ok())
            .map(|mut v| {
                if v.len() > 200 {
                    let drop_n = v.len() - 200;
                    v.drain(0..drop_n);
                }
                v
            })
            .unwrap_or_default();
        let node_id = format!("lc-{}-{}", std::process::id(), now_ms() % 1_000_000);
        let inner = LanInner {
            node_id,
            local_ips: detect_local_ipv4s(),
            drops_dir,
            history_path,
            messages: loaded_messages,
            ..Default::default()
        };
        Self {
            running: Arc::new(AtomicBool::new(false)),
            inner: Arc::new(Mutex::new(inner)),
        }
    }

    pub fn drops_dir(&self) -> PathBuf {
        self.inner
            .lock()
            .map(|g| g.drops_dir.clone())
            .unwrap_or_default()
    }

    pub fn clear_messages(&self) -> Result<(), String> {
        let path = {
            let mut g = self.inner.lock().map_err(|_| "lan lock")?;
            g.messages.clear();
            g.history_path.clone()
        };
        let _ = std::fs::remove_file(&path);
        Ok(())
    }

    fn persist_messages_locked(g: &LanInner) {
        if let Ok(json) = serde_json::to_string(&g.messages) {
            let _ = std::fs::write(&g.history_path, json);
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

        let (node_id, drops_dir, local_ips) = {
            let mut g = self.inner.lock().map_err(|_| "lan lock")?;
            let detected_ips = detect_local_ipv4s();
            g.display_name = clean_name.clone();
            g.pin = pin.clone();
            g.tcp_port = bound_port;
            g.local_ips = detected_ips.clone();
            g.peers.clear();
            g.pending_pairs.clear();
            g.outgoing_pairs.clear();
            g.peer_tokens.clear();
            g.allowed_peer_ids.clear();
            let _ = std::fs::create_dir_all(&g.drops_dir);
            (g.node_id.clone(), g.drops_dir.clone(), detected_ips)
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

        // Spawn UDP beacon + listener thread (multi-subnet safe; optional for isolated unit tests)
        if let Some(uport) = udp_port {
            let run_udp = Arc::clone(&self.running);
            let inner_udp = Arc::clone(&self.inner);
            let my_id = node_id.clone();
            let init_targets = broadcast_targets(&local_ips);
            std::thread::spawn(move || {
                let Ok(sock) = UdpSocket::bind(("0.0.0.0", uport)) else {
                    return;
                };
                let _ = sock.set_broadcast(true);
                let _ = sock.set_read_timeout(Some(Duration::from_millis(500)));
                let mut buf = [0u8; 2048];
                let mut last_beacon = 0u64;
                let mut targets = init_targets;

                while run_udp.load(Ordering::SeqCst) {
                    let t = now_ms();
                    if t.saturating_sub(last_beacon) >= 2000 {
                        last_beacon = t;
                        let name = inner_udp
                            .lock()
                            .map(|g| g.display_name.clone())
                            .unwrap_or_else(|_| "LiteCord PC".to_string());
                        if targets.len() <= 1 {
                            targets = broadcast_targets(&detect_local_ipv4s());
                        }
                        let beacon = LanBeacon {
                            app: "litecord-lan".to_string(),
                            id: my_id.clone(),
                            name,
                            port: bound_port,
                            ts: t,
                        };
                        if let Ok(bytes) = serde_json::to_vec(&beacon) {
                            for target in &targets {
                                // Ignore single-interface broadcast errors so other NICs keep working
                                let _ = sock.send_to(&bytes, (target.as_str(), uport));
                            }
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
            g.outgoing_pairs.clear();
            g.peer_tokens.clear();
            g.allowed_peer_ids.clear();
            g.pin.clear();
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
            pin: g.pin.clone(),
            tcp_port: g.tcp_port,
            local_ips: if g.local_ips.is_empty() { detect_local_ipv4s() } else { g.local_ips.clone() },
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
        let clean_ip = peer_ip.trim().to_string();
        let req_id = format!("pair-{}-{}", now_ms(), TOKEN_SEQ.fetch_add(1, Ordering::Relaxed));
        let (node_id, name, reply_port) = {
            let mut g = self.inner.lock().map_err(|_| "lan lock")?;
            g.outgoing_pairs.insert(req_id.clone(), (clean_ip.clone(), peer_port));
            (g.node_id.clone(), g.display_name.clone(), g.tcp_port)
        };
        let res = send_frame_and_ack(
            &format!("{clean_ip}:{peer_port}"),
            &LanFrameHeader::PairRequest {
                req_id: req_id.clone(),
                peer_id: node_id,
                name,
                reply_port,
                pin,
            },
            None,
        );
        match res {
            Ok(ack) if ack.ok => Ok(ack.msg),
            Ok(ack) => {
                if let Ok(mut g) = self.inner.lock() {
                    g.outgoing_pairs.remove(&req_id);
                }
                Err(ack.msg)
            }
            Err(e) => {
                if let Ok(mut g) = self.inner.lock() {
                    g.outgoing_pairs.remove(&req_id);
                }
                Err(e)
            }
        }
    }

    pub fn respond_pair(&self, req_id: String, allow: bool) -> Result<(), String> {
        let (pending, node_id, name, reply_port, session_token) = {
            let mut g = self.inner.lock().map_err(|_| "lan lock")?;
            let Some(p) = g.pending_pairs.remove(&req_id) else {
                return Err("Pairing request no longer exists.".to_string());
            };
            let token = if allow {
                let tok = generate_session_token();
                g.allowed_peer_ids.insert(p.peer_id.clone());
                g.peer_tokens.insert(p.peer_id.clone(), tok.clone());
                if let Some(peer) = g.peers.get_mut(&p.peer_id) {
                    peer.paired = true;
                    if p.port > 0 {
                        peer.port = p.port;
                    }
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
                tok
            } else {
                String::new()
            };
            (p, g.node_id.clone(), g.display_name.clone(), g.tcp_port, token)
        };
        let _ = send_frame_and_ack(
            &format!("{}:{}", pending.ip, pending.port),
            &LanFrameHeader::PairResponse {
                req_id,
                peer_id: node_id,
                name,
                reply_port,
                allow,
                session_token,
            },
            None,
        );
        Ok(())
    }

    fn resolve_peer_token_locked(g: &LanInner, peer_ip: &str, peer_port: u16) -> Option<String> {
        g.peers
            .values()
            .find(|p| p.paired && p.ip == peer_ip && (p.port == peer_port || p.port == 0))
            .and_then(|p| g.peer_tokens.get(&p.id).cloned())
    }

    pub fn send_chat(&self, peer_ip: String, peer_port: u16, pin: String, text: String) -> Result<(), String> {
        let trimmed = text.trim();
        if trimmed.is_empty() || trimmed.len() > MAX_LAN_CHAT_BYTES {
            return Err("Message must be between 1 and 8192 bytes.".to_string());
        }
        let (node_id, name, token) = {
            let g = self.inner.lock().map_err(|_| "lan lock")?;
            let tok = Self::resolve_peer_token_locked(&g, &peer_ip, peer_port)
                .unwrap_or_else(|| pin.clone());
            (g.node_id.clone(), g.display_name.clone(), tok)
        };
        let ack = send_frame_and_ack(
            &format!("{peer_ip}:{peer_port}"),
            &LanFrameHeader::Chat {
                peer_id: node_id.clone(),
                name,
                token,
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
            Self::persist_messages_locked(&g);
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
        if bytes.is_empty() || (bytes.len() as u64) > MAX_LAN_FILE_BYTES {
            return Err("LAN file drop must be between 1 byte and 25 MB.".to_string());
        }
        let safe_name = sanitize_filename(&filename);
        let (node_id, name, token) = {
            let g = self.inner.lock().map_err(|_| "lan lock")?;
            let tok = Self::resolve_peer_token_locked(&g, &peer_ip, peer_port)
                .unwrap_or_else(|| pin.clone());
            (g.node_id.clone(), g.display_name.clone(), tok)
        };
        let ack = send_frame_and_ack(
            &format!("{peer_ip}:{peer_port}"),
            &LanFrameHeader::File {
                peer_id: node_id.clone(),
                name,
                token,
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
            Self::persist_messages_locked(&g);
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
            if !constant_time_eq(&g.pin, &pin) {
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
            req_id,
            peer_id,
            name,
            reply_port,
            allow,
            session_token,
        } => {
            let Ok(mut g) = inner.lock() else {
                write_ack(&mut stream, false, "LAN busy");
                return;
            };
            let remote_ip = remote.ip().to_string();
            let Some((expected_ip, expected_port)) = g.outgoing_pairs.remove(&req_id) else {
                write_ack(&mut stream, false, "Unexpected pairing response rejected");
                return;
            };
            if expected_ip != remote_ip {
                write_ack(&mut stream, false, "Pairing response IP mismatch rejected");
                return;
            }
            if allow {
                if session_token.len() < 32 {
                    write_ack(&mut stream, false, "Missing peer session token");
                    return;
                }
                let final_port = if reply_port > 0 { reply_port } else { expected_port };
                g.allowed_peer_ids.insert(peer_id.clone());
                g.peer_tokens.insert(peer_id.clone(), session_token);
                let entry = g.peers.entry(peer_id.clone()).or_insert_with(|| LanPeer {
                    id: peer_id,
                    name: name.chars().take(40).collect(),
                    ip: remote_ip.clone(),
                    port: final_port,
                    last_seen_ms: now_ms(),
                    paired: true,
                });
                entry.paired = true;
                entry.ip = remote_ip;
                entry.port = final_port;
                entry.last_seen_ms = now_ms();
            }
            write_ack(&mut stream, true, if allow { "Paired" } else { "Declined" });
        }
        LanFrameHeader::Chat {
            peer_id,
            name,
            token,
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
            let authorized = g.allowed_peer_ids.contains(&peer_id)
                && g.peer_tokens
                    .get(&peer_id)
                    .map(|expected| constant_time_eq(expected, &token))
                    .unwrap_or(false);
            if !authorized {
                write_ack(&mut stream, false, "Peer not paired or invalid session token");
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
            token,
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
                let authorized = g.allowed_peer_ids.contains(&peer_id)
                    && g.peer_tokens
                        .get(&peer_id)
                        .map(|expected| constant_time_eq(expected, &token))
                        .unwrap_or(false);
                if !authorized {
                    write_ack(&mut stream, false, "Peer not paired or invalid session token");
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
        // Intentionally use DIFFERENT random-style 4-digit PINs (real-world scenario!)
        let st_a = a.start_with_ports("Alice".into(), "1111".into(), 0, None).unwrap();
        let st_b = b.start_with_ports("Bob".into(), "2222".into(), 0, None).unwrap();

        // Wrong PIN rejected
        assert!(a.request_pair("127.0.0.1".into(), st_b.tcp_port, "9999".into()).is_err());
        // Unpaired chat rejected even with correct PIN
        assert!(a.send_chat("127.0.0.1".into(), st_b.tcp_port, "2222".into(), "hi".into()).is_err());
        // Forged unrequested PairResponse MUST be rejected!
        let forge_ack = send_frame_and_ack(
            &format!("127.0.0.1:{}", st_a.tcp_port),
            &LanFrameHeader::PairResponse {
                req_id: "forged-req".into(),
                peer_id: "evil-peer".into(),
                name: "Mallory".into(),
                reply_port: 12345,
                allow: true,
                session_token: "a".repeat(64),
            },
            None,
        )
        .unwrap();
        assert!(!forge_ack.ok);
        assert!(a.status().unwrap().peers.is_empty());

        // Valid pair request using Bob's PIN (2222) -> Bob approves
        a.request_pair("127.0.0.1".into(), st_b.tcp_port, "2222".into()).unwrap();
        let pending = b.status().unwrap().pending_pairs;
        assert_eq!(pending.len(), 1);
        b.respond_pair(pending[0].req_id.clone(), true).unwrap();

        // Verify Alice recorded Bob with a REAL non-zero port!
        let alice_peers = a.status().unwrap().peers;
        assert_eq!(alice_peers.len(), 1);
        assert_eq!(alice_peers[0].port, st_b.tcp_port);

        // Alice -> Bob chat & hostile-filename file drop
        a.send_chat("127.0.0.1".into(), st_b.tcp_port, "".into(), "Salam from Alice!".into()).unwrap();
        let saved_name = a
            .send_file(
                "127.0.0.1".into(),
                st_b.tcp_port,
                "".into(),
                "../../evil/hello.txt".into(),
                b"safe payload".to_vec(),
            )
            .unwrap();
        assert_eq!(saved_name, "hello.txt");

        // Bob -> Alice TWO-WAY chat & file drop (even though Alice's PIN is 1111 != 2222!)
        b.send_chat("127.0.0.1".into(), st_a.tcp_port, "".into(), "Walaikum from Bob!".into()).unwrap();
        let reply_file = b
            .send_file(
                "127.0.0.1".into(),
                st_a.tcp_port,
                "".into(),
                "CON.txt".into(),
                b"reply payload".to_vec(),
            )
            .unwrap();
        assert_eq!(reply_file, "file_CON.txt");

        let b_after = b.status().unwrap();
        assert_eq!(b_after.messages.len(), 4);
        assert_eq!(b_after.messages[0].text, "Salam from Alice!");
        let file_path = PathBuf::from(b_after.messages[1].file_path.clone().unwrap());
        assert_eq!(file_path.parent().unwrap(), PathBuf::from(&b_after.drops_dir));
        assert_eq!(std::fs::read(&file_path).unwrap(), b"safe payload");

        let a_after = a.status().unwrap();
        assert!(a_after.messages.iter().any(|m| m.text == "Walaikum from Bob!"));
        let reply_path = a_after
            .messages
            .iter()
            .find_map(|m| m.file_path.clone())
            .map(PathBuf::from)
            .unwrap();
        assert_eq!(std::fs::read(&reply_path).unwrap(), b"reply payload");

        // Verify local history persists across restart and clears cleanly
        let a_restarted = LanState::new(base.join("a"));
        assert!(!a_restarted.status().unwrap().messages.is_empty());
        a_restarted.clear_messages().unwrap();
        assert!(a_restarted.status().unwrap().messages.is_empty());

        a.stop();
        b.stop();
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn broadcast_targets_include_global_and_subnet() {
        let targets = broadcast_targets(&["192.168.1.42".into(), "10.0.5.19".into(), "192.168.1.99".into()]);
        assert_eq!(targets, vec!["255.255.255.255", "192.168.1.255", "10.0.5.255"]);
        let _ = detect_local_ipv4s();
    }
}
