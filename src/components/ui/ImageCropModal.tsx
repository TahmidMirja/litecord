// Zero-dependency lightweight Image Crop & Adjust Modal (Pure HTML5 Canvas + Pointer Capture).
// Supports drag up/down/left/right, zoom slider, arrow nudge buttons, and safe-zone previews
// for Profile Avatars (circle 1:1), Server Icons (squircle 1:1), Group Icons (circle 1:1),
// Profile Banners (5:2), and Server Banners (16:7). Always outputs crisp WebP.
// Animated GIFs offer a 1-click "Keep GIF" bypass so animations are never lost.
import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export type CropShape = 'circle' | 'squircle' | 'banner';

export interface ImageCropModalProps {
  file: File | null;
  shape: CropShape;
  title?: string;
  /** Aspect ratio width / height (defaults: 1 for circle/squircle, 2.4 for banner) */
  aspect?: number;
  /** Output max width in px (defaults: 512 icon/avatar, 1280 banner) */
  outputWidth?: number;
  /** Output max height in px (defaults: 512 icon/avatar, 534 banner) */
  outputHeight?: number;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void | Promise<void>;
}

const DEFAULT_ASPECT: Record<CropShape, number> = {
  circle: 1,
  squircle: 1,
  banner: 2.4,
};

export function ImageCropModal({
  file,
  shape,
  title,
  aspect,
  outputWidth,
  outputHeight,
  onCancel,
  onConfirm,
}: ImageCropModalProps) {
  const ratio = aspect ?? DEFAULT_ASPECT[shape];
  const frameW = shape === 'banner' ? 420 : 280;
  const frameH = Math.round(frameW / ratio);
  const outW = outputWidth ?? (shape === 'banner' ? 1280 : 512);
  const outH = outputHeight ?? Math.round(outW / ratio);

  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);

  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const isGif = Boolean(file && (file.type === 'image/gif' || /\.gif$/i.test(file.name)));

  useEffect(() => {
    if (!file) {
      setImgUrl(null);
      setNaturalSize(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setImgUrl(url);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  // Base scale so image always covers the entire crop frame at zoom=1.
  const baseScale = naturalSize
    ? Math.max(frameW / naturalSize.w, frameH / naturalSize.h)
    : 1;
  const renderScale = baseScale * zoom;
  const drawW = (naturalSize?.w ?? frameW) * renderScale;
  const drawH = (naturalSize?.h ?? frameH) * renderScale;
  const maxX = Math.max(0, (drawW - frameW) / 2);
  const maxY = Math.max(0, (drawH - frameH) / 2);

  const clampOffset = (x: number, y: number, z = zoom) => {
    const rs = baseScale * z;
    const dw = (naturalSize?.w ?? frameW) * rs;
    const dh = (naturalSize?.h ?? frameH) * rs;
    const mx = Math.max(0, (dw - frameW) / 2);
    const my = Math.max(0, (dh - frameH) / 2);
    return {
      x: Math.max(-mx, Math.min(mx, x)),
      y: Math.max(-my, Math.min(my, y)),
    };
  };

  const handleZoomChange = (nextZoom: number) => {
    const clampedZ = Math.max(1, Math.min(3, nextZoom));
    setZoom(clampedZ);
    setOffset((prev) => clampOffset(prev.x, prev.y, clampedZ));
  };

  const nudge = (dx: number, dy: number) => {
    setOffset((prev) => clampOffset(prev.x + dx, prev.y + dy));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!naturalSize) return;
    e.preventDefault();
    dragRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    setOffset(clampOffset(d.ox + (e.clientX - d.x), d.oy + (e.clientY - d.y)));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handleApply = async () => {
    if (!file || !imgRef.current || !naturalSize || busy) return;
    setBusy(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      // Map crop viewport back into source image coordinates
      const srcW = frameW / renderScale;
      const srcH = frameH / renderScale;
      const srcX = (naturalSize.w - srcW) / 2 - offset.x / renderScale;
      const srcY = (naturalSize.h - srcH) / 2 - offset.y / renderScale;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        imgRef.current,
        Math.max(0, srcX),
        Math.max(0, srcY),
        Math.min(naturalSize.w, srcW),
        Math.min(naturalSize.h, srcH),
        0,
        0,
        outW,
        outH,
      );

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/webp', 0.88),
      );
      if (!blob) throw new Error('Failed to encode cropped image');
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
      const outFile = new File([blob], `${baseName}.webp`, { type: 'image/webp' });
      await onConfirm(outFile);
    } catch (err) {
      console.error('Image crop failed:', err);
    } finally {
      setBusy(false);
    }
  };

  const handleKeepOriginalGif = async () => {
    if (!file || busy) return;
    setBusy(true);
    try {
      await onConfirm(file);
    } catch (err) {
      console.error('Original GIF confirm failed:', err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={Boolean(file)} onOpenChange={(o) => { if (!o && !busy) onCancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-[120]"
          style={{ backgroundColor: 'var(--backdrop-modal, rgba(10,12,16,0.72))' }}
        />
        <Dialog.Content
          aria-describedby={undefined}
          className="lc-pop-in lc-glass-float fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[121] w-[calc(100vw-28px)] max-w-[480px] rounded-[14px] p-5 space-y-4 focus:outline-none bg-[var(--surface-3)]"
          style={{
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
            color: 'var(--text-primary)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="text-[15px] font-semibold">
              {title ?? (shape === 'banner' ? 'Crop & Adjust Banner' : 'Crop & Adjust Image')}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                disabled={busy}
                aria-label="Close crop dialog"
                className="flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </Dialog.Close>
          </div>

          <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            Drag the image up, down, left, or right — or use zoom and nudge controls to frame it cleanly.
          </p>

          {/* Interactive Crop Frame */}
          <div className="flex items-center justify-center">
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={(e) => {
                e.preventDefault();
                handleZoomChange(zoom + (e.deltaY < 0 ? 0.1 : -0.1));
              }}
              className="relative overflow-hidden cursor-grab active:cursor-grabbing select-none touch-none max-w-full"
              style={{
                width: frameW,
                height: frameH,
                borderRadius: shape === 'circle' ? '9999px' : shape === 'squircle' ? '28px' : '12px',
                backgroundColor: 'var(--surface-0)',
                border: '2px solid var(--accent)',
              }}
            >
              {imgUrl && (
                <img
                  ref={imgRef}
                  src={imgUrl}
                  alt="Crop preview"
                  draggable={false}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
                  }}
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    width: drawW,
                    height: drawH,
                    maxWidth: 'none',
                    maxHeight: 'none',
                    transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                    pointerEvents: 'none',
                  }}
                />
              )}
              {/* Subtle rule-of-thirds frame lines */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.22)',
                }}
              />
            </div>
          </div>

          {/* Zoom + Directional Nudge Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 flex-1 min-w-[180px]">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => handleZoomChange(zoom - 0.15)}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ZoomOut size={14} strokeWidth={1.75} />
              </button>
              <input
                type="range"
                min={1}
                max={3}
                step={0.02}
                value={zoom}
                onChange={(e) => handleZoomChange(Number(e.target.value))}
                aria-label="Zoom level"
                className="flex-1 accent-[var(--accent)] cursor-pointer"
              />
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => handleZoomChange(zoom + 0.15)}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ZoomIn size={14} strokeWidth={1.75} />
              </button>
              <span className="tabular-nums text-[11px] w-10 text-right" style={{ color: 'var(--text-muted)' }}>
                {Math.round(zoom * 100)}%
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Move image up"
                disabled={maxY <= 0}
                onClick={() => nudge(0, 18)}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] disabled:opacity-35 cursor-pointer"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
              >
                <ArrowUp size={13} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                aria-label="Move image down"
                disabled={maxY <= 0}
                onClick={() => nudge(0, -18)}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] disabled:opacity-35 cursor-pointer"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
              >
                <ArrowDown size={13} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                aria-label="Move image left"
                disabled={maxX <= 0}
                onClick={() => nudge(18, 0)}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] disabled:opacity-35 cursor-pointer"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
              >
                <ArrowLeft size={13} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                aria-label="Move image right"
                disabled={maxX <= 0}
                onClick={() => nudge(-18, 0)}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] disabled:opacity-35 cursor-pointer"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
              >
                <ArrowRight size={13} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                aria-label="Reset position and zoom"
                onClick={() => {
                  setZoom(1);
                  setOffset({ x: 0, y: 0 });
                }}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer ml-0.5"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
              >
                <RotateCcw size={13} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {/* Global Button Order: Negative / Cancel on LEFT, Positive / Apply on RIGHT */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="lc-press h-9 px-3.5 rounded-[8px] text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--surface-2)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-secondary)',
              }}
            >
              Cancel
            </button>
            <div className="flex items-center gap-2">
              {isGif && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleKeepOriginalGif()}
                  className="lc-press h-9 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                >
                  Keep Animated GIF
                </button>
              )}
              <button
                type="button"
                disabled={busy || !naturalSize}
                onClick={() => void handleApply()}
                className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {busy ? 'Applying…' : 'Apply & Upload'}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
