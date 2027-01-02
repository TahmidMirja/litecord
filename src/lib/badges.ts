// Dynamic Badge Studio & Member Badges library (100% clean-room Lucide/SVG icons, zero emojis).
import { getSupabase } from './supabase';
import { isUuid } from './supabaseData';

export interface BadgeItem {
  id: string;
  serverId: string | null;
  slug: string;
  name: string;
  description: string;
  iconName: BadgeIconName;
  colorHex: string;
  gradientTo?: string | null;
  isBuiltin: boolean;
}

export interface MemberBadgeAssignment {
  id: string;
  badgeId: string;
  userId: string;
  serverId: string | null;
  grantedBy?: string | null;
  grantedAt?: string;
}

export const BADGE_ICON_NAMES = [
  'code-2',
  'flask-conical',
  'crown',
  'shield-check',
  'swords',
  'sparkles',
  'bug',
  'radio',
  'flame',
  'palette',
  'moon-star',
  'heart',
  'award',
  'star',
  'zap',
  'trophy',
] as const;

export type BadgeIconName = (typeof BADGE_ICON_NAMES)[number];

export const BUILTIN_BADGES: BadgeItem[] = [
  { id: 'builtin-developer', serverId: null, slug: 'developer', name: 'Developer', description: 'Instance or server creator building on LiteCord.', iconName: 'code-2', colorHex: '#3B82F6', gradientTo: '#6366F1', isBuiltin: true },
  { id: 'builtin-early-tester', serverId: null, slug: 'early-tester', name: 'Early Tester', description: 'Joined among the first wave of testers on this server.', iconName: 'flask-conical', colorHex: '#10B981', gradientTo: '#06B6D4', isBuiltin: true },
  { id: 'builtin-founder', serverId: null, slug: 'founder', name: 'Founder', description: 'Founding member who helped establish this community.', iconName: 'crown', colorHex: '#F59E0B', gradientTo: '#EF4444', isBuiltin: true },
  { id: 'builtin-moderator', serverId: null, slug: 'moderator', name: 'Moderator', description: 'Trusted guardian keeping chats safe and friendly.', iconName: 'shield-check', colorHex: '#0EA5E9', gradientTo: '#3B82F6', isBuiltin: true },
  { id: 'builtin-squad-captain', serverId: null, slug: 'squad-captain', name: 'Squad Captain', description: 'Leads voice lobbies, raids, and team sessions.', iconName: 'swords', colorHex: '#EF4444', gradientTo: '#F97316', isBuiltin: true },
  { id: 'builtin-vip', serverId: null, slug: 'vip', name: 'VIP', description: 'Recognized standout member of the community.', iconName: 'sparkles', colorHex: '#A855F7', gradientTo: '#EC4899', isBuiltin: true },
  { id: 'builtin-bug-hunter', serverId: null, slug: 'bug-hunter', name: 'Bug Hunter', description: 'Spotted and reported bugs to keep LiteCord rock-solid.', iconName: 'bug', colorHex: '#22C55E', gradientTo: '#10B981', isBuiltin: true },
  { id: 'builtin-streamer', serverId: null, slug: 'streamer', name: 'Streamer', description: 'Regularly shares live gameplay and screen streams.', iconName: 'radio', colorHex: '#EC4899', gradientTo: '#8B5CF6', isBuiltin: true },
  { id: 'builtin-og-member', serverId: null, slug: 'og-member', name: 'OG Member', description: 'Been around since the very beginning.', iconName: 'flame', colorHex: '#F97316', gradientTo: '#EAB308', isBuiltin: true },
  { id: 'builtin-creator', serverId: null, slug: 'creator', name: 'Creator', description: 'Contributes art, templates, sounds, or guides.', iconName: 'palette', colorHex: '#14B8A6', gradientTo: '#3B82F6', isBuiltin: true },
  { id: 'builtin-night-owl', serverId: null, slug: 'night-owl', name: 'Night Owl', description: 'Always active during late-night voice hangouts.', iconName: 'moon-star', colorHex: '#6366F1', gradientTo: '#8B5CF6', isBuiltin: true },
  { id: 'builtin-supporter', serverId: null, slug: 'supporter', name: 'Supporter', description: 'Champions free, open-source community communication.', iconName: 'heart', colorHex: '#F43F5E', gradientTo: '#EC4899', isBuiltin: true },
];

