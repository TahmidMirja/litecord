// LiteCord v1.3.0 — Glassy Style Studio (122 Free Forever Animated Cosmetics, 0 Paywalls!)
import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Gift,
  Heart,
  Layers,
  RotateCcw,
  Search,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  ALL_COSMETICS,
  COSMETIC_BUNDLES,
  COSMETIC_COLORS,
  COSMETIC_COUNTS,
  COSMETIC_THEMES,
  getVariantsFor,
  type CosmeticCategory,
  type CosmeticColor,
  type CosmeticItem,
  type CosmeticTheme,
} from '../../data/cosmeticsRegistry';
import { AvatarDecorationVisual, NameplateVisual, ProfileEffectVisual, ProfileFrameVisual } from '../../components/cosmetics/CosmeticRenderers';
import { DecoratedAvatar, NameplateRow, ProfileCardShell } from '../../components/cosmetics/ZeroDriftWrappers';
import { SmoothInput } from '../../components/ui/SmoothCaret';
import { useAppStore } from '../../stores/useAppStore';
import { useCosmeticsStore } from '../../stores/useCosmeticsStore';
import {
  extractAvatarDominantRgb,
  recommendMatchingCombos,
  type RgbColor,
} from '../../lib/avatarColorMatcher';

type StudioTab = 'featured' | 'browse' | 'bundles' | 'favorites' | 'equipped';

const CATEGORY_LABELS: Array<{ id: CosmeticCategory; label: string }> = [
  { id: 'avatar_decoration', label: 'Avatar Decorations' },
  { id: 'nameplate', label: 'Nameplates' },
  { id: 'profile_effect', label: 'Profile Effects' },
  { id: 'profile_frame', label: 'Profile Frames' },
  { id: 'bundle', label: 'Matching Sets' },
];

const HERO_BUNDLES = COSMETIC_BUNDLES.filter((b) => b.featured);
const EMPTY_EQ = {
  avatarDecorationId: null,
  nameplateId: null,
  profileEffectId: null,
  profileFrameId: null,
};

