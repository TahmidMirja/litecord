// Calm centered startup splash screen with timeout & explicit Retry (never stuck loading forever)
import { useEffect, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { BrandMark } from '../../components/ui/BrandMark';

export interface SplashScreenProps {
  status?: string;
  error?: string | null;
  onRetry?: () => void;
  timeoutMs?: number;
}

export function SplashScreen({
  status = 'Starting LiteCord…',
  error = null,
  onRetry,
  timeoutMs = 12000,
}: SplashScreenProps) {
  const [timedOut, setTimedOut] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setTimedOut(false);
    if (error || timeoutMs <= 0) return;
    const timer = window.setTimeout(() => setTimedOut(true), timeoutMs);
    return () => window.clearTimeout(timer);
  }, [error, timeoutMs, attempt]);

  const effectiveError =
    error || (timedOut ? 'Connection is taking longer than expected. Check your network and retry.' : null);

  const handleRetry = () => {
    setTimedOut(false);
    setAttempt((n) => n + 1);
    onRetry?.();
  };

  return (
    <div
      className="h-screen w-screen flex flex-col items-center justify-center p-6 select-none"
      style={{ backgroundColor: '#111317', color: 'var(--text-primary, #f1f3f6)' }}
      role="status"
      aria-live="polite"
    >
      {/* Top drag region (stops before global z-[99999] WindowControls) */}
      <div data-tauri-drag-region className="fixed top-0 left-0 right-[114px] h-[30px] z-10" />

      <div className="flex flex-col items-center text-center gap-4 max-w-xs">
        <div
          className="w-16 h-16 rounded-[18px] flex items-center justify-center"
          style={{
            backgroundColor: '#17191f',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <BrandMark size={36} />
        </div>

        <div className="space-y-1">
          <div className="text-[18px] font-semibold tracking-[-0.015em]" style={{ color: '#f1f3f6' }}>
            LiteCord
          </div>
          {!effectiveError ? (
            <div
              className="inline-flex items-center gap-2 text-[13px]"
              style={{ color: 'var(--text-secondary, #9ca3b2)' }}
            >
              <Loader2 size={14} className="animate-spin" style={{ color: 'var(--accent, #4f7df3)' }} />
              <span>{status}</span>
            </div>
          ) : (
            <p className="text-[13px] leading-relaxed" style={{ color: '#F28B8B' }} role="alert">
              {effectiveError}
            </p>
          )}
        </div>

        {effectiveError && (
          <button
            type="button"
            onClick={handleRetry}
            className="lc-press mt-1 h-9 px-4 rounded-[8px] text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer"
            style={{
              backgroundColor: 'var(--accent, #4f7df3)',
              color: 'var(--accent-ink, #ffffff)',
            }}
          >
            <RotateCcw size={14} strokeWidth={1.9} />
            <span>Retry</span>
          </button>
        )}
      </div>
    </div>
  );
}

export default SplashScreen;