export function slugifyBadgeName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'badge';
}

export function isValidHexColor(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex.trim());
}

export function shouldAutoGrantEarlyTester(
  memberCount: number,
  enabled: boolean,
  limit: number = 10,
): boolean {
  if (!enabled) return false;
  const safeLimit = Math.max(0, Math.min(10_000, Math.floor(limit)));
  return safeLimit > 0 && memberCount > 0 && memberCount <= safeLimit;
}

export function resolveMemberBadges(
  userId: string,
  allBadges: BadgeItem[],
  assignments: MemberBadgeAssignment[],
): BadgeItem[] {
  const byId = new Map(allBadges.map((b) => [b.id, b]));
  const seen = new Set<string>();
  const out: BadgeItem[] = [];
  for (const a of assignments) {
    if (a.userId !== userId) continue;
    const badge = byId.get(a.badgeId);
    if (!badge || seen.has(badge.id)) continue;
    seen.add(badge.id);
    out.push(badge);
  }
  return out;
}

function mapBadgeRow(r: Record<string, unknown>): BadgeItem {
  const icon = BADGE_ICON_NAMES.includes(r.icon_name as BadgeIconName)
    ? (r.icon_name as BadgeIconName)
    : 'award';
  return {
    id: String(r.id),
    serverId: (r.server_id as string | null) ?? null,
    slug: String(r.slug ?? ''),
    name: String(r.name ?? 'Badge'),
    description: String(r.description ?? ''),
    iconName: icon,
    colorHex: typeof r.color_hex === 'string' && isValidHexColor(r.color_hex) ? r.color_hex : '#3B82F6',
    gradientTo:
      typeof r.gradient_to === 'string' && isValidHexColor(r.gradient_to) ? r.gradient_to : null,
    isBuiltin: Boolean(r.is_builtin),
  };
}

export async function fetchServerBadges(serverId: string): Promise<BadgeItem[]> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return BUILTIN_BADGES;
  const { data, error } = await sb
    .from('badges')
    .select('id,server_id,slug,name,description,icon_name,color_hex,gradient_to,is_builtin')
    .or(`is_builtin.eq.true,server_id.is.null,server_id.eq.${serverId}`)
    .order('is_builtin', { ascending: false })
    .order('created_at', { ascending: true });
  if (error || !data || data.length === 0) return BUILTIN_BADGES;
  return (data as Record<string, unknown>[]).map(mapBadgeRow);
}

export async function fetchServerMemberBadges(serverId: string): Promise<MemberBadgeAssignment[]> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return [];
  const { data, error } = await sb
    .from('member_badges')
    .select('id,badge_id,user_id,server_id,granted_by,granted_at')
    .eq('server_id', serverId);
  if (error || !data) return [];
  return (data as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    badgeId: String(r.badge_id),
    userId: String(r.user_id),
    serverId: (r.server_id as string | null) ?? null,
    grantedBy: (r.granted_by as string | null) ?? null,
    grantedAt: typeof r.granted_at === 'string' ? r.granted_at : undefined,
  }));
}

export async function createCustomBadgeRemote(
  serverId: string,
  input: {
    name: string;
    description: string;
    iconName: BadgeIconName;
    colorHex: string;
    gradientTo?: string | null;
  },
): Promise<{ badge?: BadgeItem; error?: string }> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return { error: 'Connect to a live server first.' };
  const name = input.name.trim();
  if (name.length < 1 || name.length > 32) return { error: 'Badge name must be 1–32 characters.' };
  const slug = `${slugifyBadgeName(name)}-${Math.random().toString(36).slice(2, 6)}`;
  const { data: auth } = await sb.auth.getUser();
  const { data, error } = await sb
    .from('badges')
    .insert({
      server_id: serverId,
      slug,
      name,
      description: input.description.trim().slice(0, 160),
      icon_name: input.iconName,
      color_hex: isValidHexColor(input.colorHex) ? input.colorHex : '#3B82F6',
      gradient_to: input.gradientTo && isValidHexColor(input.gradientTo) ? input.gradientTo : null,
      is_builtin: false,
      created_by: auth.user?.id ?? null,
    })
    .select('id,server_id,slug,name,description,icon_name,color_hex,gradient_to,is_builtin')
    .single();
  if (error || !data) return { error: error?.message || 'Could not create badge.' };
  return { badge: mapBadgeRow(data as Record<string, unknown>) };
}

