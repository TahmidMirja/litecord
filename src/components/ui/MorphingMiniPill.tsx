// Dynamic Morphing Mini-Pill (spring width 44px <-> 260px, bounce 0.16, borderRadius 9999)
// Used when Focus/Pomodoro Timer or Watch Together is minimized (Rich Mode spring; instant snap in Potato Mode).
import { useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { useRichMotion } from '../../hooks/useRichMotion';

export function MorphingMiniPill({
  icon,
  title,
  detail,
  onExpand,
  onClose,
  ariaLabel,
  defaultExpanded = true,
  className = '',
}: {
  icon: ReactNode;
  title: string;
  detail?: ReactNode;
  onExpand: () => void;
  onClose?: () => void;
  ariaLabel: string;
  defaultExpanded?: boolean;
  className?: string;
}) {
  const rich = useRichMotion();
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <motion.div
      role="status"
      aria-label={ariaLabel}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => {
        if (!defaultExpanded) setExpanded(false);
      }}
      initial={false}
      animate={{ width: expanded ? 260 : 44 }}
      transition={
        rich
          ? { type: 'spring', bounce: 0.16, duration: 0.42 }
          : { duration: 0 }
      }
      className={`fixed bottom-4 right-4 z-[90] h-11 overflow-hidden flex items-center rounded-full select-none ${className}`}
      style={{
        backgroundColor: 'var(--surface-glass-float, var(--surface-3))',
        backdropFilter: rich ? 'blur(12px) saturate(140%)' : 'none',
        WebkitBackdropFilter: rich ? 'blur(12px) saturate(140%)' : 'none',
        border: '1px solid var(--border-strong)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      <button
        type="button"
        onClick={onExpand}
        aria-label={`Restore ${ariaLabel}`}
        className="w-11 h-11 shrink-0 flex items-center justify-center cursor-pointer hover:bg-white/5"
        style={{ color: 'var(--accent)' }}
      >
        {icon}
      </button>

      {expanded && (
        <div className="flex-1 min-w-0 flex items-center justify-between gap-2 pr-2.5">
          <button
            type="button"
            onClick={onExpand}
            className="min-w-0 flex-1 text-left cursor-pointer"
          >
            <div className="text-[12px] font-semibold truncate leading-tight" style={{ color: 'var(--text-primary)' }}>
              {title}
            </div>
            {detail && (
              <div className="text-[11px] truncate leading-tight mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {detail}
              </div>
            )}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label={`Close ${ariaLabel}`}
              className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 hover:bg-white/10 cursor-pointer text-[13px]"
              style={{ color: 'var(--text-muted)' }}
            >
              ×
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}
