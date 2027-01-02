// About & Developer tab for LiteCord.
// Zero circular imports with updater.ts — update checks are wired purely through callback props.
import {
  CheckCircle2,
  Cpu,
  Download,
  Globe,
  HardDrive,
  Info,
  Loader2,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { BADGE_ASSETS, useGeneratedAsset } from '../../config/assets';
import { BRAND } from '../../config/brand';
import { BrandMark } from '../../components/ui/BrandMark';
import { useAppStore } from '../../stores/useAppStore';

export type UpdateCheckStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'ready'
  | 'error';

export interface AboutUpdateProgress {
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  phase: 'downloading' | 'installing' | 'ready';
}

export interface AboutDeveloperTabProps {
  appVersion?: string;
  buildLabel?: string;
  buildDate?: string;
  ramMb?: number;
  cpuPct?: number;
  potatoMode?: boolean;
  region?: string;
  updateStatus?: UpdateCheckStatus;
  updateMessage?: string | null;
  latestVersion?: string | null;
  updateProgress?: AboutUpdateProgress | null;
  onCheckForUpdates?: () => void | Promise<void>;
  onDownloadAndInstall?: () => void | Promise<void>;
  onRestartNow?: () => void | Promise<void>;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const RAW_JARGON_RE =
  /latest\.json|manifest|pubkey|public key|unconfigured|endpoint|callback|tauri-plugin|404|failed to send|valid release json|timeout|timed out|dns|could not resolve/i;

function formatFriendlyUpdateMessage(
  status: UpdateCheckStatus,
  rawMessage: string | null,
  latestVersion: string | null,
): string {
  if (status === 'checking') {
    return 'Checking for updates…';
  }
  if (status === 'up-to-date') {
    return "You're running the latest available version.";
  }
  if (status === 'available') {
    return `Update available: v${latestVersion ?? 'latest'}`;
  }
  if (status === 'downloading') {
    return `Downloading LiteCord v${latestVersion ?? 'latest'}…`;
  }
  if (status === 'installing') {
    return 'Verifying signature & installing update…';
  }
  if (status === 'ready') {
    return `LiteCord v${latestVersion ?? 'latest'} is ready. Restart to finish updating.`;
  }
  if (rawMessage && !RAW_JARGON_RE.test(rawMessage)) {
    return rawMessage;
  }
  return "Couldn't check for updates right now.";
}

export function AboutDeveloperTab({
  appVersion = BRAND.version,
  buildLabel = 'Tauri v2 · Rust · React 19 · TypeScript',
  buildDate = 'Stable Desktop Release',
  ramMb: ramProp,
  cpuPct: cpuProp,
  potatoMode: potatoProp,
  region: regionProp,
  updateStatus = 'idle',
  updateMessage = null,
  latestVersion = null,
  updateProgress = null,
  onCheckForUpdates,
  onDownloadAndInstall,
  onRestartNow,
}: AboutDeveloperTabProps) {
  const storeRam = useAppStore((s) => s.ramMb);
  const storeCpu = useAppStore((s) => s.cpuPct);
  const storePotato = useAppStore((s) => s.potatoMode);
  const addToast = useAppStore((s) => s.addToast);
  const developerBadgeUrl = useGeneratedAsset(BADGE_ASSETS['developer']);

  const ramMb = ramProp ?? storeRam;
  const cpuPct = cpuProp ?? storeCpu;
  const potatoMode = potatoProp ?? storePotato;
  const region = regionProp ?? `${BRAND.regionLabel} · ap-south-1`;

  const isChecking = updateStatus === 'checking';
  const isDownloading = updateStatus === 'downloading';
  const isInstalling = updateStatus === 'installing';
  const isReady = updateStatus === 'ready';
  const isAvailable = updateStatus === 'available';
  const showUpdateNotice = updateStatus !== 'idle' || Boolean(updateMessage);
  const friendlyUpdateMessage = formatFriendlyUpdateMessage(
    updateStatus,
    updateMessage,
    latestVersion,
  );

  const pctValue =
    isInstalling || isReady
      ? 100
      : updateProgress?.percent !== null && updateProgress?.percent !== undefined
        ? Math.min(100, Math.max(0, Math.round(updateProgress.percent)))
        : null;

  const handleUpdateClick = () => {
    if (isChecking || isDownloading || isInstalling) return;
    if (onCheckForUpdates) {
      void onCheckForUpdates();
    } else {
      addToast("Couldn't check for updates right now.");
    }
  };

  const handleDownloadClick = () => {
    if (isDownloading || isInstalling) return;
    if (onDownloadAndInstall) {
      void onDownloadAndInstall();
    } else {
      addToast("Couldn't start download right now.");
    }
  };

  const handleRestartClick = () => {
    if (onRestartNow) {
      void onRestartNow();
    }
  };

  return (
    <div className="space-y-3 pb-6">
      {/* LiteCord Hero Summary — single version badge, flat hierarchy */}
      <section
        aria-label="LiteCord summary"
        className="p-4 rounded-[12px] space-y-3"
        style={{
          backgroundColor: 'var(--surface-2)',
          border: '1px solid var(--border-default)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark size={42} />
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  className="text-[18px] font-semibold tracking-[-0.01em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {BRAND.name}
                </h2>
                <span
                  className="mono-font text-[11px] font-semibold px-2 py-0.5 rounded-[6px]"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent)',
                  }}
                >
                  v{appVersion}
                </span>
              </div>
              <p className="text-[12.5px] font-medium" style={{ color: 'var(--status-online)' }}>
                100% Free Forever · Ultra-Lightweight Desktop Client
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAvailable && (
              <button
                type="button"
                onClick={handleUpdateClick}
                aria-label="Re-check for updates"
                title="Re-check for updates"
                className="lc-press inline-flex items-center justify-center w-9 h-9 rounded-[8px] cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-3)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RefreshCw size={14} strokeWidth={1.75} />
              </button>
            )}

            {isAvailable && onDownloadAndInstall ? (
              <button
                type="button"
                onClick={handleDownloadClick}
                aria-label={`Download and install v${latestVersion ?? 'latest'}`}
                className="lc-press inline-flex items-center gap-2 h-9 px-3.5 rounded-[8px] text-[13px] font-semibold text-white cursor-pointer shrink-0"
                style={{ backgroundColor: 'var(--status-online)' }}
              >
                <Download size={14} strokeWidth={1.75} />
                <span>Download &amp; Install{latestVersion ? ` v${latestVersion}` : ''}</span>
              </button>
            ) : isReady && onRestartNow ? (
              <button
                type="button"
                onClick={handleRestartClick}
                aria-label="Restart LiteCord to finish update"
                className="lc-press inline-flex items-center gap-2 h-9 px-3.5 rounded-[8px] text-[13px] font-semibold cursor-pointer shrink-0"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <RotateCw size={14} strokeWidth={1.75} />
                <span>Restart Now</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleUpdateClick}
                disabled={isChecking || isDownloading || isInstalling}
                aria-label="Check for updates"
                className="lc-press inline-flex items-center gap-2 h-9 px-3.5 rounded-[8px] text-[13px] font-medium cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed shrink-0"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-ink)',
                }}
              >
                {isChecking || isDownloading || isInstalling ? (
                  <Loader2 size={14} strokeWidth={1.75} className="animate-spin" />
                ) : (
                  <RefreshCw size={14} strokeWidth={1.75} />
                )}
                <span>
                  {isChecking
                    ? 'Checking…'
                    : isDownloading
                      ? `Downloading${pctValue !== null ? ` ${pctValue}%` : '…'}`
                      : isInstalling
                        ? 'Installing…'
                        : 'Check for Updates'}
                </span>
              </button>
            )}
          </div>
        </div>

        {showUpdateNotice && (
          <div className="pt-2.5 space-y-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <div
              className="flex items-center justify-between gap-2 text-[12.5px]"
              style={{
                color:
                  updateStatus === 'error'
                    ? 'var(--status-dnd)'
                    : isAvailable || isDownloading || isInstalling || isReady
                      ? 'var(--status-online)'
                      : 'var(--text-secondary)',
              }}
            >
              <span className="flex items-center gap-2 min-w-0">
                {updateStatus === 'up-to-date' || isReady ? (
                  <CheckCircle2 size={14} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--status-online)' }} />
                ) : isDownloading || isInstalling ? (
                  <Loader2 size={14} strokeWidth={1.75} className="animate-spin shrink-0" />
                ) : (
                  <Info size={14} strokeWidth={1.75} className="shrink-0" />
                )}
                <span className="truncate">{friendlyUpdateMessage}</span>
              </span>
              {isDownloading && updateProgress && (
                <span className="tabular-nums text-[11.5px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                  {formatMb(updateProgress.downloadedBytes)}
                  {updateProgress.totalBytes ? ` / ${formatMb(updateProgress.totalBytes)}` : ''}
                </span>
              )}
            </div>
            {(isDownloading || isInstalling || isReady) && (
              <div
                className="w-full h-1.5 rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--surface-0)' }}
              >
                <div
                  className="h-full w-full origin-left transition-transform duration-150"
                  style={{
                    backgroundColor: 'var(--status-online)',
                    transform: `scaleX(${Math.max(0.04, (pctValue ?? 35) / 100)})`,
                  }}
                />
              </div>
            )}
          </div>
        )}

        <div
          className="pt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]"
          style={{
            borderTop: '1px solid var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <span>{buildDate}</span>
          <span aria-hidden="true">·</span>
          <span>{buildLabel}</span>
        </div>
      </section>

      {/* Creator Card */}
      <section
        aria-label="Creator"
        className="p-4 rounded-[12px] space-y-2.5"
        style={{
          backgroundColor: 'var(--surface-2)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div className="flex items-start gap-3">
          <div
            className="w-10 h-10 rounded-[10px] flex items-center justify-center shrink-0"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
          >
            <UserCheck size={18} strokeWidth={1.75} />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Made by Tahmid Mirja · Founder of Orix Automation
              </div>
              {developerBadgeUrl && (
                <img
                  src={developerBadgeUrl}
                  alt="Developer badge"
                  width={20}
                  height={20}
                  loading="lazy"
                  decoding="async"
                  className="w-5 h-5 object-contain shrink-0 select-none"
                  title="Verified LiteCord Developer"
                />
              )}
            </div>
            <div className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              AI &amp; Software Builder from Bangladesh
            </div>
          </div>
        </div>

        <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          LiteCord was built with one clear goal: fast, calm, distraction-free, zero-paywall
          communication designed especially for low-end PCs (4 GB RAM / integrated GPU). No locked
          themes, no bloated background overlays, and no subscriptions standing between friends and
          a crisp voice call.
        </p>
      </section>

      {/* Live RAM / CPU / Mode / Region Readout */}
      <section
        aria-label="Live runtime diagnostics"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums"
      >
        <div
          className="p-3 rounded-[10px] space-y-1"
          style={{
            backgroundColor: 'var(--surface-2)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div
            className="flex items-center gap-1.5 text-[11.5px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            <HardDrive size={12} strokeWidth={1.75} />
            <span>RAM</span>
          </div>
          <div className="text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            {ramMb.toFixed(1)} MB
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Private working set
          </div>
        </div>

        <div
          className="p-3 rounded-[10px] space-y-1"
          style={{
            backgroundColor: 'var(--surface-2)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div
            className="flex items-center gap-1.5 text-[11.5px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            <Cpu size={12} strokeWidth={1.75} />
            <span>CPU</span>
          </div>
          <div className="text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            {cpuPct.toFixed(1)}%
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Idle desktop load
          </div>
        </div>

        <div
          className="p-3 rounded-[10px] space-y-1"
          style={{
            backgroundColor: 'var(--surface-2)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div
            className="flex items-center gap-1.5 text-[11.5px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            <Sparkles size={12} strokeWidth={1.75} />
            <span>Mode</span>
          </div>
          <div
            className="text-[14.5px] font-semibold"
            style={{ color: potatoMode ? 'var(--status-online)' : 'var(--accent)' }}
          >
            {potatoMode ? 'Potato / Lite' : 'Rich Mode'}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {potatoMode ? 'Max efficiency' : 'Calm ambient FX'}
          </div>
        </div>

        <div
          className="p-3 rounded-[10px] space-y-1"
          style={{
            backgroundColor: 'var(--surface-2)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div
            className="flex items-center gap-1.5 text-[11.5px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            <Globe size={12} strokeWidth={1.75} />
            <span>Region</span>
          </div>
          <div
            className="mono-font text-[13px] font-semibold truncate"
            style={{ color: 'var(--text-primary)' }}
          >
            {region}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Low-latency voice
          </div>
        </div>
      </section>

      {/* Clean-Room / Open-Source Transparency Note */}
      <section
        aria-label="Clean-room and open-source transparency"
        className="p-4 rounded-[12px] flex items-start gap-3"
        style={{
          backgroundColor: 'var(--surface-2)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <ShieldCheck
          size={18}
          strokeWidth={1.75}
          className="shrink-0 mt-0.5"
          style={{ color: 'var(--status-online)' }}
        />
        <div className="space-y-1 text-[12.5px] leading-relaxed">
          <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            Clean-Room &amp; Open-Source Transparency
          </div>
          <p style={{ color: 'var(--text-secondary)' }}>
            LiteCord is an independent clean-room desktop application containing no proprietary
            third-party brand assets, stylesheets, or client code. It stores message cache locally
            with SQLite, enforces strict URL validation without HTML injection, avoids ad trackers,
            and builds on open-source foundations including Tauri, Rust, React, Radix UI, Lucide,
            WebRTC, LiveKit, and Supabase.
          </p>
        </div>
      </section>
    </div>
  );
}
