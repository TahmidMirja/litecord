// Discord-style Go Live / Screen Share Modal — 100% Free Forever (zero Nitro paywalls!)
// Smooth animated tabs: Applications · Entire Screen · Devices (low-end safe thumbnails + live camera preview).
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Camera,
  Check,
  Loader2,
  Monitor,
  MonitorUp,
  RefreshCw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import {
  captureScreenPreviews,
  isTauri,
  type AppWindowItemDto,
  type ScreenPreviewItemDto,
} from '../../lib/tauri';
import { useAppStore } from '../../stores/useAppStore';
import { useVoiceStore, type StreamQualityId } from '../../stores/useVoiceStore';

export interface ScreenShareModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quality: StreamQualityId;
  onSelectQuality: (q: StreamQualityId) => void;
  onStartShare: (mode: 'screen' | 'camera', quality: StreamQualityId) => void;
}

const QUALITY_OPTIONS: ReadonlyArray<{
  id: StreamQualityId;
  label: string;
  sub: string;
}> = [
  { id: '480p', label: '480p', sub: '30 FPS · Potato' },
  { id: '720p30', label: '720p', sub: '30 FPS · Smooth' },
  { id: '1080p30', label: '1080p', sub: '30 FPS · Crisp' },
  { id: '1080p60', label: '1080p60', sub: '60 FPS · Gaming' },
  { id: 'source', label: 'Source', sub: 'Up to 6 Mbps' },
];

