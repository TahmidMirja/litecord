import type { UserStatus } from '../../types/models';

export type StatusIconKind = UserStatus | 'invisible';

export const STATUS_COLORS: Record<StatusIconKind, string> = {
  online: 'var(--status-online, #23A559)',
  idle: 'var(--status-idle, #E5A030)',
  dnd: 'var(--status-dnd, #DA373C)',
  invisible: 'var(--status-offline, #6B7280)',
  offline: 'var(--status-offline, #6B7280)',
};

export const STATUS_LABELS: Record<StatusIconKind, string> = {
  online: 'Online',
  idle: 'Idle',
  dnd: 'Do not disturb',
  invisible: 'Invisible',
  offline: 'Offline',
};

export interface StatusIconProps {
  status: StatusIconKind;
  size?: number;
  ringBg?: string;
  badge?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function StatusIcon({
  status,
  size = 13,
  ringBg = 'var(--surface-1)',
  badge = false,
  className = '',
  ariaLabel,
}: StatusIconProps) {
  const color = STATUS_COLORS[status];
  const label = ariaLabel ?? STATUS_LABELS[status];
  const isBoxed = false;

  const glyph = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
      className="block shrink-0"
    >
      {status === 'online' && (
        <circle cx="6" cy="6" r="4.8" fill={color} />
      )}

      {status === 'idle' && (
        <g transform="rotate(-35 6 6)">
          <path
            d="M8.87 1.91 A5 5 0 1 0 8.87 10.09 A4.1 4.1 0 0 1 8.87 1.91 Z"
            fill={color}
          />
        </g>
      )}

      {status === 'dnd' && (
        <>
          <circle cx="6" cy="6" r="4.8" fill={color} />
          <rect x="2.8" y="5.1" width="6.4" height="1.8" rx="0.9" fill="#FFFFFF" />
        </>
      )}

      {(status === 'offline' || status === 'invisible') && (
        <>
          <circle
            cx="6"
            cy="6"
            r="4.2"
            fill={badge ? ringBg : 'none'}
            stroke={color}
            strokeWidth="1.9"
          />
          <circle cx="6" cy="6" r="1.9" fill={badge ? ringBg : 'none'} />
        </>
      )}
    </svg>
  );

  if (!badge) {
    return (
      <span
        role="img"
        aria-label={label}
        title={label}
        className={`inline-flex items-center justify-center shrink-0 ${className}`}
        style={{ width: size, height: size }}
      >
        {glyph}
      </span>
    );
  }

  const outerSize = size + 4;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center shrink-0 ${className}`}
      style={{
        width: outerSize,
        height: outerSize,
        backgroundColor: ringBg,
        borderRadius: isBoxed ? Math.max(5, Math.round(outerSize * 0.34)) : 9999,
      }}
    >
      {glyph}
    </span>
  );
}
