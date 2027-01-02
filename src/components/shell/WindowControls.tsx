// Always-on-top native Windows Caption Controls (Minimize / Maximize-Restore / Close)
// + Top-center Embossed "LC · LiteCord" Brand Seal with Rich-Mode center-out TextRoll & About popover.
// Rendered at z-[99999] ABOVE every modal, Settings sheet, Server Settings, Style Studio,
// Lightbox, AuthGate, and SplashScreen. NEVER placed inside a `data-tauri-drag-region` parent.
import { useEffect, useState, type CSSProperties } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { motion } from 'motion/react';
import { Copy, Minus, RefreshCw, Square, X } from 'lucide-react';
import { BRAND } from '../../config/brand';
import { BrandMark } from '../ui/BrandMark';
import { useRichMotion } from '../../hooks/useRichMotion';
import { isTauri, winClose, winIsMaximized, winMinimize, winToggleMaximize } from '../../lib/tauri';
import { APP_VERSION } from '../../lib/updater';
import { useAppStore } from '../../stores/useAppStore';

const BRAND_LETTERS = 'LiteCord'.split('');
const TEXT_ROLL_STAGGER = 0.035;

function BrandTextRoll({ active, rich }: { active: boolean; rich: boolean }) {
  if (!rich) {
    return (
      <span className="text-[11px] font-semibold tracking-[0.02em]" style={{ color: 'var(--text-primary)' }}>
        LiteCord
      </span>
    );
  }
  const mid = (BRAND_LETTERS.length - 1) / 2;
  return (
    <span
      className="inline-flex items-center text-[11px] font-semibold tracking-[0.02em] leading-[14px] overflow-hidden"
      style={{ color: 'var(--text-primary)', height: 14 }}
      aria-label="LiteCord"
    >
      {BRAND_LETTERS.map((ch, i) => {
        const delay = Math.abs(i - mid) * TEXT_ROLL_STAGGER;
        return (
          <span key={i} className="relative inline-block w-auto h-[14px] overflow-hidden align-top" aria-hidden="true">
            <motion.span
              className="block leading-[14px]"
              initial={false}
              animate={{ y: active ? '-100%' : '0%' }}
              transition={{ duration: 0.24, delay, ease: [0.22, 1, 0.36, 1] }}
            >
              {ch}
            </motion.span>
            <motion.span
              className="block absolute left-0 top-0 leading-[14px]"
              initial={false}
              animate={{ y: active ? '0%' : '100%' }}
              transition={{ duration: 0.24, delay, ease: [0.22, 1, 0.36, 1] }}
              style={{ color: 'var(--accent)' }}
            >
              {ch}
            </motion.span>
          </span>
        );
      })}
    </span>
  );
}

