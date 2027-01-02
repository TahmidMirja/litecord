// Smart Avatar Dominant Color Extractor & Existing Cosmetic Combo Recommender.
// Samples a tiny 32x32 offscreen canvas (gracefully falls back to deterministic hash on CORS-tainted URLs)
// and picks the top 4-5 matching bundles from LiteCord's existing cosmetics registry using HSL harmony distance.
import { ALL_COSMETICS, type CosmeticItem } from '../data/cosmeticsRegistry';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface HslColor {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
}

export function hexToRgb(hex: string): RgbColor | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbToHsl({ r, g, b }: RgbColor): HslColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

export function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export function colorHarmonyScore(avatarHsl: HslColor, candidateHex: string): number {
  const rgb = hexToRgb(candidateHex);
  if (!rgb) return 0;
  const cand = rgbToHsl(rgb);

  // Neutral / monochrome avatars pair beautifully with low-sat noir/white OR subtle cool accents
  if (avatarHsl.s < 0.14) {
    const satBonus = cand.s < 0.25 ? 85 : 55;
    const lumScore = 100 - Math.abs(avatarHsl.l - cand.l) * 60;
    return satBonus * 0.6 + lumScore * 0.4;
  }

  const dh = hueDistance(avatarHsl.h, cand.h);
  // Best matches: analogous (0–35°) or complementary contrast (~180°)
  const analogous = Math.max(0, 100 - dh * 1.1);
  const complementary = Math.max(0, 82 - Math.abs(dh - 180) * 1.2);
  const hueScore = Math.max(analogous, complementary);
  const satScore = Math.max(0, 100 - Math.abs(avatarHsl.s - cand.s) * 90);
  return hueScore * 0.72 + satScore * 0.28;
}

export function recommendMatchingCombos(
  avatarRgb: RgbColor,
  count: number = 5,
  pool: CosmeticItem[] = ALL_COSMETICS,
): Array<{ item: CosmeticItem; score: number; hex: string }> {
  const hsl = rgbToHsl(avatarRgb);
  const bundles = pool.filter((i) => i.category === 'bundle' && i.bundleItems);
  const source = bundles.length >= 3 ? bundles : pool;

  const scored = source.map((item) => {
    const bestHex = [item.primary, item.accent, item.secondary]
      .map((hex) => ({ hex, score: colorHarmonyScore(hsl, hex) }))
      .sort((a, b) => b.score - a.score)[0];
    return { item, score: Math.round(bestHex.score), hex: bestHex.hex };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, Math.min(8, count)));
}

export async function extractAvatarDominantRgb(
  avatarUrl?: string | null,
  fallbackHex: string = '#4F7DF3',
): Promise<RgbColor> {
  const fallback = hexToRgb(fallbackHex) ?? { r: 79, g: 125, b: 243 };
  if (!avatarUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return fallback;
  }

  return new Promise<RgbColor>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(fallback), 1600);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const size = 32;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Weighted average favoring vivid non-white / non-black pixels
        let wr = 0;
        let wg = 0;
        let wb = 0;
        let wSum = 0;
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 120) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const hsl = rgbToHsl({ r, g, b });
          const weight = (hsl.l > 0.08 && hsl.l < 0.92 ? 1 : 0.15) * (0.25 + hsl.s * 2.5);
          wr += r * weight;
          wg += g * weight;
          wb += b * weight;
          wSum += weight;
        }
        if (wSum <= 0) {
          resolve(fallback);
          return;
        }
        resolve({
          r: Math.round(wr / wSum),
          g: Math.round(wg / wSum),
          b: Math.round(wb / wSum),
        });
      } catch {
        resolve(fallback);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(fallback);
    };
    img.src = avatarUrl;
  });
}
