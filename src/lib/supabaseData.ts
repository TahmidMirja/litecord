// LiteCord Live Supabase Data Sync Layer (India ap-south-1)
// Full RLS-enforced CRUD & RPC layer covering Profiles, Servers, Categories, Channels,
// Messages, Reactions, Threads, Polls, Attachments, Friendships, DMs/Group DMs,
// Roles & Hierarchy, Invites, Templates, Webhooks (SHA-256 token_hash only),
// Moderation (Kick/Ban/Unban/Timeout), Audit Logs, and Bookmarks.
// Zero service_role keys; returns null/empty cleanly when signed out.

import type { AvatarFrame, BannerStyle, ThemeId } from '../config/brand';
import type {
  BookmarkItem,
  ChannelItem,
  ChannelKind,
  ChatMessage,
  DmItem,
  FriendItem,
  MessageReaction,
  PollData,
  ServerItem,
  ThreadSummary,
  UserProfile,
  UserStatus,
} from '../types/models';
import { getSupabase } from './supabase';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(id: string): boolean {
  return UUID_RE.test(id);
}

export interface RemoteProfile {
  id: string;
  username: string;
  friend_code: string;
  display_name: string;
  avatar_url: string | null;
  banner_url: string | null;
  banner_color: string | null;
  banner_style: BannerStyle;
  avatar_frame: AvatarFrame;
  bio: string;
  pronouns: string;
  custom_status: string | null;
  custom_status_emoji?: string | null;
  custom_status_expires_at?: string | null;
  preferred_status: UserStatus | 'invisible';
  theme_id: ThemeId;
  accent_hex: string | null;
}

export interface RemoteHandleMatch {
  id: string;
  username: string;
  friend_code: string;
  display_name: string;
  avatar_url: string | null;
}

export interface RemoteServerRole {
  id: string;
  server_id: string;
  name: string;
  color_hex: string;
  position: number;
  is_default: boolean;
  permissions: string;
}

export interface RemoteServerMember {
  user_id: string;
  display_name: string;
  username: string;
  avatar_url: string | null;
  nickname: string | null;
  timeout_until: string | null;
  role_ids: string[];
}

export interface RemoteServerBan {
  server_id: string;
  user_id: string;
  reason: string;
  created_at: string;
  expires_at: string | null;
  display_name: string;
  username: string;
}

export interface RemoteModAuditRow {
  id: string;
  action: string;
  actor_name: string;
  target_name: string;
  reason: string;
  created_at: string;
}

export interface RemoteTemplateRow {
  id: string;
  server_id: string | null;
  code: string;
  name: string;
  description: string;
  is_public: boolean;
  serialized_state: {
    channels?: { category: string; name: string; kind: ChannelKind }[];
    roles?: { name: string; color: string; position: number; permissions: string; isEveryone?: boolean }[];
  };
  created_at: string;
}

export interface RemoteWebhookRow {
  id: string;
  server_id: string;
  channel_id: string;
  name: string;
  avatar_url: string | null;
  is_active: boolean;
  created_at: string;
}

export interface DiscoverServerRow {
  id: string;
  name: string;
  description: string;
  icon_url: string | null;
  banner_url: string | null;
  banner_color: string;
  category: string;
  member_count: number;
  already_member: boolean;
}

export interface RemoteInviteRow {
  code: string;
  server_id: string;
  created_by: string;
  max_uses: number | null;
  uses: number;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

function formatMsgTime(iso: string): { timestamp: number; timeLabel: string; dateLabel: string } {
  const d = new Date(iso);
  const hh = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  return {
    timestamp: d.getTime(),
    timeLabel: `${hh % 12 || 12}:${mm} ${hh >= 12 ? 'PM' : 'AM'}`,
    dateLabel: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
  };
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomCode(len = 8): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export async function getActiveAuthUserId(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.user?.id ?? null;
}

/* ============================ PROFILES & STORAGE ============================ */

export async function fetchMyProfile(): Promise<RemoteProfile | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid) return null;

  const { data, error } = await sb
    .from('profiles')
    .select(
      'id,username,friend_code,display_name,avatar_url,banner_url,banner_color,banner_style,avatar_frame,bio,pronouns,custom_status,preferred_status,theme_id,accent_hex',
    )
    .eq('id', uid)
    .maybeSingle();

  if (error || !data) return null;
  return data as RemoteProfile;
}

export async function updateMyProfilePatch(patch: Partial<{
  display_name: string;
  bio: string;
  pronouns: string;
  custom_status: string;
  custom_status_emoji: string | null;
  custom_status_expires_at: string | null;
  preferred_status: 'online' | 'idle' | 'dnd' | 'invisible';
  theme_id: ThemeId;
  accent_hex: string | null;
  banner_style: BannerStyle;
  avatar_frame: AvatarFrame;
  avatar_url: string | null;
  banner_url: string | null;
}>): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid) return false;
  const { error } = await sb.from('profiles').update(patch).eq('id', uid);
  return !error;
}

export async function uploadProfileMedia(bucket: 'avatars' | 'banners', blob: Blob, ext = 'webp'): Promise<string | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid) return null;
  const path = `${uid}/${Date.now()}.${ext.replace(/[^a-z0-9]/gi, '') || 'webp'}`;
  const { error } = await sb.storage.from(bucket).upload(path, blob, {
    contentType: blob.type || 'image/webp',
    upsert: true,
  });
  if (error) return null;
  const { data } = sb.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

export async function upsertServerProfileRemote(
  serverId: string,
  patch: { nickname?: string; bio?: string; banner_color?: string | null },
): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(serverId)) return false;
  const { error } = await sb.from('server_profiles').upsert({
    server_id: serverId,
    user_id: uid,
    ...patch,
  });
  return !error;
}

/* ============================ SERVERS & CHANNELS ============================ */

