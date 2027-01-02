// Thin backward-compatibility wrapper delegating to the Studio-Grade SFX Engine.
// Zero duplicated AudioContext state — all cues share src/lib/sfx.ts.
import { playSfx, type SfxEvent } from './sfx';

export type ChimeKind = 'click' | 'mute' | 'unmute' | 'join' | 'leave' | 'notify';

const CHIME_TO_SFX: Record<Exclude<ChimeKind, 'click'>, SfxEvent> = {
  join: 'vc_join',
  leave: 'vc_leave',
  mute: 'mic_mute',
  unmute: 'mic_unmute',
  notify: 'message_ping',
};

export function playChime(kind: ChimeKind, enabled: boolean, volume = 0.45): void {
  if (!enabled || volume <= 0) return;
  if (kind === 'click') {
    // Intentionally silent — no synthetic clicks on UI navigation.
    return;
  }
  playSfx(CHIME_TO_SFX[kind], { volume });
}
