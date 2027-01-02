// Phase 3 Deterministic Zero-Drift Cosmetic Wrapper Components (0px drift contract!)
// 1. <DecoratedAvatar size={32 | 40 | 80 | 120} />
// 2. <ProfileCardShell /> (exact z-0 base, z-1 content, z-2 Profile Effect, z-3 Profile Frame)
// 3. <NameplateRow /> (42px horizontal living pill banner w/ left readability scrim)
import { memo, type ReactNode } from 'react';
import { resolveCosmeticByCategory } from '../../data/cosmeticsRegistry';
import { useAppStore } from '../../stores/useAppStore';
import { useCosmeticsStore } from '../../stores/useCosmeticsStore';
import { useVoiceStore } from '../../stores/useVoiceStore';
import type { UserStatus } from '../../types/models';
import { StatusIcon } from '../ui/StatusIcon';
import { AvatarDecorationVisual, NameplateVisual, ProfileEffectVisual, ProfileFrameVisual } from './CosmeticRenderers';

export const DecoratedAvatar = memo(function DecoratedAvatar({
  size = 40,
  imageUrl,
  initials,
  color = '#4F7DF3',
  alt = '',
  status,
  ringBg = 'var(--surface-1)',
  decorationId,
  speaking = false,
  className = '',
}: {
  size?: number;
  imageUrl?: string | null;
  initials: string;
  color?: string;
  alt?: string;
  status?: UserStatus;
  ringBg?: string;
  decorationId?: string | null;
  speaking?: boolean;
  className?: string;
}) {
  const potatoMode = useAppStore((s) => s.potatoMode);
  const gameModeActive = useVoiceStore((s) => s.gameModeActive);
  const showCosmetics = useCosmeticsStore((s) => s.showCosmetics);
  const paused = potatoMode || gameModeActive;
  const deco = showCosmetics ? resolveCosmeticByCategory('avatar_decoration', decorationId) : null;
  const badgeSize = Math.min(22, Math.max(10, Math.round(size * 0.24)));

  return (
    <div
      className={`lc-decorated-avatar inline-flex items-center justify-center select-none ${className}`}
      style={{ width: size, height: size }}
    >
      {/* Avatar Circle (z-1) */}
      <div
        className="relative z-[1] w-full h-full rounded-full overflow-hidden flex items-center justify-center font-semibold text-white"
        style={{
          backgroundColor: color,
          fontSize: Math.max(11, Math.round(size * 0.36)),
          boxShadow: speaking
            ? '0 0 0 2.5px #23A559, 0 0 8px rgba(35,165,89,0.55)'
            : 'inset 0 0 0 1px rgba(255,255,255,0.08)',
        }}
      >
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={alt}
            className="w-full h-full object-cover"
            loading={size <= 40 ? 'eager' : 'lazy'}
            decoding={size <= 40 ? 'sync' : 'async'}
          />
        ) : (
          <span aria-hidden={alt ? undefined : 'true'}>{(initials || '?').slice(0, 2).toUpperCase()}</span>
        )}
      </div>

      {/* Decoration Layer (mathematically centered at 120% x 120%, z-2) */}
      {deco && (
        <div className="lc-decorated-avatar-layer" data-cosmetic-id={deco.id}>
          <AvatarDecorationVisual item={deco} paused={paused} />
        </div>
      )}

      {/* Status Dot (locked at bottom: 2%, right: 2%, z-3 with crisp cutout!) */}
      {status && (
        <span className="lc-decorated-avatar-status">
          <StatusIcon status={status} size={badgeSize} ringBg={ringBg} badge />
        </span>
      )}
    </div>
  );
});

export const ProfileCardShell = memo(function ProfileCardShell({
  effectId,
  frameId,
  className = '',
  style,
  children,
}: {
  effectId?: string | null;
  frameId?: string | null;
  className?: string;
  style?: React.CSSProperties;
  children: ReactNode;
}) {
  const potatoMode = useAppStore((s) => s.potatoMode);
  const gameModeActive = useVoiceStore((s) => s.gameModeActive);
  const showCosmetics = useCosmeticsStore((s) => s.showCosmetics);
  const paused = potatoMode || gameModeActive;
  const fx = showCosmetics ? resolveCosmeticByCategory('profile_effect', effectId) : null;
  const frame = showCosmetics ? resolveCosmeticByCategory('profile_frame', frameId) : null;

  return (
    <div className={`lc-profile-card-shell rounded-[16px] ${className}`} style={style}>
      {/* z-2 content container (clips banner cleanly without clipping outer frame!) */}
      <div className="relative z-[2] rounded-[inherit] overflow-hidden">
        {children}
      </div>

      {/* z-1 Profile Effect Layer (sits behind text/buttons for crisp readability!) */}
      {fx && (
        <div className="lc-profile-effect-layer lc-cosm-live" data-cosmetic-id={fx.id}>
          <ProfileEffectVisual item={fx} liveCanvas={!paused} paused={paused} />
        </div>
      )}

      {/* z-3 Profile Frame Layer (flush at inset: -10px, overflow: visible) */}
      {frame && (
        <div className="lc-profile-frame-layer lc-cosm-live" data-cosmetic-id={frame.id}>
          <ProfileFrameVisual item={frame} paused={paused} />
        </div>
      )}
    </div>
  );
});

export const NameplateRow = memo(function NameplateRow({
  nameplateId,
  className = '',
  children,
}: {
  nameplateId?: string | null;
  className?: string;
  children: ReactNode;
}) {
  const potatoMode = useAppStore((s) => s.potatoMode);
  const gameModeActive = useVoiceStore((s) => s.gameModeActive);
  const showCosmetics = useCosmeticsStore((s) => s.showCosmetics);
  const paused = potatoMode || gameModeActive;
  const np = showCosmetics ? resolveCosmeticByCategory('nameplate', nameplateId) : null;

  // CRITICAL: Always preserve `flex items-center min-w-0` when `!np` so DM & member rows never collapse vertically!
  if (!np) {
    return <div className={`flex items-center min-w-0 ${className}`}>{children}</div>;
  }

  return (
    <div className="lc-nameplate-row lc-cosm-live flex items-center" data-cosmetic-id={np.id}>
      <NameplateVisual item={np} paused={paused} />
      <div className={`relative z-[1] flex items-center w-full min-w-0 ${className}`}>
        {children}
      </div>
    </div>
  );
});
