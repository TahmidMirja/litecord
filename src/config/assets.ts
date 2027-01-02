// Centralized lazy URL registry for all verified generated WebP assets under src/assets/generated/.
// Uses Vite `import.meta.glob(..., { eager: false, query: '?url', import: 'default' })` so images stay
// lazy and never inline into the initial `dist/assets/index.js` bundle.
import { useEffect, useState } from 'react';

const GENERATED_PREFIX = '../assets/generated/';

const GENERATED_ASSET_LOADERS = import.meta.glob<string>(
  '../assets/generated/**/*.webp',
  { eager: false, query: '?url', import: 'default' },
);

export const BRAND_ASSETS = {
  'litecord-logo': 'brand/litecord-logo.webp',
} as const;

export const ILLUSTRATION_ASSETS = {
  'alone-voice': 'illustrations/alone-voice.webp',
  'auth-ambient': 'illustrations/auth-ambient.webp',
  'empty-friends': 'illustrations/empty-friends.webp',
  'empty-servers': 'illustrations/empty-servers.webp',
  'onboarding-welcome': 'illustrations/onboarding-welcome.webp',
} as const;

export const TEMPLATE_ICON_ASSETS = {
  community: 'templates/community.webp',
  creator: 'templates/creator.webp',
  friends: 'templates/friends.webp',
  gaming: 'templates/gaming.webp',
  study: 'templates/study.webp',
} as const;

export const BADGE_ASSETS = {
  developer: 'badges/developer.webp',
  'early-tester': 'badges/early-tester.webp',
  moderator: 'badges/moderator.webp',
  owner: 'badges/owner.webp',
} as const;

export const BANNER_ASSETS = {
  'aurora-horizon': 'banners/aurora-horizon.webp',
  'calm-dusk': 'banners/calm-dusk.webp',
  'matte-ember': 'banners/matte-ember.webp',
  'midnight-rain': 'banners/midnight-rain.webp',
  'obsidian-waves': 'banners/obsidian-waves.webp',
  'water-caustics': 'banners/water-caustics.webp',
} as const;

export const DEFAULT_AVATAR_ASSETS = {
  'default-1': 'avatars/default-1.webp',
  'default-2': 'avatars/default-2.webp',
  'default-3': 'avatars/default-3.webp',
  'default-4': 'avatars/default-4.webp',
  'default-5': 'avatars/default-5.webp',
} as const;

export const SERVER_BANNER_ASSETS = {
  'srv-community': 'server-banners/srv-community.webp',
  'srv-creator': 'server-banners/srv-creator.webp',
  'srv-gaming': 'server-banners/srv-gaming.webp',
  'srv-study': 'server-banners/srv-study.webp',
} as const;

export const FRAME_ASSETS = {
  'aurora-ring': 'frames/aurora-ring.webp',
  'ember-ring': 'frames/ember-ring.webp',
  'obsidian-geo-ring': 'frames/obsidian-geo-ring.webp',
  'water-ring': 'frames/water-ring.webp',
} as const;

export const NAMEPLATE_ASSETS = {
  'ember-glow': 'nameplates/ember-glow.webp',
  'slate-drift': 'nameplates/slate-drift.webp',
  'steel-lines': 'nameplates/steel-lines.webp',
} as const;

export const STICKER_ASSETS = {
  angry: 'stickers/angry.webp',
  clap: 'stickers/clap.webp',
  cool: 'stickers/cool.webp',
  fire: 'stickers/fire.webp',
  gg: 'stickers/gg.webp',
  hype: 'stickers/hype.webp',
  laugh: 'stickers/laugh.webp',
  love: 'stickers/love.webp',
  ok: 'stickers/ok.webp',
  'panda-mone': 'stickers/panda-mone.webp',
  'panda-parlen': 'stickers/panda-parlen.webp',
  party: 'stickers/party.webp',
  sad: 'stickers/sad.webp',
  sleep: 'stickers/sleep.webp',
  star: 'stickers/star.webp',
  thanks: 'stickers/thanks.webp',
  thinking: 'stickers/thinking.webp',
  wave: 'stickers/wave.webp',
} as const;