export async function fetchRemoteServersAndChannels(): Promise<{
  servers: ServerItem[];
  channels: ChannelItem[];
  serverOwners: Record<string, string>;
  serverMembers: Record<string, UserProfile[]>;
} | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid) return null;

  const { data: srvRows, error: srvErr } = await sb
    .from('servers')
    .select('id,owner_id,name,description,banner_color,icon_url,banner_url,is_public,category,afk_channel_id,afk_timeout_seconds,system_channel_id');
  if (srvErr || !srvRows) return null;

  const serverOwners: Record<string, string> = {};
  const servers: ServerItem[] = srvRows.map((s) => {
    const id = s.id as string;
    serverOwners[id] = s.owner_id as string;
    return {
      id,
      name: s.name as string,
      short: String(s.name || 'LC').trim().slice(0, 2).toUpperCase(),
      color: (s.banner_color as string) || '#4F7DF3',
      iconUrl: (s.icon_url as string | null) ?? null,
      bannerUrl: (s.banner_url as string | null) ?? null,
      bannerColor: (s.banner_color as string) || '#1E2028',
      categories: [],
      memberCount: 0,
      description: (s.description as string) || '',
      isPublic: Boolean(s.is_public),
      category: (s.category as string) || 'Community',
      afkChannelId: (s.afk_channel_id as string | null) ?? null,
      afkTimeoutSeconds: Number(s.afk_timeout_seconds ?? 300),
      systemChannelId: (s.system_channel_id as string | null) ?? null,
    };
  });

  if (servers.length === 0) return { servers: [], channels: [], serverOwners, serverMembers: {} };

  const serverIds = servers.map((s) => s.id);
  const [{ data: catRows }, { data: chRows }, { data: memRows }, { data: roleRows }, { data: mrRows }] = await Promise.all([
    sb
      .from('categories')
      .select('id,server_id,name,position')
      .in('server_id', serverIds)
      .order('position', { ascending: true }),
    sb
      .from('channels')
      .select('id,server_id,category_id,kind,name,topic,position')
      .in('server_id', serverIds)
      .order('position', { ascending: true }),
    sb.from('server_members').select('server_id,user_id,nickname').in('server_id', serverIds),
    sb.from('roles').select('id,server_id,name,color_hex,position,is_default').in('server_id', serverIds),
    sb.from('member_roles').select('server_id,user_id,role_id').in('server_id', serverIds),
  ]);

  const memUserIds = Array.from(new Set((memRows ?? []).map((m) => m.user_id as string)));
  const { data: profRows } =
    memUserIds.length > 0
      ? await sb
          .from('profiles')
          .select('id,username,friend_code,display_name,avatar_url,banner_url,banner_color,banner_style,avatar_frame,bio,pronouns,preferred_status,custom_status')
          .in('id', memUserIds)
      : { data: [] as Record<string, unknown>[] };

  const profMap = new Map<string, Record<string, unknown>>();
  for (const p of (profRows ?? []) as Record<string, unknown>[]) profMap.set(p.id as string, p);

  const roleMap = new Map<string, { name: string; color: string; position: number; isDefault: boolean }>();
  for (const r of roleRows ?? []) {
    roleMap.set(r.id as string, {
      name: r.name as string,
      color: (r.color_hex as string) || '#9CA3B2',
      position: Number(r.position ?? 0),
      isDefault: Boolean(r.is_default),
    });
  }

  const serverMembers: Record<string, UserProfile[]> = {};
  for (const srv of servers) {
    const sMems = (memRows ?? []).filter((m) => m.server_id === srv.id);
    srv.memberCount = sMems.length;
    serverMembers[srv.id] = sMems.map((m) => {
      const mUid = m.user_id as string;
      const p = profMap.get(mUid);
      const dn = (p?.display_name as string) || (p?.username as string) || 'Member';
      const userRoles = (mrRows ?? [])
        .filter((mr) => mr.server_id === srv.id && mr.user_id === mUid)
        .map((mr) => roleMap.get(mr.role_id as string))
        .filter((x): x is { name: string; color: string; position: number; isDefault: boolean } => Boolean(x))
        .sort((a, b) => b.position - a.position);
      const topRole = userRoles[0];
      const pref = p?.preferred_status as string | undefined;
      return {
        id: mUid,
        username: (p?.username as string) || 'member',
        friendCode: (p?.friend_code as string) || '',
        displayName: dn,
        initials: initialsOf(dn),
        avatarUrl: (p?.avatar_url as string | null) ?? null,
        avatarColor: '#4F7DF3',
        bannerUrl: (p?.banner_url as string | null) ?? null,
        bannerColor: (p?.banner_color as string) || '#1E2028',
        bannerStyle: (p?.banner_style as BannerStyle) || 'aurora-mist',
        avatarFrame: (p?.avatar_frame as AvatarFrame) || 'none',
        status: pref === 'idle' ? 'idle' : pref === 'dnd' ? 'dnd' : pref === 'invisible' ? 'offline' : 'online',
        customStatus: (p?.custom_status as string) || undefined,
        pronouns: (p?.pronouns as string) || undefined,
        roleColor: topRole && !topRole.isDefault ? topRole.color : undefined,
        roleLabel: mUid === serverOwners[srv.id] ? 'Owner' : topRole && !topRole.isDefault ? topRole.name : undefined,
        serverNickname: (m.nickname as string | null) || undefined,
        bio: (p?.bio as string) || '',
      };
    });
  }

  const catName = new Map<string, string>();
  const catsByServer = new Map<string, NonNullable<ServerItem['categories']>>();
  for (const c of catRows ?? []) {
    const cid = c.id as string;
    const sid = c.server_id as string;
    const name = c.name as string;
    const pos = Number(c.position ?? 0);
    catName.set(cid, name);
    const list = catsByServer.get(sid) ?? [];
    list.push({ id: cid, serverId: sid, name, position: pos });
    catsByServer.set(sid, list);
  }
  for (const srv of servers) {
    srv.categories = (catsByServer.get(srv.id) ?? []).sort((a, b) => a.position - b.position);
  }

  const allowedKinds = new Set<ChannelKind>(['text', 'voice', 'announcement', 'forum', 'stage']);
  const channels: ChannelItem[] = (chRows ?? [])
    .filter((c) => allowedKinds.has(c.kind as ChannelKind))
    .map((c) => ({
      id: c.id as string,
      serverId: c.server_id as string,
      categoryId: (c.category_id as string | null) ?? null,
      category: (c.category_id && catName.get(c.category_id as string)) || 'CHANNELS',
      position: Number(c.position ?? 0),
      name: c.name as string,
      kind: c.kind as ChannelKind,
      topic: (c.topic as string) || '',
    }));

  return { servers, channels, serverOwners, serverMembers };
}

export async function createServerRemote(name: string, description = ''): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('create_server_with_defaults', {
    p_name: name.trim(),
    p_description: description.trim(),
  });
  if (error || typeof data !== 'string') return null;
  return data;
}

export async function updateServerRemote(
  serverId: string,
  patch: {
    name?: string;
    description?: string;
    banner_color?: string;
    icon_url?: string | null;
    banner_url?: string | null;
    is_public?: boolean;
    category?: string;
    afk_channel_id?: string | null;
    afk_timeout_seconds?: number;
    system_channel_id?: string | null;
  },
): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return false;
  const { error } = await sb.from('servers').update(patch).eq('id', serverId);
  return !error;
}

const BLOCKED_IMAGE_EXT_RE = /\.(svg|svgz|html|htm|xhtml|xml|js|mjs|cjs|php|exe|bat|cmd|ps1|vbs|scr)$/i;
const ALLOWED_IMAGE_MIME_SET = new Set(['image/webp', 'image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/bmp']);

function validateImageUploadFile(file: File): string | null {
  const lowerName = file.name.trim().toLowerCase();
  const mime = (file.type || '').trim().toLowerCase();
  if (
    BLOCKED_IMAGE_EXT_RE.test(lowerName) ||
    mime.includes('svg') ||
    mime.includes('html') ||
    mime.includes('xml') ||
    mime.includes('javascript')
  ) {
    return 'SVG, HTML, and script files are blocked for security. Use PNG, JPG, WebP, or GIF.';
  }
  if (mime && !ALLOWED_IMAGE_MIME_SET.has(mime)) {
    return 'Unsupported file type. Please choose a PNG, JPG, WebP, BMP, or GIF image.';
  }
  if (file.size > 10 * 1024 * 1024) {
    return 'Image must be smaller than 10 MB.';
  }
  return null;
}

