// Streamlined Go Live / Screen Share Modal — 100% Free Forever (zero Nitro paywalls!)
// Removes redundant Applications tab: pick Resolution/Quality (or Camera) and jump straight to the native WebView2 picker.
import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Camera,
  Check,
  Monitor,
  MonitorUp,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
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
  const [tab, setTab] = useState<'screen' | 'devices'>('screen');
  const [selectedQuality, setSelectedQuality] = useState<StreamQualityId>(quality);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCamId, setSelectedCamId] = useState<string>('');
  const [camPreviewErr, setCamPreviewErr] = useState<string | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedQuality(quality);
    setTab('screen');
  }, [open, quality]);

  useEffect(() => {
    if (!open || tab !== 'devices') return;
    if (!navigator.mediaDevices?.enumerateDevices) return;
    void navigator.mediaDevices
      .enumerateDevices()
      .then((list) => {
        const vids = list.filter((d) => d.kind === 'videoinput');
        setCameras(vids);
        if (vids.length > 0) setSelectedCamId((prev) => prev || vids[0].deviceId);
      })
      .catch(() => {});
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
          className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[91] w-[94vw] max-w-[600px] max-h-[calc(100vh-32px)] flex flex-col rounded-[16px] overflow-hidden focus:outline-none"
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
                  Pick resolution, then choose your display or window in the native picker (100% Free)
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
            {/* Simple 2-mode toggle: Screen Share | Camera */}
            <div
              role="tablist"
              aria-label="Share source type"
              className="grid grid-cols-2 gap-1.5 p-1 rounded-[10px]"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
            >
              {([
                { id: 'screen', label: 'Screen & Audio', icon: Monitor },
                { id: 'devices', label: 'Camera', icon: Camera },
              ] as const).map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(t.id)}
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
                  className="relative aspect-video w-full max-h-[220px] rounded-[12px] overflow-hidden flex items-center justify-center"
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
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {cameras.length > 0 ? (
                    cameras.map((cam, idx) => {
                      const active = selectedCamId === cam.deviceId;
                      return (
                        <button
                          key={cam.deviceId || idx}
                          type="button"
                          onClick={() => setSelectedCamId(cam.deviceId)}
                          className="lc-press px-3 py-2 rounded-[9px] text-left cursor-pointer flex items-center justify-between gap-2"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                            border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                          }}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <Camera size={14} style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }} />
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
            ) : (
              <div className="space-y-4">
                {/* Stream Quality selector (all tiers free!) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                      Stream Resolution &amp; FPS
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

                <div
                  className="px-3.5 py-2.5 rounded-[10px] flex items-center gap-2.5 text-[12px]"
                  style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  <Volume2 size={14} className="shrink-0" style={{ color: 'var(--status-online)' }} />
                  <span>Click <strong>Start Screen Share</strong> to open the native picker — select any display, window, or browser tab with system audio.</span>
                </div>
              </div>
            )}

            {/* Footer actions (Cancel LEFT, Stream RIGHT) */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                  style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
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
                <span>{tab === 'devices' ? 'Start Camera' : 'Start Screen Share'}</span>
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
