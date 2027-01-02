// Live Zustand + Supabase Realtime Cosmetics Store (100% Free Forever, allowlist-validated!)
import { create } from 'zustand';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  getCosmeticById,
  isValidCosmeticId,
  resolveCosmeticByCategory,
  type CosmeticCategory,
} from '../data/cosmeticsRegistry';
import { getSupabase } from '../lib/supabase';
import { isUuid } from '../lib/supabaseData';

export interface EquippedCosmetics {
  avatarDecorationId: string | null;
  nameplateId: string | null;
  profileEffectId: string | null;
  profileFrameId: string | null;
}

const EMPTY_EQUIPPED: EquippedCosmetics = {
  avatarDecorationId: null,
  nameplateId: null,
  profileEffectId: null,
  profileFrameId: null,
};

function cleanId(cat: CosmeticCategory, raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  return resolveCosmeticByCategory(cat, raw) ? raw : null;
}

export interface CosmeticGiftRow {
  id: string;
  sender_id: string;
  recipient_id: string;
  cosmetic_id: string;
  message: string;
  status: 'pending' | 'claimed' | 'skipped';
  created_at: string;
}

const SHOW_COSMETICS_KEY = 'lc.showCosmetics.v1';

function loadShowCosmetics(): boolean {
  try {
    const raw = localStorage.getItem(SHOW_COSMETICS_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

interface CosmeticsStoreState {
  studioOpen: boolean;
  showCosmetics: boolean;
  byUserId: Record<string, EquippedCosmetics>;
  favorites: string[];
  pendingGifts: CosmeticGiftRow[];
  rtChannel: RealtimeChannel | null;

  setStudioOpen: (open: boolean) => void;
  setShowCosmetics: (show: boolean) => void;
  getForUser: (userId: string | null | undefined) => EquippedCosmetics;
  hydrateProfiles: (rows: Array<{ id: string; avatar_decoration_id?: unknown; nameplate_id?: unknown; profile_effect_id?: unknown; profile_frame_id?: unknown; favorite_cosmetics?: unknown }>, selfUserId?: string | null) => void;
  loadUserCosmetics: (userId: string) => Promise<void>;
  loadPendingGifts: (userId: string) => Promise<void>;
  sendGift: (senderId: string, recipientId: string, cosmeticId: string, message?: string) => Promise<boolean>;
  claimGift: (gift: CosmeticGiftRow) => Promise<boolean>;
  skipGift: (giftId: string) => Promise<void>;
  equipCosmetic: (userId: string, category: Exclude<CosmeticCategory, 'bundle'>, id: string | null) => Promise<boolean>;
  equipBundle: (userId: string, bundleId: string) => Promise<boolean>;
  toggleFavorite: (userId: string, cosmeticId: string) => Promise<void>;
  subscribeRealtime: (selfUserId?: string | null) => void;
  unsubscribeRealtime: () => void;
}

export const useCosmeticsStore = create<CosmeticsStoreState>((set, get) => ({
  studioOpen: false,
  showCosmetics: loadShowCosmetics(),
  byUserId: {},
  favorites: [],
  pendingGifts: [],
  rtChannel: null,

  setStudioOpen: (open) => set({ studioOpen: open }),
  setShowCosmetics: (show) => {
    try { localStorage.setItem(SHOW_COSMETICS_KEY, show ? '1' : '0'); } catch {}
    set({ showCosmetics: show });
  },

  getForUser: (userId) => {
    if (!userId) return EMPTY_EQUIPPED;
    return get().byUserId[userId] ?? EMPTY_EQUIPPED;
  },

  hydrateProfiles: (rows, selfUserId) => {
    if (!rows.length) return;
    set((s) => {
      const next = { ...s.byUserId };
      let nextFavs = s.favorites;
      for (const r of rows) {
        if (!r?.id) continue;
        next[r.id] = {
          avatarDecorationId: cleanId('avatar_decoration', r.avatar_decoration_id),
          nameplateId: cleanId('nameplate', r.nameplate_id),
          profileEffectId: cleanId('profile_effect', r.profile_effect_id),
          profileFrameId: cleanId('profile_frame', r.profile_frame_id),
        };
        if (selfUserId && r.id === selfUserId && Array.isArray(r.favorite_cosmetics)) {
          nextFavs = r.favorite_cosmetics.filter((x): x is string => isValidCosmeticId(x));
        }
      }
      return { byUserId: next, favorites: nextFavs };
    });
  },

  loadUserCosmetics: async (userId) => {
    if (!isUuid(userId)) return;
    const sb = getSupabase();
    if (!sb) return;
    const { data, error } = await sb
      .from('profiles')
      .select('id,avatar_decoration_id,nameplate_id,profile_effect_id,profile_frame_id,favorite_cosmetics')
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return;
    get().hydrateProfiles([data], userId);
    void get().loadPendingGifts(userId);
  },

  loadPendingGifts: async (userId) => {
    if (!isUuid(userId)) return;
    const sb = getSupabase();
    if (!sb) return;
    const { data, error } = await sb
      .from('cosmetic_gifts')
      .select('id,sender_id,recipient_id,cosmetic_id,message,status,created_at')
      .eq('recipient_id', userId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(20);
    if (error || !data) return;
    set({
      pendingGifts: (data as CosmeticGiftRow[]).filter((g) => isValidCosmeticId(g.cosmetic_id)),
    });
  },

  sendGift: async (senderId, recipientId, cosmeticId, message = '') => {
    if (!isUuid(senderId) || !isUuid(recipientId) || senderId === recipientId || !isValidCosmeticId(cosmeticId)) {
      return false;
    }
    const sb = getSupabase();
    if (!sb) return false;
    const { error } = await sb.from('cosmetic_gifts').insert({
      sender_id: senderId,
      recipient_id: recipientId,
      cosmetic_id: cosmeticId,
      message: message.trim().slice(0, 180),
      status: 'pending',
    });
    return !error;
  },

  claimGift: async (gift) => {
    const item = getCosmeticById(gift.cosmetic_id);
    if (!item) return false;
    const ok = item.category === 'bundle'
      ? await get().equipBundle(gift.recipient_id, item.id)
      : await get().equipCosmetic(gift.recipient_id, item.category, item.id);
    if (!ok) return false;
    set((s) => ({ pendingGifts: s.pendingGifts.filter((g) => g.id !== gift.id) }));
    const sb = getSupabase();
    if (sb && isUuid(gift.id)) {
      await sb.from('cosmetic_gifts').update({ status: 'claimed', updated_at: new Date().toISOString() }).eq('id', gift.id);
    }
    return true;
  },

  skipGift: async (giftId) => {
    set((s) => ({ pendingGifts: s.pendingGifts.filter((g) => g.id !== giftId) }));
    const sb = getSupabase();
    if (sb && isUuid(giftId)) {
      await sb.from('cosmetic_gifts').update({ status: 'skipped', updated_at: new Date().toISOString() }).eq('id', giftId);
    }
  },

  equipCosmetic: async (userId, category, id) => {
    const safeId = id ? (resolveCosmeticByCategory(category, id) ? id : null) : null;
    if (id && !safeId) return false;

    const fieldMap: Record<Exclude<CosmeticCategory, 'bundle'>, keyof EquippedCosmetics> = {
      avatar_decoration: 'avatarDecorationId',
      nameplate: 'nameplateId',
      profile_effect: 'profileEffectId',
      profile_frame: 'profileFrameId',
    };
    const dbColMap: Record<Exclude<CosmeticCategory, 'bundle'>, string> = {
      avatar_decoration: 'avatar_decoration_id',
      nameplate: 'nameplate_id',
      profile_effect: 'profile_effect_id',
      profile_frame: 'profile_frame_id',
    };

    const prev = get().byUserId[userId] ?? EMPTY_EQUIPPED;
    const updated: EquippedCosmetics = { ...prev, [fieldMap[category]]: safeId };
    set((s) => ({ byUserId: { ...s.byUserId, [userId]: updated } }));

    if (!isUuid(userId)) return true;
    const sb = getSupabase();
    if (!sb) return true;
    const { error } = await sb.from('profiles').update({ [dbColMap[category]]: safeId }).eq('id', userId);
    if (error) {
      set((s) => ({ byUserId: { ...s.byUserId, [userId]: prev } }));
      return false;
    }
    return true;
  },

  equipBundle: async (userId, bundleId) => {
    const bundle = getCosmeticById(bundleId);
    if (!bundle || bundle.category !== 'bundle' || !bundle.bundleItems) return false;
    const prev = get().byUserId[userId] ?? EMPTY_EQUIPPED;
    const b = bundle.bundleItems;
    const updated: EquippedCosmetics = {
      avatarDecorationId: b.avatarDecorationId ? cleanId('avatar_decoration', b.avatarDecorationId) : prev.avatarDecorationId,
      nameplateId: b.nameplateId ? cleanId('nameplate', b.nameplateId) : prev.nameplateId,
      profileEffectId: b.profileEffectId ? cleanId('profile_effect', b.profileEffectId) : prev.profileEffectId,
      profileFrameId: b.profileFrameId ? cleanId('profile_frame', b.profileFrameId) : prev.profileFrameId,
    };
    set((s) => ({ byUserId: { ...s.byUserId, [userId]: updated } }));

    if (!isUuid(userId)) return true;
    const sb = getSupabase();
    if (!sb) return true;
    const { error } = await sb.from('profiles').update({
      avatar_decoration_id: updated.avatarDecorationId,
      nameplate_id: updated.nameplateId,
      profile_effect_id: updated.profileEffectId,
      profile_frame_id: updated.profileFrameId,
    }).eq('id', userId);
    if (error) {
      set((s) => ({ byUserId: { ...s.byUserId, [userId]: prev } }));
      return false;
    }
    return true;
  },

  toggleFavorite: async (userId, cosmeticId) => {
    if (!isValidCosmeticId(cosmeticId)) return;
    const prev = get().favorites;
    const next = prev.includes(cosmeticId)
      ? prev.filter((id) => id !== cosmeticId)
      : [...prev, cosmeticId].slice(0, 200);
    set({ favorites: next });
    if (!isUuid(userId)) return;
    const sb = getSupabase();
    if (!sb) return;
    const { error } = await sb.from('profiles').update({ favorite_cosmetics: next }).eq('id', userId);
    if (error) set({ favorites: prev });
  },

  subscribeRealtime: (selfUserId) => {
    if (get().rtChannel) return;
    const sb = getSupabase();
    if (!sb) return;
    const ch = sb
      .channel('cosmetics:profiles')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, (payload) => {
        const rec = payload.new as Record<string, unknown> | null;
        if (!rec || typeof rec.id !== 'string') return;
        get().hydrateProfiles([{
          id: rec.id,
          avatar_decoration_id: rec.avatar_decoration_id,
          nameplate_id: rec.nameplate_id,
          profile_effect_id: rec.profile_effect_id,
          profile_frame_id: rec.profile_frame_id,
        }]);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cosmetic_gifts' }, (payload) => {
        const rec = payload.new as CosmeticGiftRow | null;
        if (!rec || !selfUserId || rec.recipient_id !== selfUserId || rec.status !== 'pending') return;
        if (!isValidCosmeticId(rec.cosmetic_id)) return;
        set((s) => ({
          pendingGifts: s.pendingGifts.some((g) => g.id === rec.id) ? s.pendingGifts : [rec, ...s.pendingGifts],
        }));
      })
      .subscribe();
    set({ rtChannel: ch });
  },

  unsubscribeRealtime: () => {
    const ch = get().rtChannel;
    if (!ch) return;
    const sb = getSupabase();
    if (sb) void sb.removeChannel(ch);
    set({ rtChannel: null });
  },
}));