async function encodeImageForBucket(
  file: File,
  opts: { maxWidth: number; maxHeight: number; quality: number; maxBytes: number; forceWebpExt?: boolean },
): Promise<{ blob?: Blob; ext?: string; contentType?: string; error?: string }> {
  const validationError = validateImageUploadFile(file);
  if (validationError) return { error: validationError };

  const lowerName = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();
  const isGif = mime === 'image/gif' || lowerName.endsWith('.gif');

  if (isGif && !opts.forceWebpExt) {
    if (file.size > opts.maxBytes) {
      return { error: `Animated GIF exceeds ${Math.round(opts.maxBytes / (1024 * 1024))} MB limit.` };
    }
    return { blob: file, ext: 'gif', contentType: 'image/gif' };
  }

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, opts.maxWidth / bitmap.width, opts.maxHeight / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return { error: 'Image encoder unavailable in this browser.' };
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', opts.quality),
    );
    if (!webpBlob) {
      return { error: 'Could not encode image to WebP.' };
    }
    if (webpBlob.size > opts.maxBytes) {
      return { error: `Compressed image still exceeds ${Math.round(opts.maxBytes / (1024 * 1024))} MB limit.` };
    }
    return { blob: webpBlob, ext: 'webp', contentType: 'image/webp' };
  } catch {
    if (
      !opts.forceWebpExt &&
      (mime === 'image/png' || mime === 'image/webp') &&
      file.size <= opts.maxBytes
    ) {
      return {
        blob: file,
        ext: mime === 'image/png' ? 'png' : 'webp',
        contentType: mime,
      };
    }
    return { error: 'Could not read image. Please use a valid PNG, JPG, WebP, or GIF file.' };
  }
}

/**
 * Compresses and uploads a Server Icon (1:1) to `server-icons` or Server Banner (16:9 / 5:2)
 * to `server-banners` (both public, strict non-SVG MIME, max 5 MB).
 * Forces WebP conversion for JPEG/BMP images cleanly.
 */
export async function uploadServerMedia(
  serverId: string,
  kind: 'icon' | 'banner',
  file: File,
): Promise<{ url: string | null; error?: string }> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return { url: null, error: 'Server is not synced.' };

  const bucket = kind === 'icon' ? 'server-icons' : 'server-banners';
  const maxBytes = 5 * 1024 * 1024;
  const encoded = await encodeImageForBucket(file, {
    maxWidth: kind === 'icon' ? 512 : 1280,
    maxHeight: kind === 'icon' ? 512 : 540,
    quality: kind === 'icon' ? 0.88 : 0.85,
    maxBytes,
  });

  if (encoded.error || !encoded.blob || !encoded.ext || !encoded.contentType) {
    return { url: null, error: encoded.error || 'Could not process image.' };
  }

  const path = `${serverId}/${kind}_${Date.now()}.${encoded.ext}`;
  const { error } = await sb.storage.from(bucket).upload(path, encoded.blob, {
    contentType: encoded.contentType,
    upsert: true,
  });
  if (error) {
    return { url: null, error: error.message || 'Upload denied (requires Manage Server permission).' };
  }
  const { data } = sb.storage.from(bucket).getPublicUrl(path);
  return { url: data.publicUrl };
}

/**
 * Compresses and uploads a Group DM icon to `group-icons` (`{channelId}/icon_{ts}.webp`, max 2 MB).
 * Strictly rejects SVG/HTML/script files before encoding.
 */
export async function uploadGroupIcon(
  channelId: string,
  file: File,
): Promise<{ url: string | null; error?: string }> {
  const sb = getSupabase();
  if (!sb || !isUuid(channelId)) return { url: null, error: 'Group DM is not synced.' };

  const encoded = await encodeImageForBucket(file, {
    maxWidth: 256,
    maxHeight: 256,
    quality: 0.88,
    maxBytes: 2 * 1024 * 1024,
    forceWebpExt: true,
  });

  if (encoded.error || !encoded.blob || !encoded.contentType) {
    return { url: null, error: encoded.error || 'Could not process group icon.' };
  }

  const path = `${channelId}/icon_${Date.now()}.webp`;
  const { error } = await sb.storage.from('group-icons').upload(path, encoded.blob, {
    contentType: encoded.contentType,
    upsert: true,
  });
  if (error) {
    return { url: null, error: error.message || 'Upload denied (must be a member of this group).' };
  }
  const { data } = sb.storage.from('group-icons').getPublicUrl(path);
  return { url: data.publicUrl };
}

export async function discoverPublicServersRemote(
  query = '',
  category = '',
): Promise<DiscoverServerRow[]> {
  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');
  const cleanCategory = category.trim().toLowerCase() === 'all' ? '' : category.trim();
  const { data, error } = await sb.rpc('discover_public_servers', {
    p_query: query.trim(),
    p_category: cleanCategory,
  });
  if (error) throw error;
  if (!Array.isArray(data)) return [];
  return data.map((row: Record<string, unknown>) => ({
    id: String(row.id ?? ''),
    name: String(row.name ?? 'Server'),
    description: String(row.description ?? ''),
    icon_url: (row.icon_url as string | null) ?? null,
    banner_url: (row.banner_url as string | null) ?? null,
    banner_color: String(row.banner_color ?? '#1E2028'),
    category: String(row.category ?? 'Community'),
    member_count: Number(row.member_count ?? 0),
    already_member: Boolean(row.already_member),
  }));
}

export async function joinPublicServerRemote(serverId: string): Promise<string> {
  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');
  if (!isUuid(serverId)) throw new Error('Invalid server ID.');
  const { data, error } = await sb.rpc('join_public_server', { p_server_id: serverId });
  if (error) throw error;
  return String(data);
}

export async function createChannelRemote(serverId: string, name: string, kind: ChannelKind, topic = ''): Promise<ChannelItem | null> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return null;
  const { data, error } = await sb
    .from('channels')
    .insert({
      server_id: serverId,
      kind,
      name: name.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 40),
      topic: topic.slice(0, 200),
      position: 50,
    })
    .select('id,server_id,kind,name,topic')
    .single();
  if (error || !data) return null;
  return {
    id: data.id as string,
    serverId: data.server_id as string,
    category: kind === 'voice' ? 'VOICE' : 'CHANNELS',
    name: data.name as string,
    kind: data.kind as ChannelKind,
    topic: (data.topic as string) || '',
  };
}

export async function redeemInviteRemote(code: string): Promise<string> {
  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');
  const { data, error } = await sb.rpc('redeem_invite', { p_code: code.trim() });
  if (error) throw error;
  return String(data);
}

/* ============================ MESSAGES, REACTIONS, POLLS & THREADS ============================ */

