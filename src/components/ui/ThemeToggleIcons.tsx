// 5 Animated Morphing SVG Theme Toggle Icons (0.35s easeInOut SVG morph, zero debug panels!)
// Selectable inside Settings -> Appearance; renders static crisp SVG in Ultra-Potato mode.
import { motion } from 'motion/react';
import { useRichMotion } from '../../hooks/useRichMotion';

export type ThemeToggleVariant = 1 | 2 | 3 | 4 | 5;

export const THEME_TOGGLE_VARIANTS: ReadonlyArray<{
  id: ThemeToggleVariant;
  label: string;
}> = [
  { id: 1, label: 'Half-Circle' },
  { id: 2, label: 'Sun-Moon Clip' },
  { id: 3, label: 'Dotted Sun' },
  { id: 4, label: 'Bulb' },
  { id: 5, label: 'Eclipse' },
];

export const THEME_ICON_STORAGE_KEY = 'lc.themeToggleVariant.v1';

export function loadThemeToggleVariant(): ThemeToggleVariant {
  try {
    const n = Number(localStorage.getItem(THEME_ICON_STORAGE_KEY));
    if (n === 1 || n === 2 || n === 3 || n === 4 || n === 5) return n;
  } catch {}
  return 2;
}

export function saveThemeToggleVariant(v: ThemeToggleVariant): void {
  try {
    localStorage.setItem(THEME_ICON_STORAGE_KEY, String(v));
  } catch {}
}

export function ThemeToggleSvg({
  variant,
  isDark,
  size = 20,
  className = '',
}: {
  variant: ThemeToggleVariant;
  isDark: boolean;
  size?: number;
  className?: string;
}) {
  const rich = useRichMotion();
  const dur = rich ? 0.35 : 0;
  const transition = { duration: dur, ease: 'easeInOut' as const };

  // 1. Half-Circle (classic contrast dial)
  if (variant === 1) {
    return (
      <motion.svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        animate={{ rotate: isDark ? 0 : 180 }}
        transition={transition}
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.9" />
        <path d="M12 3 A9 9 0 0 0 12 21 Z" fill="currentColor" />
      </motion.svg>
    );
  }

  // 2. Sun-Moon Clip
  if (variant === 2) {
    const clipId = `lc-tm2-${isDark ? 'd' : 'l'}`;
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            <motion.circle
              cx={isDark ? 16 : 26}
              cy={isDark ? 8 : -2}
              r="7.5"
              initial={false}
              animate={{ cx: isDark ? 16 : 26, cy: isDark ? 8 : -2 }}
              transition={transition}
            />
          </clipPath>
        </defs>
        <motion.circle
          cx="12"
          cy="12"
          fill="currentColor"
          initial={false}
          animate={{ r: isDark ? 8.5 : 5.2 }}
          transition={transition}
          mask={undefined}
        />
        <motion.circle
          cx={isDark ? 16.2 : 25}
          cy={isDark ? 8.2 : -1}
          r="7.2"
          fill="var(--surface-2, #1E2028)"
          initial={false}
          animate={{ cx: isDark ? 16.2 : 25, cy: isDark ? 8.2 : -1, opacity: isDark ? 1 : 0 }}
          transition={transition}
        />
        <motion.g
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          initial={false}
          animate={{ opacity: isDark ? 0 : 1, rotate: isDark ? -45 : 0, scale: isDark ? 0.5 : 1 }}
          transition={transition}
          style={{ transformOrigin: '12px 12px' }}
        >
          <line x1="12" y1="2.5" x2="12" y2="4.6" />
          <line x1="12" y1="19.4" x2="12" y2="21.5" />
          <line x1="2.5" y1="12" x2="4.6" y2="12" />
          <line x1="19.4" y1="12" x2="21.5" y2="12" />
          <line x1="5.3" y1="5.3" x2="6.8" y2="6.8" />
          <line x1="17.2" y1="17.2" x2="18.7" y2="18.7" />
          <line x1="18.7" y1="5.3" x2="17.2" y2="6.8" />
          <line x1="6.8" y1="17.2" x2="5.3" y2="18.7" />
        </motion.g>
      </svg>
    );
  }

  // 3. Dotted Sun
  if (variant === 3) {
    const rays = [0, 45, 90, 135, 180, 225, 270, 315];
    return (
      <motion.svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        initial={false}
        animate={{ rotate: isDark ? 35 : 0 }}
        transition={transition}
        aria-hidden="true"
      >
        <motion.circle
          cx="12"
          cy="12"
          fill="currentColor"
          initial={false}
          animate={{ r: isDark ? 7.5 : 4.5 }}
          transition={transition}
        />
        <motion.circle
          cx="16"
          cy="9"
          r="6"
          fill="var(--surface-2, #1E2028)"
          initial={false}
          animate={{ opacity: isDark ? 1 : 0, scale: isDark ? 1 : 0.3 }}
          transition={transition}
          style={{ transformOrigin: '16px 9px' }}
        />
        {rays.map((deg) => {
          const rad = (deg * Math.PI) / 180;
          return (
            <motion.circle
              key={deg}
              cx={12 + Math.cos(rad) * 8.6}
              cy={12 + Math.sin(rad) * 8.6}
              r="1.35"
              fill="currentColor"
              initial={false}
              animate={{ opacity: isDark ? 0 : 1, scale: isDark ? 0.2 : 1 }}
              transition={transition}
            />
          );
        })}
      </motion.svg>
    );
  }

  // 4. Bulb
  if (variant === 4) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <motion.path
          d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.65c.65.54 1.1 1.32 1.2 2.15h5.2c.1-.83.55-1.61 1.2-2.15A6 6 0 0 0 12 3Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{ fill: isDark ? 'rgba(255,255,255,0)' : 'currentColor', fillOpacity: isDark ? 0 : 0.24 }}
          transition={transition}
        />
        <motion.circle
          cx="12"
          cy="9"
          r="2.2"
          fill="currentColor"
          initial={false}
          animate={{ opacity: isDark ? 0.3 : 1, scale: isDark ? 0.65 : 1 }}
          transition={transition}
          style={{ transformOrigin: '12px 9px' }}
        />
      </svg>
    );
  }

  // 5. Eclipse
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8.2" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.45" />
      <motion.circle
        cx="12"
        cy="12"
        r="5.6"
        fill="currentColor"
        initial={false}
        animate={{ cx: isDark ? 10 : 12, scale: isDark ? 1.15 : 0.92 }}
        transition={transition}
        style={{ transformOrigin: '12px 12px' }}
      />
      <motion.circle
        cx="14.5"
        cy="10.2"
        r="5.5"
        fill="var(--surface-2, #1E2028)"
        initial={false}
        animate={{ cx: isDark ? 14.5 : 22, opacity: isDark ? 1 : 0 }}
        transition={transition}
      />
    </svg>
  );
}
