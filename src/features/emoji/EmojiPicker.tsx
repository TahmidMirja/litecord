// Tabbed Emoji, Starter Stickers & Custom Server Emojis Picker — 100% Free Forever!
// Loads all 10 original starter stickers lazily via useGeneratedAsset (0 KB initial bundle bloat).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Film, RefreshCw, Search, Smile, Sparkles, Star, Sticker, X } from 'lucide-react';
import { STICKER_ASSETS, useGeneratedAsset, type StickerAssetKey } from '../../config/assets';
import { EmptyState, ErrorRetryCard } from '../../components/ui/primitives';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

type PickerTab = 'emoji' | 'stickers' | 'gif' | 'custom';

interface GifItem {
  id: string;
  title: string;
  previewUrl: string;
  sendUrl: string;
}

const TENOR_KEY = (import.meta.env.VITE_TENOR_API_KEY as string | undefined)?.trim() || '';
const GIPHY_KEY = (import.meta.env.VITE_GIPHY_API_KEY as string | undefined)?.trim() || '';

interface CustomEmojiRow {
  id: string;
  server_id: string;
  name: string;
  storage_path: string;
  kind: 'emoji' | 'sticker';
  is_animated: boolean;
}

const UNICODE_GROUPS: { label: string; items: { ch: string; name: string }[] }[] = [
  {
    label: 'Reactions',
    items: [
      { ch: '👍', name: 'thumbs up ok yes' },
      { ch: '👎', name: 'thumbs down no' },
      { ch: '❤️', name: 'heart love red' },
      { ch: '🔥', name: 'fire lit hot' },
      { ch: '⚡', name: 'zap bolt fast lightning' },
      { ch: '😂', name: 'laugh joy lol tears' },
      { ch: '🥲', name: 'smile tear bittersweet' },
      { ch: '😎', name: 'cool sunglasses' },
      { ch: '🙏', name: 'please thanks pray' },
      { ch: '💯', name: '100 hundred perfect' },
      { ch: '🎉', name: 'party tada celebrate' },
      { ch: '🚀', name: 'rocket launch ship' },
      { ch: '✅', name: 'check done green' },
      { ch: '❌', name: 'cross error cancel' },
      { ch: '👀', name: 'eyes look watch' },
      { ch: '🎯', name: 'target bullseye aim' },
    ],
  },
  {
    label: 'Faces & Vibes',
    items: [
      { ch: '😀', name: 'grin smile happy' },
      { ch: '😄', name: 'smile glad' },
      { ch: '😅', name: 'sweat relief awkward' },
      { ch: '🤣', name: 'rofl laugh floor' },
      { ch: '😊', name: 'blush warm happy' },
      { ch: '🤔', name: 'think hmm' },
      { ch: '🫡', name: 'salute respect yes' },
      { ch: '😴', name: 'sleep zzz tired' },
      { ch: '🤯', name: 'mind blown shocked' },
      { ch: '🥳', name: 'party celebrate birthday' },
      { ch: '😬', name: 'grimace yikes' },
      { ch: '😤', name: 'triumph huff focus' },
      { ch: '🤝', name: 'handshake deal agree' },
      { ch: '👏', name: 'clap applause gg' },
      { ch: '🙌', name: 'hands celebrate hooray' },
      { ch: '✌️', name: 'peace victory gg' },
    ],
  },
  {
    label: 'Gaming & Work',
    items: [
      { ch: '🎮', name: 'game controller play' },
      { ch: '🏆', name: 'trophy win champion' },
      { ch: '⚔️', name: 'swords battle scrim' },
      { ch: '🛡️', name: 'shield mod defense' },
      { ch: '🛠️', name: 'tools fix build' },
      { ch: '🧠', name: 'brain smart idea' },
      { ch: '💻', name: 'laptop code dev' },
      { ch: '🎧', name: 'headphones voice audio' },
      { ch: '📡', name: 'signal ping network' },
      { ch: '☕', name: 'coffee tea break' },
      { ch: '🌙', name: 'moon night idle' },
      { ch: '⭐', name: 'star favorite' },
      { ch: '💎', name: 'gem diamond quality' },
      { ch: '📌', name: 'pin bookmark save' },
      { ch: '🔔', name: 'bell notify alert' },
      { ch: '💬', name: 'chat message speech' },
    ],
  },
];

