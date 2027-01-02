// Connection quality popover: displays real WebRTC rtcStats (RTT ms, Jitter ms, Packet Loss %, Codec, Region).
import type { ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Activity, Globe, Mic, SignalHigh, Video, Wifi } from 'lucide-react';
import { BRAND } from '../../config/brand';
import { useAppStore } from '../../stores/useAppStore';
import { useVoiceStore } from '../../stores/useVoiceStore';
import { LcSwitch } from '../ui/primitives';

export interface ConnectionQualityPopoverProps {
  pingMs?: number;
  jitterMs?: number;
  packetLoss?: number;
  audioCodec?: string;
  videoCodec?: string;
  region?: string;
  connectionLabel?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  trigger?: ReactNode;
}

interface QualityMeta {
  label: string;
  color: string;
  bars: 0 | 1 | 2 | 3 | 4;
}

function classifyQuality(pingMs: number | null, packetLoss: number | null): QualityMeta {
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isOffline) {
    return { label: 'Offline', color: 'var(--status-dnd)', bars: 0 };
  }
  if (pingMs === null || !Number.isFinite(pingMs) || pingMs <= 0) {
    return { label: 'Measuring', color: 'var(--text-muted)', bars: 0 };
  }
  const loss = packetLoss !== null && Number.isFinite(packetLoss) ? packetLoss : 0;
  if (pingMs < 60 && loss < 1) {
    return { label: 'Excellent', color: 'var(--status-online)', bars: 4 };
  }
  if (pingMs < 110 && loss < 2.5) {
    return { label: 'Good', color: 'var(--status-online)', bars: 3 };
  }
  if (pingMs < 190 && loss < 5) {
    return { label: 'Fair', color: 'var(--status-idle)', bars: 2 };
  }
  return { label: 'Poor', color: 'var(--status-dnd)', bars: 1 };
}

function SignalBars({ bars, color }: { bars: 0 | 1 | 2 | 3 | 4; color: string }) {
  const heights = [6, 10, 14, 18];
  return (
    <div className="flex items-end gap-[2px] h-[18px]" aria-hidden="true">
      {heights.map((h, idx) => (
        <span
          key={h}
          className="w-[3px] rounded-full"
          style={{
            height: `${h}px`,
            backgroundColor: idx < bars ? color : 'var(--surface-4)',
          }}
        />
      ))}
    </div>
  );
}

export function ConnectionQualityPopover({
  pingMs: pingProp,
  jitterMs: jitterProp,
  packetLoss: lossProp,
  audioCodec: audioCodecProp,
  videoCodec: videoCodecProp,
  region = BRAND.regionFull,
  connectionLabel: connProp,
  open,
  onOpenChange,
  side = 'top',
  align = 'start',
  trigger,
}: ConnectionQualityPopoverProps) {
  const rtcStats = useVoiceStore((s) => s.rtcStats);
  const connectionState = useVoiceStore((s) => s.connectionState);
  const lowDataVoice = useVoiceStore((s) => s.lowDataVoice);
  const setLowDataVoice = useVoiceStore((s) => s.setLowDataVoice);
  const storeConnLabel = useAppStore((s) => s.callConnectionLabel);

  const rawPing = pingProp !== undefined ? pingProp : rtcStats.rttMs;
  const pingMs = rawPing !== null && Number.isFinite(rawPing) && rawPing > 0 ? Math.round(rawPing) : null;
  const jitterMs = jitterProp !== undefined ? jitterProp : rtcStats.jitterMs;
  const packetLoss = lossProp !== undefined ? lossProp : rtcStats.packetLossPct;
  const audioCodec = audioCodecProp ?? rtcStats.codec ?? '—';
  const videoCodec = videoCodecProp ?? rtcStats.videoCodec ?? '—';
  const connectionLabel =
    connProp ??
    (connectionState === 'connected'
      ? 'Voice Connected'
      : connectionState === 'connecting'
        ? 'Connecting…'
        : connectionState === 'reconnecting'
          ? 'Reconnecting…'
          : storeConnLabel);

  const quality = classifyQuality(pingMs, packetLoss);
  const rttLabel = pingMs !== null ? `${pingMs} ms` : '—';
  const jitterLabel = jitterMs !== null ? `${jitterMs} ms` : '—';
  const lossLabel = packetLoss !== null ? `${packetLoss.toFixed(1)}%` : '—';

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>
        {trigger ?? (
          <button
            type="button"
            aria-label={`Connection quality: ${quality.label}, ${pingMs !== null ? `${pingMs} milliseconds` : 'measuring'}`}
            className="lc-press inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[7px] text-[12px] font-semibold hover:brightness-110 cursor-pointer tabular-nums"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: `1px solid ${pingMs !== null ? `${quality.color}44` : 'var(--border-subtle)'}`,
              color: pingMs !== null ? quality.color : 'var(--text-secondary)',
            }}
          >
            <SignalHigh size={14} strokeWidth={2.1} style={{ color: quality.color }} />
            <span>{rttLabel}</span>
          </button>
        )}
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          side={side}
          align={align}
          sideOffset={8}
          className="lc-pop-in z-[70] w-[280px] p-3.5 rounded-[12px] space-y-3 focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: quality.color }}
                />
                <span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Voice {quality.label}
                </span>
              </div>
              <div className="text-[11.5px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {connectionLabel}
              </div>
            </div>
            <SignalBars bars={quality.bars} color={quality.color} />
          </div>

          {/* Core numeric WebRTC metrics */}
          <div className="grid grid-cols-3 gap-1.5 tabular-nums">
            {[
              { label: 'RTT', value: rttLabel },
              { label: 'Jitter', value: jitterLabel },
              { label: 'Loss', value: lossLabel },
            ].map((stat) => (
              <div
                key={stat.label}
                className="px-2 py-2 rounded-[8px] text-center"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div
                  className="text-[10.5px] font-medium uppercase tracking-[0.04em]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {stat.label}
                </div>
                <div
                  className="text-[12.5px] font-semibold mt-0.5"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {stat.value}
                </div>
              </div>
            ))}
          </div>

          {/* Codecs & Route details */}
          <div
            className="p-2.5 rounded-[8px] space-y-2 text-[12px]"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                <Mic size={13} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
                <span>Codec</span>
              </span>
              <span className="mono-font font-medium" style={{ color: 'var(--text-primary)' }}>
                {audioCodec}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                <Video size={13} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
                <span>Video Codec</span>
              </span>
              <span className="mono-font font-medium" style={{ color: 'var(--text-primary)' }}>
                {videoCodec}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                <Globe size={13} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
                <span>Region</span>
              </span>
              <span className="mono-font text-[11px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                {region}
              </span>
            </div>
          </div>

          <div
            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px]"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                <Wifi size={13} style={{ color: lowDataVoice ? 'var(--status-online)' : 'var(--text-muted)' }} />
                <span>Low-Data Voice Mode</span>
              </div>
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                24 kbps mono Opus + DTX (weak Wi-Fi)
              </div>
            </div>
            <LcSwitch
              checked={lowDataVoice}
              onCheckedChange={setLowDataVoice}
              ariaLabel="Toggle low-data voice mode"
            />
          </div>

          <div
            className="flex items-center gap-1.5 text-[11px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <Activity size={12} strokeWidth={1.75} />
            <span>Live WebRTC stats sampled every 4s</span>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
