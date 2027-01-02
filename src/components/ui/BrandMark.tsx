// LiteCord official "LC Acoustic Monogram" brand mark:
// 'L' (Lite, zero-bloat cradle) + 'C' (Cord, concentric voice/chat arc) + live connection dot.
// Optional `variant="logo"` lazy-loads the generated WebP emblem with SVG fallback.
import { useState } from 'react';
import { BRAND_ASSETS, useGeneratedAsset } from '../../config/assets';

import homeMascotGlyph from '../../assets/generated/brand/home-mascot-glyph.png';

interface BrandMarkProps {
  size?: number;
  variant?: 'mark' | 'logo' | 'glyph' | 'home';
  className?: string;
}

function BrandGlyph({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="96 96 320 320"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className ?? ''}`.trim()}
    >
      <path
        d="M145 154V292A66 66 0 0 0 211 358H365"
        stroke="currentColor"
        strokeWidth="54"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M328.46 265.41A64.5 64.5 0 1 1 328.46 166.59"
        stroke="currentColor"
        strokeWidth="49"
        strokeLinecap="round"
      />
      <circle cx="369" cy="216" r="23" fill="currentColor" fillOpacity="0.82" />
    </svg>
  );
}

function BrandSvg({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className ?? ''}`.trim()}
    >
      <rect x="22" y="22" width="468" height="468" rx="111.4" fill="var(--accent)" />
      <rect
        x="24"
        y="24"
        width="464"
        height="464"
        rx="109.4"
        stroke="var(--accent-ink)"
        strokeOpacity="0.18"
        strokeWidth="4"
      />
      <path
        d="M145 154V292A66 66 0 0 0 211 358H365"
        stroke="var(--accent-ink)"
        strokeWidth="54"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M328.46 265.41A64.5 64.5 0 1 1 328.46 166.59"
        stroke="var(--accent-ink)"
        strokeWidth="49"
        strokeLinecap="round"
      />
      <circle cx="369" cy="216" r="23" fill="var(--accent-ink)" fillOpacity="0.82" />
    </svg>
  );
}

export function BrandMark({ size = 20, variant = 'mark', className }: BrandMarkProps) {
  const logoUrl = useGeneratedAsset(variant === 'logo' ? BRAND_ASSETS['litecord-logo'] : null);
  const [imgFailed, setImgFailed] = useState(false);

  if (variant === 'home') {
    return (
      <img
        src={homeMascotGlyph}
        alt="LiteCord Home"
        width={size}
        height={size}
        draggable={false}
        className={`shrink-0 object-contain select-none ${className ?? ''}`.trim()}
        style={{ width: size, height: size }}
      />
    );
  }

  if (variant === 'glyph') {
    return <BrandGlyph size={size} className={className} />;
  }

  if (variant === 'logo' && logoUrl && !imgFailed) {
    return (
      <img
        src={logoUrl}
        alt="LiteCord"
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onError={() => setImgFailed(true)}
        className={`shrink-0 object-contain rounded-[6px] ${className ?? ''}`.trim()}
        style={{ width: size, height: size }}
      />
    );
  }

  return <BrandSvg size={size} className={className} />;
}
