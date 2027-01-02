// Lightweight Bangla <-> English message translator with in-memory cache & safe offline fallback.
const cache = new Map<string, string>();

const BANGLA_RE = /[\u0980-\u09FF]/;

export function detectTargetLang(text: string): 'en' | 'bn' {
  return BANGLA_RE.test(text) ? 'en' : 'bn';
}

export async function translateMessageText(text: string): Promise<{
  translated: string;
  targetLang: 'en' | 'bn';
  sourceLang: 'en' | 'bn';
}> {
  const clean = text.trim().slice(0, 600);
  const targetLang = detectTargetLang(clean);
  const sourceLang = targetLang === 'en' ? 'bn' : 'en';
  const key = `${sourceLang}:${targetLang}:${clean}`;
  const hit = cache.get(key);
  if (hit) return { translated: hit, targetLang, sourceLang };

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=${sourceLang}|${targetLang}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { responseData?: { translatedText?: string } };
    const out = json.responseData?.translatedText?.trim();
    if (!out) throw new Error('Empty translation');
    cache.set(key, out);
    return { translated: out, targetLang, sourceLang };
  } catch {
    throw new Error('Translation unavailable while offline.');
  }
}
