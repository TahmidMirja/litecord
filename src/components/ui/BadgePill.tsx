// Obsidian Glass clean-room SVG Badge Pill renderer (zero raw emoji icons!).
import {
  Award,
  Bug,
  Code2,
  Crown,
  Flame,
  FlaskConical,
  Heart,
  MoonStar,
  Palette,
  Radio,
  ShieldCheck,
  Sparkles,
  Star,
  Swords,
  Trophy,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { BadgeIconName, BadgeItem } from '../../lib/badges';

export const BADGE_ICON_MAP: Record<BadgeIconName, LucideIcon> = {
  'code-2': Code2,
  'flask-conical': FlaskConical,
  crown: Crown,
  'shield-check': ShieldCheck,
  swords: Swords,
  sparkles: Sparkles,
  bug: Bug,
  radio: Radio,
  flame: Flame,
  palette: Palette,
  'moon-star': MoonStar,
  heart: Heart,
  award: Award,
  star: Star,
  zap: Zap,
  trophy: Trophy,
};

export function BadgePill({
  badge,
  compact = false,
}: {
  badge: BadgeItem;
  compact?: boolean;
}) {
  const Icon = BADGE_ICON_MAP[badge.iconName] ?? Award;
  const bg = badge.gradientTo
    ? `linear-gradient(135deg, ${badge.colorHex}26, ${badge.gradientTo}2E)`
    : `${badge.colorHex}24`;

  if (compact) {
    return (
      <span
        title={`${badge.name}${badge.description ? ` — ${badge.description}` : ''}`}
        className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-[5px] shrink-0"
        style={{
          background: bg,
          border: `1px solid ${badge.colorHex}55`,
          color: badge.colorHex,
        }}
      >
        <Icon size={11} strokeWidth={2.2} />
      </span>
    );
  }

  return (
    <span
      title={badge.description || badge.name}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0"
      style={{
        background: bg,
        border: `1px solid ${badge.colorHex}55`,
        color: '#EEF0F4',
      }}
    >
      <Icon size={11} strokeWidth={2.2} style={{ color: badge.colorHex }} />
      <span>{badge.name}</span>
    </span>
  );
}