const STICKER_LABELS: Record<StickerAssetKey, string> = {
  angry: 'Angry',
  clap: 'Clap',
  cool: 'Cool',
  fire: 'Fire',
  gg: 'GG',
  hype: 'Hype',
  laugh: 'Laugh',
  love: 'Love',
  ok: 'OK',
  'panda-mone': 'Jaan Mone Thakbo',
  'panda-parlen': 'Korte Parlen?',
  party: 'Party',
  sad: 'Sad',
  sleep: 'Sleep',
  star: 'Star',
  thanks: 'Thanks',
  thinking: 'Thinking',
  wave: 'Wave',
};

const STICKER_ENTRIES = Object.entries(STICKER_ASSETS) as [StickerAssetKey, (typeof STICKER_ASSETS)[StickerAssetKey]][];

function resolveCustomEmojiUrl(storagePath: string): string | null {
  if (!storagePath) return null;
  if (/^https?:\/\//i.test(storagePath)) return storagePath;
  const sb = getSupabase();
  if (!sb) return null;
  if (storagePath.startsWith('custom-assets/')) {
    return sb.storage.from('custom-assets').getPublicUrl(storagePath.slice('custom-assets/'.length)).data.publicUrl;
  }
  if (storagePath.startsWith('server-emojis/')) {
    return sb.storage.from('server-emojis').getPublicUrl(storagePath.slice('server-emojis/'.length)).data.publicUrl;
  }
  const clean = storagePath.startsWith('emojis/') ? storagePath.slice('emojis/'.length) : storagePath;
  return sb.storage.from('emojis').getPublicUrl(clean).data.publicUrl;
}

function StickerTile({
  stickerKey,
  assetPath,
  potatoMode,
  onSelect,
}: {
  stickerKey: StickerAssetKey;
  assetPath: string;
  potatoMode: boolean;
  onSelect: (key: StickerAssetKey, url: string) => void;
}) {
  const url = useGeneratedAsset(assetPath);
  const [broken, setBroken] = useState(false);
  const label = STICKER_LABELS[stickerKey];

  return (
    <button
      type="button"
      onClick={() => onSelect(stickerKey, url ?? '')}
      title={label}
      className="lc-press flex flex-col items-center gap-1 p-2 rounded-[9px] hover:bg-[var(--surface-4)] cursor-pointer"
      style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
    >
      <div className="w-12 h-12 flex items-center justify-center">
        {url && !broken ? (
          <img
            src={url}
            alt={label}
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
            className="w-12 h-12 object-contain select-none"
            style={potatoMode ? { filter: 'none' } : undefined}
          />
        ) : (
          <div className="w-10 h-10 rounded-[8px] flex items-center justify-center text-[10px]" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-muted)' }}>
            {label.slice(0, 2).toUpperCase()}
          </div>
        )}
      </div>
      <span className="text-[10.5px] font-medium truncate max-w-full" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </span>
    </button>
  );
}

export interface EmojiPickerProps {
  onPick: (value: string) => void;
  onClose: () => void;
  serverId?: string;
  onPickSticker?: (stickerKey: StickerAssetKey, url: string) => void;
}

const FAV_GIFS_KEY = 'lc.favoriteGifs.v1';

