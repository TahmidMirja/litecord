import { useEffect, useState } from 'react';
import type { AvatarFrame } from '../../config/brand';
import type { UserStatus } from '../../types/models';
import { AvatarFrameEffect } from '../effects/MotionEffects';
import { StatusIcon } from './StatusIcon';

interface AvatarProps {
  initials: string;
  imageUrl?: string | null;
  alt?: string;
  color: string;
  size?: number;
  status?: UserStatus;
  shape?: 'circle' | 'squircle';
  speaking?: boolean;
  frame?: AvatarFrame;
  ringBg?: string;
}

export function Avatar({
  initials,
  imageUrl,
  alt = '',
  color,
  size = 34,
  status,
  shape = 'circle',
  speaking = false,
  frame = 'none',
  ringBg = 'var(--surface-1)',
}: AvatarProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [imageUrl]);

  const radius = shape === 'squircle' ? Math.round(size * 0.3) : 9999;
  const badgeSize = Math.max(11, Math.round(size * 0.34));
  const showImage = Boolean(imageUrl && !imgError);

  return (
    <div
      className="relative shrink-0 inline-flex items-center justify-center select-none"
      style={{ width: size, height: size }}
    >
      <AvatarFrameEffect frame={frame} speaking={speaking} shape={shape} />

      <div
        className="relative z-0 w-full h-full flex items-center justify-center font-semibold text-white overflow-hidden"
        style={{
          borderRadius: radius,
          backgroundColor: color,
          fontSize: Math.max(11, Math.round(size * 0.36)),
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)',
        }}
      >
        {showImage && imageUrl ? (
          <img
            src={imageUrl}
            alt={alt}
            className="w-full h-full object-cover"
            loading={size <= 40 ? 'eager' : 'lazy'}
            decoding={size <= 40 ? 'sync' : 'async'}
            onError={() => setImgError(true)}
          />
        ) : (
          <span aria-hidden={alt ? undefined : 'true'}>
            {(initials || '?').slice(0, 2).toUpperCase()}
          </span>
        )}
      </div>

      {status && (
        <span
          className="absolute -bottom-[2px] -right-[2px] z-20 inline-flex items-center justify-center pointer-events-none"
        >
          <StatusIcon status={status} size={badgeSize} ringBg={ringBg} badge />
        </span>
      )}
    </div>
  );
}
