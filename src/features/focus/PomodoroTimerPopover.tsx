// Focus / Pomodoro Study Room Timer + Zero-RAM Web Audio Rain / Brown Noise / Lo-Fi Drone
import { useEffect, useRef, useState } from 'react';
import { CloudRain, Minus, Pause, Play, RotateCcw, Timer, Volume2, VolumeX, X } from 'lucide-react';
import { MorphingMiniPill } from '../../components/ui/MorphingMiniPill';
import { RollingNumber } from '../../components/ui/RollingNumber';
import { sendNativeNotification } from '../../lib/tauri';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

type AmbientKind = 'off' | 'rain' | 'brown' | 'lofi';

export default function PomodoroTimerPopover({
  channelId,
  onClose,
}: {
  channelId: string;
  onClose: () => void;
}) {
  const authUserId = useAppStore((s) => s.authUserId);
  const [phase, setPhase] = useState<'focus' | 'break'>('focus');
  const [focusMins, setFocusMins] = useState(25);
  const [breakMins, setBreakMins] = useState(5);
  const [remaining, setRemaining] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [endsAtMs, setEndsAtMs] = useState<number | null>(null);
  const [ambient, setAmbient] = useState<AmbientKind>('off');
  const [ambientVol, setAmbientVol] = useState(0.5);
  const [minimized, setMinimized] = useState(false);

  const ctxRef = useRef<AudioContext | null>(null);
  const srcRef = useRef<AudioNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);

  // Sync from Supabase pomodoro_sessions
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !isUuid(channelId)) return;
    void sb
      .from('pomodoro_sessions')
      .select('*')
      .eq('channel_id', channelId)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        setPhase(data.phase === 'break' ? 'break' : 'focus');
        setFocusMins(Math.round((data.duration_seconds ?? 1500) / 60));
        setBreakMins(Math.round((data.break_seconds ?? 300) / 60));
        setRunning(Boolean(data.running));
        if (data.running && data.ends_at) {
          const ms = new Date(data.ends_at).getTime();
          setEndsAtMs(ms);
          setRemaining(Math.max(0, Math.round((ms - Date.now()) / 1000)));
        } else {
          setEndsAtMs(null);
          setRemaining(Number(data.remaining_seconds ?? 1500));
        }
      });
  }, [channelId]);

  // Countdown tick
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      if (document.hidden) return;
      if (endsAtMs) {
        const left = Math.max(0, Math.round((endsAtMs - Date.now()) / 1000));
        setRemaining(left);
        if (left === 0) {
          setRunning(false);
          setEndsAtMs(null);
          const nextPhase = phase === 'focus' ? 'break' : 'focus';
          setPhase(nextPhase);
          setRemaining((nextPhase === 'focus' ? focusMins : breakMins) * 60);
          void sendNativeNotification(
            phase === 'focus' ? 'Focus session complete!' : 'Break finished!',
            phase === 'focus' ? 'Time for a short break.' : 'Ready for the next focus block.',
          );
        }
      } else {
        setRemaining((r) => Math.max(0, r - 1));
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [running, endsAtMs, phase, focusMins, breakMins]);

  // Stop ambient sound on unmount
  useEffect(() => {
    return () => {
      try { srcRef.current?.disconnect(); } catch {}
      try { void ctxRef.current?.close(); } catch {}
    };
  }, []);

  const toggleAmbient = (kind: AmbientKind) => {
    setAmbient(kind);
    try { srcRef.current?.disconnect(); } catch {}
    try { void ctxRef.current?.close(); } catch {}
    ctxRef.current = null;
    srcRef.current = null;
    if (kind === 'off') return;

    const ctx = new AudioContext();
    ctxRef.current = ctx;
    const bufSize = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufSize; i++) {
      const white = Math.random() * 2 - 1;
      if (kind === 'brown' || kind === 'rain') {
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * (kind === 'rain' ? 2.1 : 3.2);
      } else {
        // Gentle warm lo-fi drone chord
        const t = i / ctx.sampleRate;
        data[i] = (Math.sin(t * 2 * Math.PI * 174.61) + Math.sin(t * 2 * Math.PI * 261.63) * 0.5) * 0.14;
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = (kind === 'lofi' ? 0.12 : 0.18) * ambientVol;
    gainRef.current = gain;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    srcRef.current = src;
  };

  useEffect(() => {
    if (gainRef.current && ambient !== 'off') {
      gainRef.current.gain.value = (ambient === 'lofi' ? 0.12 : 0.18) * ambientVol;
    }
  }, [ambientVol, ambient]);

  const syncRemote = (nextRunning: boolean, nextEndsAt: number | null, nextRem: number, nextPhase: 'focus' | 'break') => {
    const sb = getSupabase();
    if (!sb || !isUuid(channelId)) return;
    void sb.from('pomodoro_sessions').upsert({
      channel_id: channelId,
      phase: nextPhase,
      duration_seconds: focusMins * 60,
      break_seconds: breakMins * 60,
      running: nextRunning,
      ends_at: nextEndsAt ? new Date(nextEndsAt).toISOString() : null,
      remaining_seconds: nextRem,
      started_by: authUserId && isUuid(authUserId) ? authUserId : null,
      updated_at: new Date().toISOString(),
    });
  };

  const mmNum = Math.floor(remaining / 60);
  const ssNum = remaining % 60;
  const twoDigitFmt = { minimumIntegerDigits: 2 };

  if (minimized) {
    return (
      <MorphingMiniPill
        ariaLabel="Focus Timer"
        icon={<Timer size={17} />}
        title={phase === 'focus' ? 'Focus Room' : 'Break Time'}
        detail={
          <span className="mono-font inline-flex items-center">
            <RollingNumber value={mmNum} format={twoDigitFmt} />
            :
            <RollingNumber value={ssNum} format={twoDigitFmt} />
            {running ? ' · Running' : ' · Paused'}
          </span>
        }
        onExpand={() => setMinimized(false)}
        onClose={onClose}
      />
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Focus Timer"
      className="lc-pop-in fixed top-14 right-4 z-[85] w-[290px] rounded-[14px] p-4 space-y-3.5"
      style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          <Timer size={15} style={{ color: 'var(--accent)' }} />
          <span>Focus Study Room</span>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setMinimized(true)}
            aria-label="Minimize Focus Timer"
            title="Minimize to pill"
            className="w-6 h-6 rounded flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
          >
            <Minus size={13} />
          </button>
          <button type="button" onClick={onClose} aria-label="Close Focus Timer" className="w-6 h-6 rounded flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"><X size={14} /></button>
        </div>
      </div>

      <div className="flex gap-1">
        {(['focus', 'break'] as const).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => {
              setPhase(p);
              const rem = (p === 'focus' ? focusMins : breakMins) * 60;
              setRunning(false);
              setEndsAtMs(null);
              setRemaining(rem);
              syncRemote(false, null, rem, p);
            }}
            className="flex-1 h-7 rounded-[7px] text-[12px] font-medium capitalize cursor-pointer"
            style={{ backgroundColor: phase === p ? 'var(--accent)' : 'var(--surface-1)', color: phase === p ? 'var(--accent-ink)' : 'var(--text-secondary)' }}
          >
            {p}
          </button>
        ))}
      </div>

      <div className="text-center py-2">
        <div className="mono-font text-[38px] font-bold tracking-tight tabular-nums inline-flex items-center justify-center" style={{ color: phase === 'focus' ? 'var(--text-primary)' : 'var(--status-online)' }}>
          <RollingNumber value={mmNum} format={twoDigitFmt} />
          <span>:</span>
          <RollingNumber value={ssNum} format={twoDigitFmt} />
        </div>
      </div>

      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            const nextRun = !running;
            const nextEnd = nextRun ? Date.now() + remaining * 1000 : null;
            setRunning(nextRun);
            setEndsAtMs(nextEnd);
            syncRemote(nextRun, nextEnd, remaining, phase);
          }}
          className="lc-press inline-flex items-center gap-1.5 h-8 px-4 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          {running ? <Pause size={13} /> : <Play size={13} />}
          <span>{running ? 'Pause' : 'Start'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            const rem = (phase === 'focus' ? focusMins : breakMins) * 60;
            setRunning(false);
            setEndsAtMs(null);
            setRemaining(rem);
            syncRemote(false, null, rem, phase);
          }}
          className="lc-press inline-flex items-center justify-center w-8 h-8 rounded-[8px] cursor-pointer"
          style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}
          title="Reset timer"
        >
          <RotateCcw size={14} />
        </button>
      </div>

      <div className="pt-2 space-y-1.5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          {ambient === 'off' ? <VolumeX size={12} /> : <Volume2 size={12} />}
          <span>Ambient Audio (0 MB)</span>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {([
            ['off', 'Off'],
            ['rain', 'Rain'],
            ['brown', 'Noise'],
            ['lofi', 'Night'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => toggleAmbient(id)}
              className="h-7 rounded-[6px] text-[11px] font-medium cursor-pointer inline-flex items-center justify-center gap-1"
              style={{
                backgroundColor: ambient === id ? 'var(--accent-soft)' : 'var(--surface-1)',
                color: ambient === id ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {id === 'rain' && <CloudRain size={10} />}
              {label}
            </button>
          ))}
        </div>
        {ambient !== 'off' && (
          <label className="flex items-center gap-2 pt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span>Vol</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(ambientVol * 100)}
              onChange={(e) => setAmbientVol(Number(e.target.value) / 100)}
              className="flex-1 accent-[var(--accent)]"
            />
            <span className="tabular-nums w-8 text-right">{Math.round(ambientVol * 100)}%</span>
          </label>
        )}
      </div>
    </div>
  );
}
