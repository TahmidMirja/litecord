// Lazy-loaded Local LAN Mode (Opt-In OFF by default · 4-Digit Pairing PIN + 256-bit Session Token · Sanitized File Drop)
// Backed by async Rust UDP multi-subnet broadcast discovery + TCP framed sessions (0 internet required, 0 idle overhead).
import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Check, Copy, FolderOpen, RefreshCw, ShieldCheck, Trash2, Upload, Wifi, WifiOff, X } from 'lucide-react';
import { sanitizeLanFilename } from '../../lib/safeCalc';
import { isTauri } from '../../lib/tauri';
import { SmoothInput } from '../../components/ui/SmoothCaret';
import { useAppStore } from '../../stores/useAppStore';

interface LanPeer {
  id: string;
  name: string;
  ip: string;
  port: number;
  last_seen_ms: number;
  paired: boolean;
}

interface LanPendingPair {
  req_id: string;
  peer_id: string;
  name: string;
  ip: string;
  port: number;
  at_ms: number;
}

interface LanChatEvent {
  id: string;
  peer_id: string;
  from: string;
  text: string;
  file_path: string | null;
  at_ms: number;
}

interface LanStatusSnapshot {
  running: boolean;
  node_id: string;
  pin?: string;
  tcp_port: number;
  local_ips?: string[];
  peers: LanPeer[];
  pending_pairs: LanPendingPair[];
  messages: LanChatEvent[];
  drops_dir: string;
}

const WEB_LAN_HISTORY_KEY = 'lc.lanHistory.web.v1';