export async function fetchRemoteMessages(channelId: string, limit = 100): Promise<{
  messages: ChatMessage[];
  authors: Record<string, UserProfile>;
} | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(channelId)) return null;

  const { data: msgRows, error } = await sb
    .from('messages')
    .select('id,channel_id,author_id,content,attachments,is_pinned,edited_at,created_at,reply_to_id,thread_parent_id')
    .eq('channel_id', channelId)
    .is('thread_parent_id', null)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !msgRows) return null;

  const msgIds = msgRows.map((m) => m.id as string);
  const authorIds = Array.from(new Set(msgRows.map((m) => m.author_id as string)));

  const [{ data: rxRows }, { data: profRows }, { data: pollRows }] = await Promise.all([
    msgIds.length > 0
      ? sb.from('message_reactions').select('message_id,user_id,emoji_key').in('message_id', msgIds)
      : Promise.resolve({ data: [] as { message_id: string; user_id: string; emoji_key: string }[] }),
    authorIds.length > 0
      ? sb
          .from('profiles')
          .select('id,username,friend_code,display_name,avatar_url,banner_url,pronouns,bio,banner_color,banner_style,avatar_frame,preferred_status,custom_status')
          .in('id', authorIds)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    msgIds.length > 0
      ? sb.from('polls').select('id,message_id,question,allow_multiple,is_anonymous,expires_at').in('message_id', msgIds)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
  ]);

  const authors: Record<string, UserProfile> = {};
  for (const p of (profRows ?? []) as Record<string, unknown>[]) {
    const id = p.id as string;
    const dn = (p.display_name as string) || (p.username as string) || 'Member';
    authors[id] = {
      id,
      username: (p.username as string) || 'member',
      friendCode: (p.friend_code as string) || '',
      displayName: dn,
      initials: initialsOf(dn),
      avatarUrl: (p.avatar_url as string | null) ?? null,
      avatarColor: '#4F7DF3',
      bannerUrl: (p.banner_url as string | null) ?? null,
      bannerColor: (p.banner_color as string) || '#1E2028',
      bannerStyle: (p.banner_style as BannerStyle) || 'aurora-mist',
      avatarFrame: (p.avatar_frame as AvatarFrame) || 'none',
      status: p.preferred_status === 'invisible' ? 'offline' : ((p.preferred_status as UserStatus) || 'online'),
      customStatus: (p.custom_status as string) || undefined,
      pronouns: (p.pronouns as string) || undefined,
      bio: (p.bio as string) || '',
    };
  }

  const msgLookup = new Map<string, Record<string, unknown>>();
  for (const m of msgRows as Record<string, unknown>[]) {
    msgLookup.set(m.id as string, m);
  }

  const rxMap = new Map<string, Map<string, { count: number; reacted: boolean }>>();
  for (const r of rxRows ?? []) {
    const mid = r.message_id as string;
    const ek = r.emoji_key as string;
    if (!rxMap.has(mid)) rxMap.set(mid, new Map());
    const inner = rxMap.get(mid)!;
    const prev = inner.get(ek) ?? { count: 0, reacted: false };
    inner.set(ek, { count: prev.count + 1, reacted: prev.reacted || r.user_id === uid });
  }

  // Hydrate polls attached to messages
  const pollByMsg = new Map<string, PollData>();
  const pollIds = ((pollRows ?? []) as Record<string, unknown>[]).map((p) => p.id as string);
  if (pollIds.length > 0) {
    const [{ data: opts }, { data: votes }] = await Promise.all([
      sb.from('poll_options').select('id,poll_id,label,position').in('poll_id', pollIds).order('position'),
      sb.from('poll_votes').select('poll_id,option_id,user_id').in('poll_id', pollIds),
    ]);
    for (const p of (pollRows ?? []) as Record<string, unknown>[]) {
      const pid = p.id as string;
      const pOpts = ((opts ?? []) as Record<string, unknown>[])
        .filter((o) => o.poll_id === pid)
        .map((o) => {
          const oid = o.id as string;
          const oVotes = ((votes ?? []) as Record<string, unknown>[]).filter((v) => v.option_id === oid);
          return {
            id: oid,
            label: o.label as string,
            votes: oVotes.length,
            voted: oVotes.some((v) => v.user_id === uid),
          };
        });
      pollByMsg.set(p.message_id as string, {
        id: pid,
        question: p.question as string,
        allowMultiple: Boolean(p.allow_multiple),
        isAnonymous: Boolean(p.is_anonymous),
        options: pOpts,
      });
    }
  }

  const messages: ChatMessage[] = msgRows
    .slice()
    .reverse()
    .map((m) => {
      const t = formatMsgTime(m.created_at as string);
      const mid = m.id as string;
      const rInner = rxMap.get(mid);
      const reactions: MessageReaction[] | undefined = rInner
        ? Array.from(rInner.entries()).map(([emoji, info]) => ({ emoji, count: info.count, reacted: info.reacted }))
        : undefined;
      const atts = Array.isArray(m.attachments) ? (m.attachments as { name?: string }[]) : [];
      const replyToId = typeof m.reply_to_id === 'string' ? m.reply_to_id : null;
      const parentRow = replyToId ? msgLookup.get(replyToId) : undefined;
      const parentAuthor = parentRow ? authors[parentRow.author_id as string] : undefined;
      const replyTo = replyToId
        ? {
            messageId: replyToId,
            authorName: parentAuthor?.displayName || 'Message',
            snippet: typeof parentRow?.content === 'string' ? parentRow.content.slice(0, 90) : '',
          }
        : undefined;
      return {
        id: mid,
        channelId: m.channel_id as string,
        authorId: m.author_id as string,
        content: m.content as string,
        timestamp: t.timestamp,
        timeLabel: t.timeLabel,
        dateLabel: t.dateLabel,
        isPinned: Boolean(m.is_pinned),
        isEdited: Boolean(m.edited_at),
        replyTo,
        reactions,
        hasAttachment: atts.length > 0,
        attachmentName: atts[0]?.name,
        attachmentsJson: atts.length > 0 ? atts : undefined,
        threadParentId: (m.thread_parent_id as string | null) ?? null,
        poll: pollByMsg.get(mid),
      };
    });

  return { messages, authors };
}

export async function insertRemoteMessage(
  channelId: string,
  content: string,
  opts?: { replyToId?: string; attachments?: { path: string; name: string; mime: string }[]; threadParentId?: string },
): Promise<ChatMessage | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(channelId)) return null;

  const { data, error } = await sb
    .from('messages')
    .insert({
      channel_id: channelId,
      author_id: uid,
      content: content.slice(0, 4000),
      reply_to_id: opts?.replyToId && isUuid(opts.replyToId) ? opts.replyToId : null,
      attachments: opts?.attachments ?? [],
      thread_parent_id: opts?.threadParentId && isUuid(opts.threadParentId) ? opts.threadParentId : null,
    })
    .select('id,channel_id,author_id,content,attachments,is_pinned,edited_at,created_at,reply_to_id,thread_parent_id')
    .single();

  if (error || !data) return null;
  const t = formatMsgTime(data.created_at as string);
  const atts = Array.isArray(data.attachments) ? (data.attachments as { name?: string }[]) : [];
  return {
    id: data.id as string,
    channelId: data.channel_id as string,
    authorId: data.author_id as string,
    content: data.content as string,
    timestamp: t.timestamp,
    timeLabel: t.timeLabel,
    dateLabel: t.dateLabel,
    isPinned: Boolean(data.is_pinned),
    isEdited: Boolean(data.edited_at),
    hasAttachment: atts.length > 0,
    attachmentName: atts[0]?.name,
    attachmentsJson: atts.length > 0 ? atts : undefined,
    threadParentId: (data.thread_parent_id as string | null) ?? null,
  };
}

export async function updateRemoteMessage(messageId: string, content: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(messageId)) return false;
  const { error } = await sb
    .from('messages')
    .update({ content: content.slice(0, 4000), edited_at: new Date().toISOString() })
    .eq('id', messageId);
  return !error;
}

export async function deleteRemoteMessage(messageId: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(messageId)) return false;
  const { error } = await sb.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', messageId);
  return !error;
}

export async function toggleRemotePin(messageId: string, nextPinned: boolean): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(messageId)) return false;
  const { error } = await sb.from('messages').update({ is_pinned: nextPinned }).eq('id', messageId);
  return !error;
}

export async function setRemoteReaction(messageId: string, emojiKey: string, add: boolean): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(messageId)) return false;
  if (add) {
    const { error } = await sb.from('message_reactions').insert({ message_id: messageId, user_id: uid, emoji_key: emojiKey });
    return !error;
  }
  const { error } = await sb.from('message_reactions').delete().eq('message_id', messageId).eq('user_id', uid).eq('emoji_key', emojiKey);
  return !error;
}

