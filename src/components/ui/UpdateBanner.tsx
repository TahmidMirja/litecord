// Calm Obsidian Slate update toast/banner with GPU-composited scaleX progress bar.
import { AlertCircle, CheckCircle2, Download, Info, RefreshCw, WifiOff, X } from 'lucide-react';
import type { UpdateInfo, UpdateProgress, UpdateState } from '../../lib/updater';

export interface UpdateBannerProps {
  state: UpdateState;
  update?: UpdateInfo | null;
  progress?: UpdateProgress | null;
  message?: string | null;
  onDownloadAndRestart?: () => void;
  onRestartNow?: () => void;
  onRetry?: () => void;
  onDismiss: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function UpdateBanner({
  state,
  update,
  progress,
  message,
  onDownloadAndRestart,
  onRestartNow,
  onRetry,
  onDismiss,
}: UpdateBannerProps) {
  if (state === 'idle' || state === 'checking' || state === 'up-to-date') {
    return null;
  }

  const ratio =
    state === 'ready'
      ? 1
      : progress?.percent !== null && progress?.percent !== undefined
        ? Math.min(1, Math.max(0, progress.percent / 100))
        : 0;

  const isDownloading = state === 'downloading';
  const isInstalling = isDownloading && progress?.phase === 'installing';
  const isIndeterminate = isDownloading && !isInstalling && (progress?.percent === null || progress?.percent === undefined);

  const tone =
    state === 'ready'
      ? 'var(--status-online)'
      : state === 'error'
        ? 'var(--status-dnd)'
        : state === 'offline'
          ? 'var(--status-idle)'
          : 'var(--accent)';

  const renderIcon = () => {
    if (state === 'ready') return <CheckCircle2 size={16} style={{ color: tone }} />;
    if (state === 'offline') return <WifiOff size={16} style={{ color: tone }} />;
    if (state === 'error') return <AlertCircle size={16} style={{ color: tone }} />;
    if (state === 'unconfigured') return <Info size={16} style={{ color: tone }} />;
    return <Download size={16} style={{ color: tone }} />;
  };

  const title = (() => {
    switch (state) {
      case 'available':
        return update ? `LiteCord v${update.version.replace(/^[vV]/, '')} available` : 'Update available';
      case 'downloading':
        return isInstalling ? 'Installing update...' : 'Downloading update...';
      case 'ready':
        return 'Update ready to restart';
      case 'offline':
        return 'Update check paused (offline)';
      case 'unconfigured':
        return 'Auto-updates not configured';
      case 'error':
        return 'Update failed';
    }
  })();

  const bodyText = (() => {
    if (state === 'available' || state === 'downloading') {
      return update?.releaseNotes || message || 'Bug fixes and performance improvements.';
    }
    if (state === 'ready') {
      return 'Restart LiteCord to finish applying the new version.';
    }
    return message || (state === 'offline' ? 'Reconnect to check for the latest release.' : 'Please try again later.');
  })();

  return (
    <div
      role="status"
      aria-live="polite"
      className="lc-toast-in lc-glass-float fixed right-4 bottom-4 z-[80] w-[360px] max-w-[calc(100vw-2rem)] rounded-[12px] p-3.5 bg-[var(--surface-2)]"
      style={{
        border: '1px solid var(--border-default)',
        boxShadow: 'var(--shadow-popover)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="flex items-start gap-2.5">
        <div
          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
          style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
        >
          {renderIcon()}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              {title}
            </p>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss update notification"
              className="lc-press -mr-1 -mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] cursor-pointer hover:bg-[var(--surface-3)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <X size={14} />
            </button>
          </div>

          {update && (state === 'available' || state === 'downloading') && (
            <p className="mt-0.5 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              v{update.currentVersion.replace(/^[vV]/, '')} → v{update.version.replace(/^[vV]/, '')}
            </p>
          )}

          <p
            className="mt-1.5 max-h-20 overflow-y-auto lc-scroll text-[12px] leading-relaxed whitespace-pre-line selectable"
            style={{ color: 'var(--text-secondary)' }}
          >
            {bodyText}
          </p>

          {(isDownloading || state === 'ready') && (
            <div className="mt-2.5">
              <div
                className="relative h-1.5 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--surface-4)' }}
              >
                <div
                  className="h-full w-full rounded-full"
                  style={{
                    backgroundColor: tone,
                    transformOrigin: 'left center',
                    transform: isIndeterminate ? 'scaleX(0.35)' : `scaleX(${ratio})`,
                    transition: 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
                    opacity: isIndeterminate ? 0.7 : 1,
                  }}
                />
              </div>
              {progress && (
                <div
                  className="mt-1 flex items-center justify-between text-[11px] tabular-nums"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span>
                    {progress.totalBytes
                      ? `${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)}`
                      : isInstalling
                        ? 'Applying package...'
                        : formatBytes(progress.downloadedBytes)}
                  </span>
                  <span>{progress.percent !== null ? `${Math.round(progress.percent)}%` : '…'}</span>
                </div>
              )}
            </div>
          )}

          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onDismiss}
              className="lc-press rounded-[8px] px-2.5 py-1.5 text-[12px] font-medium cursor-pointer hover:bg-[var(--surface-3)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              {state === 'available' ? 'Skip' : 'Dismiss'}
            </button>

            {state === 'available' && onDownloadAndRestart && (
              <button
                type="button"
                onClick={onDownloadAndRestart}
                className="lc-press inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-ink)',
                }}
              >
                <Download size={13} />
                Update &amp; Install
              </button>
            )}

            {state === 'ready' && onRestartNow && (
              <button
                type="button"
                onClick={onRestartNow}
                className="lc-press inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--status-online)',
                  color: '#ffffff',
                }}
              >
                <RefreshCw size={13} />
                Restart Now
              </button>
            )}

            {(state === 'offline' || state === 'error') && onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="lc-press inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-3)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-default)',
                }}
              >
                <RefreshCw size={13} />
                Retry
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