export default function StyleStudio() {
  const authUserId = useAppStore((s) => s.authUserId);
  const currentUser = useAppStore((s) => (s.authUserId ? s.usersById[s.authUserId] : null));
  const friends = useAppStore((s) => s.friends);
  const potatoMode = useAppStore((s) => s.potatoMode);
  const addToast = useAppStore((s) => s.addToast);

  const equipped = useCosmeticsStore((s) => (authUserId ? (s.byUserId[authUserId] ?? EMPTY_EQ) : (s.byUserId['local-preview'] ?? EMPTY_EQ)));
  const favorites = useCosmeticsStore((s) => s.favorites);
  const equipCosmetic = useCosmeticsStore((s) => s.equipCosmetic);
  const equipBundle = useCosmeticsStore((s) => s.equipBundle);
  const toggleFavorite = useCosmeticsStore((s) => s.toggleFavorite);
  const sendGift = useCosmeticsStore((s) => s.sendGift);
  const setStudioOpen = useCosmeticsStore((s) => s.setStudioOpen);

  const [tab, setTab] = useState<StudioTab>('featured');
  const [query, setQuery] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<CosmeticCategory[]>([]);
  const [selectedColors, setSelectedColors] = useState<CosmeticColor[]>([]);
  const [selectedTheme, setSelectedTheme] = useState<CosmeticTheme | null>(null);
  const [potatoOnly, setPotatoOnly] = useState(false);
  const [heroIdx, setHeroIdx] = useState(0);
  const [previewItem, setPreviewItem] = useState<CosmeticItem | null>(null);
  const [giftItem, setGiftItem] = useState<CosmeticItem | null>(null);
  const [giftNote, setGiftNote] = useState('');
  const [giftBusyId, setGiftBusyId] = useState<string | null>(null);
  const [variantPick, setVariantPick] = useState<Record<string, string>>({});

  useEffect(() => {
    if (HERO_BUNDLES.length <= 1 || potatoMode) return;
    const t = window.setInterval(() => setHeroIdx((i) => (i + 1) % HERO_BUNDLES.length), 7000);
    return () => window.clearInterval(t);
  }, [potatoMode]);

  const userId = authUserId ?? 'local-preview';
  const displayName = currentUser?.displayName ?? 'You';
  const initials = currentUser?.initials ?? 'LC';
  const avatarUrl = currentUser?.avatarUrl ?? null;
  const avatarColor = currentUser?.avatarColor ?? '#4F7DF3';

  const [avatarRgb, setAvatarRgb] = useState<RgbColor>({ r: 79, g: 125, b: 243 });
  useEffect(() => {
    let cancelled = false;
    void extractAvatarDominantRgb(avatarUrl, avatarColor).then((rgb) => {
      if (!cancelled) setAvatarRgb(rgb);
    });
    return () => {
      cancelled = true;
    };
  }, [avatarUrl, avatarColor]);

  const avatarMatchedCombos = useMemo(
    () => recommendMatchingCombos(avatarRgb, 5, ALL_COSMETICS),
    [avatarRgb],
  );
  const avatarHexLabel = `rgb(${avatarRgb.r}, ${avatarRgb.g}, ${avatarRgb.b})`;

  const isEquipped = (item: CosmeticItem): boolean => {
    if (item.category === 'avatar_decoration') return equipped.avatarDecorationId === item.id;
    if (item.category === 'nameplate') return equipped.nameplateId === item.id;
    if (item.category === 'profile_effect') return equipped.profileEffectId === item.id;
    if (item.category === 'profile_frame') return equipped.profileFrameId === item.id;
    const b = item.bundleItems;
    if (!b) return false;
    return (!b.avatarDecorationId || equipped.avatarDecorationId === b.avatarDecorationId) &&
      (!b.nameplateId || equipped.nameplateId === b.nameplateId) &&
      (!b.profileEffectId || equipped.profileEffectId === b.profileEffectId) &&
      (!b.profileFrameId || equipped.profileFrameId === b.profileFrameId);
  };

  const toggleCategory = (c: CosmeticCategory) => {
    setSelectedCategories((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  };

  const toggleColor = (c: CosmeticColor) => {
    setSelectedColors((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  };

  const filteredItems = useMemo(() => {
    let base = ALL_COSMETICS;
    if (tab === 'featured') base = ALL_COSMETICS.filter((c) => c.featured || c.isNew);
    else if (tab === 'bundles') base = COSMETIC_BUNDLES;
    else if (tab === 'favorites') base = ALL_COSMETICS.filter((c) => favorites.includes(c.id));
    else if (tab === 'equipped') base = ALL_COSMETICS.filter((c) => isEquipped(c));

    const q = query.trim().toLowerCase();
    return base.filter((item) => {
      if (selectedCategories.length > 0 && !selectedCategories.includes(item.category)) return false;
      if (selectedColors.length > 0 && !selectedColors.includes(item.color)) return false;
      if (selectedTheme && item.theme !== selectedTheme) return false;
      if (potatoOnly && !item.potatoSafe) return false;
      if (q && !(`${item.name} ${item.theme} ${item.color} ${item.description}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [tab, query, selectedCategories, selectedColors, selectedTheme, potatoOnly, favorites, equipped]);

  const handleEquip = async (item: CosmeticItem) => {
    if (item.category === 'bundle') {
      const ok = await equipBundle(userId, item.id);
      if (ok) addToast(`Equipped ${item.name}!`);
      return;
    }
    const already = isEquipped(item);
    const ok = await equipCosmetic(userId, item.category, already ? null : item.id);
    if (ok) addToast(already ? `Removed ${item.name}` : `Equipped ${item.name}!`);
  };

  const handleResetAll = async () => {
    await equipCosmetic(userId, 'avatar_decoration', null);
    await equipCosmetic(userId, 'nameplate', null);
    await equipCosmetic(userId, 'profile_effect', null);
    await equipCosmetic(userId, 'profile_frame', null);
    addToast('Cleared all equipped styles.');
  };

  const hero = HERO_BUNDLES[heroIdx] ?? COSMETIC_BUNDLES[0];

  const previewEquipped = useMemo(() => {
    if (!previewItem) return equipped;
    if (previewItem.category === 'bundle' && previewItem.bundleItems) {
      return {
        avatarDecorationId: previewItem.bundleItems.avatarDecorationId ?? equipped.avatarDecorationId,
        nameplateId: previewItem.bundleItems.nameplateId ?? equipped.nameplateId,
        profileEffectId: previewItem.bundleItems.profileEffectId ?? equipped.profileEffectId,
        profileFrameId: previewItem.bundleItems.profileFrameId ?? equipped.profileFrameId,
      };
    }
    return {
      ...equipped,
      ...(previewItem.category === 'avatar_decoration' ? { avatarDecorationId: previewItem.id } : {}),
      ...(previewItem.category === 'nameplate' ? { nameplateId: previewItem.id } : {}),
      ...(previewItem.category === 'profile_effect' ? { profileEffectId: previewItem.id } : {}),
      ...(previewItem.category === 'profile_frame' ? { profileFrameId: previewItem.id } : {}),
    };
  }, [previewItem, equipped]);

  return (
    <main
      className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--surface-0)', color: 'var(--text-primary)' }}
      data-testid="style-studio"
    >
      {/* Top Studio Bar */}
      <header
        className="shrink-0 px-5 py-3 flex items-center justify-between gap-3 flex-wrap"
        style={{
          backgroundColor: 'var(--surface-1)',
          borderBottom: '1px solid var(--border-subtle)',
          backdropFilter: potatoMode ? 'none' : 'blur(14px)',
        }}
      >
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-2">
            <Sparkles size={16} strokeWidth={1.6} style={{ color: 'var(--text-secondary)' }} />
            <span className="text-[15px] font-semibold tracking-tight">Style Studio</span>
            <span className="tabular-nums text-[11px] font-medium px-2 py-0.5 rounded-[6px]" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid rgba(255,255,255,0.06)' }}>
              {COSMETIC_COUNTS.total} free
            </span>
          </div>
          <nav className="flex items-center gap-1" aria-label="Style Studio sections">
            {([
              ['featured', 'Featured'],
              ['browse', 'Browse All'],
              ['bundles', 'Matching Sets'],
              ['favorites', `Favorites (${favorites.length})`],
              ['equipped', 'My Equipped'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="lc-press h-8 px-3 rounded-[7px] text-[12.5px] font-medium cursor-pointer"
                style={{
                  backgroundColor: tab === id ? 'var(--accent-soft)' : 'transparent',
                  color: tab === id ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-muted)' }} />
            <SmoothInput
              type="text"
              wrapperClassName="w-56"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search styles"
              aria-label="Search free styles"
              className="h-8 pl-8 pr-3 rounded-[8px] text-[12.5px] w-full outline-none"
              style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            />
          </div>
          <button
            type="button"
            onClick={() => setStudioOpen(false)}
            aria-label="Close Style Studio"
            className="w-8 h-8 rounded-[8px] flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
          >
            <X size={15} />
          </button>
        </div>
      </header>

      {/* Body: Left Scroll Grid + Right Filter Sidebar */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 min-h-0 overflow-y-auto lc-scroll p-5 space-y-5">
          {/* Hero Featured Banner Carousel */}
          {tab === 'featured' && hero && (
            <section
              className="relative rounded-[16px] overflow-hidden p-5 flex items-center justify-between gap-6"
              style={{
                background: `linear-gradient(125deg, ${hero.primary} 0%, #151924 58%, ${hero.accent}33 100%)`,
                border: '1px solid rgba(255,255,255,0.1)',
                minHeight: 168,
              }}
            >
              <div className="relative z-10 space-y-2 max-w-[440px]">
                <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11px] font-medium" style={{ backgroundColor: 'rgba(255,255,255,0.09)', color: 'rgba(248,250,252,0.82)', border: '1px solid rgba(255,255,255,0.08)' }}>
                  Featured set
                </span>
                <h2 className="text-[22px] font-semibold text-white leading-tight tracking-tight">{hero.name}</h2>
                <p className="text-[13px] text-white/70">{hero.description.replace(/\.$/, '')}</p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPreviewItem(hero)}
                    className="lc-press h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer"
                    style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#F8FAFC', border: '1px solid rgba(255,255,255,0.08)' }}
                  >
                    Preview on me
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleEquip(hero)}
                    className="lc-press h-8 px-4 rounded-[8px] text-[12px] font-medium cursor-pointer"
                    style={{ backgroundColor: '#F1F5F9', color: '#0F1218' }}
                  >
                    {isEquipped(hero) ? 'Equipped' : 'Equip full set'}
                  </button>
                </div>
              </div>

              <div className="relative z-10 hidden sm:flex items-center gap-4 lc-cosm-live">
                <DecoratedAvatar
                  size={84}
                  imageUrl={avatarUrl}
                  initials={initials}
                  color={avatarColor}
                  status="online"
                  ringBg="#151924"
                  decorationId={hero.bundleItems?.avatarDecorationId}
                />
                {hero.bundleItems?.nameplateId && (
                  <div className="w-[210px]">
                    <NameplateRow nameplateId={hero.bundleItems.nameplateId} className="px-2.5">
                      <DecoratedAvatar size={28} imageUrl={avatarUrl} initials={initials} color={avatarColor} decorationId={hero.bundleItems?.avatarDecorationId} />
                      <span className="ml-2 text-[12.5px] font-semibold text-white truncate">{displayName}</span>
                    </NameplateRow>
                  </div>
                )}
              </div>

              <div className="absolute right-3 bottom-3 z-20 flex items-center gap-1">
                <button type="button" onClick={() => setHeroIdx((i) => (i - 1 + HERO_BUNDLES.length) % HERO_BUNDLES.length)} aria-label="Previous featured set" className="w-7 h-7 rounded-full flex items-center justify-center bg-black/40 text-white cursor-pointer"><ChevronLeft size={14} /></button>
                <button type="button" onClick={() => setHeroIdx((i) => (i + 1) % HERO_BUNDLES.length)} aria-label="Next featured set" className="w-7 h-7 rounded-full flex items-center justify-center bg-black/40 text-white cursor-pointer"><ChevronRight size={14} /></button>
              </div>
            </section>
          )}

          {/* Smart Avatar-Color Matching Combos (Top 5 from existing sets!) */}
          <section
            className="rounded-[12px] p-3.5 space-y-2.5"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span
                  className="w-4 h-4 rounded-full shrink-0"
                  style={{ backgroundColor: avatarHexLabel, border: '1.5px solid rgba(255,255,255,0.45)' }}
                  title={`Detected avatar color: ${avatarHexLabel}`}
                />
                <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Matched to Your Avatar
                </h3>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Top 5 combos picked from existing sets
                </span>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {avatarMatchedCombos.map(({ item, score }) => (
                <div
                  key={item.id}
                  className="p-2 rounded-[10px] flex flex-col justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--surface-1)',
                    border: `1px solid ${isEquipped(item) ? 'var(--accent)' : 'var(--border-subtle)'}`,
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <DecoratedAvatar
                      size={32}
                      imageUrl={avatarUrl}
                      initials={initials}
                      color={avatarColor}
                      decorationId={item.bundleItems?.avatarDecorationId}
                    />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                        {item.name}
                      </div>
                      <div className="text-[10px] tabular-nums" style={{ color: '#7AD498' }}>
                        {score}% match
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      className="h-6 px-2 rounded-[6px] text-[10.5px] font-medium cursor-pointer hover:bg-[var(--surface-3)]"
                      style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleEquip(item)}
                      className="h-6 px-2.5 rounded-[6px] text-[10.5px] font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      {isEquipped(item) ? 'On' : 'Equip'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Grid Header */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[12.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Showing <strong style={{ color: 'var(--text-primary)' }}>{filteredItems.length}</strong> free animated styles
            </span>
            {(selectedCategories.length > 0 || selectedColors.length > 0 || selectedTheme || potatoOnly || query) && (
              <button
                type="button"
                onClick={() => { setSelectedCategories([]); setSelectedColors([]); setSelectedTheme(null); setPotatoOnly(false); setQuery(''); }}
                className="text-[12px] cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                Clear filters
              </button>
            )}
          </div>

          {/* 4-Column Responsive Glass Card Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {filteredItems.map((baseItem) => {
              const variants = getVariantsFor(baseItem);
              const activeId = variantPick[baseItem.variantGroup ?? ''] ?? baseItem.id;
              const item = variants.find((v) => v.id === activeId) ?? baseItem;
              const activeEq = isEquipped(item);
              const fav = favorites.includes(item.id);

              return (
                <article
                  key={baseItem.id}
                  data-active={activeEq ? 'true' : 'false'}
                  className="lc-cosm-card group rounded-[12px] overflow-hidden flex flex-col"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: `1px solid ${activeEq ? 'var(--accent)' : 'var(--border-subtle)'}`,
                  }}
                >
                  {/* Preview Stage (hover-to-animate!) */}
                  <div
                    className="lc-cosm-card-preview relative h-[146px] flex items-center justify-center p-3 overflow-hidden"
                    style={{ backgroundColor: '#13161E' }}
                  >
                    {/* Top Tags (quiet matte hairline pills per unslop craft) */}
                    <div className="absolute top-2 left-2 z-10 flex items-center gap-1 flex-wrap">
                      {item.isNew && <span className="px-1.5 py-0.5 rounded-[5px] text-[10px] font-medium bg-white/90 text-[#111318]">New</span>}
                      {item.potatoSafe && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] text-[10px] font-medium" style={{ backgroundColor: 'rgba(20,24,32,0.78)', color: '#86EFAC', border: '1px solid rgba(134,239,172,0.22)' }}>
                          <Zap size={9} strokeWidth={1.6} /> Lite
                        </span>
                      )}
                      {!item.potatoSafe && <span className="px-1.5 py-0.5 rounded-[5px] text-[10px] font-medium" style={{ backgroundColor: 'rgba(20,24,32,0.72)', color: 'rgba(226,232,240,0.72)', border: '1px solid rgba(255,255,255,0.08)' }}>Animated</span>}
                    </div>

                    {/* Favorite Heart */}
                    <button
                      type="button"
                      onClick={() => void toggleFavorite(userId, item.id)}
                      aria-label={fav ? 'Remove favorite' : 'Add favorite'}
                      className="absolute top-2 right-2 z-10 w-7 h-7 rounded-full flex items-center justify-center cursor-pointer bg-black/45 hover:bg-black/65"
                    >
                      <Heart size={13} fill={fav ? '#EC4899' : 'none'} color={fav ? '#EC4899' : '#CBD5E1'} />
                    </button>

                    {item.category === 'avatar_decoration' && (
                      <div className="w-[82px] h-[82px] relative flex items-center justify-center">
                        <div className="w-[68px] h-[68px] rounded-full bg-[#242936] flex items-center justify-center text-[18px] font-bold text-white/60">
                          {initials}
                        </div>
                        <div className="absolute inset-0 pointer-events-none">
                          <AvatarDecorationVisual item={item} paused={potatoMode} />
                        </div>
                      </div>
                    )}

                    {item.category === 'nameplate' && (
                      <div className="w-full max-w-[224px] rounded-[6px] overflow-hidden relative h-[42px]">
                        <NameplateVisual item={item} paused={potatoMode} />
                        <div className="relative z-[1] h-full flex items-center gap-2 px-2.5">
                          <div className="w-6 h-6 rounded-full bg-white/15 shrink-0" />
                          <span className="text-[12px] font-semibold text-white truncate">{displayName}</span>
                        </div>
                      </div>
                    )}

                    {item.category === 'profile_effect' && (
                      <div className="w-[104px] h-[120px] rounded-[10px] overflow-hidden relative border border-white/10" style={{ backgroundColor: '#1B1F29' }}>
                        <ProfileEffectVisual item={item} liveCanvas={false} paused={potatoMode} />
                      </div>
                    )}

                    {item.category === 'profile_frame' && (
                      <div className="w-[96px] h-[114px] relative">
                        <div className="absolute inset-[8px] rounded-[10px] bg-[#1E222D] border border-white/10" />
                        <ProfileFrameVisual item={item} paused={potatoMode} />
                      </div>
                    )}

                    {item.category === 'bundle' && (
                      <div className="flex items-center gap-2">
                        <Layers size={16} style={{ color: item.secondary }} />
                        <DecoratedAvatar
                          size={58}
                          initials={initials}
                          color={avatarColor}
                          decorationId={item.bundleItems?.avatarDecorationId}
                        />
                      </div>
                    )}
                  </div>

                  {/* Card Footer */}
                  <div className="p-3 flex flex-col gap-2 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>{item.name}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Free</div>
                      </div>
                      {variants.length > 1 && (
                        <div className="flex items-center gap-1 shrink-0 pt-0.5">
                          {variants.slice(0, 4).map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              title={v.name}
                              onClick={() => setVariantPick((prev) => ({ ...prev, [baseItem.variantGroup ?? '']: v.id }))}
                              className="w-3.5 h-3.5 rounded-full cursor-pointer"
                              style={{
                                backgroundColor: v.primary,
                                border: activeId === v.id ? '2px solid #fff' : '1px solid rgba(255,255,255,0.25)',
                              }}
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1.5 mt-auto pt-1">
                      <button
                        type="button"
                        onClick={() => setPreviewItem(item)}
                        className="lc-press inline-flex items-center gap-1 h-7 px-2 rounded-[6px] text-[11px] font-medium cursor-pointer"
                        style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                      >
                        <Eye size={11} /> Preview
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => { setGiftItem(item); setGiftNote(''); }}
                          title="Gift free style to a friend"
                          aria-label={`Gift ${item.name} to a friend`}
                          className="lc-press inline-flex items-center justify-center w-7 h-7 rounded-[6px] cursor-pointer"
                          style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                        >
                          <Gift size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleEquip(item)}
                          className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold cursor-pointer"
                          style={{
                            backgroundColor: activeEq ? 'rgba(35,165,89,0.18)' : 'var(--accent)',
                            color: activeEq ? '#4ADE80' : 'var(--accent-ink)',
                          }}
                        >
                          {activeEq ? <><Check size={11} /> Equipped</> : item.category === 'bundle' ? 'Equip Set' : 'Equip'}
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* Right Filter Sidebar */}
        <aside
          className="hidden md:flex w-[228px] shrink-0 min-h-0 flex-col gap-5 p-4 overflow-y-auto lc-scroll"
          style={{ backgroundColor: 'var(--surface-1)', borderLeft: '1px solid var(--border-subtle)' }}
        >
          <div className="space-y-2">
            <h3 className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Item type</h3>
            {CATEGORY_LABELS.map((cat) => (
              <label key={cat.id} className="flex items-center gap-2 text-[12.5px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={selectedCategories.includes(cat.id)}
                  onChange={() => toggleCategory(cat.id)}
                  className="rounded accent-[#4F7DF3]"
                />
                <span>{cat.label}</span>
              </label>
            ))}
          </div>

          <div className="space-y-2">
            <h3 className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Color</h3>
            <div className="grid grid-cols-5 gap-2">
              {COSMETIC_COLORS.map((col) => {
                const active = selectedColors.includes(col.id);
                return (
                  <button
                    key={col.id}
                    type="button"
                    title={col.label}
                    aria-label={`Filter color ${col.label}`}
                    onClick={() => toggleColor(col.id)}
                    className="w-7 h-7 rounded-full cursor-pointer transition-transform hover:scale-110"
                    style={{
                      backgroundColor: col.hex,
                      border: active ? '2.5px solid #FFFFFF' : '1px solid rgba(255,255,255,0.2)',
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Theme</h3>
            <div className="flex flex-wrap gap-1.5">
              {COSMETIC_THEMES.map((th) => {
                const active = selectedTheme === th.id;
                return (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => setSelectedTheme(active ? null : th.id)}
                    className="px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--accent)' : 'var(--surface-3)',
                      color: active ? 'var(--accent-ink)' : 'var(--text-secondary)',
                    }}
                  >
                    {th.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center justify-between gap-2 text-[12.5px] cursor-pointer pt-2" style={{ borderTop: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
            <span>Potato-Safe Only</span>
            <input type="checkbox" checked={potatoOnly} onChange={(e) => setPotatoOnly(e.target.checked)} className="accent-[#23A559]" />
          </label>

          <button
            type="button"
            onClick={() => void handleResetAll()}
            className="mt-auto lc-press inline-flex items-center justify-center gap-1.5 h-8 rounded-[8px] text-[12px] font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
          >
            <RotateCcw size={12} /> Unequip All Styles
          </button>
        </aside>
      </div>

      {/* Live Preview on My Profile Split Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--backdrop-modal)' }}
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="w-full max-w-[660px] rounded-[16px] p-6 flex flex-col sm:flex-row items-center gap-7 shadow-2xl"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <ProfileCardShell
              effectId={previewEquipped.profileEffectId}
              frameId={previewEquipped.profileFrameId}
              className="w-[290px] shrink-0"
              style={{ backgroundColor: '#1B1F2A' }}
            >
              <div className="h-20" style={{ background: `linear-gradient(135deg, ${previewItem.primary}, #161B26)` }} />
              <div className="px-4 pb-4 -mt-9 space-y-2.5">
                <DecoratedAvatar
                  size={76}
                  imageUrl={avatarUrl}
                  initials={initials}
                  color={avatarColor}
                  status="online"
                  ringBg="#1B1F2A"
                  decorationId={previewEquipped.avatarDecorationId}
                />
                <div>
                  <div className="text-[16px] font-bold text-white">{displayName}</div>
                  <div className="text-[12px] text-white/60">@{currentUser?.username ?? 'litecord'}</div>
                </div>
                <NameplateRow nameplateId={previewEquipped.nameplateId} className="px-2">
                  <DecoratedAvatar size={26} imageUrl={avatarUrl} initials={initials} color={avatarColor} decorationId={previewEquipped.avatarDecorationId} />
                  <span className="ml-2 text-[12px] font-semibold text-white truncate">{displayName}</span>
                </NameplateRow>
                <p className="text-[11.5px] text-white/75 leading-relaxed">
                  {currentUser?.bio || 'Live preview of how your LiteCord profile looks to everyone in real time.'}
                </p>
              </div>
            </ProfileCardShell>

            <div className="flex-1 space-y-3 min-w-0">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase" style={{ backgroundColor: 'rgba(35,165,89,0.18)', color: '#4ADE80' }}>100% Free</span>
                {previewItem.potatoSafe && <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>Potato-Safe</span>}
              </div>
              <h3 className="text-[19px] font-bold" style={{ color: 'var(--text-primary)' }}>{previewItem.name}</h3>
              <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>{previewItem.description}</p>
              <div className="flex items-center justify-between gap-2 pt-3">
                {/* Global Button Order: Close / Unequip LEFT, Equip RIGHT */}
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="lc-press h-9 px-4 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => { void handleEquip(previewItem); setPreviewItem(null); }}
                  className="lc-press h-9 px-5 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {isEquipped(previewItem) ? 'Unequip' : previewItem.category === 'bundle' ? 'Equip Full Set' : 'Equip Free'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Gift Free Style to Friend Modal */}
      {giftItem && (
        <div
          className="fixed inset-0 z-[125] flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--backdrop-modal)' }}
          onClick={() => setGiftItem(null)}
        >
          <div
            className="w-full max-w-[400px] rounded-[14px] p-5 space-y-3 shadow-2xl"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Gift size={16} style={{ color: 'var(--accent)' }} />
                <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Gift {giftItem.name}</h3>
              </div>
              <button type="button" onClick={() => setGiftItem(null)} aria-label="Close gift dialog" className="w-7 h-7 rounded-[6px] flex items-center justify-center cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                <X size={14} />
              </button>
            </div>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Goes straight to your friend&apos;s inbox — they can Equip or Skip in 1 click (100% free).
            </p>
            <input
              type="text"
              maxLength={180}
              value={giftNote}
              onChange={(e) => setGiftNote(e.target.value)}
              placeholder="Optional note…"
              className="w-full h-8 px-3 rounded-[7px] text-[12.5px]"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            />
            <div className="max-h-56 overflow-y-auto space-y-1.5">
              {friends.filter((f) => f.relation === 'online' || f.relation === 'all').length === 0 ? (
                <div className="py-6 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>No friends yet. Add a friend to send free gifts.</div>
              ) : (
                friends.filter((f) => f.relation === 'online' || f.relation === 'all').map((f) => (
                  <div key={f.user.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px]" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
                    <span className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>{f.user.displayName}</span>
                    <button
                      type="button"
                      disabled={giftBusyId === f.user.id || !authUserId}
                      onClick={() => {
                        if (!authUserId) return;
                        setGiftBusyId(f.user.id);
                        void sendGift(authUserId, f.user.id, giftItem.id, giftNote).then((ok) => {
                          setGiftBusyId(null);
                          if (ok) {
                            addToast(`Gifted ${giftItem.name} to ${f.user.displayName}`);
                            setGiftItem(null);
                          } else {
                            addToast('Could not send gift right now.');
                          }
                        });
                      }}
                      className="lc-press h-7 px-3 rounded-[6px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      {giftBusyId === f.user.id ? 'Sending…' : 'Send gift'}
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="flex justify-start pt-1">
              <button type="button" onClick={() => setGiftItem(null)} className="h-8 px-3 rounded-[7px] text-[12px] cursor-pointer" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