export default function LanModeModal({ onClose }: { onClose: () => void }) {
  const addToast = useAppStore((s) => s.addToast);
  const currentUser = useAppStore((s) => s.usersById[s.authUserId ?? '']);
  const displayName = currentUser?.displayName || 'LiteCord PC';

  const [enabled, setEnabled] = useState(false);
  const [pin, setPin] = useState(() => String(Math.floor(1000 + Math.random() * 9000)));
  const [enteredPin, setEnteredPin] = useState('');
  const [manualHost, setManualHost] = useState('');
  const [tcpPort, setTcpPort] = useState<number>(47892);
  const [localIps, setLocalIps] = useState<string[]>([]);
  const [ipCopied, setIpCopied] = useState(false);
  const [peers, setPeers] = useState<LanPeer[]>([]);
  const [pendingPairs, setPendingPairs] = useState<LanPendingPair[]>([]);
  const [selectedPeer, setSelectedPeer] = useState<LanPeer | null>(null);
  const [chatText, setChatText] = useState('');
  const [messages, setMessages] = useState<LanChatEvent[]>(() => {
    if (isTauri) return [];
    try {
      const raw = localStorage.getItem(WEB_LAN_HISTORY_KEY);
      return raw ? (JSON.parse(raw) as LanChatEvent[]) : [];
    } catch {
      return [];
    }
  });
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const primaryIp = localIps[0] || '';

  const applySnapshot = useCallback((snap: LanStatusSnapshot) => {
    setTcpPort(snap.tcp_port || 47892);
    if (Array.isArray(snap.local_ips)) setLocalIps(snap.local_ips);
    setPeers(snap.peers);
    setPendingPairs(snap.pending_pairs);
    setMessages(snap.messages);
    if (snap.pin && snap.pin.length === 4) setPin(snap.pin);
    setSelectedPeer((prev) => prev ?? snap.peers.find((p) => p.paired) ?? null);
  }, []);

  // Hydrate live daemon state & detected local IPv4 on mount
  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    void invoke<LanStatusSnapshot>('lan_status')
      .then((snap) => {
        if (cancelled) return;
        if (Array.isArray(snap.local_ips)) setLocalIps(snap.local_ips);
        if (snap.messages?.length) setMessages(snap.messages);
        if (snap.running) {
          setEnabled(true);
          applySnapshot(snap);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [applySnapshot]);

  // Poll Rust LAN state ONLY while modal is open & LAN discovery is explicitly enabled
  useEffect(() => {
    if (!enabled || !isTauri) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const snap = await invoke<LanStatusSnapshot>('lan_status');
        if (!cancelled) applySnapshot(snap);
      } catch {}
    };
    void poll();
    const t = window.setInterval(() => void poll(), 1200);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [applySnapshot, enabled]);

  // Web preview fallback persistence
  useEffect(() => {
    if (isTauri) return;
    try {
      localStorage.setItem(WEB_LAN_HISTORY_KEY, JSON.stringify(messages.slice(-200)));
    } catch {}
  }, [messages]);

  const handleCopyLocalIp = async () => {
    if (!primaryIp) return;
    try {
      await navigator.clipboard.writeText(`${primaryIp}:${tcpPort}`);
      setIpCopied(true);
      addToast(`Copied ${primaryIp}:${tcpPort}`);
      window.setTimeout(() => setIpCopied(false), 1800);
    } catch {
      addToast('Could not copy local IP.');
    }
  };

  const handleRefreshPeers = async () => {
    if (!isTauri) {
      addToast('Live peer refresh requires the desktop app.');
      return;
    }
    setRefreshing(true);
    try {
      const snap = await invoke<LanStatusSnapshot>('lan_status');
      applySnapshot(snap);
      addToast(`Refreshed (${snap.peers.length} peer${snap.peers.length === 1 ? '' : 's'} nearby)`);
    } catch {} finally {
      window.setTimeout(() => setRefreshing(false), 300);
    }
  };

  const handleOpenDropsDir = async () => {
    if (!isTauri) {
      addToast('Saved files folder is available in the LiteCord desktop app.');
      return;
    }
    try {
      await invoke<string>('lan_open_drops_dir');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not open folder.');
    }
  };

  const handleClearHistory = async () => {
    if (isTauri) {
      try {
        await invoke('lan_clear_messages');
      } catch {}
    } else {
      try {
        localStorage.removeItem(WEB_LAN_HISTORY_KEY);
      } catch {}
    }
    setMessages([]);
    addToast('LAN chat history cleared');
  };

  const handleToggle = async () => {
    const next = !enabled;
    if (isTauri) {
      setBusy(true);
      try {
        if (next) {
          const snap = await invoke<LanStatusSnapshot>('lan_start', { displayName, pin });
          setEnabled(true);
          applySnapshot(snap);
          addToast(`LAN Discovery enabled on port ${snap.tcp_port} · PIN ${pin}`);
        } else {
          await invoke('lan_stop');
          setEnabled(false);
          setPeers([]);
          setPendingPairs([]);
          setSelectedPeer(null);
          addToast('LAN Mode turned off');
        }
      } catch (err) {
        addToast(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
      return;
    }
    setEnabled(next);
    if (!next) {
      setSelectedPeer(null);
      setPendingPairs([]);
    }
    addToast(next ? `LAN Mode enabled (desktop app required for live UDP/TCP) · PIN ${pin}` : 'LAN Mode turned off');
  };

  const handleRequestPair = async (peerIp: string, peerPort: number) => {
    if (enteredPin.length !== 4) {
      addToast('Enter the peer 4-digit pairing PIN first.');
      return;
    }
    if (!isTauri) {
      addToast('Live LAN pairing requires the LiteCord desktop app.');
      return;
    }
    setBusy(true);
    try {
      const msg = await invoke<string>('lan_request_pair', { peerIp, peerPort, pin: enteredPin });
      addToast(msg);
    } catch (err) {
      addToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRespondPair = async (reqId: string, allow: boolean) => {
    if (!isTauri) return;
    try {
      await invoke('lan_respond_pair', { reqId, allow });
      setPendingPairs((prev) => prev.filter((p) => p.req_id !== reqId));
      addToast(allow ? 'Peer allowed — ready for 2-way LAN chat & file drop' : 'Pairing request declined');
    } catch (err) {
      addToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSendChat = async () => {
    const text = chatText.trim();
    if (!text || !selectedPeer) return;
    const activePin = enteredPin.length === 4 ? enteredPin : pin;
    if (!isTauri) {
      setMessages((m) => [
        ...m,
        { id: `l-${Date.now()}`, peer_id: 'self', from: 'You', text, file_path: null, at_ms: Date.now() },
      ]);
      setChatText('');
      return;
    }
    try {
      await invoke('lan_send_chat', {
        peerIp: selectedPeer.ip,
        peerPort: selectedPeer.port || 47892,
        pin: activePin,
        text,
      });
      setChatText('');
    } catch (err) {
      addToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDropFile = async (file: File | undefined) => {
    if (!file || !selectedPeer) return;
    if (file.size > 25 * 1024 * 1024) {
      addToast('LAN File Drop limit is 25 MB per file.');
      return;
    }
    const safeName = sanitizeLanFilename(file.name);
    const activePin = enteredPin.length === 4 ? enteredPin : pin;
    if (!isTauri) {
      setMessages((m) => [
        ...m,
        { id: `f-${Date.now()}`, peer_id: 'self', from: 'You', text: `Shared file: ${safeName} (${(file.size / 1024).toFixed(1)} KB)`, file_path: null, at_ms: Date.now() },
      ]);
      return;
    }
    try {
      const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
      await invoke('lan_send_file', {
        peerIp: selectedPeer.ip,
        peerPort: selectedPeer.port || 47892,
        pin: activePin,
        filename: safeName,
        bytes,
      });
      addToast(`Sent ${safeName} over LAN`);
    } catch (err) {
      addToast(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-[94] flex items-center justify-center p-4 pt-[38px]" style={{ backgroundColor: 'rgba(10,12,16,0.75)' }}>
      <div
        role="dialog"
        aria-label="Local LAN Mode"
        className="lc-pop-in w-full max-w-[560px] rounded-[14px] flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
      >
        <div className="px-4 py-3 flex items-center justify-between gap-2" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center gap-2 min-w-0">
            {enabled ? <Wifi size={16} style={{ color: 'var(--status-online)' }} /> : <WifiOff size={16} style={{ color: 'var(--text-muted)' }} />}
            <h2 className="text-[14.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>Local LAN Mode</h2>
            <span className="text-[10.5px] px-2 py-0.5 rounded-full shrink-0" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-muted)' }}>
              Same Wi-Fi · No Internet
            </span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close LAN Mode" className="w-7 h-7 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer shrink-0"><X size={15} /></button>
        </div>

        <div className="p-4 space-y-3 max-h-[80vh] overflow-y-auto lc-scroll">
          {/* Local IPv4 + Port Banner */}
          <div
            data-testid="lan-local-ip-banner"
            className="px-3 py-2 rounded-[10px] flex items-center justify-between gap-2 text-[12px]"
            style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-subtle)' }}
          >
            <div className="min-w-0">
              <span style={{ color: 'var(--text-muted)' }}>Your Local IP: </span>
              <span className="mono-font font-semibold" style={{ color: 'var(--text-primary)' }}>
                {primaryIp ? `${primaryIp}:${tcpPort}` : `Detecting on desktop app (port ${tcpPort})`}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {primaryIp && (
                <button
                  type="button"
                  onClick={() => void handleCopyLocalIp()}
                  className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] text-[11px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {ipCopied ? <Check size={11} /> : <Copy size={11} />}
                  <span>{ipCopied ? 'Copied' : 'Copy Local IP'}</span>
                </button>
              )}
              {enabled && (
                <button
                  type="button"
                  onClick={() => void handleRefreshPeers()}
                  aria-label="Refresh Peers"
                  title="Refresh Peers"
                  className="lc-press inline-flex items-center gap-1 h-7 px-2 rounded-[7px] text-[11px] font-medium cursor-pointer hover:bg-white/10"
                  style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                >
                  <RefreshCw size={11} className={refreshing ? 'animate-spin' : ''} />
                  <span>Refresh Peers</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 p-3 rounded-[10px]" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
            <div className="space-y-0.5">
              <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>Opt-in LAN Discovery</div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                {enabled
                  ? `Multi-subnet UDP beacon active · TCP port ${tcpPort}. Share your PIN to pair (2-way session token auto-exchanged).`
                  : 'OFF by default. Requires 4-digit pairing PIN + explicit Allow before any chat or file drop.'}
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleToggle()}
              className="lc-press h-8 px-3.5 rounded-[8px] text-[12px] font-semibold cursor-pointer shrink-0 disabled:opacity-50"
              style={{
                backgroundColor: enabled ? 'rgba(218,55,60,0.16)' : 'var(--accent)',
                color: enabled ? '#F87171' : 'var(--accent-ink)',
              }}
            >
              {enabled ? 'Turn Off' : 'Enable LAN'}
            </button>
          </div>

          {enabled && (
            <div className="p-3 rounded-[10px] flex items-center justify-between gap-3" style={{ backgroundColor: 'rgba(35,165,89,0.1)', border: '1px solid rgba(35,165,89,0.28)' }}>
              <div className="flex items-center gap-2 text-[12.5px]">
                <ShieldCheck size={16} style={{ color: '#4ADE80' }} />
                <span>Your session pairing PIN:</span>
              </div>
              <span className="mono-font text-[18px] font-bold tracking-[0.22em]" style={{ color: '#4ADE80' }}>{pin}</span>
            </div>
          )}

          {enabled && pendingPairs.map((pending) => (
            <div key={pending.req_id} className="p-3 rounded-[10px] space-y-2.5" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-strong)' }}>
              <div className="text-[12.5px]" style={{ color: 'var(--text-primary)' }}>
                Pairing request from <strong>{pending.name}</strong> ({pending.ip}:{pending.port})
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => void handleRespondPair(pending.req_id, false)} className="h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}>Decline</button>
                <button type="button" onClick={() => void handleRespondPair(pending.req_id, true)} className="h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--status-online)', color: '#FFFFFF' }}>Allow</button>
              </div>
            </div>
          ))}

          {enabled && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <SmoothInput
                  type="text"
                  wrapperClassName="w-36 shrink-0"
                  maxLength={4}
                  value={enteredPin}
                  onChange={(e) => setEnteredPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="Peer 4-digit PIN…"
                  className="h-9 px-3 rounded-[8px] text-[12.5px] mono-font"
                  style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                />
                <SmoothInput
                  type="text"
                  wrapperClassName="flex-1 min-w-0"
                  value={manualHost}
                  onChange={(e) => setManualHost(e.target.value)}
                  placeholder="Direct IP (optional, e.g. 192.168.1.25)"
                  className="h-9 px-3 rounded-[8px] text-[12px]"
                  style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                />
                <button
                  type="button"
                  disabled={busy || enteredPin.length !== 4 || !manualHost.trim()}
                  onClick={() => {
                    const [ip, portStr] = manualHost.trim().split(':');
                    void handleRequestPair(ip, Number(portStr) || 47892);
                  }}
                  className="lc-press h-9 px-3 rounded-[8px] text-[12px] font-semibold cursor-pointer disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  Pair
                </button>
              </div>

              {peers.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.04em]" style={{ color: 'var(--text-muted)' }}>
                    Nearby LiteCord PCs ({peers.length})
                  </div>
                  {peers.map((peer) => (
                    <div
                      key={peer.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-[8px]"
                      style={{
                        backgroundColor: selectedPeer?.id === peer.id ? 'var(--accent-soft)' : 'var(--surface-1)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: peer.paired ? '#4ADE80' : '#FBBF24' }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[12.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                            <span className="truncate">{peer.name}</span>
                            <span
                              className="text-[9.5px] px-1.5 py-0.5 rounded-full font-semibold shrink-0"
                              style={{
                                backgroundColor: peer.paired ? 'rgba(35,165,89,0.18)' : 'rgba(229,160,48,0.16)',
                                color: peer.paired ? '#4ADE80' : '#FBBF24',
                              }}
                            >
                              {peer.paired ? 'Paired' : 'Nearby'}
                            </span>
                          </div>
                          <div className="text-[11px] mono-font" style={{ color: 'var(--text-muted)' }}>{peer.ip}:{peer.port}</div>
                        </div>
                      </div>
                      {peer.paired ? (
                        <button
                          type="button"
                          onClick={() => setSelectedPeer(peer)}
                          className="h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold cursor-pointer"
                          style={{ backgroundColor: 'rgba(35,165,89,0.2)', color: '#4ADE80' }}
                        >
                          {selectedPeer?.id === peer.id ? 'Active' : 'Chat'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={enteredPin.length !== 4}
                          onClick={() => void handleRequestPair(peer.ip, peer.port)}
                          className="h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-45"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          Pair
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {selectedPeer && (
                <div className="space-y-2 pt-1">
                  <div className="h-32 overflow-y-auto lc-scroll p-2.5 rounded-[8px] space-y-1.5" style={{ backgroundColor: 'var(--surface-0)' }}>
                    {messages.length === 0 ? (
                      <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Connected to {selectedPeer.name} (LAN direct)</div>
                    ) : messages.map((m) => (
                      <div key={m.id} className="text-[12.5px]"><strong>{m.from}:</strong> {m.text}</div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <SmoothInput
                      type="text"
                      wrapperClassName="flex-1 min-w-0"
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') void handleSendChat(); }}
                      placeholder="LAN message…"
                      className="h-9 px-3 rounded-[8px] text-[12.5px]"
                      style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                    />
                    <label className="h-9 px-2.5 rounded-[8px] inline-flex items-center justify-center cursor-pointer" style={{ backgroundColor: 'var(--surface-3)' }} title="Drop file (max 25 MB)">
                      <Upload size={14} />
                      <input type="file" className="hidden" onChange={(e) => { void handleDropFile(e.target.files?.[0]); e.target.value = ''; }} />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleSendChat()}
                      className="h-9 px-3 rounded-[8px] text-[12px] font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      Send
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Windows Firewall Helper Tip */}
          <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
            First time on Windows? Click <strong>Allow access</strong> on Private networks so others on your Wi-Fi can see you. Files are strictly sanitized (0 path traversal, max 25 MB).
          </p>

          {/* Footer — Clear History LEFT · Open Saved Files Folder RIGHT */}
          <div className="flex items-center justify-between gap-2 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <button
              type="button"
              disabled={messages.length === 0}
              onClick={() => void handleClearHistory()}
              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[11.5px] font-medium cursor-pointer disabled:opacity-40 hover:bg-white/5"
              style={{ color: '#F87171', border: '1px solid rgba(218,55,60,0.28)' }}
            >
              <Trash2 size={12} />
              <span>Clear History</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOpenDropsDir()}
              className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[11.5px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--border-default)' }}
            >
              <FolderOpen size={13} />
              <span>Open Saved Files Folder</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
