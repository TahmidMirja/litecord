// Reusable GPU-composited Motion & Profile Effects Engine (100% Free, Clean-Room CSS/SVG)
// Calm, tasteful, refined ambient motion — zero tacky glare/flicker, ZERO backdrop-filter.
// Auto-pauses ALL loops in Potato Mode, OS prefers-reduced-motion, hidden tab, or unfocused window.
import { useEffect, useState, type ReactNode } from 'react';
import type { AvatarFrame, BannerStyle } from '../../config/brand';
import { useAppStore } from '../../stores/useAppStore';

export function useAmbientActive(): boolean {
  const potatoMode = useAppStore((s) => s.potatoMode);
  const reducedMotionOverride = useAppStore((s) => s.reducedMotionOverride);
  const autoPauseUnfocused = useAppStore((s) => s.autoPauseUnfocused);
  const sleeping = useAppStore((s) => s.sleeping);

  const [docVisible, setDocVisible] = useState(
    typeof document === 'undefined' ? true : !document.hidden,
  );
  const [winFocused, setWinFocused] = useState(
    typeof document === 'undefined' ? true : document.hasFocus(),
  );
  const [osReduced, setOsReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    const onVis = () => setDocVisible(!document.hidden);
    const onFocus = () => setWinFocused(true);
    const onBlur = () => setWinFocused(false);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMq = () => setOsReduced(Boolean(mq?.matches));
    mq?.addEventListener?.('change', onMq);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      mq?.removeEventListener?.('change', onMq);
    };
  }, []);

  if (potatoMode || reducedMotionOverride || osReduced || sleeping || !docVisible) return false;
  if (autoPauseUnfocused && !winFocused) return false;
  return true;
}

interface ProfileBannerEffectProps {
  style?: BannerStyle;
  baseColor: string;
  imageUrl?: string | null;
  heightClass?: string;
  children?: ReactNode;
}

function getStaticGradient(style: BannerStyle, baseColor: string): string {
  switch (style) {
    case 'water-flow':
      return `linear-gradient(135deg, #132132 0%, ${baseColor || '#223A58'} 55%, #192E42 100%)`;
    case 'ember-drift':
      return 'linear-gradient(155deg, #1C1512 0%, #342018 58%, #4F2C1E 100%)';
    case 'aurora-mist':
      return 'linear-gradient(135deg, #141A28 0%, #1F2E4A 52%, #182A30 100%)';
    case 'midnight-rain':
      return 'linear-gradient(180deg, #12161F 0%, #1A212E 100%)';
    case 'calm-stardust':
      return 'linear-gradient(145deg, #12141B 0%, #1C202B 100%)';
    case 'static-matte':
    default:
      return `linear-gradient(135deg, ${baseColor || '#252A36'} 0%, #1A1D26 100%)`;
  }
}

