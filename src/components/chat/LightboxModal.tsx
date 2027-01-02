// Full-screen image & attachment viewer: smooth 50%–400% zoom, drag-to-pan, Copy Image (PNG),
// reliable Tauri/WebView2 Download (blob fetch) & Open External URL, Esc close.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  RotateCcw,
  ShieldAlert,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBytes } from '../../lib/compressImage';
import { sanitizeUrl } from '../../lib/markdown';
import { copyImageUrlToClipboard } from '../../lib/clipboardImage';
import { openSafeUrl, saveDownloadFile } from '../../lib/tauri';

export interface LightboxAttachment {
  url: string;
  filename: string;
  contentType?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
}

export interface LightboxModalProps {
  open: boolean;
  attachment: LightboxAttachment | null;
  attachments?: LightboxAttachment[];
  initialIndex?: number;
  onIndexChange?: (index: number) => void;
  onClose: () => void;
  onOpenUrl?: (url: string) => void;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

function isImageAttachment(attachment: LightboxAttachment): boolean {
  if (attachment.contentType) {
    return attachment.contentType.toLowerCase().startsWith('image/');
  }
  return IMAGE_EXT_RE.test(attachment.filename);
}

function getPreviewUrl(attachment: LightboxAttachment | null): {
  previewSrc: string | null;
  safeExternalUrl: string | null;
} {
  if (!attachment) return { previewSrc: null, safeExternalUrl: null };
  const safeHttp = sanitizeUrl(attachment.url);
  if (safeHttp) {
    return { previewSrc: safeHttp, safeExternalUrl: safeHttp };
  }
  const trimmed = attachment.url.trim();
  if (trimmed.startsWith('blob:') && isImageAttachment(attachment)) {
    return { previewSrc: trimmed, safeExternalUrl: null };
  }
  return { previewSrc: null, safeExternalUrl: null };
}

function sanitizeDownloadFilename(name?: string): string {
  const cleaned = (name || 'attachment')
    .replace(/[\r\n\0/\\]+/g, '_')
    .trim();
  return cleaned.slice(0, 160) || 'attachment';
}

function clampZoom(value: number): number {
  return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value)) * 100) / 100;
}