export async function updateCustomBadgeRemote(
  badgeId: string,
  input: {
    name: string;
    description: string;
    iconName: BadgeIconName;
    colorHex: string;
    gradientTo?: string | null;
  },
): Promise<{ badge?: BadgeItem; error?: string }> {
  const sb = getSupabase();
  if (!sb || !isUuid(badgeId)) return { error: 'Invalid badge ID.' };
  const name = input.name.trim();
  if (name.length < 1 || name.length > 32) return { error: 'Badge name must be 1–32 characters.' };
  const { data, error } = await sb
    .from('badges')
    .update({
      name,
      description: input.description.trim().slice(0, 160),
      icon_name: input.iconName,
      color_hex: isValidHexColor(input.colorHex) ? input.colorHex : '#3B82F6',
      gradient_to: input.gradientTo && isValidHexColor(input.gradientTo) ? input.gradientTo : null,
    })
    .eq('id', badgeId)
    .select('id,server_id,slug,name,description,icon_name,color_hex,gradient_to,is_builtin')
    .single();
  if (error || !data) return { error: error?.message || 'Could not update badge.' };
  return { badge: mapBadgeRow(data as Record<string, unknown>) };
}

export async function deleteCustomBadgeRemote(badgeId: string): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  if (!sb || !isUuid(badgeId)) return { ok: false, error: 'Invalid badge ID.' };
  const { error } = await sb.from('badges').delete().eq('id', badgeId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function grantMemberBadgeRemote(
  serverId: string,
  userId: string,
  badgeId: string,
): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId) || !isUuid(userId) || !isUuid(badgeId)) {
    return { ok: false, error: 'Invalid server, member, or badge ID.' };
  }
  const { data: auth } = await sb.auth.getUser();
  const { error } = await sb.from('member_badges').insert({
    server_id: serverId,
    user_id: userId,
    badge_id: badgeId,
    granted_by: auth.user?.id ?? null,
  });
  if (error && !error.message.toLowerCase().includes('duplicate')) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function revokeMemberBadgeRemote(
  serverId: string,
  userId: string,
  badgeId: string,
): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId) || !isUuid(userId) || !isUuid(badgeId)) {
    return { ok: false, error: 'Invalid server, member, or badge ID.' };
  }
  const { error } = await sb
    .from('member_badges')
    .delete()
    .eq('server_id', serverId)
    .eq('user_id', userId)
    .eq('badge_id', badgeId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function fetchEarlyTesterSettings(
  serverId: string,
): Promise<{ enabled: boolean; limit: number }> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return { enabled: true, limit: 10 };
  const { data, error } = await sb
    .from('servers')
    .select('auto_early_tester_enabled,auto_early_tester_limit')
    .eq('id', serverId)
    .maybeSingle();
  if (error || !data) return { enabled: true, limit: 10 };
  return {
    enabled: (data as { auto_early_tester_enabled?: boolean }).auto_early_tester_enabled !== false,
    limit:
      typeof (data as { auto_early_tester_limit?: number }).auto_early_tester_limit === 'number'
        ? (data as { auto_early_tester_limit: number }).auto_early_tester_limit
        : 10,
  };
}

export async function updateEarlyTesterSettings(
  serverId: string,
  enabled: boolean,
  limit: number,
): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return { ok: false, error: 'Invalid server ID.' };
  const safeLimit = Math.max(0, Math.min(10_000, Math.floor(limit)));
  const { error } = await sb
    .from('servers')
    .update({
      auto_early_tester_enabled: enabled,
      auto_early_tester_limit: safeLimit,
    })
    .eq('id', serverId);
  return error ? { ok: false, error: error.message } : { ok: true };
}
