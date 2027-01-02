import { describe, expect, it } from 'vitest';
import { assessLinkSafety } from '../components/ui/SafeLinkDialog';
import { E2EE_PREFIX, isEncryptedDmContent } from './e2ee';

describe('SafeLinkDialog phishing detector', () => {
  it('allows clean https URLs without warning', () => {
    const res = assessLinkSafety('https://github.com/TahmidMirja/litecord', 'GitHub');
    expect(res.suspicious).toBe(false);
    expect(res.reasons).toHaveLength(0);
  });

  it('flags HTTP, raw IP, punycode, shorteners, and mismatched display URLs', () => {
    expect(assessLinkSafety('http://example.com').suspicious).toBe(true);
    expect(assessLinkSafety('https://192.168.1.5/login').suspicious).toBe(true);
    expect(assessLinkSafety('https://xn--pple-43d.com').suspicious).toBe(true);
    expect(assessLinkSafety('https://bit.ly/abc123').suspicious).toBe(true);
    expect(assessLinkSafety('https://evil.example/phish', 'https://discord.com').suspicious).toBe(true);
  });
});

describe('E2EE payload helper', () => {
  it('detects encrypted DM payload prefix accurately', () => {
    expect(isEncryptedDmContent(`${E2EE_PREFIX}abc:def`)).toBe(true);
    expect(isEncryptedDmContent('hello world')).toBe(false);
  });
});