export function ProfileBannerEffect({
  style = 'aurora-mist',
  baseColor,
  imageUrl,
  heightClass = 'h-24',
  children,
}: ProfileBannerEffectProps) {
  const ambientOn = useAmbientActive();
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  const hasImage = Boolean(imageUrl && !imgFailed);
  const staticGradient = getStaticGradient(style, baseColor);
  const gpuStyle = ambientOn ? ({ willChange: 'transform, opacity' } as const) : undefined;
  const overlayScale = hasImage ? 0.6 : 1;

  return (
    <div
      className={`relative w-full ${heightClass} overflow-hidden select-none ${!ambientOn ? 'lc-ambient-paused' : ''}`}
      style={{ background: staticGradient }}
    >
      {hasImage && imageUrl && (
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}

      {/* Rich Mode: gentle GPU-composited transform/opacity overlays over static WebP or gradient.
          Potato Mode / paused / hidden / unfocused: unmounted over images, static over gradients. */}
      {style === 'aurora-mist' && (!hasImage || ambientOn) && (
        <div
          aria-hidden="true"
          className="lc-ambient-anim absolute -inset-8 pointer-events-none"
          style={{
            ...gpuStyle,
            opacity: (ambientOn ? 0.55 : 0.34) * overlayScale,
            background:
              'radial-gradient(ellipse 60% 70% at 22% 72%, rgba(79,125,243,0.28), transparent 60%), radial-gradient(ellipse 55% 65% at 78% 28%, rgba(59,165,93,0.18), transparent 62%)',
            animation: ambientOn ? 'lc-aurora-drift 18s ease-in-out infinite' : 'none',
          }}
        />
      )}

      {style === 'water-flow' && (!hasImage || ambientOn) && (
        <>
          <div
            aria-hidden="true"
            className="lc-ambient-anim absolute -inset-6 pointer-events-none"
            style={{
              ...gpuStyle,
              opacity: (ambientOn ? 0.5 : 0.3) * overlayScale,
              background:
                'radial-gradient(ellipse 70% 50% at 30% 60%, rgba(96,152,232,0.25), transparent 60%), linear-gradient(110deg, transparent 30%, rgba(255,255,255,0.06) 50%, transparent 70%)',
              animation: ambientOn ? 'lc-water-drift 16s ease-in-out infinite' : 'none',
            }}
          />
          {ambientOn && (
            <div
              aria-hidden="true"
              className="lc-ambient-anim absolute inset-y-0 left-0 w-1/3 pointer-events-none"
              style={{
                ...gpuStyle,
                opacity: 0.42 * overlayScale,
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(165,205,255,0.16) 50%, transparent 100%)',
                animation: 'lc-water-sheen 9s ease-in-out infinite',
              }}
            />
          )}
        </>
      )}

      {style === 'ember-drift' && (!hasImage || ambientOn) && (
        <>
          <div
            aria-hidden="true"
            className="lc-ambient-anim absolute inset-0 pointer-events-none"
            style={{
              ...gpuStyle,
              opacity: (ambientOn ? 0.6 : 0.35) * overlayScale,
              background:
                'radial-gradient(ellipse 65% 55% at 20% 95%, rgba(217,119,66,0.28), transparent 62%), radial-gradient(ellipse 50% 45% at 85% 90%, rgba(229,160,48,0.16), transparent 60%)',
              animation: ambientOn ? 'lc-aurora-drift 20s ease-in-out infinite' : 'none',
            }}
          />
          {ambientOn && (
            <>
              <span
                aria-hidden="true"
                className="lc-ambient-anim absolute bottom-1 left-[22%] w-1 h-1 rounded-full pointer-events-none"
                style={{
                  ...gpuStyle,
                  backgroundColor: 'rgba(244,162,97,0.7)',
                  animation: 'lc-ember-rise 6.5s ease-in-out infinite',
                }}
              />
              <span
                aria-hidden="true"
                className="lc-ambient-anim absolute bottom-0 left-[64%] w-1 h-1 rounded-full pointer-events-none"
                style={{
                  ...gpuStyle,
                  backgroundColor: 'rgba(233,196,106,0.65)',
                  animation: 'lc-ember-rise 8s ease-in-out 2.4s infinite',
                }}
              />
            </>
          )}
        </>
      )}

      {style === 'midnight-rain' && (!hasImage || ambientOn) && (
        <>
          <div
            aria-hidden="true"
            className="lc-ambient-anim absolute -inset-4 pointer-events-none"
            style={{
              ...gpuStyle,
              opacity: (ambientOn ? 0.36 : 0.2) * overlayScale,
              background:
                'linear-gradient(125deg, transparent 0%, rgba(148,163,196,0.11) 48%, transparent 52%, transparent 100%)',
              animation: ambientOn ? 'lc-water-drift 14s ease-in-out infinite' : 'none',
            }}
          />
          {ambientOn && (
            <>
              <span
                aria-hidden="true"
                className="lc-ambient-anim absolute top-0 left-[24%] w-px h-7 pointer-events-none"
                style={{
                  ...gpuStyle,
                  opacity: 0.48 * overlayScale,
                  background: 'linear-gradient(180deg, transparent, rgba(186,204,235,0.5))',
                  animation: 'lc-rain-fall 2.8s linear infinite',
                }}
              />
              <span
                aria-hidden="true"
                className="lc-ambient-anim absolute top-0 left-[56%] w-px h-6 pointer-events-none"
                style={{
                  ...gpuStyle,
                  opacity: 0.42 * overlayScale,
                  background: 'linear-gradient(180deg, transparent, rgba(186,204,235,0.46))',
                  animation: 'lc-rain-fall 3.2s linear 1.1s infinite',
                }}
              />
              <span
                aria-hidden="true"
                className="lc-ambient-anim absolute top-0 left-[82%] w-px h-7 pointer-events-none"
                style={{
                  ...gpuStyle,
                  opacity: 0.38 * overlayScale,
                  background: 'linear-gradient(180deg, transparent, rgba(186,204,235,0.42))',
                  animation: 'lc-rain-fall 3.5s linear 0.6s infinite',
                }}
              />
            </>
          )}
        </>
      )}

      {style === 'calm-stardust' && (!hasImage || ambientOn) && (
        <>
          <div
            aria-hidden="true"
            className="lc-ambient-anim absolute inset-0 pointer-events-none"
            style={{
              ...gpuStyle,
              opacity: (ambientOn ? 0.45 : 0.28) * overlayScale,
              background:
                'radial-gradient(circle at 24% 38%, rgba(226,232,240,0.14) 0%, transparent 28%), radial-gradient(circle at 74% 62%, rgba(79,125,243,0.12) 0%, transparent 32%)',
              animation: ambientOn ? 'lc-aurora-drift 22s ease-in-out infinite' : 'none',
            }}
          />
          {ambientOn && (
            <>
              <span
                aria-hidden="true"
                className="lc-ambient-anim absolute top-[30%] left-[20%] w-1 h-1 rounded-full pointer-events-none"
                style={{
                  ...gpuStyle,
                  backgroundColor: 'rgba(226,232,240,0.6)',
                  animation: 'lc-stardust-float 7s ease-in-out infinite',
                }}
              />
              <span
                aria-hidden="true"
                className="lc-ambient-anim absolute top-[55%] left-[68%] w-1 h-1 rounded-full pointer-events-none"
                style={{
                  ...gpuStyle,
                  backgroundColor: 'rgba(186,210,255,0.58)',
                  animation: 'lc-stardust-float 9s ease-in-out 2s infinite',
                }}
              />
            </>
          )}
        </>
      )}

      {children}
    </div>
  );
}