export async function createPollRemote(channelId: string, poll: PollData): Promise<{ message: ChatMessage; poll: PollData } | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(channelId)) return null;
  const msg = await insertRemoteMessage(channelId, `📊 Poll: ${poll.question}`);
  if (!msg) return null;
  const { data: pRow, error: pErr } = await sb
    .from('polls')
    .insert({
      channel_id: channelId,
      message_id: msg.id,
      creator_id: uid,
      question: poll.question.slice(0, 240),
      allow_multiple: Boolean(poll.allowMultiple),
      is_anonymous: Boolean(poll.isAnonymous),
    })
    .select('id')
    .single();
  if (pErr || !pRow) return null;
  const pollId = pRow.id as string;
  const { data: optRows, error: oErr } = await sb
    .from('poll_options')
    .insert(poll.options.map((o, i) => ({ poll_id: pollId, label: o.label.slice(0, 100), position: i })))
    .select('id,label,position')
    .order('position');
  if (oErr || !optRows) return null;
  const savedPoll: PollData = {
    id: pollId,
    question: poll.question,
    allowMultiple: poll.allowMultiple,
    isAnonymous: poll.isAnonymous,
    options: optRows.map((o) => ({ id: o.id as string, label: o.label as string, votes: 0, voted: false })),
  };
  return { message: { ...msg, poll: savedPoll }, poll: savedPoll };
}

export async function togglePollVoteRemote(
  pollId: string,
  optionId: string,
  voted: boolean,
  previousOptionIds?: string[],
): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(pollId) || !isUuid(optionId)) return false;
  if (voted) {
    const prevToClear = (previousOptionIds ?? []).filter((id) => isUuid(id) && id !== optionId);
    if (prevToClear.length > 0) {
      const { error: delErr } = await sb
        .from('poll_votes')
        .delete()
        .eq('poll_id', pollId)
        .eq('user_id', uid)
        .in('option_id', prevToClear);
      if (delErr) return false;
    }
    const { error } = await sb.from('poll_votes').insert({ poll_id: pollId, option_id: optionId, user_id: uid });
    return !error;
  }
  const { error } = await sb.from('poll_votes').delete().eq('poll_id', pollId).eq('option_id', optionId).eq('user_id', uid);
  return !error;
}

import { getEffectiveServerConfig } from './serverConfig';
import {
  persistChannelReadLocal,
  type ReadStateMap,
} from './readStates';

export async function fetchReadStatesRemote(): Promise<ReadStateMap> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid) return {};
  const { data, error } = await sb
    .from('read_states')
    .select('channel_id,last_read_message_id,last_read_at')
    .eq('user_id', uid);
  if (error || !data) return {};
  const out: ReadStateMap = {};
  for (const row of data as { channel_id?: string; last_read_message_id?: string | null; last_read_at?: string | null }[]) {
    if (!row.channel_id) continue;
    const ts = row.last_read_at ? Date.parse(row.last_read_at) : 0;
    out[row.channel_id] = {
      lastReadMessageId: row.last_read_message_id ?? null,
      lastReadAt: Number.isFinite(ts) ? ts : 0,
    };
  }
  return out;
}

export async function markChannelReadRemote(
  channelId: string,
  lastReadMessageId?: string | null,
): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  const serverUrl = getEffectiveServerConfig()?.supabaseUrl ?? null;
  if (uid && channelId) {
    persistChannelReadLocal(serverUrl, uid, channelId, lastReadMessageId ?? null, Date.now());
  }
  if (!sb || !uid || !isUuid(channelId)) return false;
  const { error } = await sb.rpc('mark_channel_read', {
    p_channel_id: channelId,
    p_last_read_message_id: lastReadMessageId && isUuid(lastReadMessageId) ? lastReadMessageId : null,
  });
  return !error;
}

export async function fetchThreadRepliesRemote(parentMessageId: string): Promise<ChatMessage[]> {
  const sb = getSupabase();
  if (!sb || !isUuid(parentMessageId)) return [];
  const { data, error } = await sb
    .from('messages')
    .select('id,channel_id,author_id,content,created_at')
    .eq('thread_parent_id', parentMessageId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(100);
  if (error || !data) return [];
  return data.map((m) => {
    const t = formatMsgTime(m.created_at as string);
    return {
      id: m.id as string,
      channelId: m.channel_id as string,
      authorId: m.author_id as string,
      content: m.content as string,
      timestamp: t.timestamp,
      timeLabel: t.timeLabel,
      dateLabel: t.dateLabel,
    };
  });
}

export async function fetchChannelThreadsRemote(channelId: string): Promise<ThreadSummary[]> {
  const sb = getSupabase();
  if (!sb || !isUuid(channelId)) return [];
  const { data, error } = await sb
    .from('message_threads')
    .select('id,channel_id,name,message_count,last_message_at,created_at')
    .eq('channel_id', channelId)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error || !data) return [];
  return data.map((t) => ({
    id: t.id as string,
    title: t.name as string,
    parentChannelId: t.channel_id as string,
    replyCount: (t.message_count as number) || 0,
    lastActive: (t.last_message_at as string) || (t.created_at as string),
    starter: 'Member',
  }));
}

/* ============================ BOOKMARKS ============================ */

export async function fetchRemoteBookmarks(): Promise<BookmarkItem[] | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid) return null;
  const { data, error } = await sb
    .from('bookmarks')
    .select('id,message_id,channel_id,note_text,snippet,created_at')
    .eq('user_id', uid)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error || !data) return null;
  return data.map((r) => ({
    id: r.id as string,
    messageId: (r.message_id as string) || undefined,
    channelId: (r.channel_id as string) || undefined,
    noteText: (r.note_text as string) || '',
    snippet: (r.snippet as string) || '',
    createdAt: new Date(r.created_at as string).getTime(),
  }));
}

export async function insertRemoteBookmark(noteText: string, snippet: string, channelId?: string, messageId?: string): Promise<BookmarkItem | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid) return null;
  const { data, error } = await sb
    .from('bookmarks')
    .insert({
      user_id: uid,
      note_text: noteText.slice(0, 1000),
      snippet: snippet.slice(0, 300),
      channel_id: channelId && isUuid(channelId) ? channelId : null,
      message_id: messageId && isUuid(messageId) ? messageId : null,
    })
    .select('id,message_id,channel_id,note_text,snippet,created_at')
    .single();
  if (error || !data) return null;
  return {
    id: data.id as string,
    messageId: (data.message_id as string) || undefined,
    channelId: (data.channel_id as string) || undefined,
    noteText: (data.note_text as string) || '',
    snippet: (data.snippet as string) || '',
    createdAt: new Date(data.created_at as string).getTime(),
  };
}

export async function deleteRemoteBookmark(id: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(id)) return false;
  const { error } = await sb.from('bookmarks').delete().eq('id', id);
  return !error;
}

/* ============================ FRIENDS & DMs / GROUP DMs ============================ */

export async function findUserByHandleRemote(query: string): Promise<RemoteHandleMatch[]> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  const cleaned = query.trim().replace(/^@+/, '');
  if (!sb || !uid || !cleaned) return [];
  const { data, error } = await sb.rpc('find_user_by_handle', { p_query: cleaned });
  if (error || !Array.isArray(data)) return [];
  return data as RemoteHandleMatch[];
}

