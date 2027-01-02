// Lightweight Fade-Edge ScrollArea using pure CSS mask-image (zero JS rAF loops!)
// Automatically disables mask fades in Ultra-Potato / Game mode for zero GPU compositing cost.
import { useCallback, useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { useRichMotion } from '../../hooks/useRichMotion';

export interface FadeScrollAreaProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function FadeScrollArea({ className = '', children, onScroll, ...rest }: FadeScrollAreaProps) {
  const rich = useRichMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const [fadeTop, setFadeTop] = useState(false);
  const [fadeBottom, setFadeBottom] = useState(false);

  const sync = useCallback(() => {
    if (!rich) return;
    const el = ref.current;
    if (!el) return;
    const canScroll = el.scrollHeight > el.clientHeight + 2;
    setFadeTop(canScroll && el.scrollTop > 4);
    setFadeBottom(canScroll && el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  }, [rich]);

  useEffect(() => {
    if (!rich) {
      setFadeTop(false);
      setFadeBottom(false);
      return;
    }
    sync();
    const el = ref.current;
    if (!el) return;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => sync()) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [rich, sync, children]);

  return (
    <div
      ref={ref}
      data-fade-top={rich && fadeTop ? 'true' : 'false'}
      data-fade-bottom={rich && fadeBottom ? 'true' : 'false'}
      onScroll={(e) => {
        onScroll?.(e);
        sync();
      }}
      className={`overflow-y-auto lc-scroll ${rich ? 'lc-fade-scroll' : ''} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
