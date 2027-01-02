// Optional Client-Side E2EE for Private DMs using Web Crypto API (ECDH P-256 + AES-GCM-256).
// Private keys NEVER leave the user's device; only public JWK + SHA-256 fingerprint sync to Supabase.

const KEY_STORAGE_PREFIX = 'litecord.e2ee.keypair.v1.';
export const E2EE_PREFIX = 'lc_e2ee:v1:';

export interface StoredKeyPair {
  publicJwk: JsonWebKey;
  privateJwk: JsonWebKey;
  fingerprint: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export async function computeFingerprint(publicJwk: JsonWebKey): Promise<string> {
  const canonical = JSON.stringify({ crv: publicJwk.crv, kty: publicJwk.kty, x: publicJwk.x, y: publicJwk.y });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return hex.slice(0, 24).match(/.{1,4}/g)?.join(' ') ?? hex.slice(0, 24);
}

export async function computePairFingerprint(a: JsonWebKey, b: JsonWebKey): Promise<string> {
  const fpA = await computeFingerprint(a);
  const fpB = await computeFingerprint(b);
  const ordered = [fpA, fpB].sort().join('|');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ordered));
  const hex = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return hex.slice(0, 20).match(/.{1,4}/g)?.join(' ') ?? hex.slice(0, 20);
}

export async function getOrCreateLocalKeyPair(userId: string): Promise<StoredKeyPair> {
  const storageKey = `${KEY_STORAGE_PREFIX}${userId}`;
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredKeyPair;
      if (parsed?.publicJwk && parsed?.privateJwk && parsed?.fingerprint) {
        return parsed;
      }
    }
  } catch {
    // Regenerate cleanly if corrupted
  }

  const kp = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey'],
  );
  const publicJwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
  const privateJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const fingerprint = await computeFingerprint(publicJwk);
  const record: StoredKeyPair = { publicJwk, privateJwk, fingerprint };
  try {
    localStorage.setItem(storageKey, JSON.stringify(record));
  } catch {
    // Ignore storage quota errors
  }
  return record;
}

async function deriveSharedAesKey(privateJwk: JsonWebKey, peerPublicJwk: JsonWebKey): Promise<CryptoKey> {
  const priv = await crypto.subtle.importKey(
    'jwk',
    privateJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey'],
  );
  const pub = await crypto.subtle.importKey(
    'jwk',
    peerPublicJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: pub },
    priv,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptDmMessage(
  plaintext: string,
  selfPrivateJwk: JsonWebKey,
  peerPublicJwk: JsonWebKey,
): Promise<string> {
  const aesKey = await deriveSharedAesKey(selfPrivateJwk, peerPublicJwk);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    new TextEncoder().encode(plaintext),
  );
  return `${E2EE_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ciphertext))}`;
}

export async function decryptDmMessage(
  payload: string,
  selfPrivateJwk: JsonWebKey,
  peerPublicJwk: JsonWebKey,
): Promise<string> {
  if (!payload.startsWith(E2EE_PREFIX)) return payload;
  const body = payload.slice(E2EE_PREFIX.length);
  const sep = body.indexOf(':');
  if (sep <= 0) throw new Error('Malformed encrypted payload');
  const iv = base64ToBytes(body.slice(0, sep));
  const cipher = base64ToBytes(body.slice(sep + 1));
  const aesKey = await deriveSharedAesKey(selfPrivateJwk, peerPublicJwk);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, aesKey, cipher as BufferSource);
  return new TextDecoder().decode(plainBuf);
}

export function isEncryptedDmContent(text: string): boolean {
  return text.startsWith(E2EE_PREFIX);
}
