// Shared Rich-Mode motion gate:
// Strictly TRUE only when NOT in Ultra-Potato Mode, NOT in Game Mode, and OS reduced-motion is OFF.
import { useEffect, useState } from 'react';
import { useAppStore } from '../stores/useAppStore';
import { useVoiceStore } from '../stores/useVoiceStore';

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

export function useRichMotion(): boolean {
  const potatoMode = useAppStore((s) => s.potatoMode);
  const gameModeActive = useVoiceStore((s) => s.gameModeActive);
  const reduced = usePrefersReducedMotion();
  return !potatoMode && !gameModeActive && !reduced;
}
