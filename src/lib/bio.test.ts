import { describe, expect, it } from 'vitest';
import { normalizeBioText } from './bio';

describe('normalizeBioText', () => {
  it('strips fake-centering indentation and collapses blank runs', () => {
    const raw =
      '  ✦ DO NOT GO PAST THE MARK YOU AIMED \n  FOR\n\n\n                              sIMPLE\nBUT DEADLy\n\n\n              ✦ 🎬 https://guns.lol/weaverx   ';
    expect(normalizeBioText(raw)).toBe(
      '✦ DO NOT GO PAST THE MARK YOU AIMED\nFOR\n\nsIMPLE\nBUT DEADLy\n\n✦ 🎬 https://guns.lol/weaverx',
    );
  });

  it('handles empty and null values safely', () => {
    expect(normalizeBioText('')).toBe('');
    expect(normalizeBioText(null)).toBe('');
    expect(normalizeBioText('   \n\n  ')).toBe('');
  });

  it('replaces non-breaking and full-width alignment spaces', () => {
    expect(normalizeBioText('\u3000hello\u00A0\u00A0\u00A0world\u3000')).toBe('hello world');
  });
});