export async function fetchFriendshipsRemote(): Promise<FriendItem[] | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid) return null;

  const { data: rows, error } = await sb
    .from('friendships')
    .select('user_low_id,user_high_id,requester_id,status,blocked_by_id')
    .or(`user_low_id.eq.${uid},user_high_id.eq.${uid}`);
  if (error || !rows) return null;

  const otherIds = rows.map((r) => (r.user_low_id === uid ? (r.user_high_id as string) : (r.user_low_id as string)));
  const { data: profs } =
    otherIds.length > 0
      ? await sb
          .from('profiles')
          .select('id,username,friend_code,display_name,avatar_url,banner_url,pronouns,bio,banner_color,banner_style,avatar_frame,preferred_status,custom_status')
          .in('id', otherIds)
      : { data: [] as Record<string, unknown>[] };

  const pMap = new Map<string, Record<string, unknown>>();
  for (const p of (profs ?? []) as Record<string, unknown>[]) pMap.set(p.id as string, p);

  return rows.map((r) => {
    const otherId = r.user_low_id === uid ? (r.user_high_id as string) : (r.user_low_id as string);
    const p = pMap.get(otherId);
    const dn = (p?.display_name as string) || (p?.username as string) || 'User';
    const pref = p?.preferred_status as string | undefined;
    const status: UserStatus = pref === 'idle' ? 'idle' : pref === 'dnd' ? 'dnd' : pref === 'invisible' ? 'offline' : 'online';
    let relation: FriendItem['relation'] = 'all';
    if (r.status === 'blocked') relation = 'blocked';
    else if (r.status === 'pending') relation = r.requester_id === uid ? 'pending_out' : 'pending_in';
    else if (status !== 'offline') relation = 'online';

    return {
      user: {
        id: otherId,
        username: (p?.username as string) || 'user',
        friendCode: (p?.friend_code as string) || '',
        displayName: dn,
        initials: initialsOf(dn),
        avatarUrl: (p?.avatar_url as string | null) ?? null,
        avatarColor: '#4F7DF3',
        bannerUrl: (p?.banner_url as string | null) ?? null,
        bannerColor: (p?.banner_color as string) || '#1E2028',
        bannerStyle: (p?.banner_style as BannerStyle) || 'aurora-mist',
        avatarFrame: (p?.avatar_frame as AvatarFrame) || 'none',
        status,
        customStatus: (p?.custom_status as string) || undefined,
        pronouns: (p?.pronouns as string) || undefined,
        bio: (p?.bio as string) || '',
      },
      relation,
      mutualServers: 0,
    };
  });
}

export async function sendFriendRequestRemote(targetUserId: string): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(targetUserId) || uid === targetUserId) return false;
  const [low, high] = uid < targetUserId ? [uid, targetUserId] : [targetUserId, uid];
  const { error } = await sb.from('friendships').insert({
    user_low_id: low,
    user_high_id: high,
    requester_id: uid,
    status: 'pending',
  });
  return !error;
}

export async function updateFriendshipStatusRemote(otherUserId: string, status: 'accepted' | 'blocked'): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(otherUserId)) return false;
  const [low, high] = uid < otherUserId ? [uid, otherUserId] : [otherUserId, uid];
  const { error } = await sb
    .from('friendships')
    .update({ status, blocked_by_id: status === 'blocked' ? uid : null })
    .eq('user_low_id', low)
    .eq('user_high_id', high);
  return !error;
}

export async function removeFriendshipRemote(otherUserId: string): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(otherUserId)) return false;
  const [low, high] = uid < otherUserId ? [uid, otherUserId] : [otherUserId, uid];
  const { error } = await sb.from('friendships').delete().eq('user_low_id', low).eq('user_high_id', high);
  return !error;
}

export async function fetchDmThreadsRemote(): Promise<{
  dms: DmItem[];
  profiles: Record<string, UserProfile>;
} | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid) return null;

  const { data: myMemRows, error: mErr } = await sb
    .from('channel_members')
    .select('channel_id')
    .eq('user_id', uid);
  if (mErr || !myMemRows || myMemRows.length === 0) return { dms: [], profiles: {} };

  const chIds = myMemRows.map((m) => m.channel_id as string);
  const [{ data: chRows }, { data: allMemRows }] = await Promise.all([
    sb
      .from('channels')
      .select('id,kind,name,icon_url,owner_id,last_message_at,created_at')
      .in('id', chIds)
      .in('kind', ['dm', 'group_dm'])
      .order('last_message_at', { ascending: false, nullsFirst: false }),
    sb.from('channel_members').select('channel_id,user_id').in('channel_id', chIds),
  ]);

  const otherIds = Array.from(
    new Set((allMemRows ?? []).map((m) => m.user_id as string).filter((id) => id !== uid)),
  );
  const { data: profRows } =
    otherIds.length > 0
      ? await sb
          .from('profiles')
          .select('id,username,friend_code,display_name,avatar_url,banner_url,banner_color,banner_style,avatar_frame,bio,pronouns,preferred_status,custom_status')
          .in('id', otherIds)
      : { data: [] as Record<string, unknown>[] };

  const profiles: Record<string, UserProfile> = {};
  for (const p of (profRows ?? []) as Record<string, unknown>[]) {
    const pid = p.id as string;
    const dn = (p.display_name as string) || (p.username as string) || 'User';
    const pref = p.preferred_status as string | undefined;
    profiles[pid] = {
      id: pid,
      username: (p.username as string) || 'user',
      friendCode: (p.friend_code as string) || '',
      displayName: dn,
      initials: initialsOf(dn),
      avatarUrl: (p.avatar_url as string | null) ?? null,
      avatarColor: '#4F7DF3',
      bannerUrl: (p.banner_url as string | null) ?? null,
      bannerColor: (p.banner_color as string) || '#1E2028',
      bannerStyle: (p.banner_style as BannerStyle) || 'aurora-mist',
      avatarFrame: (p.avatar_frame as AvatarFrame) || 'none',
      status: pref === 'idle' ? 'idle' : pref === 'dnd' ? 'dnd' : pref === 'invisible' ? 'offline' : 'online',
      customStatus: (p.custom_status as string) || undefined,
      pronouns: (p.pronouns as string) || undefined,
      bio: (p.bio as string) || '',
    };
  }

  const dms: DmItem[] = (chRows ?? []).map((c) => {
    const id = c.id as string;
    const isGroup = c.kind === 'group_dm';
    const memIds = (allMemRows ?? []).filter((m) => m.channel_id === id).map((m) => m.user_id as string);
    const otherId = !isGroup ? memIds.find((x) => x !== uid) : undefined;
    const otherProf = otherId ? profiles[otherId] : undefined;
    const name = isGroup ? ((c.name as string) || 'Group Chat') : (otherProf?.displayName || 'Direct Message');
    return {
      id,
      name,
      isGroup,
      ownerId: (c.owner_id as string | null) ?? undefined,
      otherUserId: otherId,
      memberCount: memIds.length,
      memberIds: memIds,
      status: isGroup ? 'online' : (otherProf?.status || 'offline'),
      avatarUrl: isGroup ? ((c.icon_url as string | null) ?? null) : (otherProf?.avatarUrl ?? null),
      avatarColor: isGroup ? '#B86538' : '#4F7DF3',
      initials: initialsOf(name),
      unread: 0,
      lastSnippet: isGroup ? `${memIds.length} members` : (otherProf?.customStatus || `@${otherProf?.username || 'user'}`),
    };
  });

  return { dms, profiles };
}