interface AvatarFrameEffectProps {
  frame?: AvatarFrame;
  speaking?: boolean;
  shape: 'circle' | 'squircle';
}

export function AvatarFrameEffect({ frame = 'none', speaking = false, shape }: AvatarFrameEffectProps) {
  const ambientOn = useAmbientActive();
  if (shape !== 'circle') return null;

  return (
    <>
      {frame === 'minimal-ring' && (
        <span
          aria-hidden="true"
          className="absolute -inset-[2px] z-10 rounded-full pointer-events-none"
          style={{
            border: '2px solid var(--border-strong)',
            boxShadow: '0 0 0 1px rgba(255,255,255,0.08), inset 0 0 0 1px rgba(0,0,0,0.2)',
          }}
        />
      )}

      {frame === 'water-shimmer' && (
        <span
          aria-hidden="true"
          className="lc-ambient-anim absolute -inset-[2.5px] z-10 rounded-full pointer-events-none"
          style={{
            border: '2px solid rgba(79,125,243,0.52)',
            borderRightColor: 'rgba(147,208,255,0.9)',
            borderTopColor: 'rgba(99,179,237,0.72)',
            boxShadow: ambientOn ? '0 0 10px rgba(79,125,243,0.32)' : 'none',
            opacity: ambientOn ? 0.98 : 0.82,
            animation: ambientOn ? 'lc-ring-spin 12s linear infinite' : 'none',
          }}
        />
      )}

      {frame === 'ember-glow' && (
        <span
          aria-hidden="true"
          className="absolute -inset-[2.5px] z-10 rounded-full pointer-events-none"
          style={{
            border: '2.5px solid rgba(232,140,78,0.88)',
            boxShadow: ambientOn
              ? '0 0 12px rgba(232,118,52,0.42), inset 0 0 6px rgba(232,140,78,0.25)'
              : '0 0 4px rgba(217,119,66,0.25)',
          }}
        />
      )}

      {frame === 'aurora-halo' && (
        <span
          aria-hidden="true"
          className="lc-ambient-anim absolute -inset-[2.5px] z-10 rounded-full pointer-events-none"
          style={{
            border: '2px solid rgba(99,102,241,0.55)',
            borderTopColor: 'rgba(52,211,153,0.88)',
            borderRightColor: 'rgba(96,165,250,0.75)',
            boxShadow: ambientOn ? '0 0 11px rgba(79,125,243,0.28)' : 'none',
            animation: ambientOn ? 'lc-ring-spin 14s linear infinite' : 'none',
          }}
        />
      )}

      {speaking && (
        <span
          aria-hidden="true"
          className={`absolute -inset-[3.5px] z-[15] rounded-full pointer-events-none ${ambientOn ? 'lc-speak-ring' : ''}`}
          style={{
            border: '2.5px solid var(--status-online)',
            boxShadow: ambientOn ? '0 0 10px rgba(35,165,89,0.62)' : 'none',
          }}
        />
      )}
    </>
  );
}

export function SkeletonRow() {
  return (
    <div className="relative flex items-start gap-3 px-4 py-3 overflow-hidden lc-skeleton">
      <div className="w-9 h-9 rounded-full shrink-0" style={{ backgroundColor: 'var(--surface-3)' }} />
      <div className="flex-1 space-y-2 pt-0.5">
        <div className="h-3 w-28 rounded" style={{ backgroundColor: 'var(--surface-3)' }} />
        <div className="h-3 w-3/4 rounded" style={{ backgroundColor: 'var(--surface-3)' }} />
      </div>
    </div>
  );
}
