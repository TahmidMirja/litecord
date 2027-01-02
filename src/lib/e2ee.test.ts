import { describe, expect, it } from 'vitest';
import {
  decryptDmMessage,
  encryptDmMessage,
  getOrCreateLocalKeyPair,
  isEncryptedDmContent,
} from './e2ee';

describe('E2EE ECDH + AES-GCM roundtrip', () => {
  it('encrypts outgoing DM text and decrypts back identically for peer', async () => {
    const alice = await getOrCreateLocalKeyPair('alice-test-e2ee');
    const bob = await getOrCreateLocalKeyPair('bob-test-e2ee');
    const plaintext = 'Hello from LiteCord E2EE! বাংলা টেস্ট 🔒';

    const cipher = await encryptDmMessage(plaintext, alice.privateJwk, bob.publicJwk);
    expect(isEncryptedDmContent(cipher)).toBe(true);
    expect(cipher).not.toContain(plaintext);

    const decryptedByBob = await decryptDmMessage(cipher, bob.privateJwk, alice.publicJwk);
    expect(decryptedByBob).toBe(plaintext);

    // Sender can also decrypt their own sent message using peer public JWK
    const decryptedByAlice = await decryptDmMessage(cipher, alice.privateJwk, bob.publicJwk);
    expect(decryptedByAlice).toBe(plaintext);
  });

  it('fails cleanly when decrypted with an unrelated keypair', async () => {
    const alice = await getOrCreateLocalKeyPair('alice-wrong-key');
    const bob = await getOrCreateLocalKeyPair('bob-wrong-key');
    const eve = await getOrCreateLocalKeyPair('eve-wrong-key');

    const cipher = await encryptDmMessage('secret', alice.privateJwk, bob.publicJwk);
    await expect(decryptDmMessage(cipher, eve.privateJwk, alice.publicJwk)).rejects.toThrow();
  });
});