export async function createDmOrGroupRemote(name: string, memberUserIds: string[], isGroup: boolean): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  if (!isGroup) {
    const otherId = memberUserIds.find(isUuid);
    if (!otherId) return null;
    const { data, error } = await sb.rpc('open_or_create_dm', { p_other_user_id: otherId });
    if (error || typeof data !== 'string') return null;
    return data;
  }
  const { data, error } = await sb.rpc('create_group_dm', {
    p_name: name.trim() || 'Group Chat',
    p_member_ids: memberUserIds.filter(isUuid),
  });
  if (error || typeof data !== 'string') return null;
  return data;
}

export async function leaveGroupDmRemote(channelId: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(channelId)) return false;
  const { error } = await sb.rpc('leave_group_dm', { p_channel_id: channelId });
  return !error;
}

export async function renameGroupDmRemote(channelId: string, name: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(channelId)) return false;
  const { error } = await sb.rpc('rename_group_dm', { p_channel_id: channelId, p_name: name.trim() });
  return !error;
}

export async function updateGroupDmIconRemote(channelId: string, iconUrl: string | null): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(channelId)) return false;
  const { error } = await sb
    .from('channels')
    .update({ icon_url: iconUrl })
    .eq('id', channelId)
    .eq('kind', 'group_dm');
  return !error;
}

export async function reorderRolesAtomicRemote(serverId: string, roleIdsBottomToTop: string[]): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return false;
  const { error } = await sb.rpc('reorder_server_roles', {
    p_server_id: serverId,
    p_role_ids: roleIdsBottomToTop.filter(isUuid),
  });
  return !error;
}

export async function purgeMemberMessagesRemote(serverId: string, targetUserId: string, hours: number): Promise<number> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId) || !isUuid(targetUserId) || hours <= 0) return 0;
  const { data, error } = await sb.rpc('purge_member_messages', {
    p_server_id: serverId,
    p_target_user_id: targetUserId,
    p_hours: hours,
  });
  return error ? 0 : Number(data ?? 0);
}

export async function setMemberRoleRemote(serverId: string, userId: string, roleId: string, assign: boolean): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId) || !isUuid(userId) || !isUuid(roleId)) return false;
  if (assign) {
    const { error } = await sb.from('member_roles').insert({ server_id: serverId, user_id: userId, role_id: roleId });
    return !error;
  }
  const { error } = await sb.from('member_roles').delete().eq('server_id', serverId).eq('user_id', userId).eq('role_id', roleId);
  return !error;
}

/* ============================ ROLES, INVITES, TEMPLATES, WEBHOOKS & MODERATION ============================ */

export async function fetchServerRolesRemote(serverId: string): Promise<RemoteServerRole[]> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return [];
  const { data, error } = await sb
    .from('roles')
    .select('id,server_id,name,color_hex,position,is_default,permissions')
    .eq('server_id', serverId)
    .order('position', { ascending: false });
  if (error || !data) return [];
  return data.map((r) => ({
    id: r.id as string,
    server_id: r.server_id as string,
    name: r.name as string,
    color_hex: (r.color_hex as string) || '#4F7DF3',
    position: Number(r.position ?? 0),
    is_default: Boolean(r.is_default),
    permissions: String(r.permissions ?? '0'),
  }));
}

export async function createRoleRemote(serverId: string, name: string, colorHex: string, position: number, permissions: string): Promise<RemoteServerRole | null> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return null;
  const { data, error } = await sb
    .from('roles')
    .insert({ server_id: serverId, name: name.trim(), color_hex: colorHex, position, is_default: false, permissions: Number(permissions) })
    .select('id,server_id,name,color_hex,position,is_default,permissions')
    .single();
  if (error || !data) return null;
  return {
    id: data.id as string,
    server_id: data.server_id as string,
    name: data.name as string,
    color_hex: data.color_hex as string,
    position: Number(data.position),
    is_default: Boolean(data.is_default),
    permissions: String(data.permissions),
  };
}

export async function updateRoleRemote(roleId: string, patch: { name?: string; color_hex?: string; position?: number; permissions?: string }): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(roleId)) return false;
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = patch.name;
  if (patch.color_hex !== undefined) body.color_hex = patch.color_hex;
  if (patch.position !== undefined) body.position = patch.position;
  if (patch.permissions !== undefined) body.permissions = Number(patch.permissions);
  const { error } = await sb.from('roles').update(body).eq('id', roleId);
  return !error;
}

export async function deleteRoleRemote(roleId: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(roleId)) return false;
  const { error } = await sb.from('roles').delete().eq('id', roleId);
  return !error;
}

export async function fetchServerInvitesRemote(serverId: string): Promise<RemoteInviteRow[]> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return [];
  const { data, error } = await sb
    .from('server_invites')
    .select('code,server_id,created_by,max_uses,uses,expires_at,revoked_at,created_at')
    .eq('server_id', serverId)
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return data as RemoteInviteRow[];
}

export async function createServerInviteRemote(serverId: string, maxUses: number | null, expiresAtIso: string | null): Promise<RemoteInviteRow | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(serverId)) return null;
  const { data, error } = await sb
    .from('server_invites')
    .insert({ code: randomCode(8), server_id: serverId, created_by: uid, max_uses: maxUses, expires_at: expiresAtIso })
    .select('code,server_id,created_by,max_uses,uses,expires_at,revoked_at,created_at')
    .single();
  if (error || !data) return null;
  return data as RemoteInviteRow;
}

export async function revokeServerInviteRemote(code: string): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid) return false;
  const { error } = await sb
    .from('server_invites')
    .update({ revoked_at: new Date().toISOString(), revoked_by: uid })
    .eq('code', code);
  return !error;
}

export async function fetchServerTemplatesRemote(): Promise<RemoteTemplateRow[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb
    .from('server_templates')
    .select('id,server_id,code,name,description,is_public,serialized_state,created_at')
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return data as RemoteTemplateRow[];
}

export async function createServerTemplateRemote(
  serverId: string | null,
  name: string,
  description: string,
  serializedState: RemoteTemplateRow['serialized_state'],
): Promise<RemoteTemplateRow | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid) return null;
  const { data, error } = await sb
    .from('server_templates')
    .insert({
      server_id: serverId && isUuid(serverId) ? serverId : null,
      code: randomCode(10),
      name: name.trim().slice(0, 64),
      description: description.slice(0, 300),
      created_by: uid,
      serialized_state: serializedState,
    })
    .select('id,server_id,code,name,description,is_public,serialized_state,created_at')
    .single();
  if (error || !data) return null;
  return data as RemoteTemplateRow;
}

export async function deleteServerTemplateRemote(id: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(id)) return false;
  const { error } = await sb.from('server_templates').delete().eq('id', id);
  return !error;
}

export async function fetchWebhooksRemote(serverId: string): Promise<RemoteWebhookRow[]> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return [];
  // token_hash is deliberately NEVER selected (also blocked by column-level GRANT)
  const { data, error } = await sb
    .from('webhooks')
    .select('id,server_id,channel_id,name,avatar_url,is_active,created_at')
    .eq('server_id', serverId)
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return data as RemoteWebhookRow[];
}

