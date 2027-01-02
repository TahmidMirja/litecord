import { describe, expect, it } from 'vitest';
import {
  ALL_COSMETICS,
  AVATAR_DECORATIONS,
  COSMETIC_BUNDLES,
  COSMETIC_COLORS,
  COSMETIC_COUNTS,
  COSMETIC_THEMES,
  isValidCosmeticId,
  NAMEPLATES,
  PROFILE_EFFECTS,
  PROFILE_FRAMES,
  resolveCosmeticByCategory,
} from './cosmeticsRegistry';

describe('LiteCord v1.3.0 Cosmetics Registry', () => {
  it('meets all category minimums and exceeds 100 distinct items', () => {
    expect(AVATAR_DECORATIONS.length).toBeGreaterThanOrEqual(30);
    expect(NAMEPLATES.length).toBeGreaterThanOrEqual(25);
    expect(PROFILE_EFFECTS.length).toBeGreaterThanOrEqual(25);
    expect(PROFILE_FRAMES.length).toBeGreaterThanOrEqual(20);
    expect(COSMETIC_BUNDLES.length).toBeGreaterThanOrEqual(15);
    expect(COSMETIC_COUNTS.total).toBeGreaterThanOrEqual(100);
    expect(COSMETIC_COUNTS.potatoSafe).toBeGreaterThanOrEqual(10);
  });

  it('has zero duplicate IDs and strictly valid slug format', () => {
    const ids = ALL_COSMETICS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(isValidCosmeticId(id)).toBe(true);
    }
  });

  it('covers all 10 filterable colors and all 10 themes', () => {
    const usedColors = new Set(ALL_COSMETICS.map((c) => c.color));
    const usedThemes = new Set(ALL_COSMETICS.map((c) => c.theme));
    for (const c of COSMETIC_COLORS) expect(usedColors.has(c.id)).toBe(true);
    for (const t of COSMETIC_THEMES) expect(usedThemes.has(t.id)).toBe(true);
  });

  it('rejects XSS/CSS injection & unknown IDs via allowlist', () => {
    expect(isValidCosmeticId('dec-arcane-gold" onclick="alert(1)')).toBe(false);
    expect(isValidCosmeticId('<script>alert(1)</script>')).toBe(false);
    expect(isValidCosmeticId('url(javascript:alert(1))')).toBe(false);
    expect(isValidCosmeticId('non-existent-item')).toBe(false);
    expect(resolveCosmeticByCategory('nameplate', 'dec-arcane-gold')).toBeNull();
  });

  it('ensures every bundle references valid matching category IDs', () => {
    for (const b of COSMETIC_BUNDLES) {
      const bi = b.bundleItems!;
      if (bi.avatarDecorationId) expect(resolveCosmeticByCategory('avatar_decoration', bi.avatarDecorationId)).not.toBeNull();
      if (bi.nameplateId) expect(resolveCosmeticByCategory('nameplate', bi.nameplateId)).not.toBeNull();
      if (bi.profileEffectId) expect(resolveCosmeticByCategory('profile_effect', bi.profileEffectId)).not.toBeNull();
      if (bi.profileFrameId) expect(resolveCosmeticByCategory('profile_frame', bi.profileFrameId)).not.toBeNull();
    }
  });
});