export function ScreenShareModal({
  open,
  onOpenChange,
  quality,
  onSelectQuality,
  onStartShare,
}: ScreenShareModalProps) {
  const potatoMode = useAppStore((s) => s.potatoMode);
  const [tab, setTab] = useState<'apps' | 'screen' | 'devices'>('apps');
  const [selectedQuality, setSelectedQuality] = useState<StreamQualityId>(quality);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCamId, setSelectedCamId] = useState<string>('');
  const [camPreviewErr, setCamPreviewErr] = useState<string | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  const [screens, setScreens] = useState<ScreenPreviewItemDto[]>([]);
  const [windows, setWindows] = useState<AppWindowItemDto[]>([]);
  const [selectedScreenId, setSelectedScreenId] = useState<string>('');
  const [selectedWindowPid, setSelectedWindowPid] = useState<number | null>(null);
  const [loadingPreviews, setLoadingPreviews] = useState(false);

  const loadPreviews = useCallback(async (withThumbnails: boolean) => {
    if (!isTauri) return;
    if (!withThumbnails) setLoadingPreviews(true);
    try {
      const snap = await captureScreenPreviews(withThumbnails);
      setScreens((prev) => {
        if (!withThumbnails && prev.length > 0 && prev.some((s) => s.thumbnail_data_url)) {
          return snap.screens.map((s) => {
            const old = prev.find((p) => p.id === s.id);
            return old?.thumbnail_data_url ? { ...s, thumbnail_data_url: old.thumbnail_data_url } : s;
          });
        }
        return snap.screens;
      });
      setWindows(snap.windows);
      if (snap.screens.length > 0) {
        setSelectedScreenId((prev) => prev || snap.screens[0].id);
      }
      if (snap.windows.length > 0) {
        setSelectedWindowPid((prev) => (prev === null ? snap.windows[0].pid : prev));
      }
    } catch {
      // keep existing UI usable even if preview enumeration fails
    } finally {
      if (!withThumbnails) setLoadingPreviews(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setSelectedQuality(quality);
  }, [open, quality]);

  useEffect(() => {
    if (!open || tab === 'devices' || !isTauri) return;
    let cancelled = false;
    // Instant (<1ms) native Win32 monitor & window enumeration first so lists never wait on PowerShell.
    void loadPreviews(false).then(() => {
      if (!cancelled && !potatoMode) {
        void loadPreviews(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, tab, potatoMode, loadPreviews]);

  useEffect(() => {
    if (!open || tab !== 'devices') return;
    if (!navigator.mediaDevices?.enumerateDevices) return;
    void navigator.mediaDevices.enumerateDevices().then((list) => {
      const vids = list.filter((d) => d.kind === 'videoinput');
      setCameras(vids);
      if (vids.length > 0) {
        setSelectedCamId((prev) => prev || vids[0].deviceId);
      }
    }).catch(() => {});
  }, [open, tab]);

  useEffect(() => {
    if (!open || tab !== 'devices' || !navigator.mediaDevices?.getUserMedia) return;
    let active = true;
    let stream: MediaStream | null = null;
    setCamPreviewErr(null);

    const constraints: MediaStreamConstraints = {
      audio: false,
      video: selectedCamId
        ? { deviceId: { exact: selectedCamId }, width: { ideal: 640 }, height: { ideal: 360 } }
        : { width: { ideal: 640 }, height: { ideal: 360 } },
    };

    void navigator.mediaDevices
      .getUserMedia(constraints)
      .then((s) => {
        if (!active) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = s;
          void previewVideoRef.current.play().catch(() => {});
        }
      })
      .catch(() => {
        if (active) setCamPreviewErr('Camera preview unavailable — allow camera access to preview.');
      });

    return () => {
      active = false;
      if (previewVideoRef.current) previewVideoRef.current.srcObject = null;
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [open, tab, selectedCamId]);

  const handleGoLive = () => {
    if (tab === 'devices' && selectedCamId) {
      useVoiceStore.getState().setSelectedCameraId(selectedCamId);
    }
    onSelectQuality(selectedQuality);
    onOpenChange(false);
    onStartShare(tab === 'devices' ? 'camera' : 'screen', selectedQuality);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-[90]"
          style={{ backgroundColor: 'rgba(10, 12, 16, 0.72)' }}
        />
        <Dialog.Content
          aria-describedby={undefined}
          className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[91] w-[94vw] max-w-[680px] max-h-[calc(100vh-32px)] flex flex-col rounded-[16px] overflow-hidden focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-2)',
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          {/* Header */}
          <div
            className="px-5 pt-4 pb-3 flex items-center justify-between gap-3"
            style={{ borderBottom: '1px solid var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2.5">
              <div
                className="w-8 h-8 rounded-[9px] flex items-center justify-center"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <MonitorUp size={17} strokeWidth={1.9} />
              </div>
              <div>
                <Dialog.Title className="text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Share Your Screen
                </Dialog.Title>
                <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  1080p 60fps &amp; Source quality are 100% Free Forever on LiteCord
                </p>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close screen share modal"
                className="lc-press w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </Dialog.Close>
          </div>

          <div className="p-5 space-y-5 overflow-y-auto lc-scroll">
            {/* Discord-style 3-tab switcher */}
            <div
              role="tablist"
              aria-label="Share source type"
              className="grid grid-cols-3 gap-1.5 p-1 rounded-[10px]"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
            >
              {([
                { id: 'apps', label: 'Applications', icon: MonitorUp },
                { id: 'screen', label: 'Entire Screen', icon: Monitor },
                { id: 'devices', label: 'Devices', icon: Camera },
              ] as const).map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      if (t.id === 'screen') {
                        // Go straight to native WebView2 picker — skip empty black monitor placeholder!
                        onSelectQuality(selectedQuality);
                        onOpenChange(false);
                        onStartShare('screen', selectedQuality);
                        return;
                      }
                      setTab(t.id);
                    }}
                    className="lc-press h-9 rounded-[7px] inline-flex items-center justify-center gap-2 text-[13px] font-medium cursor-pointer transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--surface-3)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      border: active ? '1px solid var(--border-default)' : '1px solid transparent',
                    }}
                  >
                    <Icon size={15} strokeWidth={1.8} style={{ color: active ? 'var(--accent)' : undefined }} />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {tab === 'devices' ? (
              <div className="space-y-3">
                <div
                  className="relative aspect-video w-full max-h-[240px] rounded-[12px] overflow-hidden flex items-center justify-center"
                  style={{
                    background: 'linear-gradient(135deg, rgba(79,125,243,0.18), rgba(18,22,32,0.92))',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <video
                    ref={previewVideoRef}
                    muted
                    playsInline
                    autoPlay
                    className="w-full h-full object-cover"
                    style={{ transform: 'scaleX(-1)' }}
                  />
                  {camPreviewErr && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center" style={{ backgroundColor: 'rgba(10,12,16,0.72)' }}>
                      <Camera size={28} style={{ color: 'var(--text-muted)' }} />
                      <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>{camPreviewErr}</span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {cameras.length > 0 ? (
                    cameras.map((cam, idx) => {
                      const active = selectedCamId === cam.deviceId;
                      return (
                        <button
                          key={cam.deviceId || idx}
                          type="button"
                          onClick={() => setSelectedCamId(cam.deviceId)}
                          className="lc-press px-3 py-2.5 rounded-[10px] text-left cursor-pointer flex items-center justify-between gap-2"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                            border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                          }}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <Camera size={15} style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }} />
                            <span className="text-[12.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                              {cam.label || `Camera ${idx + 1}`}
                            </span>
                          </span>
                          {active && <Check size={14} style={{ color: 'var(--accent)' }} />}
                        </button>
                      );
                    })
                  ) : (
                    <div className="col-span-full py-2 text-center text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      No camera devices detected — click Start Camera to grant permission.
                    </div>
                  )}
                </div>
              </div>
            ) : tab === 'screen' ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  <span>
                    {potatoMode
                      ? 'Lite Mode: thumbnails paused to save CPU/RAM'
                      : 'On-demand display snapshot (0% idle CPU)'}
                  </span>
                  {isTauri && (
                    <button
                      type="button"
                      disabled={loadingPreviews}
                      onClick={() => void loadPreviews(true)}
                      className="lc-press inline-flex items-center gap-1 h-6 px-2 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                      style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                    >
                      {loadingPreviews ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                      <span>Refresh</span>
                    </button>
                  )}
                </div>

                {screens.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {screens.map((scr) => {
                      const active = selectedScreenId === scr.id;
                      return (
                        <button
                          key={scr.id}
                          type="button"
                          onClick={() => {
                            setSelectedScreenId(scr.id);
                            onSelectQuality(selectedQuality);
                            onOpenChange(false);
                            onStartShare('screen', selectedQuality);
                          }}
                          title="Click to share immediately"
                          className="lc-press p-2.5 rounded-[12px] text-left cursor-pointer space-y-2 hover:border-[var(--accent)]"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                            border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                          }}
                        >
                          <div
                            className="aspect-video w-full rounded-[8px] overflow-hidden flex items-center justify-center"
                            style={{ backgroundColor: '#0E1117' }}
                          >
                            {scr.thumbnail_data_url ? (
                              <img
                                src={scr.thumbnail_data_url}
                                alt={scr.label}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Monitor size={28} style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }} />
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                {scr.label}
                              </div>
                              <div className="text-[10.5px] mono-font" style={{ color: 'var(--text-muted)' }}>
                                {scr.width} × {scr.height}
                              </div>
                            </div>
                            {active && <Check size={14} style={{ color: 'var(--accent)' }} />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    className="p-4 rounded-[12px] flex items-center gap-4"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div
                      className="w-28 h-[72px] rounded-[10px] flex items-center justify-center shrink-0"
                      style={{
                        background: 'linear-gradient(135deg, rgba(79,125,243,0.22), rgba(54,94,214,0.08))',
                        border: '1px solid rgba(79,125,243,0.3)',
                      }}
                    >
                      {loadingPreviews ? <Loader2 size={24} className="animate-spin" style={{ color: 'var(--accent)' }} /> : <Monitor size={28} style={{ color: 'var(--accent)' }} />}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Share your entire display monitor
                      </div>
                      <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        Click Stream below to choose your exact monitor with system audio.
                      </p>
                      <div className="inline-flex items-center gap-1.5 text-[11.5px] pt-0.5" style={{ color: 'var(--status-online)' }}>
                        <Volume2 size={12} />
                        <span>System audio included automatically</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  <span>Active desktop windows ({windows.length})</span>
                  {isTauri && (
                    <button
                      type="button"
                      disabled={loadingPreviews}
                      onClick={() => void loadPreviews(false)}
                      className="lc-press inline-flex items-center gap-1 h-6 px-2 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                      style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                    >
                      {loadingPreviews ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                      <span>Refresh</span>
                    </button>
                  )}
                </div>

                {windows.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[210px] overflow-y-auto lc-scroll pr-0.5">
                    {windows.map((w) => {
                      const active = selectedWindowPid === w.pid;
                      return (
                        <button
                          key={w.pid}
                          type="button"
                          onClick={() => {
                            setSelectedWindowPid(w.pid);
                            onSelectQuality(selectedQuality);
                            onOpenChange(false);
                            onStartShare('screen', selectedQuality);
                          }}
                          title="Click to share immediately"
                          className="lc-press p-2.5 rounded-[10px] text-left cursor-pointer flex items-center justify-between gap-2.5 hover:border-[var(--accent)]"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                            border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                          }}
                        >
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                              {w.title}
                            </div>
                            <div className="text-[10.5px] mono-font truncate" style={{ color: 'var(--text-muted)' }}>
                              {w.process_name}
                            </div>
                          </div>
                          {active && <Check size={14} className="shrink-0" style={{ color: 'var(--accent)' }} />}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    className="p-4 rounded-[12px] flex items-center gap-4"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div
                      className="w-24 h-16 rounded-[10px] flex items-center justify-center shrink-0"
                      style={{
                        background: 'linear-gradient(135deg, rgba(79,125,243,0.22), rgba(54,94,214,0.08))',
                        border: '1px solid rgba(79,125,243,0.3)',
                      }}
                    >
                      <MonitorUp size={24} style={{ color: 'var(--accent)' }} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Share a specific game or window
                      </div>
                      <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                        Click Stream below to select your exact window with system audio.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Stream Quality selector (all tiers free!) */}
            {tab !== 'devices' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    Stream Quality
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11.5px] font-medium" style={{ color: 'var(--status-online)' }}>
                    <Sparkles size={12} /> All HD presets free
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {QUALITY_OPTIONS.map((opt) => {
                    const active = selectedQuality === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSelectedQuality(opt.id)}
                        className="lc-press relative p-2.5 rounded-[10px] text-left cursor-pointer"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                          border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[13px] font-semibold" style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}>
                            {opt.label}
                          </span>
                          {active && <Check size={13} style={{ color: 'var(--accent)' }} />}
                        </div>
                        <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {opt.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Footer actions */}
            <div className="flex items-center justify-end gap-2 pt-1">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={handleGoLive}
                className="lc-press inline-flex items-center gap-2 h-9 px-5 rounded-[8px] text-[13px] font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {tab === 'devices' ? <Camera size={15} /> : <MonitorUp size={15} />}
                <span>{tab === 'devices' ? 'Start Camera' : 'Stream'}</span>
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