export async function createWebhookRemote(
  serverId: string,
  channelId: string,
  name: string,
): Promise<{ row: RemoteWebhookRow; oneTimeToken: string } | null> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(serverId) || !isUuid(channelId)) return null;
  const oneTimeToken = `lcwh_${randomCode(32)}`;
  const tokenHash = await sha256Hex(oneTimeToken);
  const { data, error } = await sb
    .from('webhooks')
    .insert({ server_id: serverId, channel_id: channelId, name: name.trim().slice(0, 64), token_hash: tokenHash, created_by: uid, is_active: true })
    .select('id,server_id,channel_id,name,avatar_url,is_active,created_at')
    .single();
  if (error || !data) return null;
  return { row: data as RemoteWebhookRow, oneTimeToken };
}

export async function deleteWebhookRemote(id: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(id)) return false;
  const { error } = await sb.from('webhooks').delete().eq('id', id);
  return !error;
}

export async function fetchServerMembersRemote(serverId: string): Promise<RemoteServerMember[]> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return [];
  const [{ data: mems }, { data: mRoles }] = await Promise.all([
    sb.from('server_members').select('user_id,nickname,timeout_until').eq('server_id', serverId),
    sb.from('member_roles').select('user_id,role_id').eq('server_id', serverId),
  ]);
  const ids = (mems ?? []).map((m) => m.user_id as string);
  const { data: profs } =
    ids.length > 0 ? await sb.from('profiles').select('id,display_name,username,avatar_url').in('id', ids) : { data: [] };
  const pMap = new Map<string, Record<string, unknown>>();
  for (const p of (profs ?? []) as Record<string, unknown>[]) pMap.set(p.id as string, p);
  return (mems ?? []).map((m) => {
    const uid = m.user_id as string;
    const p = pMap.get(uid);
    return {
      user_id: uid,
      display_name: (p?.display_name as string) || (p?.username as string) || 'Member',
      username: (p?.username as string) || 'member',
      avatar_url: (p?.avatar_url as string | null) ?? null,
      nickname: (m.nickname as string | null) ?? null,
      timeout_until: (m.timeout_until as string | null) ?? null,
      role_ids: (mRoles ?? []).filter((r) => r.user_id === uid).map((r) => r.role_id as string),
    };
  });
}

export async function kickMemberRemote(serverId: string, targetUserId: string, reason: string): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(serverId) || !isUuid(targetUserId)) return false;
  const { error } = await sb.from('server_members').delete().eq('server_id', serverId).eq('user_id', targetUserId);
  if (error) return false;
  await sb.from('moderation_actions').insert({ server_id: serverId, target_user_id: targetUserId, actor_id: uid, action: 'kick', reason: reason.slice(0, 300) });
  return true;
}

export async function banMemberRemote(serverId: string, targetUserId: string, reason: string): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(serverId) || !isUuid(targetUserId)) return false;
  const { error } = await sb.from('server_bans').insert({ server_id: serverId, user_id: targetUserId, banned_by: uid, reason: reason.slice(0, 300) });
  if (error) return false;
  await sb.from('moderation_actions').insert({ server_id: serverId, target_user_id: targetUserId, actor_id: uid, action: 'ban', reason: reason.slice(0, 300) });
  return true;
}

export async function unbanMemberRemote(serverId: string, targetUserId: string): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(serverId) || !isUuid(targetUserId)) return false;
  const { error } = await sb.from('server_bans').delete().eq('server_id', serverId).eq('user_id', targetUserId);
  if (error) return false;
  await sb.from('moderation_actions').insert({ server_id: serverId, target_user_id: targetUserId, actor_id: uid, action: 'unban', reason: '' });
  return true;
}

export async function timeoutMemberRemote(serverId: string, targetUserId: string, durationMs: number, reason: string): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(serverId) || !isUuid(targetUserId)) return false;
  const expiresAt = new Date(Date.now() + durationMs).toISOString();
  const { error } = await sb.from('member_timeouts').insert({
    server_id: serverId,
    user_id: targetUserId,
    issued_by: uid,
    reason: reason.slice(0, 300),
    expires_at: expiresAt,
  });
  if (error) return false;
  await sb.from('server_members').update({ timeout_until: expiresAt }).eq('server_id', serverId).eq('user_id', targetUserId);
  await sb.from('moderation_actions').insert({
    server_id: serverId,
    target_user_id: targetUserId,
    actor_id: uid,
    action: 'timeout',
    reason: reason.slice(0, 300),
    expires_at: expiresAt,
  });
  return true;
}

export async function fetchServerBansRemote(serverId: string): Promise<RemoteServerBan[]> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return [];
  const { data } = await sb.from('server_bans').select('server_id,user_id,reason,created_at,expires_at').eq('server_id', serverId);
  const ids = (data ?? []).map((b) => b.user_id as string);
  const { data: profs } = ids.length > 0 ? await sb.from('profiles').select('id,display_name,username').in('id', ids) : { data: [] };
  const pMap = new Map<string, Record<string, unknown>>();
  for (const p of (profs ?? []) as Record<string, unknown>[]) pMap.set(p.id as string, p);
  return (data ?? []).map((b) => {
    const p = pMap.get(b.user_id as string);
    return {
      server_id: b.server_id as string,
      user_id: b.user_id as string,
      reason: (b.reason as string) || '',
      created_at: b.created_at as string,
      expires_at: (b.expires_at as string | null) ?? null,
      display_name: (p?.display_name as string) || 'Banned user',
      username: (p?.username as string) || 'unknown',
    };
  });
}

export async function fetchServerModAuditRemote(serverId: string): Promise<RemoteModAuditRow[]> {
  const sb = getSupabase();
  if (!sb || !isUuid(serverId)) return [];
  const { data } = await sb
    .from('moderation_actions')
    .select('id,action,actor_id,target_user_id,reason,created_at')
    .eq('server_id', serverId)
    .order('created_at', { ascending: false })
    .limit(50);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    action: r.action as string,
    actor_name: String(r.actor_id ?? 'system').slice(0, 8),
    target_name: String(r.target_user_id ?? 'user').slice(0, 8),
    reason: (r.reason as string) || '',
    created_at: r.created_at as string,
  }));
}

export async function invokeVoiceModRemote(
  channelId: string,
  targetUserId: string,
  action: 'mute' | 'deafen' | 'disconnect' | 'move',
  muted = true,
  targetChannelId?: string,
): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  if (!sb || !isUuid(channelId) || !isUuid(targetUserId)) {
    return { ok: false, error: 'Sign in and select a live voice channel first.' };
  }
  const { data, error } = await sb.functions.invoke<{ ok?: boolean; error?: string }>('livekit-mod', {
    body: { channelId, targetUserId, action, muted, targetChannelId },
  });
  if (error || !data?.ok) {
    return { ok: false, error: error?.message || data?.error || 'Moderation call failed' };
  }
  return { ok: true };
}

export async function ensureMessageThreadRemote(
  serverId: string,
  channelId: string,
  parentMessageId: string,
  title: string,
): Promise<boolean> {
  const sb = getSupabase();
  const uid = await getActiveAuthUserId();
  if (!sb || !uid || !isUuid(serverId) || !isUuid(channelId) || !isUuid(parentMessageId)) return false;
  const { data: existing } = await sb
    .from('message_threads')
    .select('id')
    .eq('parent_message_id', parentMessageId)
    .maybeSingle();
  if (existing) return true;
  const { error } = await sb.from('message_threads').insert({
    server_id: serverId,
    channel_id: channelId,
    parent_message_id: parentMessageId,
    creator_id: uid,
    name: title.trim().slice(0, 100) || 'Thread',
  });
  return !error;
}