export function LightboxModal({
  open,
  attachment,
  attachments,
  initialIndex,
  onIndexChange,
  onClose,
  onOpenUrl,
}: LightboxModalProps) {
  const gallery = useMemo<LightboxAttachment[]>(() => {
    if (attachments && attachments.length > 0) return attachments;
    return attachment ? [attachment] : [];
  }, [attachments, attachment]);

  const computeInitialIndex = () => {
    if (typeof initialIndex === 'number' && initialIndex >= 0 && initialIndex < gallery.length) {
      return initialIndex;
    }
    if (attachment && attachments && attachments.length > 0) {
      const found = attachments.findIndex((item) => item.url === attachment.url);
      if (found >= 0) return found;
    }
    return 0;
  };

  const [activeIndex, setActiveIndex] = useState(computeInitialIndex);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [copiedImage, setCopiedImage] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);

  useEffect(() => {
    if (open) {
      setActiveIndex(computeInitialIndex());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, attachment?.url, initialIndex, gallery.length]);

  const safeIndex = gallery.length > 0 ? Math.min(Math.max(0, activeIndex), gallery.length - 1) : 0;
  const currentAttachment = gallery[safeIndex] ?? attachment ?? null;
  const hasMultiple = gallery.length > 1;

  const resetTransform = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDragging(false);
    dragRef.current = null;
  }, []);

  useEffect(() => {
    resetTransform();
    setCopiedImage(false);
    setActionError(null);
  }, [currentAttachment?.url, open, resetTransform]);

  const goPrev = () => {
    if (!hasMultiple) return;
    const next = (safeIndex - 1 + gallery.length) % gallery.length;
    setActiveIndex(next);
    onIndexChange?.(next);
  };

  const goNext = () => {
    if (!hasMultiple) return;
    const next = (safeIndex + 1) % gallery.length;
    setActiveIndex(next);
    onIndexChange?.(next);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => clampZoom(z + ZOOM_STEP));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => {
          const next = clampZoom(z - ZOOM_STEP);
          if (next <= 1) setPan({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === '0') {
        e.preventDefault();
        resetTransform();
      } else if (hasMultiple && e.key === 'ArrowLeft') {
        e.preventDefault();
        setActiveIndex((idx) => {
          const next = (idx - 1 + gallery.length) % gallery.length;
          onIndexChange?.(next);
          return next;
        });
      } else if (hasMultiple && e.key === 'ArrowRight') {
        e.preventDefault();
        setActiveIndex((idx) => {
          const next = (idx + 1) % gallery.length;
          onIndexChange?.(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, hasMultiple, gallery.length, onIndexChange, resetTransform]);

  const { previewSrc, safeExternalUrl } = useMemo(
    () => getPreviewUrl(currentAttachment),
    [currentAttachment],
  );
  const canRenderImage = Boolean(currentAttachment && isImageAttachment(currentAttachment) && previewSrc);
  const downloadName = sanitizeDownloadFilename(currentAttachment?.filename);

  const handleOpenExternal = async () => {
    const targetUrl = safeExternalUrl ?? previewSrc;
    if (!targetUrl) return;
    setActionError(null);
    try {
      if (onOpenUrl && safeExternalUrl) {
        onOpenUrl(safeExternalUrl);
      } else if (safeExternalUrl) {
        await openSafeUrl(safeExternalUrl);
      } else {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setActionError(err instanceof Error ? `Could not open URL: ${err.message}` : 'Could not open URL.');
    }
  };

  const handleDownload = async () => {
    if (!previewSrc || downloading) return;
    setDownloading(true);
    setActionError(null);
    try {
      const res = await fetch(previewSrc);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const savedPath = await saveDownloadFile(downloadName, blob);
      setActionError(null);
      setCopiedImage(false);
      // Surface subtle saved confirmation inside Lightbox error/status slot via toast event
      window.dispatchEvent(new CustomEvent('lc:toast', { detail: `Saved to Downloads: ${savedPath.split(/[\\/]/).pop() || downloadName}` }));
    } catch {
      if (safeExternalUrl) {
        try {
          await openSafeUrl(safeExternalUrl);
        } catch {
          setActionError('Download failed — try opening the link externally.');
        }
      } else {
        setActionError('Download failed.');
      }
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyImage = async () => {
    if (!previewSrc || !canRenderImage) return;
    setActionError(null);
    try {
      const mode = await copyImageUrlToClipboard(previewSrc);
      setCopiedImage(true);
      window.dispatchEvent(new CustomEvent('lc:toast', { detail: mode === 'image' ? 'Image copied!' : 'Image link copied' }));
      window.setTimeout(() => setCopiedImage(false), 1800);
    } catch {
      try {
        await navigator.clipboard.writeText(safeExternalUrl ?? previewSrc);
        setCopiedImage(true);
        window.dispatchEvent(new CustomEvent('lc:toast', { detail: 'Image link copied' }));
        window.setTimeout(() => setCopiedImage(false), 1800);
      } catch {
        setActionError('Could not copy image to clipboard.');
      }
    }
  };

  const handleCanvasWheel = (e: React.WheelEvent) => {
    if (!canRenderImage) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
    setZoom((z) => {
      const next = clampZoom(z + delta);
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!canRenderImage || zoom <= 1 || e.button !== 0) return;
    e.preventDefault();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
      moved: false,
    };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true;
    const maxPanX = Math.max(240, window.innerWidth * 0.75 * (zoom - 1));
    const maxPanY = Math.max(180, window.innerHeight * 0.75 * (zoom - 1));
    setPan({
      x: Math.max(-maxPanX, Math.min(maxPanX, d.origX + dx)),
      y: Math.max(-maxPanY, Math.min(maxPanY, d.origY + dy)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    if (!d.moved) {
      // Single click when zoomed toggles back to 100%
      resetTransform();
    }
    dragRef.current = null;
  };

  return (
    <Dialog.Root
      open={open && Boolean(currentAttachment)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-[80]"
          style={{ backgroundColor: 'rgba(10, 12, 16, 0.90)' }}
        />
        <Dialog.Content
          aria-describedby={undefined}
          className="lc-pop-in fixed inset-0 z-[80] flex flex-col focus:outline-none"
        >
          {/* Top toolbar */}
          <div
            className="h-14 px-4 flex items-center justify-between gap-3 shrink-0 z-[84]"
            style={{
              backgroundColor: 'var(--surface-1)',
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            <div className="min-w-0 flex items-center gap-2.5">
              <Dialog.Title
                className="text-[14px] font-semibold truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {currentAttachment?.filename ?? 'Attachment preview'}
              </Dialog.Title>
              {hasMultiple && (
                <span
                  className="text-[12px] tabular-nums shrink-0 px-2 py-0.5 rounded-[6px]"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {safeIndex + 1} / {gallery.length}
                </span>
              )}
              {(currentAttachment?.width && currentAttachment?.height) || currentAttachment?.sizeBytes ? (
                <span
                  className="hidden sm:inline text-[12px] tabular-nums shrink-0 px-2 py-0.5 rounded-[6px]"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {[
                    currentAttachment?.width && currentAttachment?.height
                      ? `${currentAttachment.width}×${currentAttachment.height}`
                      : null,
                    currentAttachment?.sizeBytes ? formatBytes(currentAttachment.sizeBytes) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {canRenderImage && (
                <div
                  className="inline-flex items-center p-0.5 rounded-[8px]"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setZoom((z) => {
                        const next = clampZoom(z - ZOOM_STEP);
                        if (next <= 1) setPan({ x: 0, y: 0 });
                        return next;
                      });
                    }}
                    disabled={zoom <= MIN_ZOOM}
                    aria-label="Zoom out"
                    className="flex items-center justify-center w-7 h-7 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-40 disabled:cursor-default"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <ZoomOut size={14} strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={resetTransform}
                    title="Reset zoom (0)"
                    className="px-2 h-7 text-[12px] font-semibold tabular-nums hover:bg-[var(--surface-4)] rounded-[6px] cursor-pointer min-w-[50px]"
                    style={{ color: zoom !== 1 ? 'var(--accent)' : 'var(--text-primary)' }}
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
                    disabled={zoom >= MAX_ZOOM}
                    aria-label="Zoom in"
                    className="flex items-center justify-center w-7 h-7 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-40 disabled:cursor-default"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <ZoomIn size={14} strokeWidth={1.75} />
                  </button>
                  {(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
                    <button
                      type="button"
                      onClick={resetTransform}
                      aria-label="Reset view"
                      title="Reset view"
                      className="flex items-center justify-center w-7 h-7 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <RotateCcw size={13} strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              )}

              {canRenderImage && previewSrc && (
                <button
                  type="button"
                  onClick={() => void handleCopyImage()}
                  aria-label="Copy image"
                  className="lc-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] text-[12.5px] font-medium hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{
                    backgroundColor: copiedImage ? 'rgba(35,165,89,0.16)' : 'var(--surface-2)',
                    border: `1px solid ${copiedImage ? 'var(--status-online)' : 'var(--border-subtle)'}`,
                    color: copiedImage ? 'var(--status-online)' : 'var(--text-primary)',
                  }}
                >
                  {copiedImage ? <Check size={14} strokeWidth={2} /> : <Copy size={14} strokeWidth={1.75} />}
                  <span className="hidden sm:inline">{copiedImage ? 'Copied' : 'Copy'}</span>
                </button>
              )}

              {safeExternalUrl && (
                <button
                  type="button"
                  onClick={() => void handleOpenExternal()}
                  aria-label="Open original URL"
                  className="lc-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] text-[12.5px] font-medium hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <ExternalLink size={14} strokeWidth={1.75} />
                  <span className="hidden sm:inline">Open</span>
                </button>
              )}

              {previewSrc && (
                <button
                  type="button"
                  onClick={() => void handleDownload()}
                  disabled={downloading}
                  aria-label="Download attachment"
                  className="lc-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] text-[12.5px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {downloading ? (
                    <Loader2 size={14} strokeWidth={1.75} className="animate-spin" />
                  ) : (
                    <Download size={14} strokeWidth={1.75} />
                  )}
                  <span className="hidden sm:inline">{downloading ? 'Saving…' : 'Download'}</span>
                </button>
              )}

              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close viewer"
                  className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer ml-1"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <X size={16} strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {actionError && (
            <div
              className="px-4 py-1.5 text-[12px] text-center shrink-0"
              style={{ backgroundColor: 'rgba(218,55,60,0.16)', color: '#F28B8B' }}
            >
              {actionError}
            </div>
          )}

          {/* Center pan & zoom canvas */}
          <div
            onWheel={handleCanvasWheel}
            onClick={(e) => {
              if (e.target === e.currentTarget && zoom <= 1) onClose();
            }}
            className="relative flex-1 overflow-hidden flex items-center justify-center p-6 select-none"
          >
            {hasMultiple && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                aria-label="Previous attachment"
                className="lc-press fixed left-4 top-1/2 -translate-y-1/2 z-[82] flex items-center justify-center w-10 h-10 rounded-full hover:bg-[var(--surface-4)] cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                  boxShadow: 'var(--shadow-popover)',
                }}
              >
                <ChevronLeft size={20} strokeWidth={1.75} />
              </button>
            )}

            {hasMultiple && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                aria-label="Next attachment"
                className="lc-press fixed right-4 top-1/2 -translate-y-1/2 z-[82] flex items-center justify-center w-10 h-10 rounded-full hover:bg-[var(--surface-4)] cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                  boxShadow: 'var(--shadow-popover)',
                }}
              >
                <ChevronRight size={20} strokeWidth={1.75} />
              </button>
            )}

            {canRenderImage && previewSrc ? (
              <img
                src={previewSrc}
                alt={currentAttachment?.filename ?? 'Attachment'}
                draggable={false}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onClick={(e) => {
                  e.stopPropagation();
                  if (zoom <= 1) {
                    setZoom(2);
                  }
                }}
                className="rounded-[8px] select-none touch-none max-w-full max-h-full object-contain"
                style={{
                  transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                  transformOrigin: 'center center',
                  transition: dragging ? 'none' : 'transform 120ms ease-out',
                  cursor: zoom > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--surface-0)',
                }}
              />
            ) : !previewSrc ? (
              <div
                className="w-full max-w-sm p-6 rounded-[12px] flex flex-col items-center text-center gap-3"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  border: '1px solid var(--border-default)',
                  boxShadow: 'var(--shadow-popover)',
                }}
              >
                <div
                  className="w-11 h-11 rounded-[10px] flex items-center justify-center"
                  style={{ backgroundColor: 'rgba(217, 79, 79, 0.14)', color: 'var(--status-dnd)' }}
                >
                  <ShieldAlert size={20} strokeWidth={1.75} />
                </div>
                <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Unsafe or invalid attachment URL
                </div>
                <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  LiteCord blocked this URL because only verified http and https links are allowed.
                </p>
              </div>
            ) : (
              <div
                className="w-full max-w-sm p-6 rounded-[12px] flex flex-col items-center text-center gap-3"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  border: '1px solid var(--border-default)',
                  boxShadow: 'var(--shadow-popover)',
                }}
              >
                <div
                  className="w-12 h-12 rounded-[10px] flex items-center justify-center"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <FileText size={22} strokeWidth={1.75} />
                </div>
                <div className="space-y-1 max-w-full">
                  <div
                    className="text-[14px] font-semibold break-words"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {currentAttachment?.filename}
                  </div>
                  <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {currentAttachment?.contentType || 'File attachment'}
                    {currentAttachment?.sizeBytes ? ` · ${formatBytes(currentAttachment.sizeBytes)}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleDownload()}
                    className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    <Download size={14} strokeWidth={1.75} />
                    <span>Download</span>
                  </button>
                  {safeExternalUrl && (
                    <button
                      type="button"
                      onClick={() => void handleOpenExternal()}
                      className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-3)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <ExternalLink size={14} strokeWidth={1.75} />
                      <span>Open</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div
            className="h-8 px-4 flex items-center justify-center text-[11.5px] shrink-0"
            style={{ color: 'var(--text-muted)', backgroundColor: 'var(--surface-1)', borderTop: '1px solid var(--border-subtle)' }}
          >
            Scroll to zoom (50%–400%) · Drag to pan when zoomed · Press 0 to reset · Esc to close
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
