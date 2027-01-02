import { describe, expect, it } from 'vitest';
import {
  colorHarmonyScore,
  recommendMatchingCombos,
  rgbToHsl,
} from './avatarColorMatcher';

describe('avatarColorMatcher (Style Studio smart combo recommender)', () => {
  it('scores identical/analogous hue higher than distant unrelated hue', () => {
    const crimson = rgbToHsl({ r: 220, g: 38, b: 38 });
    const closeScore = colorHarmonyScore(crimson, '#EF4444');
    const unrelatedScore = colorHarmonyScore(crimson, '#22C55E');
    expect(closeScore).toBeGreaterThan(unrelatedScore);
  });

  it('returns top 5 matching existing cosmetic bundles/combos', () => {
    const recs = recommendMatchingCombos({ r: 168, g: 85, b: 247 }, 5);
    expect(recs.length).toBe(5);
    expect(recs[0].score).toBeGreaterThanOrEqual(recs[4].score);
    expect(recs.every((r) => Boolean(r.item.id && r.item.name))).toBe(true);
  });

  it('handles grayscale/monochrome avatars cleanly', () => {
    const recs = recommendMatchingCombos({ r: 24, g: 24, b: 28 }, 4);
    expect(recs.length).toBe(4);
    expect(recs[0].score).toBeGreaterThan(0);
  });
});
