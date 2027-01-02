// Floating UI Zoom Percentage HUD pill (auto-fades after 1.3s)
import { useEffect, useRef, useState } from 'react';

export function UiZoomHud() {
  const [pct, setPct] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const onHud = (e: Event) => {
      const val = (e as CustomEvent<number>).detail;
      if (typeof val !== 'number' || !Number.isFinite(val)) return;
      setPct(val);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setPct(null), 1300);
    };
    window.addEventListener('lc:ui-zoom-hud', onHud);
    return () => {
      window.removeEventListener('lc:ui-zoom-hud', onHud);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (pct === null) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="ui-zoom-hud"
      className="fixed bottom-16 left-1/2 -translate-x-1/2 z-[99990] pointer-events-none px-3.5 py-1.5 rounded-full text-[13px] font-semibold tabular-nums"
      style={{
        backgroundColor: 'var(--surface-3)',
        border: '1px solid var(--border-strong)',
        color: 'var(--text-primary)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      Zoom {pct}%
    </div>
  );
}
