// Custom Notification Sounds manager (<= 2 MB, strict MIME + magic-byte validation!)
import { getSupabase } from './supabase';

export type CustomSoundSlot = 'mention' | 'message' | 'ringtone' | 'vc_join' | 'vc_leave';

export const CUSTOM_SOUND_LABELS: Record<CustomSoundSlot, string> = {
  mention: 'Mention Ping',
  message: 'Message Ping',
  ringtone: 'Incoming Call Ringtone',
  vc_join: 'VC Join Chime',
  vc_leave: 'VC Leave Chime',
};

const MAX_BYTES = 2 * 1024 * 1024;
const LOCAL_KEY = 'lc.customSounds.v1';

/** Strict magic-byte check for MP3 (ID3 / MPEG sync), WAV (RIFF..WAVE), OGG (OggS), WebM (EBML). */
export function hasValidAudioMagicBytes(bytes: Uint8Array): 'audio/mpeg' | 'audio/wav' | 'audio/ogg' | 'audio/webm' | null {
  if (bytes.length < 12) return null;
  // ID3v2 MP3
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return 'audio/mpeg';
  // Raw MPEG frame sync (0xFF 0xFB / 0xF3 / 0xF2 / 0xE0 mask)
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  // WAV: RIFF....WAVE
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45
  ) return 'audio/wav';
  // OGG: OggS
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return 'audio/ogg';
  // WebM: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'audio/webm';
  return null;
}

export interface LocalSoundEntry {
  slot: CustomSoundSlot;
  filename: string;
  mimeType: string;
  storagePath: string;
  sizeBytes: number;
}

export function loadLocalCustomSounds(): Partial<Record<CustomSoundSlot, LocalSoundEntry>> {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? (JSON.parse(raw) as Partial<Record<CustomSoundSlot, LocalSoundEntry>>) : {};
  } catch {
    return {};
  }
}

function saveLocalCustomSounds(map: Partial<Record<CustomSoundSlot, LocalSoundEntry>>) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(map)); } catch {}
}

export async function uploadCustomSound(
  userId: string,
  slot: CustomSoundSlot,
  file: File,
): Promise<LocalSoundEntry> {
  if (file.size <= 0 || file.size > MAX_BYTES) {
    throw new Error('Sound file must be between 1 byte and 2 MB.');
  }
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const detectedMime = hasValidAudioMagicBytes(head);
  if (!detectedMime) {
    throw new Error('Invalid audio file header — only genuine .mp3, .wav, .ogg, or .webm files are allowed.');
  }
  const sb = getSupabase();
  if (!sb) throw new Error('Sign in to upload custom notification sounds.');

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || `${slot}.mp3`;
  const path = `${userId}/${slot}_${Date.now()}_${safeName}`;
  const { error: upErr } = await sb.storage.from('custom-sounds').upload(path, file, {
    contentType: detectedMime,
    upsert: true,
  });
  if (upErr) throw new Error(upErr.message);

  const { error: dbErr } = await sb.from('custom_sounds').upsert(
    {
      user_id: userId,
      slot,
      storage_path: path,
      filename: safeName,
      mime_type: detectedMime,
      size_bytes: file.size,
    },
    { onConflict: 'user_id,slot' },
  );
  if (dbErr) throw new Error(dbErr.message);

  const entry: LocalSoundEntry = { slot, filename: safeName, mimeType: detectedMime, storagePath: path, sizeBytes: file.size };
  const map = loadLocalCustomSounds();
  map[slot] = entry;
  saveLocalCustomSounds(map);
  return entry;
}

export async function resetCustomSound(userId: string, slot: CustomSoundSlot): Promise<void> {
  const map = loadLocalCustomSounds();
  const prev = map[slot];
  delete map[slot];
  saveLocalCustomSounds(map);
  const sb = getSupabase();
  if (!sb) return;
  await sb.from('custom_sounds').delete().eq('user_id', userId).eq('slot', slot);
  if (prev?.storagePath) {
    void sb.storage.from('custom-sounds').remove([prev.storagePath]);
  }
}

export async function previewCustomSound(entry: LocalSoundEntry): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;
  const { data, error } = await sb.storage.from('custom-sounds').createSignedUrl(entry.storagePath, 60);
  if (error || !data?.signedUrl) throw new Error('Could not load sound preview.');
  const audio = new Audio(data.signedUrl);
  audio.volume = 0.7;
  await audio.play();
}
