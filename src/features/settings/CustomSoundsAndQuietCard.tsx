// Custom Notification Sounds Upload (<= 2 MB, magic-byte verified) + Quiet Hours Scheduler Card
import { useRef, useState } from 'react';
import { Moon, Play, RotateCcw, Upload, Volume2 } from 'lucide-react';
import {
  CUSTOM_SOUND_LABELS,
  loadLocalCustomSounds,
  previewCustomSound,
  resetCustomSound,
  uploadCustomSound,
  type CustomSoundSlot,
  type LocalSoundEntry,
} from '../../lib/customSounds';
import { loadQuietHours, saveQuietHours, type QuietHoursConfig } from '../../lib/privacy';
import { useAppStore } from '../../stores/useAppStore';

const SLOTS: CustomSoundSlot[] = ['mention', 'message', 'ringtone', 'vc_join', 'vc_leave'];

export function CustomSoundsAndQuietCard() {
  const authUserId = useAppStore((s) => s.authUserId);
  const addToast = useAppStore((s) => s.addToast);
  const [sounds, setSounds] = useState<Partial<Record<CustomSoundSlot, LocalSoundEntry>>>(() => loadLocalCustomSounds());
  const [busySlot, setBusySlot] = useState<CustomSoundSlot | null>(null);
  const [quiet, setQuiet] = useState<QuietHoursConfig>(() => loadQuietHours());
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const updateQuiet = (patch: Partial<QuietHoursConfig>) => {
    setQuiet((prev) => {
      const next = { ...prev, ...patch };
      saveQuietHours(next);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      {/* Quiet Hours Scheduler */}
      <section className="p-4 rounded-[12px] space-y-3" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[8px] flex items-center justify-center" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <Moon size={15} />
            </div>
            <div>
              <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Quiet Hours</h3>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Auto-silence non-urgent pings (VIP calls still ring through).</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => updateQuiet({ enabled: !quiet.enabled })}
            className="h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer"
            style={{
              backgroundColor: quiet.enabled ? 'var(--accent)' : 'var(--surface-3)',
              color: quiet.enabled ? 'var(--accent-ink)' : 'var(--text-secondary)',
            }}
          >
            {quiet.enabled ? 'ON' : 'OFF'}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 text-[12px]">
          <label className="space-y-1">
            <span style={{ color: 'var(--text-secondary)' }}>Start time</span>
            <input type="time" value={quiet.startHHMM} onChange={(e) => updateQuiet({ startHHMM: e.target.value })} className="w-full h-9 px-2.5 rounded-[8px]" style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }} />
          </label>
          <label className="space-y-1">
            <span style={{ color: 'var(--text-secondary)' }}>End time</span>
            <input type="time" value={quiet.endHHMM} onChange={(e) => updateQuiet({ endHHMM: e.target.value })} className="w-full h-9 px-2.5 rounded-[8px]" style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }} />
          </label>
        </div>
      </section>

      {/* Custom Notification Sounds */}
      <section className="p-4 rounded-[12px] space-y-2.5" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center gap-2.5 pb-1">
          <div className="w-8 h-8 rounded-[8px] flex items-center justify-center" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
            <Volume2 size={15} />
          </div>
          <div>
            <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Custom Notification Sounds</h3>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Upload .mp3, .wav, .ogg, or .webm (≤ 2 MB, magic-byte verified).</p>
          </div>
        </div>

        <div className="space-y-2">
          {SLOTS.map((slot) => {
            const entry = sounds[slot];
            const busy = busySlot === slot;
            return (
              <div key={slot} className="p-2.5 rounded-[9px] flex flex-wrap items-center justify-between gap-2" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
                <div className="min-w-0">
                  <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>{CUSTOM_SOUND_LABELS[slot]}</div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>{entry ? entry.filename : 'Built-in default chime'}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <input
                    ref={(el) => { inputRefs.current[slot] = el; }}
                    type="file"
                    accept=".mp3,.wav,.ogg,.webm,audio/mpeg,audio/wav,audio/ogg,audio/webm"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f || !authUserId) return;
                      setBusySlot(slot);
                      void uploadCustomSound(authUserId, slot, f)
                        .then((res) => {
                          setSounds((p) => ({ ...p, [slot]: res }));
                          addToast(`Uploaded custom ${CUSTOM_SOUND_LABELS[slot]}!`);
                        })
                        .catch((err) => addToast(err instanceof Error ? err.message : 'Upload failed'))
                        .finally(() => setBusySlot(null));
                    }}
                  />
                  {entry && (
                    <>
                      <button type="button" onClick={() => void previewCustomSound(entry).catch((e) => addToast(e.message))} title="Preview" className="w-8 h-8 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-3)] cursor-pointer" style={{ color: 'var(--status-online)' }}><Play size={13} /></button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!authUserId) return;
                          void resetCustomSound(authUserId, slot).then(() => {
                            setSounds((p) => { const n = { ...p }; delete n[slot]; return n; });
                            addToast(`Reset ${CUSTOM_SOUND_LABELS[slot]} to default.`);
                          });
                        }}
                        title="Reset to default"
                        className="w-8 h-8 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-3)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <RotateCcw size={13} />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={busy || !authUserId}
                    onClick={() => inputRefs.current[slot]?.click()}
                    className="lc-press inline-flex items-center gap-1 h-8 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)' }}
                  >
                    <Upload size={12} />
                    <span>{busy ? 'Uploading…' : 'Upload'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