export function WindowControls() {
  const minimizeToTray = useAppStore((s) => s.minimizeToTray);
  const openSettings = useAppStore((s) => s.openSettings);
  const rich = useRichMotion();
  const [maximized, setMaximized] = useState(false);
  const [brandHover, setBrandHover] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    void winIsMaximized()
      .then((m) => {
        if (!cancelled) setMaximized(m);
      })
      .catch(() => {});

    if (isTauri) {
      try {
        void getCurrentWindow()
          .onResized(() => {
            void winIsMaximized()
              .then((m) => {
                if (!cancelled) setMaximized(m);
              })
              .catch(() => {});
          })
          .then((fn) => {
            if (cancelled) fn();
            else unlisten = fn;
          })
          .catch(() => {});
      } catch {
        // Ignore outside Tauri runtime
      }
    }

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const handleMinimize = async () => {
    if (isTauri) {
      try {
        await invoke('cmd_win_minimize');
        return;
      } catch {}
    }
    await winMinimize();
  };

  const handleToggleMax = async () => {
    if (isTauri) {
      try {
        const next = await invoke<boolean>('cmd_win_toggle_maximize');
        setMaximized(Boolean(next));
        return;
      } catch {}
    }
    setMaximized(await winToggleMaximize());
  };

  const handleClose = async () => {
    if (isTauri) {
      try {
        await invoke('cmd_win_close', { minimizeToTray });
        return;
      } catch {}
    }
    await winClose(minimizeToTray);
  };

  return (
    <div
      className="fixed top-0 left-0 right-0 z-[99999] h-[28px] flex items-center select-none pointer-events-auto"
      style={{
        backgroundColor: 'var(--surface-0, #0C0E12)',
        borderBottom: '1px solid var(--border-subtle, rgba(255,255,255,0.06))',
      }}
    >
      {/* Left: Subtle Neutral-Tone Embossed Brand Seal inside its own dedicated 28px titlebar strip */}
      <div
        className="relative flex items-center pl-2.5 shrink-0"
        style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          data-testid="titlebar-brand-seal"
          onMouseEnter={() => setBrandHover(true)}
          onMouseLeave={() => setBrandHover(false)}
          onClick={() => setAboutOpen((v) => !v)}
          aria-label={`About LiteCord v${APP_VERSION}`}
          title={`LiteCord v${APP_VERSION}`}
          className="inline-flex items-center gap-1.5 h-[20px] px-1.5 rounded-full cursor-pointer transition-colors hover:bg-white/5"
          style={{
            color: 'var(--text-secondary)',
          }}
        >
          <BrandMark size={13} />
          <BrandTextRoll active={brandHover || aboutOpen} rich={rich} />
        </button>

        {aboutOpen && (
          <>
            <button
              type="button"
              aria-label="Close about popover"
              onClick={() => setAboutOpen(false)}
              className="fixed inset-0 z-[-1] cursor-default bg-transparent"
            />
            <div
              role="dialog"
              aria-label="About LiteCord"
              className="lc-pop-in absolute top-[26px] left-0 w-[272px] rounded-[12px] p-3.5 space-y-2.5 text-left"
              style={{
                backgroundColor: rich ? 'var(--surface-glass-float, var(--surface-3))' : 'var(--surface-3)',
                backdropFilter: rich ? 'blur(14px) saturate(140%)' : 'none',
                WebkitBackdropFilter: rich ? 'blur(14px) saturate(140%)' : 'none',
                border: '1px solid var(--border-strong)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <BrandMark size={28} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                      {BRAND.name} <span className="mono-font text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>v{APP_VERSION}</span>
                    </div>
                    <div className="text-[10.5px]" style={{ color: '#4ADE80' }}>100% Free Forever</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAboutOpen(false)}
                  aria-label="Close"
                  className="w-6 h-6 rounded-[6px] flex items-center justify-center hover:bg-white/10 cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X size={13} />
                </button>
              </div>
              <p className="text-[11.5px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                Made by <strong style={{ color: 'var(--text-primary)' }}>Tahmid Mirja</strong> · Founder of Orix Automation
              </p>
              <div className="flex items-center justify-between gap-2 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                <button
                  type="button"
                  onClick={() => setAboutOpen(false)}
                  className="lc-press h-7 px-2.5 rounded-[7px] text-[11.5px] font-medium cursor-pointer hover:bg-white/5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAboutOpen(false);
                    openSettings('about');
                  }}
                  className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  <RefreshCw size={11} />
                  <span>Check Updates</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Isolated empty drag spacer — wraps ZERO buttons */}
      <div
        data-tauri-drag-region
        onDoubleClick={() => void handleToggleMax()}
        className="flex-1 h-full"
      />

      {/* Top-right native caption buttons */}
      <div
        data-testid="window-caption-controls"
        className="h-[28px] flex items-center pointer-events-auto select-none shrink-0"
        style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          data-testid="win-btn-minimize"
          onClick={() => void handleMinimize()}
          aria-label="Minimize window"
          title="Minimize"
          className="flex items-center justify-center w-9 h-[28px] hover:bg-white/10 active:bg-white/15 cursor-pointer transition-colors"
          style={{ color: 'var(--text-secondary, #9CA3B2)', WebkitAppRegion: 'no-drag' } as CSSProperties}
        >
          <Minus size={14} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          data-testid="win-btn-maximize"
          onClick={() => void handleToggleMax()}
          aria-label={maximized ? 'Restore window' : 'Maximize window'}
          title={maximized ? 'Restore' : 'Maximize'}
          className="flex items-center justify-center w-9 h-[28px] hover:bg-white/10 active:bg-white/15 cursor-pointer transition-colors"
          style={{ color: 'var(--text-secondary, #9CA3B2)', WebkitAppRegion: 'no-drag' } as CSSProperties}
        >
          {maximized ? <Copy size={11.5} strokeWidth={1.75} /> : <Square size={11.5} strokeWidth={1.75} />}
        </button>
        <button
          type="button"
          data-testid="win-btn-close"
          onClick={() => void handleClose()}
          aria-label={minimizeToTray ? 'Minimize to system tray' : 'Close LiteCord'}
          title={minimizeToTray ? 'Hide to tray' : 'Close'}
          className="flex items-center justify-center w-10 h-[28px] hover:bg-[#DA373C] hover:text-white active:bg-[#B82C30] cursor-pointer transition-colors"
          style={{ color: 'var(--text-secondary, #9CA3B2)', WebkitAppRegion: 'no-drag' } as CSSProperties}
        >
          <X size={15} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}
