// Accessible shadcn-style Radix UI primitives tuned to LiteCord's Obsidian Slate tokens.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Slider from '@radix-ui/react-slider';
import * as Switch from '@radix-ui/react-switch';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  AlertCircle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
import { useGeneratedAsset } from '../../config/assets';
export { SkeletonRow } from '../effects/MotionEffects';

export function LcTooltipProvider({ children }: { children: ReactNode }) {
  return (
    <Tooltip.Provider delayDuration={80} skipDelayDuration={60}>
      {children}
    </Tooltip.Provider>
  );
}

export function LcTooltip({
  label,
  side = 'top',
  children,
}: {
  label: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  children: ReactNode;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side={side}
          sideOffset={8}
          className="lc-pop-in lc-glass-float z-[110] px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium select-none bg-[var(--surface-3)]"
          style={{
            color: 'var(--text-primary)',
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          {label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function LcSwitch({
  checked,
  onCheckedChange,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <Switch.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={ariaLabel}
      className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full disabled:opacity-45 disabled:cursor-not-allowed lc-press focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2"
      style={{
        backgroundColor: checked ? 'var(--accent)' : 'var(--surface-4)',
        border: `1px solid ${checked ? 'transparent' : 'var(--border-default)'}`,
      }}
    >
      <Switch.Thumb
        className="pointer-events-none block h-4 w-4 rounded-full bg-white"
        style={{
          transform: checked ? 'translateX(22px)' : 'translateX(3px)',
          transition: 'transform 140ms var(--ease-out-calm)',
        }}
      />
    </Switch.Root>
  );
}

export function LcSlider({
  value,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  onValueChange,
  ariaLabel,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  onValueChange: (val: number) => void;
  ariaLabel: string;
}) {
  return (
    <Slider.Root
      className={`relative flex items-center select-none touch-none w-full h-5 ${disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`}
      value={[value]}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onValueChange={([v]) => onValueChange(v)}
      aria-label={ariaLabel}
    >
      <Slider.Track
        className="relative grow rounded-full h-1.5"
        style={{ backgroundColor: 'var(--surface-4)' }}
      >
        <Slider.Range
          className="absolute rounded-full h-full"
          style={{ backgroundColor: 'var(--accent)' }}
        />
      </Slider.Track>
      <Slider.Thumb
        className={`block w-3.5 h-3.5 rounded-full bg-white focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
        style={{ border: '1.5px solid var(--accent)' }}
      />
    </Slider.Root>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
}

/**
 * Accessible Radix confirmation modal replacing native window.confirm().
 * Includes Esc dismissal, focus trap, cancel autofocus for destructive actions,
 * and duplicate-submit protection.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
}: ConfirmDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const busy = loading || submitting;

  useEffect(() => {
    if (!open) {
      inFlightRef.current = false;
      setSubmitting(false);
      setConfirmError(null);
    }
  }, [open]);

  const handleOpenChange = (next: boolean) => {
    if (busy && !next) return;
    onOpenChange(next);
  };

  const handleConfirm = async () => {
    if (inFlightRef.current || loading) return;
    inFlightRef.current = true;
    setSubmitting(true);
    setConfirmError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : 'Action failed. Please try again.');
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-[130]"
          style={{ backgroundColor: 'rgba(10, 12, 16, 0.62)' }}
        />
        <Dialog.Content
          role="alertdialog"
          aria-modal="true"
          onOpenAutoFocus={(e) => {
            if (destructive && cancelRef.current) {
              e.preventDefault();
              cancelRef.current.focus();
            }
          }}
          onEscapeKeyDown={(e) => {
            if (busy) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (busy) e.preventDefault();
          }}
          className="lc-pop-in lc-glass-float fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[131] w-[calc(100vw-32px)] max-w-[400px] rounded-[12px] p-5 bg-[var(--surface-3)] focus:outline-none"
          style={{
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-popover)',
            color: 'var(--text-primary)',
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="text-[16px] font-semibold tracking-[-0.01em] leading-snug">
              {title}
            </Dialog.Title>
            <Dialog.Close asChild disabled={busy}>
              <button
                type="button"
                aria-label="Close dialog"
                className="flex items-center justify-center w-7 h-7 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-40 shrink-0"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={15} strokeWidth={1.75} />
              </button>
            </Dialog.Close>
          </div>

          <Dialog.Description
            className="mt-2 text-[13.5px] leading-relaxed"
            style={{ color: 'var(--text-secondary)' }}
          >
            {description}
          </Dialog.Description>

          {confirmError && (
            <div
              role="alert"
              className="mt-3 px-3 py-2 rounded-[8px] text-[12.5px]"
              style={{
                backgroundColor: 'rgba(218, 55, 60, 0.14)',
                border: '1px solid rgba(218, 55, 60, 0.34)',
                color: '#F6A0A0',
              }}
            >
              {confirmError}
            </div>
          )}

          <div className="mt-5 flex items-center justify-end gap-2.5">
            <Dialog.Close asChild disabled={busy}>
              <button
                ref={cancelRef}
                type="button"
                className="lc-press h-9 px-3.5 rounded-[8px] text-[13px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-45"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-default)',
                }}
              >
                {cancelLabel}
              </button>
            </Dialog.Close>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConfirm()}
              className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              style={{
                backgroundColor: destructive ? 'var(--status-dnd)' : 'var(--accent)',
                color: destructive ? '#FFFFFF' : 'var(--accent-ink)',
              }}
            >
              {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
              <span>{confirmLabel}</span>
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function isDirectImageUrl(value: string): boolean {
  return /^(https?:|data:|blob:|\/)/i.test(value);
}

export interface EmptyStateProps {
  icon?: ReactNode;
  illustration?: string;
  illustrationAlt?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  icon,
  illustration,
  illustrationAlt = '',
  title,
  description,
  action,
  compact = false,
  className = '',
}: EmptyStateProps) {
  const needsLazyLoad = Boolean(illustration && !isDirectImageUrl(illustration));
  const lazyUrl = useGeneratedAsset(needsLazyLoad ? illustration : null);
  const resolvedSrc = illustration
    ? (isDirectImageUrl(illustration) ? illustration : lazyUrl)
    : null;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedSrc]);

  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? 'px-3 py-6 gap-2' : 'px-6 py-10 gap-3'
      } ${className}`.trim()}
    >
      {resolvedSrc && !imgFailed ? (
        <img
          src={resolvedSrc}
          alt={illustrationAlt}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className={`${compact ? 'w-20 h-20' : 'w-32 h-32'} object-contain select-none opacity-90`}
        />
      ) : icon ? (
        <div
          className={`flex items-center justify-center rounded-[12px] ${
            compact ? 'w-9 h-9' : 'w-11 h-11'
          }`}
          style={{
            backgroundColor: 'var(--surface-2)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          {icon}
        </div>
      ) : null}

      <div className="space-y-1 max-w-[320px]">
        <h3
          className={`${compact ? 'text-[13px]' : 'text-[15px]'} font-semibold`}
          style={{ color: 'var(--text-primary)' }}
        >
          {title}
        </h3>
        {description && (
          <p
            className={`${compact ? 'text-[12px]' : 'text-[13px]'} leading-relaxed`}
            style={{ color: 'var(--text-secondary)' }}
          >
            {description}
          </p>
        )}
      </div>

      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

export interface OfflineBannerProps {
  visible?: boolean;
  message?: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}

export function OfflineBanner({
  visible = true,
  message = 'You appear to be offline. Reconnecting automatically when the network returns.',
  onRetry,
  retrying = false,
  className = '',
}: OfflineBannerProps) {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center justify-between gap-3 px-4 py-2 text-[12.5px] ${className}`.trim()}
      style={{
        backgroundColor: 'var(--accent-warm-soft)',
        borderBottom: '1px solid rgba(229, 160, 48, 0.28)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <WifiOff size={14} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--status-idle)' }} />
        <span className="truncate">{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="lc-press shrink-0 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] text-[12px] font-medium cursor-pointer disabled:opacity-50"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid var(--border-default)',
            color: 'var(--text-primary)',
          }}
        >
          <RefreshCw size={12} className={retrying ? 'animate-spin' : undefined} />
          <span>{retrying ? 'Retrying' : 'Retry'}</span>
        </button>
      )}
    </div>
  );
}

export interface PermissionDeniedStateProps {
  title?: string;
  description?: string;
  permissionLabel?: string;
  action?: ReactNode;
  className?: string;
}

export function PermissionDeniedState({
  title = 'Permission required',
  description = 'You do not have access to view or manage this section in the current server.',
  permissionLabel,
  action,
  className = '',
}: PermissionDeniedStateProps) {
  return (
    <div
      role="status"
      className={`flex flex-col items-center justify-center text-center px-6 py-8 gap-3 rounded-[12px] ${className}`.trim()}
      style={{
        backgroundColor: 'var(--surface-2)',
        border: '1px solid var(--border-subtle)',
      }}
    >
      <div
        className="flex items-center justify-center w-10 h-10 rounded-[10px]"
        style={{
          backgroundColor: 'rgba(218, 55, 60, 0.12)',
          color: 'var(--status-dnd)',
        }}
      >
        <ShieldAlert size={18} strokeWidth={1.75} />
      </div>
      <div className="space-y-1 max-w-[320px]">
        <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          {title}
        </h3>
        <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {description}
        </p>
        {permissionLabel && (
          <p className="pt-1 mono-font text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Missing: {permissionLabel}
          </p>
        )}
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

export interface ErrorRetryCardProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
  retryLabel?: string;
  className?: string;
}

export function ErrorRetryCard({
  title = 'Something went wrong',
  message,
  onRetry,
  retrying = false,
  retryLabel = 'Try again',
  className = '',
}: ErrorRetryCardProps) {
  return (
    <div
      role="alert"
      className={`flex items-start gap-3 p-3.5 rounded-[10px] ${className}`.trim()}
      style={{
        backgroundColor: 'var(--surface-2)',
        border: '1px solid rgba(218, 55, 60, 0.30)',
      }}
    >
      <AlertCircle
        size={16}
        strokeWidth={1.75}
        className="shrink-0 mt-0.5"
        style={{ color: 'var(--status-dnd)' }}
      />
      <div className="flex-1 min-w-0 space-y-1">
        <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          {title}
        </div>
        <p className="text-[12.5px] leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
          {message}
        </p>
        {onRetry && (
          <div className="pt-1.5">
            <button
              type="button"
              disabled={retrying}
              onClick={onRetry}
              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--surface-3)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              <RefreshCw size={12} className={retrying ? 'animate-spin' : undefined} />
              <span>{retrying ? 'Retrying…' : retryLabel}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