function loadFavoriteGifs(): GifItem[] {
  try {
    const raw = window.localStorage.getItem(FAV_GIFS_KEY);
    const parsed = raw ? (JSON.parse(raw) as GifItem[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFavoriteGifs(items: GifItem[]): void {
  try {
    window.localStorage.setItem(FAV_GIFS_KEY, JSON.stringify(items.slice(0, 60)));
  } catch {}
}

const GIF_CATEGORIES = [
  'Trending',
  'Meme',
  'Cat',
  'Anime',
  'Dance',
  'Laugh',
  'GG',
  'Cry',
  'Shock',
  'Love',
  'Clap',
] as const;

export default function EmojiPicker({ onPick, onClose, serverId, onPickSticker }: EmojiPickerProps) {
  const potatoMode = useAppStore((s) => s.potatoMode);
  const activeServerId = useAppStore((s) => s.activeServerId);
  const targetServerId = serverId ?? activeServerId;

  const [tab, setTab] = useState<PickerTab>('emoji');
  const [search, setSearch] = useState('');
  const [gifItems, setGifItems] = useState<GifItem[]>([]);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifError, setGifError] = useState<string | null>(null);
  const [gifCustomUrl, setGifCustomUrl] = useState('');
  const [gifFavOnly, setGifFavOnly] = useState(false);
  const [favoriteGifs, setFavoriteGifs] = useState<GifItem[]>(() => loadFavoriteGifs());

  const toggleFavoriteGif = (item: GifItem) => {
    setFavoriteGifs((prev) => {
      const exists = prev.some((g) => g.sendUrl === item.sendUrl);
      const next = exists ? prev.filter((g) => g.sendUrl !== item.sendUrl) : [item, ...prev];
      saveFavoriteGifs(next);
      return next;
    });
  };

  const loadGifs = useCallback(async (queryText: string) => {
    const q = queryText.trim();
    if (!TENOR_KEY && !GIPHY_KEY) {
      setGifItems([]);
      setGifError('Add VITE_TENOR_API_KEY or VITE_GIPHY_API_KEY in .env to browse live trending GIFs, or paste any GIF URL below.');
      return;
    }
    setGifLoading(true);
    setGifError(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10_000);
    try {
      if (TENOR_KEY) {
        const endpoint = q
          ? `https://tenor.googleapis.com/v2/search?q=${encodeURIComponent(q)}&key=${encodeURIComponent(TENOR_KEY)}&limit=30&media_filter=tinygif,gif`
          : `https://tenor.googleapis.com/v2/featured?key=${encodeURIComponent(TENOR_KEY)}&limit=30&media_filter=tinygif,gif`;
        const res = await fetch(endpoint, { signal: controller.signal });
        if (!res.ok) throw new Error(`GIF search HTTP ${res.status}`);
        const json = (await res.json()) as {
          results?: Array<{
            id: string;
            content_description?: string;
            media_formats?: { tinygif?: { url?: string }; gif?: { url?: string } };
          }>;
        };
        setGifItems(
          (json.results ?? [])
            .map((r) => ({
              id: r.id,
              title: r.content_description || 'GIF',
              previewUrl: r.media_formats?.tinygif?.url || r.media_formats?.gif?.url || '',
              sendUrl: r.media_formats?.gif?.url || r.media_formats?.tinygif?.url || '',
            }))
            .filter((g) => Boolean(g.previewUrl && g.sendUrl)),
        );
      } else {
        const endpoint = q
          ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(GIPHY_KEY)}&q=${encodeURIComponent(q)}&limit=30&rating=pg-13`
          : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(GIPHY_KEY)}&limit=30&rating=pg-13`;
        const res = await fetch(endpoint, { signal: controller.signal });
        if (!res.ok) throw new Error(`GIF search HTTP ${res.status}`);
        const json = (await res.json()) as {
          data?: Array<{
            id: string;
            title?: string;
            images?: { fixed_width_small?: { url?: string }; original?: { url?: string } };
          }>;
        };
        setGifItems(
          (json.data ?? [])
            .map((r) => ({
              id: r.id,
              title: r.title || 'GIF',
              previewUrl: r.images?.fixed_width_small?.url || r.images?.original?.url || '',
              sendUrl: r.images?.original?.url || r.images?.fixed_width_small?.url || '',
            }))
            .filter((g) => Boolean(g.previewUrl && g.sendUrl)),
        );
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setGifError('GIF request timed out — check network and tap Retry.');
      } else {
        setGifError(err instanceof Error ? err.message : 'Could not load GIFs.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setGifLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab !== 'gif') return;
    const t = window.setTimeout(() => {
      void loadGifs(search);
    }, 220);
    return () => window.clearTimeout(t);
  }, [tab, search, loadGifs]);

  // Custom server emojis state
  const [customEmojis, setCustomEmojis] = useState<CustomEmojiRow[]>([]);
  const [scopeAll, setScopeAll] = useState(true);
  const [loadingCustom, setLoadingCustom] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [loadedCustomOnce, setLoadedCustomOnce] = useState(false);

  const loadCustomEmojis = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) {
      setCustomError('Sign in with Supabase to browse custom server emojis.');
      setLoadedCustomOnce(true);
      return;
    }

    setLoadingCustom(true);
    setCustomError(null);
    try {
      let query = sb
        .from('custom_emojis')
        .select('id,server_id,name,storage_path,kind,is_animated')
        .order('created_at', { ascending: false })
        .limit(120);

      if (!scopeAll && targetServerId && isUuid(targetServerId)) {
        query = query.eq('server_id', targetServerId);
      }

      const { data, error } = await query;
      if (error) throw new Error(error.message);
      setCustomEmojis((data ?? []) as CustomEmojiRow[]);
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : 'Failed to load custom emojis.');
    } finally {
      setLoadingCustom(false);
      setLoadedCustomOnce(true);
    }
  }, [scopeAll, targetServerId]);

  useEffect(() => {
    if (tab === 'custom') {
      void loadCustomEmojis();
    }
  }, [tab, loadCustomEmojis]);

  const query = search.trim().toLowerCase();

  const filteredUnicodeGroups = useMemo(() => {
    if (!query) return UNICODE_GROUPS;
    return UNICODE_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((it) => it.ch.includes(query) || it.name.includes(query)),
    })).filter((g) => g.items.length > 0);
  }, [query]);

  const filteredStickers = useMemo(() => {
    if (!query) return STICKER_ENTRIES;
    return STICKER_ENTRIES.filter(([key]) =>
      key.toLowerCase().includes(query) || STICKER_LABELS[key].toLowerCase().includes(query),
    );
  }, [query]);

  const filteredCustom = useMemo(() => {
    if (!query) return customEmojis;
    return customEmojis.filter((ce) => ce.name.toLowerCase().includes(query));
  }, [customEmojis, query]);

  const handleStickerClick = (key: StickerAssetKey, url: string) => {
    if (onPickSticker) {
      onPickSticker(key, url);
    } else {
      onPick(`:sticker_${key}:`);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Emoji, Stickers and Custom Picker"
      className="lc-pop-in absolute bottom-14 right-3 w-[372px] max-w-[calc(100%-24px)] rounded-[12px] overflow-hidden z-40 flex flex-col"
      style={{
        backgroundColor: 'var(--surface-3)',
        border: '1px solid var(--border-strong)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between gap-1.5 px-2.5 py-2"
        style={{ backgroundColor: 'var(--surface-2)', borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div role="tablist" aria-label="Picker tabs" className="flex items-center gap-1 min-w-0">
          {([
            { id: 'emoji', label: 'Emoji', icon: Smile },
            { id: 'stickers', label: 'Stickers', icon: Sticker },
            { id: 'gif', label: 'GIF', icon: Film },
            { id: 'custom', label: 'Custom', icon: Sparkles },
          ] as const).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className="lc-press inline-flex items-center gap-1 h-7 px-2 rounded-[7px] text-[11.5px] font-medium cursor-pointer shrink-0"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--accent-ink)' : 'var(--text-secondary)',
                }}
              >
                <Icon size={13} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close emoji picker"
          className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
          style={{ color: 'var(--text-muted)' }}
        >
          <X size={14} />
        </button>
      </div>

      {/* Search (Stickers & Custom filter cleanly) */}
      <div className="px-3 pt-2.5">
        <label className="relative block">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              tab === 'stickers' ? 'Filter 10 starter stickers…' : tab === 'custom' ? 'Filter custom emojis…' : 'Search emoji (e.g. fire, gg, pin)…'
            }
            aria-label="Filter picker items"
            className="w-full h-8 pl-8 pr-2.5 rounded-[8px] text-[12px] focus:outline-none focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
            style={{
              backgroundColor: 'var(--surface-1)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-primary)',
            }}
          />
        </label>
      </div>

      {/* Body */}
      <div className="p-3 overflow-y-auto lc-scroll h-[268px] space-y-3">
        {/* EMOJI TAB */}
        {tab === 'emoji' && (
          filteredUnicodeGroups.length === 0 ? (
            <EmptyState
              compact
              icon={<Smile size={16} />}
              title="No matching emoji"
              description={`No emoji matches "${search.trim()}".`}
            />
          ) : (
            <>
              {filteredUnicodeGroups.map((group) => (
                <div key={group.label} className="space-y-1.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    {group.label}
                  </div>
                  <div className="grid grid-cols-8 gap-1">
                    {group.items.map((item) => (
                      <button
                        key={item.ch}
                        type="button"
                        title={item.name.split(' ')[0]}
                        onClick={() => onPick(item.ch)}
                        className="lc-press flex items-center justify-center h-8 rounded-[7px] text-[17px] hover:bg-[var(--surface-4)] cursor-pointer"
                      >
                        {item.ch}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </>
          )
        )}

        {/* STICKERS TAB — All 10 Free Original Starter Stickers */}
        {tab === 'stickers' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
              <span>Starter Pack ({STICKER_ENTRIES.length} Free)</span>
              {potatoMode && <span style={{ color: 'var(--accent-warm)' }}>Static</span>}
            </div>
            {filteredStickers.length === 0 ? (
              <EmptyState
                compact
                icon={<Sticker size={16} />}
                title="No matching stickers"
                description={`No starter sticker matches "${search.trim()}".`}
              />
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {filteredStickers.map(([key, path]) => (
                  <StickerTile
                    key={key}
                    stickerKey={key}
                    assetPath={path}
                    potatoMode={potatoMode}
                    onSelect={handleStickerClick}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* GIF TAB — Live Tenor / Giphy search + ★ Favorites + direct GIF URL */}
        {tab === 'gif' && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setGifFavOnly(false)}
                className="lc-press px-2.5 h-6 rounded-[6px] text-[11px] font-medium cursor-pointer"
                style={{
                  backgroundColor: !gifFavOnly ? 'var(--surface-4)' : 'transparent',
                  color: !gifFavOnly ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                Trending / Search
              </button>
              <button
                type="button"
                onClick={() => setGifFavOnly(true)}
                className="lc-press inline-flex items-center gap-1 px-2.5 h-6 rounded-[6px] text-[11px] font-medium cursor-pointer"
                style={{
                  backgroundColor: gifFavOnly ? 'rgba(229,160,48,0.18)' : 'transparent',
                  color: gifFavOnly ? '#e5a030' : 'var(--text-muted)',
                }}
              >
                <Star size={11} fill={gifFavOnly ? '#e5a030' : 'none'} />
                <span>Favorites ({favoriteGifs.length})</span>
              </button>
            </div>

            {!gifFavOnly && (
              <div className="flex items-center gap-1 overflow-x-auto lc-scroll pb-0.5">
                {GIF_CATEGORIES.map((cat) => {
                  const qVal = cat === 'Trending' ? '' : cat;
                  const activeCat = search.trim().toLowerCase() === qVal.toLowerCase();
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setSearch(qVal);
                        void loadGifs(qVal);
                      }}
                      className="lc-press shrink-0 h-6 px-2 rounded-full text-[11px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: activeCat ? 'var(--accent)' : 'var(--surface-1)',
                        color: activeCat ? 'var(--accent-ink)' : 'var(--text-secondary)',
                        border: `1px solid ${activeCat ? 'var(--accent)' : 'var(--border-subtle)'}`,
                      }}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            )}

            {!gifFavOnly && gifLoading ? (
              <div className="py-8 flex items-center justify-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                <RefreshCw size={14} className="animate-spin" />
                <span>Searching GIFs…</span>
              </div>
            ) : (gifFavOnly ? favoriteGifs : gifItems).length > 0 ? (
              <div className="grid grid-cols-2 gap-2">
                {(gifFavOnly ? favoriteGifs : gifItems).map((g) => {
                  const isFav = favoriteGifs.some((f) => f.sendUrl === g.sendUrl);
                  return (
                    <div
                      key={g.id + g.sendUrl}
                      data-gif-tile="1"
                      className="relative group overflow-hidden rounded-[8px] aspect-[4/3]"
                      style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                    >
                      <button
                        type="button"
                        onClick={() => onPick(g.sendUrl)}
                        title={g.title}
                        className="w-full h-full cursor-pointer block"
                      >
                        <img
                          src={g.previewUrl}
                          alt={g.title}
                          loading="lazy"
                          onError={(e) => {
                            (e.currentTarget.closest('[data-gif-tile]') as HTMLElement | null)?.style.setProperty('display', 'none');
                          }}
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavoriteGif(g);
                        }}
                        aria-label={isFav ? 'Remove GIF from favorites' : 'Save GIF to favorites'}
                        className="absolute top-1 right-1 w-6 h-6 rounded-full flex items-center justify-center cursor-pointer"
                        style={{
                          backgroundColor: 'rgba(10,12,16,0.72)',
                          color: isFav ? '#e5a030' : '#ffffff',
                        }}
                      >
                        <Star size={12} fill={isFav ? '#e5a030' : 'none'} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : gifFavOnly ? (
              <div className="py-6 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                No favorite GIFs yet — click the ★ on any GIF to save it for 1-click reuse.
              </div>
            ) : (
              <div className="space-y-2 py-2">
                {gifError && (
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      {gifError}
                    </p>
                    <button
                      type="button"
                      onClick={() => void loadGifs(search)}
                      className="lc-press shrink-0 px-2 h-6 rounded-[6px] text-[11px] font-medium cursor-pointer"
                      style={{ backgroundColor: 'var(--surface-4)', color: 'var(--text-primary)' }}
                    >
                      Retry
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  <input
                    type="url"
                    value={gifCustomUrl}
                    onChange={(e) => setGifCustomUrl(e.target.value)}
                    placeholder="https://media.giphy.com/…gif"
                    className="flex-1 min-w-0 h-8 px-2.5 rounded-[7px] text-[12px] focus:outline-none focus:ring-1 focus:ring-[var(--focus-ring)]"
                    style={{
                      backgroundColor: 'var(--surface-0)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    disabled={!/^https?:\/\//i.test(gifCustomUrl.trim())}
                    onClick={() => {
                      onPick(gifCustomUrl.trim());
                      setGifCustomUrl('');
                    }}
                    className="lc-press shrink-0 h-8 px-3 rounded-[7px] text-[12px] font-semibold text-white cursor-pointer disabled:opacity-45"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    Insert
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* CUSTOM TAB — Cross-Server Free Supabase custom_emojis */}
        {tab === 'custom' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex p-0.5 rounded-[7px]" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
                <button
                  type="button"
                  onClick={() => setScopeAll(true)}
                  className="lc-press px-2 h-6 rounded-[5px] text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: scopeAll ? 'var(--surface-4)' : 'transparent',
                    color: scopeAll ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  All Servers
                </button>
                <button
                  type="button"
                  onClick={() => setScopeAll(false)}
                  disabled={!targetServerId || !isUuid(targetServerId)}
                  className="lc-press px-2 h-6 rounded-[5px] text-[11px] font-medium cursor-pointer disabled:opacity-40"
                  style={{
                    backgroundColor: !scopeAll ? 'var(--surface-4)' : 'transparent',
                    color: !scopeAll ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  This Server
                </button>
              </div>
              <button
                type="button"
                onClick={() => void loadCustomEmojis()}
                disabled={loadingCustom}
                aria-label="Refresh custom emojis"
                className="w-6 h-6 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-45"
                style={{ color: 'var(--text-secondary)' }}
              >
                <RefreshCw size={12} className={loadingCustom ? 'animate-spin' : undefined} />
              </button>
            </div>

            {loadingCustom && !loadedCustomOnce ? (
              <div className="grid grid-cols-4 gap-2">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-14 rounded-[8px]" style={{ backgroundColor: 'var(--surface-1)' }} />
                ))}
              </div>
            ) : customError ? (
              <ErrorRetryCard
                title="Could not load custom emojis"
                message={customError}
                onRetry={() => void loadCustomEmojis()}
                retrying={loadingCustom}
              />
            ) : filteredCustom.length === 0 ? (
              <EmptyState
                compact
                icon={<Sparkles size={16} />}
                title={query ? 'No matching emojis' : 'No custom emojis yet'}
                description={
                  query
                    ? `No uploaded emoji matches "${search.trim()}".`
                    : 'Server admins with MANAGE_EMOJIS can upload custom emojis (cross-server free forever).'
                }
              />
            ) : (
              <div className="grid grid-cols-4 gap-1.5">
                {filteredCustom.map((ce) => {
                  const url = resolveCustomEmojiUrl(ce.storage_path);
                  return (
                    <button
                      key={ce.id}
                      type="button"
                      onClick={() => onPick(`:${ce.name}:`)}
                      title={`:${ce.name}:`}
                      className="lc-press flex flex-col items-center gap-1 p-1.5 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                    >
                      {url ? (
                        <img
                          src={url}
                          alt={`:${ce.name}:`}
                          loading="lazy"
                          decoding="async"
                          className="w-8 h-8 object-contain"
                        />
                      ) : (
                        <span className="w-8 h-8 rounded-[6px] flex items-center justify-center text-[10px] font-bold" style={{ backgroundColor: 'var(--surface-3)' }}>
                          {ce.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <span className="text-[9.5px] mono-font truncate max-w-full" style={{ color: 'var(--text-muted)' }}>
                        {ce.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div
        className="px-3 py-1.5 flex items-center justify-between text-[10.5px]"
        style={{ backgroundColor: 'var(--surface-2)', borderTop: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
      >
        <span>Cross-server stickers & emojis</span>
        <span style={{ color: 'var(--status-online)' }}>100% Free</span>
      </div>
    </div>
  );
}