export type BrandAssetKey = keyof typeof BRAND_ASSETS;
export type IllustrationAssetKey = keyof typeof ILLUSTRATION_ASSETS;
export type TemplateIconAssetKey = keyof typeof TEMPLATE_ICON_ASSETS;
export type BadgeAssetKey = keyof typeof BADGE_ASSETS;
export type BannerAssetKey = keyof typeof BANNER_ASSETS;
export type DefaultAvatarAssetKey = keyof typeof DEFAULT_AVATAR_ASSETS;
export type ServerBannerAssetKey = keyof typeof SERVER_BANNER_ASSETS;
export type FrameAssetKey = keyof typeof FRAME_ASSETS;
export type NameplateAssetKey = keyof typeof NAMEPLATE_ASSETS;
export type StickerAssetKey = keyof typeof STICKER_ASSETS;

export type GeneratedAssetPath =
  | (typeof BRAND_ASSETS)[BrandAssetKey]
  | (typeof ILLUSTRATION_ASSETS)[IllustrationAssetKey]
  | (typeof TEMPLATE_ICON_ASSETS)[TemplateIconAssetKey]
  | (typeof BADGE_ASSETS)[BadgeAssetKey]
  | (typeof BANNER_ASSETS)[BannerAssetKey]
  | (typeof DEFAULT_AVATAR_ASSETS)[DefaultAvatarAssetKey]
  | (typeof SERVER_BANNER_ASSETS)[ServerBannerAssetKey]
  | (typeof FRAME_ASSETS)[FrameAssetKey]
  | (typeof NAMEPLATE_ASSETS)[NameplateAssetKey]
  | (typeof STICKER_ASSETS)[StickerAssetKey];

export const ALL_GENERATED_ASSET_PATHS: readonly GeneratedAssetPath[] = [
  ...Object.values(BRAND_ASSETS),
  ...Object.values(ILLUSTRATION_ASSETS),
  ...Object.values(TEMPLATE_ICON_ASSETS),
  ...Object.values(BADGE_ASSETS),
  ...Object.values(BANNER_ASSETS),
  ...Object.values(DEFAULT_AVATAR_ASSETS),
  ...Object.values(SERVER_BANNER_ASSETS),
  ...Object.values(FRAME_ASSETS),
  ...Object.values(NAMEPLATE_ASSETS),
  ...Object.values(STICKER_ASSETS),
];

function normalizeAssetKey(input: string): string {
  const trimmed = input.trim().replace(/\\/g, '/');
  const stripped = trimmed
    .replace(/^\/?src\/assets\/generated\//, '')
    .replace(/^\.\.\/assets\/generated\//, '')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  return `${GENERATED_PREFIX}${stripped}`;
}

const resolvedUrlCache = new Map<string, string>();
const pendingLoadCache = new Map<string, Promise<string | null>>();

export function getGeneratedAssetUrlSync(path: string | null | undefined): string | null {
  if (!path) return null;
  return resolvedUrlCache.get(normalizeAssetKey(path)) ?? null;
}

export function loadGeneratedAsset(path: string): Promise<string | null> {
  if (!path) return Promise.resolve(null);
  const key = normalizeAssetKey(path);
  const cached = resolvedUrlCache.get(key);
  if (cached) return Promise.resolve(cached);

  const inFlight = pendingLoadCache.get(key);
  if (inFlight) return inFlight;

  const loader = GENERATED_ASSET_LOADERS[key];
  if (!loader) return Promise.resolve(null);

  const promise = loader()
    .then((url) => {
      if (typeof url === 'string' && url.length > 0) {
        resolvedUrlCache.set(key, url);
        return url;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      pendingLoadCache.delete(key);
    });

  pendingLoadCache.set(key, promise);
  return promise;
}

export function useGeneratedAsset(path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => getGeneratedAssetUrlSync(path));

  useEffect(() => {
    if (!path) {
      setUrl(null);
      return;
    }
    const syncHit = getGeneratedAssetUrlSync(path);
    if (syncHit) {
      setUrl(syncHit);
      return;
    }
    let cancelled = false;
    void loadGeneratedAsset(path).then((resolved) => {
      if (!cancelled) setUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [path]);

  return url;
}
