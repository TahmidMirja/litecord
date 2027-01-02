// Per-DM E2EE toggle state, peer public JWK in-memory cache, and transparent encrypt/decrypt helpers.
// Private keys remain strictly local in localStorage via e2ee.ts; decrypted plaintext stays strictly in memory.
import {
  decryptDmMessage,
  encryptDmMessage,
  getOrCreateLocalKeyPair,
  isEncryptedDmContent,
} from './e2ee';
import { getSupabase } from './supabase';

const TOGGLE_STORAGE_KEY = 'lc.dmE2eeEnabled.v1';
const peerKeyCache = new Map<string, JsonWebKey | null>();
const decryptedCache = new Map<string, string>();
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

export function subscribeDmE2ee(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function readToggles(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(TOGGLE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export function isDmE2eeEnabled(dmChannelId: string): boolean {
  if (!dmChannelId) return false;
  return Boolean(readToggles()[dmChannelId]);
}

export function setDmE2eeEnabled(dmChannelId: string, enabled: boolean): void {
  if (!dmChannelId) return;
  const next = { ...readToggles(), [dmChannelId]: enabled };
  if (!enabled) delete next[dmChannelId];
  try {
    localStorage.setItem(TOGGLE_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  emit();
}

export function primePeerPublicKey(peerUserId: string, publicJwk: JsonWebKey | null): void {
  if (!peerUserId) return;
  peerKeyCache.set(peerUserId, publicJwk);
}

export async function fetchPeerPublicKey(peerUserId: string): Promise<JsonWebKey | null> {
  if (!peerUserId) return null;
  if (peerKeyCache.has(peerUserId)) return peerKeyCache.get(peerUserId) ?? null;
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const { data } = await sb
      .from('dm_e2ee_keys')
      .select('public_key_jwk')
      .eq('user_id', peerUserId)
      .maybeSingle();
    const jwk = (data?.public_key_jwk as JsonWebKey | undefined) ?? null;
    peerKeyCache.set(peerUserId, jwk);
    return jwk;
  } catch {
    return null;
  }
}

export async function ensureSelfPublicKeyPublished(authUserId: string): Promise<void> {
  const mine = await getOrCreateLocalKeyPair(authUserId);
  const sb = getSupabase();
  if (!sb) return;
  try {
    await sb.from('dm_e2ee_keys').upsert({
      user_id: authUserId,
      public_key_jwk: mine.publicJwk,
      fingerprint: mine.fingerprint,
      updated_at: new Date().toISOString(),
    });
  } catch {}
}

export async function maybeEncryptOutgoingDm(
  authUserId: string,
  dmChannelId: string,
  peerUserId: string | undefined,
  plaintext: string,
): Promise<{ content: string; encrypted: boolean; missingPeerKey?: boolean }> {
  if (!peerUserId || !isDmE2eeEnabled(dmChannelId) || !plaintext || isEncryptedDmContent(plaintext)) {
    return { content: plaintext, encrypted: false };
  }
  try {
    const mine = await getOrCreateLocalKeyPair(authUserId);
    const peerPub = await fetchPeerPublicKey(peerUserId);
    if (!peerPub) return { content: plaintext, encrypted: false, missingPeerKey: true };
    const cipher = await encryptDmMessage(plaintext, mine.privateJwk, peerPub);
    return { content: cipher, encrypted: true };
  } catch {
    return { content: plaintext, encrypted: false };
  }
}

export function getCachedDecryptedDm(cipher: string): string | undefined {
  return decryptedCache.get(cipher);
}

export async function decryptDmCipherForView(
  authUserId: string,
  peerUserId: string | undefined,
  cipher: string,
): Promise<{ ok: boolean; text: string }> {
  if (!isEncryptedDmContent(cipher)) return { ok: true, text: cipher };
  const hit = decryptedCache.get(cipher);
  if (hit !== undefined) return { ok: true, text: hit };
  if (!peerUserId) return { ok: false, text: 'Encrypted message (key unavailable)' };
  try {
    const mine = await getOrCreateLocalKeyPair(authUserId);
    const peerPub = await fetchPeerPublicKey(peerUserId);
    if (!peerPub) return { ok: false, text: 'Encrypted message (peer key unavailable)' };
    const plain = await decryptDmMessage(cipher, mine.privateJwk, peerPub);
    if (decryptedCache.size > 500) {
      const firstKey = decryptedCache.keys().next().value;
      if (firstKey) decryptedCache.delete(firstKey);
    }
    decryptedCache.set(cipher, plain);
    return { ok: true, text: plain };
  } catch {
    return { ok: false, text: 'Encrypted message (unable to decrypt)' };
  }
}
