// Live Supabase Category & Channel Manager Panel (Tauri WebView2 safe!)
// - CRUD for Categories & Channels (text, voice, announcement, forum, stage)
// - Pointer-capture Drag-and-Drop reordering for BOTH Categories and Channels
//   persisted atomically via reorder_server_categories / reorder_server_channels RPCs
// - Channel Permission Overrides (Allow / Deny / Inherit per role or member + Sync with Category)
// - Exports DEFAULT_GAMING_COMMUNITY_TEMPLATE (7 categories) + applyTemplateToNewServer()

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  FolderPlus,
  GripVertical,
  Hash,
  Loader2,
  Lock,
  Megaphone,
  MessageSquare,
  Plus,
  Radio,
  RefreshCw,
  Shield,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  ErrorRetryCard,
  LcSwitch,
  SkeletonRow,
} from '../../components/ui/primitives';
import { PERM, PERM_LABELS } from '../../lib/permissions';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';

export type ManagedChannelKind = 'text' | 'voice' | 'announcement' | 'forum' | 'stage' | 'wiki';

export interface ChannelManagerPanelProps {
  serverId: string;
  onChanged?: () => void;
}

export interface TemplateChannelDef {
  name: string;
  kind: ManagedChannelKind;
  topic?: string;
  isPrivate?: boolean;
  slowmodeSeconds?: number;
  userLimit?: number;
}

export interface TemplateCategoryDef {
  name: string;
  channels: TemplateChannelDef[];
}

export interface TemplateRoleDef {
  name: string;
  colorHex: string;
  permissions: number;
  canViewStaff?: boolean;
}

export interface ServerTemplateDefinition {
  id: string;
  name: string;
  description: string;
  roles: TemplateRoleDef[];
  categories: TemplateCategoryDef[];
}

/**
 * Ready-to-use 7-category gaming community blueprint:
 * INFORMATION, COMMUNITY, GAMING, CREATOR, VOICE, SUPPORT, STAFF (private Staff channels marked).
 */
export const DEFAULT_GAMING_COMMUNITY_TEMPLATE: ServerTemplateDefinition = {
  id: 'gaming-community',
  name: 'Gaming Community',
  description: 'Structured gaming community with forums, creator spaces, stage, support desk, and private staff rooms.',
  roles: [
    {
      name: 'Moderator',
      colorHex: '#3BA55D',
      // VIEW_CHANNEL | MANAGE_MESSAGES | KICK_MEMBERS | TIMEOUT_MEMBERS | VIEW_AUDIT_LOG | MUTE_MEMBERS | MOVE_MEMBERS
      permissions: 1 + 8 + 256 + 1024 + 32768 + 1048576 + 4194304,
      canViewStaff: true,
    },
    {
      name: 'Creator',
      colorHex: '#D97742',
      // VIEW_CHANNEL | SEND_MESSAGES | ATTACH_FILES | EMBED_LINKS | ADD_REACTIONS | CONNECT_VOICE | SPEAK | STREAM_VIDEO
      permissions: 1 + 2 + 4 + 131072 + 262144 + 32 + 64 + 128,
      canViewStaff: false,
    },
  ],
  categories: [
    {
      name: 'INFORMATION',
      channels: [
        { name: 'welcome', kind: 'announcement', topic: 'Start here and say hello to the community.' },
        { name: 'rules', kind: 'announcement', topic: 'Community rules and safety guidelines.' },
        { name: 'announcements', kind: 'announcement', topic: 'Major updates, events, and patch notices.' },
        { name: 'server-guide', kind: 'text', topic: 'How channels, roles, and voice rooms work.' },
      ],
    },
    {
      name: 'COMMUNITY',
      channels: [
        { name: 'general', kind: 'text', topic: 'Everyday hangout chat.' },
        { name: 'introductions', kind: 'text', topic: 'Introduce yourself and what you play.' },
        { name: 'media-and-clips', kind: 'text', topic: 'Screenshots, memes, and highlights.' },
        { name: 'polls-and-ideas', kind: 'forum', topic: 'Vote on server polls and share ideas.' },
      ],
    },
    {
      name: 'GAMING',
      channels: [
        { name: 'lfg-squads', kind: 'forum', topic: 'Find teammates for ranked or casual queues.' },
        { name: 'tournaments', kind: 'announcement', topic: 'Brackets, scrims, and event sign-ups.' },
        { name: 'patch-notes', kind: 'text', topic: 'Meta changes and update discussions.' },
        { name: 'builds-and-guides', kind: 'forum', topic: 'Loadouts, strats, and tutorials.' },
      ],
    },
    {
      name: 'CREATOR',
      channels: [
        { name: 'creator-showcase', kind: 'forum', topic: 'Share videos, streams, art, and mods.' },
        { name: 'live-alerts', kind: 'announcement', topic: 'Go-live notifications for community creators.' },
        { name: 'collab-lounge', kind: 'text', topic: 'Connect with editors, artists, and co-streamers.' },
      ],
    },
    {
      name: 'VOICE',
      channels: [
        { name: 'Lobby', kind: 'voice', topic: 'Open voice lounge.' },
        { name: 'Squad Room 1', kind: 'voice', userLimit: 5 },
        { name: 'Squad Room 2', kind: 'voice', userLimit: 5 },
        { name: 'Ranked Comms', kind: 'voice', userLimit: 5 },
        { name: 'Community Stage', kind: 'stage', topic: 'Town halls, watch parties, and Q&As.' },
        { name: 'AFK', kind: 'voice' },
      ],
    },
    {
      name: 'SUPPORT',
      channels: [
        { name: 'help-desk', kind: 'forum', topic: 'Ask questions and browse resolved answers.' },
        { name: 'open-ticket', kind: 'text', topic: 'Reach staff privately for support or appeals.' },
        { name: 'bug-reports', kind: 'forum', topic: 'Report issues with reproducible steps.' },
      ],
    },
    {
      name: 'STAFF',
      channels: [
        { name: 'staff-chat', kind: 'text', topic: 'Private staff coordination.', isPrivate: true },
        { name: 'mod-logs', kind: 'text', topic: 'Moderation and audit tracking.', isPrivate: true },
        { name: 'reports-queue', kind: 'text', topic: 'Escalations and member reports.', isPrivate: true },
        { name: 'Staff Voice', kind: 'voice', isPrivate: true },
      ],
    },
  ],
};

function sanitizeChannelName(name: string, kind: ManagedChannelKind): string {
  const trimmed = name.trim();
  if (!trimmed) return 'channel';
  if (kind === 'voice' || kind === 'stage') return trimmed.slice(0, 80);
  // Preserve Unicode, fancy fonts, non-ASCII scripts & emojis — only collapse whitespace/leading-trailing dashes.
  return trimmed.replace(/\s+/g, '-').slice(0, 80) || 'channel';
}

/**
 * Creates a brand-new server via `create_server_with_defaults`, replaces the starter layout
 * with the selected template (built-in `gaming-community` / `default` OR a `server_templates`
 * DB row UUID/code), creates roles, categories, channels (including `stage`), and applies
 * private `@everyone` VIEW_CHANNEL deny overrides on private Staff channels.
 */
export async function applyTemplateToNewServer(name: string, templateId: string): Promise<string> {
  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Server name is required.');

  let template: ServerTemplateDefinition = DEFAULT_GAMING_COMMUNITY_TEMPLATE;

  if (templateId && templateId !== 'default' && templateId !== 'gaming-community') {
    const query = isUuid(templateId)
      ? sb.from('server_templates').select('name,description,serialized_state').eq('id', templateId).maybeSingle()
      : sb.from('server_templates').select('name,description,serialized_state').eq('code', templateId).maybeSingle();
    const { data: tplRow } = await query;
    if (tplRow) {
      const state = (tplRow.serialized_state ?? {}) as {
        channels?: { category?: string; name?: string; kind?: string; topic?: string; isPrivate?: boolean; userLimit?: number; slowmodeSeconds?: number }[];
        roles?: { name?: string; color?: string; permissions?: string | number; isEveryone?: boolean }[];
      };
      const catBuckets = new Map<string, TemplateChannelDef[]>();
      for (const ch of state.channels ?? []) {
        const cat = (ch.category || 'CHANNELS').toUpperCase().slice(0, 48);
        const kind: ManagedChannelKind =
          ch.kind === 'voice' || ch.kind === 'announcement' || ch.kind === 'forum' || ch.kind === 'stage'
            ? ch.kind
            : 'text';
        const list = catBuckets.get(cat) ?? [];
        list.push({
          name: ch.name || 'channel',
          kind,
          topic: ch.topic || '',
          isPrivate: Boolean(ch.isPrivate),
          userLimit: ch.userLimit,
          slowmodeSeconds: ch.slowmodeSeconds,
        });
        catBuckets.set(cat, list);
      }
      if (catBuckets.size > 0) {
        template = {
          id: templateId,
          name: String(tplRow.name || cleanName),
          description: String(tplRow.description || ''),
          roles: (state.roles ?? [])
            .filter((r) => !r.isEveryone && r.name)
            .map((r) => ({
              name: String(r.name),
              colorHex: r.color || '#4F7DF3',
              permissions: Number(r.permissions ?? 0) & ~Number(PERM.ADMINISTRATOR),
            })),
          categories: Array.from(catBuckets.entries()).map(([catName, chs]) => ({
            name: catName,
            channels: chs,
          })),
        };
      }
    }
  }

  const { data: createdId, error: rpcErr } = await sb.rpc('create_server_with_defaults', {
    p_name: cleanName,
    p_description: template.description.slice(0, 300),
  });
  if (rpcErr || typeof createdId !== 'string') {
    throw new Error(rpcErr?.message || 'Failed to create server.');
  }
  const serverId = createdId;

  // Fetch @everyone role so private channels can deny VIEW_CHANNEL
  const { data: everyoneRow } = await sb
    .from('roles')
    .select('id')
    .eq('server_id', serverId)
    .eq('is_default', true)
    .maybeSingle();
  const everyoneRoleId = everyoneRow?.id as string | undefined;

  // Remove starter channels & categories so template layout applies cleanly
  await sb.from('channels').delete().eq('server_id', serverId);
  await sb.from('categories').delete().eq('server_id', serverId);

  // Create template roles (non-default, position 1..N)
  const staffRoleIds: string[] = [];
  for (let i = 0; i < template.roles.length; i++) {
    const r = template.roles[i];
    const { data: roleRow } = await sb
      .from('roles')
      .insert({
        server_id: serverId,
        name: r.name.slice(0, 40),
        color_hex: /^#[0-9A-Fa-f]{6}$/.test(r.colorHex) ? r.colorHex : '#4F7DF3',
        position: template.roles.length - i,
        is_default: false,
        permissions: r.permissions,
      })
      .select('id')
      .single();
    if (roleRow?.id && r.canViewStaff) {
      staffRoleIds.push(roleRow.id as string);
    }
  }

  // Insert categories, channels, and private overrides
  for (let catIdx = 0; catIdx < template.categories.length; catIdx++) {
    const cat = template.categories[catIdx];
    const { data: catRow, error: catErr } = await sb
      .from('categories')
      .insert({ server_id: serverId, name: cat.name.slice(0, 48), position: catIdx })
      .select('id')
      .single();
    if (catErr || !catRow?.id) continue;

    const categoryId = catRow.id as string;
    const privateChannelIds: string[] = [];

    for (let chIdx = 0; chIdx < cat.channels.length; chIdx++) {
      const ch = cat.channels[chIdx];
      const { data: chRow } = await sb
        .from('channels')
        .insert({
          server_id: serverId,
          category_id: categoryId,
          kind: ch.kind,
          name: sanitizeChannelName(ch.name, ch.kind),
          topic: (ch.topic || '').slice(0, 300),
          position: chIdx,
          user_limit: Math.max(0, Math.min(99, ch.userLimit ?? 0)),
          slowmode_seconds: Math.max(0, Math.min(21600, ch.slowmodeSeconds ?? 0)),
        })
        .select('id')
        .single();
      if (chRow?.id && ch.isPrivate) {
        privateChannelIds.push(chRow.id as string);
      }
    }

    if (privateChannelIds.length > 0 && everyoneRoleId) {
      const overrides = privateChannelIds.flatMap((chId) => [
        {
          channel_id: chId,
          target_type: 'role',
          target_id: everyoneRoleId,
          allow_bits: 0,
          deny_bits: Number(PERM.VIEW_CHANNEL),
        },
        ...staffRoleIds.map((rid) => ({
          channel_id: chId,
          target_type: 'role',
          target_id: rid,
          allow_bits: Number(PERM.VIEW_CHANNEL),
          deny_bits: 0,
        })),
      ]);
      await sb.from('channel_permission_overrides').upsert(overrides, {
        onConflict: 'channel_id,target_type,target_id',
      });
    }
  }

  return serverId;
}

/* ============================ LOCAL NSFW FLAG STORE ============================ */
// public.channels has no `is_nsfw` DB column in migrations 0001-0013; stored locally to avoid 42703 errors.
const NSFW_STORAGE_KEY = 'lc.channel_nsfw.v1';

function readNsfwMap(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(NSFW_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, boolean>;
  } catch {
    return {};
  }
}

function writeNsfwFlag(channelId: string, value: boolean) {
  try {
    const map = readNsfwMap();
    if (value) map[channelId] = true;
    else delete map[channelId];
    localStorage.setItem(NSFW_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

/* ============================ COMPONENT TYPES ============================ */

interface CategoryRow {
  id: string;
  server_id: string;
  name: string;
  position: number;
}

interface ChannelRow {
  id: string;
  server_id: string;
  category_id: string | null;
  kind: ManagedChannelKind;
  name: string;
  topic: string;
  position: number;
  user_limit: number;
  slowmode_seconds: number;
  is_archived: boolean;
}

interface RoleRow {
  id: string;
  name: string;
  color_hex: string;
  position: number;
  is_default: boolean;
}

interface MemberLite {
  user_id: string;
  display_name: string;
  username: string;
}

interface OverrideRow {
  id?: string;
  channel_id: string;
  target_type: 'role' | 'member';
  target_id: string;
  allow_bits: bigint;
  deny_bits: bigint;
}

type DragState =
  | { kind: 'category'; id: string }
  | { kind: 'channel'; id: string; fromCategoryId: string | null };

type DropHint =
  | { type: 'category'; id: string }
  | { type: 'cat-bucket'; categoryId: string | null }
  | { type: 'channel'; id: string; categoryId: string | null };

const SLOWMODE_PRESETS = [
  { label: 'Off', seconds: 0 },
  { label: '5s', seconds: 5 },
  { label: '15s', seconds: 15 },
  { label: '30s', seconds: 30 },
  { label: '1m', seconds: 60 },
  { label: '5m', seconds: 300 },
  { label: '1h', seconds: 3600 },
  { label: '6h', seconds: 21600 },
];

const CHANNEL_PERM_ITEMS = PERM_LABELS.filter(
  (p) =>
    p.key !== 'ADMINISTRATOR' &&
    p.key !== 'MANAGE_SERVER' &&
    p.key !== 'MANAGE_ROLES' &&
    p.key !== 'KICK_MEMBERS' &&
    p.key !== 'BAN_MEMBERS' &&
    p.key !== 'TIMEOUT_MEMBERS' &&
    p.key !== 'VIEW_AUDIT_LOG' &&
    p.key !== 'MANAGE_EMOJIS',
);

const KIND_META: Record<ManagedChannelKind, { label: string; icon: typeof Hash }> = {
  text: { label: 'Text', icon: Hash },
  voice: { label: 'Voice', icon: Volume2 },
  announcement: { label: 'Announcement', icon: Megaphone },
  forum: { label: 'Forum', icon: MessageSquare },
  stage: { label: 'Stage', icon: Radio },
  wiki: { label: 'Wiki / Notes', icon: BookOpen },
};

function safeBigInt(val: unknown): bigint {
  try {
    return BigInt(String(val ?? '0'));
  } catch {
    return 0n;
  }
}

export function ChannelManagerPanel({ serverId, onChanged }: ChannelManagerPanelProps) {
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [members, setMembers] = useState<MemberLite[]>([]);
  const [overridesByChannel, setOverridesByChannel] = useState<Record<string, OverrideRow[]>>({});
  const [nsfwMap, setNsfwMap] = useState<Record<string, boolean>>(() => readNsfwMap());

  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Create forms
  const [newCatName, setNewCatName] = useState('');
  const [creatingCat, setCreatingCat] = useState(false);
  const [newChName, setNewChName] = useState('');
  const [newChKind, setNewChKind] = useState<ManagedChannelKind>('text');
  const [newChCatId, setNewChCatId] = useState<string>('');
  const [newChPrivate, setNewChPrivate] = useState(false);
  const [creatingCh, setCreatingCh] = useState(false);

  // Category inline rename
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');

  // Selected channel editor
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [editorTab, setEditorTab] = useState<'settings' | 'permissions'>('settings');
  const [draftName, setDraftName] = useState('');
  const [draftTopic, setDraftTopic] = useState('');
  const [draftKind, setDraftKind] = useState<ManagedChannelKind>('text');
  const [draftCatId, setDraftCatId] = useState<string>('');
  const [draftSlowmode, setDraftSlowmode] = useState(0);
  const [draftUserLimit, setDraftUserLimit] = useState(0);
  const [draftArchived, setDraftArchived] = useState(false);
  const [draftPrivate, setDraftPrivate] = useState(false);
  const [draftNsfw, setDraftNsfw] = useState(false);
  const [savingCh, setSavingCh] = useState(false);

  // Permission override editor
  const [selectedTarget, setSelectedTarget] = useState<{ type: 'role' | 'member'; id: string } | null>(null);
  const [addOverrideChoice, setAddOverrideChoice] = useState('');
  const [overrideDraft, setOverrideDraft] = useState<{ allow: bigint; deny: bigint }>({ allow: 0n, deny: 0n });
  const [savingOv, setSavingOv] = useState(false);
  const [syncConfirmOpen, setSyncConfirmOpen] = useState(false);

  // Delete confirms
  const [deleteCatTarget, setDeleteCatTarget] = useState<CategoryRow | null>(null);
  const [deleteChTarget, setDeleteChTarget] = useState<ChannelRow | null>(null);

  // Pointer-capture drag-and-drop state
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dropHint, setDropHint] = useState<DropHint | null>(null);
  const dropHintRef = useRef<DropHint | null>(null);
  const catRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const chRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const flash = (kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
  };

  const loadAll = useCallback(async (isRetry = false) => {
    const sb = getSupabase();
    if (!sb) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }
    if (!isUuid(serverId)) {
      setError('Select a synced server to manage categories and channels.');
      setLoading(false);
      return;
    }

    if (isRetry) setRetrying(true);
    else setLoading(true);
    setError(null);

    try {
      const [catRes, chRes, roleRes, memRes] = await Promise.all([
        sb
          .from('categories')
          .select('id,server_id,name,position')
          .eq('server_id', serverId)
          .order('position', { ascending: true }),
        sb
          .from('channels')
          .select('id,server_id,category_id,kind,name,topic,position,user_limit,slowmode_seconds,is_archived')
          .eq('server_id', serverId)
          .in('kind', ['text', 'voice', 'announcement', 'forum', 'stage'])
          .order('position', { ascending: true }),
        sb
          .from('roles')
          .select('id,name,color_hex,position,is_default')
          .eq('server_id', serverId)
          .order('position', { ascending: false }),
        sb.from('server_members').select('user_id').eq('server_id', serverId).limit(100),
      ]);

      if (catRes.error) throw new Error(catRes.error.message);
      if (chRes.error) throw new Error(chRes.error.message);
      if (roleRes.error) throw new Error(roleRes.error.message);

      const loadedCats = (catRes.data ?? []) as CategoryRow[];
      const loadedChs = (chRes.data ?? []) as ChannelRow[];
      const loadedRoles = (roleRes.data ?? []) as RoleRow[];

      setCategories(loadedCats);
      setChannels(loadedChs);
      setRoles(loadedRoles);

      const memIds = ((memRes.data ?? []) as { user_id: string }[]).map((m) => m.user_id);
      if (memIds.length > 0) {
        const { data: profs } = await sb
          .from('profiles')
          .select('id,display_name,username')
          .in('id', memIds);
        setMembers(
          ((profs ?? []) as { id: string; display_name: string; username: string }[]).map((p) => ({
            user_id: p.id,
            display_name: p.display_name || p.username,
            username: p.username,
          })),
        );
      } else {
        setMembers([]);
      }

      if (loadedChs.length > 0) {
        const chIds = loadedChs.map((c) => c.id);
        const { data: ovRows } = await sb
          .from('channel_permission_overrides')
          .select('id,channel_id,target_type,target_id,allow_bits,deny_bits')
          .in('channel_id', chIds);

        const grouped: Record<string, OverrideRow[]> = {};
        for (const r of (ovRows ?? []) as Record<string, unknown>[]) {
          const cid = r.channel_id as string;
          if (!grouped[cid]) grouped[cid] = [];
          grouped[cid].push({
            id: r.id as string,
            channel_id: cid,
            target_type: r.target_type as 'role' | 'member',
            target_id: r.target_id as string,
            allow_bits: safeBigInt(r.allow_bits),
            deny_bits: safeBigInt(r.deny_bits),
          });
        }
        setOverridesByChannel(grouped);
      } else {
        setOverridesByChannel({});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load server structure.');
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [serverId]);

  useEffect(() => {
    setSelectedChannelId(null);
    setSelectedTarget(null);
    setFeedback(null);
    void loadAll(false);
  }, [loadAll]);

  const everyoneRole = useMemo(() => roles.find((r) => r.is_default) ?? null, [roles]);
  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) ?? null,
    [channels, selectedChannelId],
  );

  // Sync draft form when selected channel changes
  useEffect(() => {
    if (!selectedChannel) return;
    setDraftName(selectedChannel.name);
    setDraftTopic(selectedChannel.topic || '');
    setDraftKind(selectedChannel.kind);
    setDraftCatId(selectedChannel.category_id || '');
    setDraftSlowmode(selectedChannel.slowmode_seconds ?? 0);
    setDraftUserLimit(selectedChannel.user_limit ?? 0);
    setDraftArchived(Boolean(selectedChannel.is_archived));
    setDraftNsfw(Boolean(nsfwMap[selectedChannel.id]));

    const chOvs = overridesByChannel[selectedChannel.id] ?? [];
    const evOv = everyoneRole
      ? chOvs.find((o) => o.target_type === 'role' && o.target_id === everyoneRole.id)
      : undefined;
    setDraftPrivate(Boolean(evOv && (evOv.deny_bits & PERM.VIEW_CHANNEL) !== 0n));

    if (!selectedTarget) {
      if (everyoneRole) setSelectedTarget({ type: 'role', id: everyoneRole.id });
      else if (roles[0]) setSelectedTarget({ type: 'role', id: roles[0].id });
    }
  }, [selectedChannel?.id, everyoneRole?.id]);

  // Keep permission override draft synced with selected target
  useEffect(() => {
    if (!selectedChannelId || !selectedTarget) {
      setOverrideDraft({ allow: 0n, deny: 0n });
      return;
    }
    const existing = (overridesByChannel[selectedChannelId] ?? []).find(
      (o) => o.target_type === selectedTarget.type && o.target_id === selectedTarget.id,
    );
    setOverrideDraft({
      allow: existing?.allow_bits ?? 0n,
      deny: existing?.deny_bits ?? 0n,
    });
  }, [selectedChannelId, selectedTarget?.type, selectedTarget?.id, overridesByChannel]);

  const channelsByCategory = useCallback(
    (catId: string | null) =>
      channels
        .filter((c) => (c.category_id ?? null) === catId)
        .sort((a, b) => a.position - b.position),
    [channels],
  );

  const isChannelPrivate = (chId: string) => {
    if (!everyoneRole) return false;
    const ov = (overridesByChannel[chId] ?? []).find(
      (o) => o.target_type === 'role' && o.target_id === everyoneRole.id,
    );
    return Boolean(ov && (ov.deny_bits & PERM.VIEW_CHANNEL) !== 0n);
  };

  /* ============================ CATEGORY CRUD & REORDER ============================ */

  const commitCategoryReorder = useCallback(
    async (ordered: CategoryRow[]) => {
      const sb = getSupabase();
      if (!sb || ordered.length === 0) return;
      const prev = categories;
      setCategories(ordered.map((c, idx) => ({ ...c, position: idx })));

      const { error: rpcErr } = await sb.rpc('reorder_server_categories', {
        p_server_id: serverId,
        p_category_ids: ordered.map((c) => c.id),
      });
      if (rpcErr) {
        setCategories(prev);
        flash('err', `Could not reorder categories: ${rpcErr.message}`);
        return;
      }
      flash('ok', 'Category order saved.');
      onChanged?.();
    },
    [categories, serverId, onChanged],
  );

  const moveCategoryArrow = (catId: string, dir: 'up' | 'down') => {
    const idx = categories.findIndex((c) => c.id === catId);
    if (idx < 0) return;
    const target = dir === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= categories.length) return;
    const copy = [...categories];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    void commitCategoryReorder(copy);
  };

  const handleCreateCategory = async () => {
    const sb = getSupabase();
    const name = newCatName.trim();
    if (!sb || !name) return;
    setCreatingCat(true);
    const { data, error: insErr } = await sb
      .from('categories')
      .insert({ server_id: serverId, name: name.slice(0, 48), position: categories.length })
      .select('id,server_id,name,position')
      .single();
    setCreatingCat(false);
    if (insErr || !data) {
      flash('err', insErr?.message || 'Requires MANAGE_CHANNELS permission.');
      return;
    }
    setCategories((prev) => [...prev, data as CategoryRow]);
    setNewCatName('');
    flash('ok', `Created category "${name}".`);
    onChanged?.();
  };

  const handleRenameCategory = async (cat: CategoryRow) => {
    const sb = getSupabase();
    const name = editingCatName.trim();
    setEditingCatId(null);
    if (!sb || !name || name === cat.name) return;
    const { error: updErr } = await sb
      .from('categories')
      .update({ name: name.slice(0, 48) })
      .eq('id', cat.id);
    if (updErr) {
      flash('err', updErr.message);
      return;
    }
    setCategories((prev) => prev.map((c) => (c.id === cat.id ? { ...c, name: name.slice(0, 48) } : c)));
    onChanged?.();
  };

  const handleDeleteCategory = async () => {
    if (!deleteCatTarget) return;
    const sb = getSupabase();
    if (!sb) return;
    const { error: delErr } = await sb.from('categories').delete().eq('id', deleteCatTarget.id);
    if (delErr) {
      flash('err', delErr.message);
      return;
    }
    const removedId = deleteCatTarget.id;
    setCategories((prev) => prev.filter((c) => c.id !== removedId));
    setChannels((prev) => prev.map((ch) => (ch.category_id === removedId ? { ...ch, category_id: null } : ch)));
    setDeleteCatTarget(null);
    flash('ok', 'Category deleted. Its channels are now uncategorized.');
    onChanged?.();
  };

  /* ============================ CHANNEL CRUD & REORDER ============================ */

  const commitChannelReorder = useCallback(
    async (
      movingId: string,
      fromCategoryId: string | null,
      toCategoryId: string | null,
      beforeChannelId: string | null,
    ) => {
      const sb = getSupabase();
      if (!sb) return;

      const moving = channels.find((c) => c.id === movingId);
      if (!moving) return;

      const prevChannels = channels;

      const targetBase = channels
        .filter((c) => (c.category_id ?? null) === toCategoryId && c.id !== movingId)
        .sort((a, b) => a.position - b.position);

      let insertIdx = targetBase.length;
      if (beforeChannelId) {
        const idx = targetBase.findIndex((c) => c.id === beforeChannelId);
        if (idx >= 0) insertIdx = idx;
      }

      const nextTargetList = [
        ...targetBase.slice(0, insertIdx),
        { ...moving, category_id: toCategoryId },
        ...targetBase.slice(insertIdx),
      ];

      const nextSourceList =
        fromCategoryId !== toCategoryId
          ? channels
              .filter((c) => (c.category_id ?? null) === fromCategoryId && c.id !== movingId)
              .sort((a, b) => a.position - b.position)
          : [];

      // Optimistic state update
      const updatedMap = new Map<string, { category_id: string | null; position: number }>();
      nextTargetList.forEach((c, idx) => updatedMap.set(c.id, { category_id: toCategoryId, position: idx }));
      nextSourceList.forEach((c, idx) => updatedMap.set(c.id, { category_id: fromCategoryId, position: idx }));

      setChannels((prev) =>
        prev.map((c) => {
          const patch = updatedMap.get(c.id);
          return patch ? { ...c, ...patch } : c;
        }),
      );

      const { error: targetErr } = await sb.rpc('reorder_server_channels', {
        p_server_id: serverId,
        p_channel_ids: nextTargetList.map((c) => c.id),
        p_category_id: toCategoryId,
        p_assign_category: true,
      });

      if (targetErr) {
        setChannels(prevChannels);
        flash('err', `Could not reorder channel: ${targetErr.message}`);
        return;
      }

      if (fromCategoryId !== toCategoryId && nextSourceList.length > 0) {
        await sb.rpc('reorder_server_channels', {
          p_server_id: serverId,
          p_channel_ids: nextSourceList.map((c) => c.id),
          p_category_id: fromCategoryId,
          p_assign_category: true,
        });
      }

      flash('ok', 'Channel order saved.');
      onChanged?.();
    },
    [channels, serverId, onChanged],
  );

  const moveChannelArrow = (ch: ChannelRow, dir: 'up' | 'down') => {
    const siblings = channelsByCategory(ch.category_id);
    const idx = siblings.findIndex((x) => x.id === ch.id);
    if (idx < 0) return;
    const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= siblings.length) return;
    const beforeId = dir === 'up' ? siblings[swapIdx].id : (siblings[swapIdx + 1]?.id ?? null);
    void commitChannelReorder(ch.id, ch.category_id, ch.category_id, beforeId);
  };

  const handleCreateChannel = async () => {
    const sb = getSupabase();
    const raw = newChName.trim();
    if (!sb || !raw) return;
    setCreatingCh(true);
    const catId = newChCatId || null;
    const siblings = channelsByCategory(catId);

    const { data, error: insErr } = await sb
      .from('channels')
      .insert({
        server_id: serverId,
        category_id: catId,
        kind: newChKind,
        name: sanitizeChannelName(raw, newChKind),
        topic: '',
        position: siblings.length,
        user_limit: 0,
        slowmode_seconds: 0,
      })
      .select('id,server_id,category_id,kind,name,topic,position,user_limit,slowmode_seconds,is_archived')
      .single();

    if (insErr || !data) {
      setCreatingCh(false);
      flash('err', insErr?.message || 'Requires MANAGE_CHANNELS permission.');
      return;
    }

    const created = data as ChannelRow;
    if (newChPrivate && everyoneRole) {
      const { error: ovErr } = await sb.from('channel_permission_overrides').upsert(
        {
          channel_id: created.id,
          target_type: 'role',
          target_id: everyoneRole.id,
          allow_bits: 0,
          deny_bits: Number(PERM.VIEW_CHANNEL),
        },
        { onConflict: 'channel_id,target_type,target_id' },
      );
      if (!ovErr) {
        setOverridesByChannel((prev) => ({
          ...prev,
          [created.id]: [
            {
              channel_id: created.id,
              target_type: 'role',
              target_id: everyoneRole.id,
              allow_bits: 0n,
              deny_bits: PERM.VIEW_CHANNEL,
            },
          ],
        }));
      }
    }

    setChannels((prev) => [...prev, created]);
    setSelectedChannelId(created.id);
    setNewChName('');
    setNewChPrivate(false);
    setCreatingCh(false);
    flash('ok', `Created #${created.name}.`);
    onChanged?.();
  };

  const handleSaveChannelSettings = async () => {
    if (!selectedChannel) return;
    const sb = getSupabase();
    if (!sb) return;

    const cleanName = sanitizeChannelName(draftName, draftKind);
    const slowmode = Math.max(0, Math.min(21600, Math.round(Number(draftSlowmode) || 0)));
    const userLimit = Math.max(0, Math.min(99, Math.round(Number(draftUserLimit) || 0)));
    const catId = draftCatId || null;

    setSavingCh(true);
    try {
      const { error: updErr } = await sb
        .from('channels')
        .update({
          name: cleanName,
          topic: draftTopic.trim().slice(0, 300),
          kind: draftKind,
          category_id: catId,
          slowmode_seconds: slowmode,
          user_limit: draftKind === 'voice' || draftKind === 'stage' ? userLimit : 0,
          is_archived: draftArchived,
        })
        .eq('id', selectedChannel.id);

      if (updErr) throw new Error(updErr.message);

      // Update @everyone VIEW_CHANNEL deny bit for Private Channel toggle
      if (everyoneRole) {
        const existing = (overridesByChannel[selectedChannel.id] ?? []).find(
          (o) => o.target_type === 'role' && o.target_id === everyoneRole.id,
        );
        const curAllow = existing?.allow_bits ?? 0n;
        const curDeny = existing?.deny_bits ?? 0n;
        const wasPrivate = (curDeny & PERM.VIEW_CHANNEL) !== 0n;

        if (draftPrivate !== wasPrivate) {
          const nextDeny = draftPrivate ? curDeny | PERM.VIEW_CHANNEL : curDeny & ~PERM.VIEW_CHANNEL;
          const nextAllow = draftPrivate ? curAllow & ~PERM.VIEW_CHANNEL : curAllow;
          if (nextAllow === 0n && nextDeny === 0n) {
            await sb
              .from('channel_permission_overrides')
              .delete()
              .eq('channel_id', selectedChannel.id)
              .eq('target_type', 'role')
              .eq('target_id', everyoneRole.id);
          } else {
            const { error: ovErr } = await sb.from('channel_permission_overrides').upsert(
              {
                channel_id: selectedChannel.id,
                target_type: 'role',
                target_id: everyoneRole.id,
                allow_bits: Number(nextAllow),
                deny_bits: Number(nextDeny),
              },
              { onConflict: 'channel_id,target_type,target_id' },
            );
            if (ovErr) flash('err', `Channel saved, but privacy override failed: ${ovErr.message}`);
          }
          setOverridesByChannel((prev) => {
            const rest = (prev[selectedChannel.id] ?? []).filter(
              (o) => !(o.target_type === 'role' && o.target_id === everyoneRole.id),
            );
            if (nextAllow === 0n && nextDeny === 0n) return { ...prev, [selectedChannel.id]: rest };
            return {
              ...prev,
              [selectedChannel.id]: [
                ...rest,
                {
                  channel_id: selectedChannel.id,
                  target_type: 'role',
                  target_id: everyoneRole.id,
                  allow_bits: nextAllow,
                  deny_bits: nextDeny,
                },
              ],
            };
          });
        }
      }

      // Persist local NSFW flag safely (public.channels has no is_nsfw column yet)
      writeNsfwFlag(selectedChannel.id, draftNsfw);
      setNsfwMap((prev) => ({ ...prev, [selectedChannel.id]: draftNsfw }));

      setChannels((prev) =>
        prev.map((c) =>
          c.id === selectedChannel.id
            ? {
                ...c,
                name: cleanName,
                topic: draftTopic.trim().slice(0, 300),
                kind: draftKind,
                category_id: catId,
                slowmode_seconds: slowmode,
                user_limit: draftKind === 'voice' || draftKind === 'stage' ? userLimit : 0,
                is_archived: draftArchived,
              }
            : c,
        ),
      );
      flash('ok', `Saved #${cleanName}.`);
      onChanged?.();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save channel settings.');
    } finally {
      setSavingCh(false);
    }
  };

  const handleDeleteChannel = async () => {
    if (!deleteChTarget) return;
    const sb = getSupabase();
    if (!sb) return;
    const { error: delErr } = await sb.from('channels').delete().eq('id', deleteChTarget.id);
    if (delErr) {
      flash('err', delErr.message);
      return;
    }
    setChannels((prev) => prev.filter((c) => c.id !== deleteChTarget.id));
    if (selectedChannelId === deleteChTarget.id) setSelectedChannelId(null);
    setDeleteChTarget(null);
    flash('ok', 'Channel deleted.');
    onChanged?.();
  };

  /* ============================ PERMISSION OVERRIDES ============================ */

  const setTriState = (bit: bigint, state: 'deny' | 'inherit' | 'allow') => {
    setOverrideDraft((prev) => {
      let allow = prev.allow & ~bit;
      let deny = prev.deny & ~bit;
      if (state === 'allow') allow |= bit;
      else if (state === 'deny') deny |= bit;
      return { allow, deny };
    });
  };

  const handleSaveOverride = async () => {
    if (!selectedChannel || !selectedTarget) return;
    const sb = getSupabase();
    if (!sb) return;
    setSavingOv(true);
    try {
      const { allow, deny } = overrideDraft;
      if (allow === 0n && deny === 0n) {
        const { error: delErr } = await sb
          .from('channel_permission_overrides')
          .delete()
          .eq('channel_id', selectedChannel.id)
          .eq('target_type', selectedTarget.type)
          .eq('target_id', selectedTarget.id);
        if (delErr) throw new Error(delErr.message);
      } else {
        const { error: upErr } = await sb.from('channel_permission_overrides').upsert(
          {
            channel_id: selectedChannel.id,
            target_type: selectedTarget.type,
            target_id: selectedTarget.id,
            allow_bits: Number(allow),
            deny_bits: Number(deny),
          },
          { onConflict: 'channel_id,target_type,target_id' },
        );
        if (upErr) throw new Error(upErr.message);
      }

      setOverridesByChannel((prev) => {
        const rest = (prev[selectedChannel.id] ?? []).filter(
          (o) => !(o.target_type === selectedTarget.type && o.target_id === selectedTarget.id),
        );
        if (allow === 0n && deny === 0n) return { ...prev, [selectedChannel.id]: rest };
        return {
          ...prev,
          [selectedChannel.id]: [
            ...rest,
            {
              channel_id: selectedChannel.id,
              target_type: selectedTarget.type,
              target_id: selectedTarget.id,
              allow_bits: allow,
              deny_bits: deny,
            },
          ],
        };
      });
      flash('ok', 'Permission overrides saved.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Requires MANAGE_ROLES permission.');
    } finally {
      setSavingOv(false);
    }
  };

  const handleSyncWithCategory = async () => {
    if (!selectedChannel) return;
    const sb = getSupabase();
    if (!sb) return;
    setSyncConfirmOpen(false);
    setSavingOv(true);
    try {
      const siblings = channelsByCategory(selectedChannel.category_id).filter(
        (c) => c.id !== selectedChannel.id,
      );
      const sourceSibling = siblings.find((s) => (overridesByChannel[s.id]?.length ?? 0) > 0);
      const sourceOvs = sourceSibling ? overridesByChannel[sourceSibling.id] ?? [] : [];

      const { error: delErr } = await sb
        .from('channel_permission_overrides')
        .delete()
        .eq('channel_id', selectedChannel.id);
      if (delErr) throw new Error(delErr.message);

      if (sourceOvs.length > 0) {
        const rows = sourceOvs.map((o) => ({
          channel_id: selectedChannel.id,
          target_type: o.target_type,
          target_id: o.target_id,
          allow_bits: Number(o.allow_bits),
          deny_bits: Number(o.deny_bits),
        }));
        const { error: insErr } = await sb.from('channel_permission_overrides').insert(rows);
        if (insErr) throw new Error(insErr.message);
      }

      setOverridesByChannel((prev) => ({
        ...prev,
        [selectedChannel.id]: sourceOvs.map((o) => ({ ...o, channel_id: selectedChannel.id })),
      }));
      flash(
        'ok',
        sourceSibling
          ? `Synced overrides from #${sourceSibling.name}.`
          : 'Cleared overrides to inherit server defaults.',
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not sync overrides.');
    } finally {
      setSavingOv(false);
    }
  };

  /* ============================ POINTER-CAPTURE DND ============================ */

  useEffect(() => {
    if (!dragState) return;

    const onMove = (e: PointerEvent) => {
      let nextHint: DropHint | null = null;

      if (dragState.kind === 'category') {
        let bestId: string | null = null;
        let bestDist = Infinity;
        for (const cat of categories) {
          if (cat.id === dragState.id) continue;
          const el = catRefs.current[cat.id];
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          const dist = Math.abs(e.clientY - (rect.top + rect.height / 2));
          if (dist < bestDist && dist < rect.height + 40) {
            bestDist = dist;
            bestId = cat.id;
          }
        }
        if (bestId) nextHint = { type: 'category', id: bestId };
      } else {
        // Channel drag: check channels first, then category headers (move into bucket)
        let bestCh: { id: string; catId: string | null; dist: number } | null = null;
        for (const ch of channels) {
          if (ch.id === dragState.id) continue;
          const el = chRefs.current[ch.id];
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (e.clientY >= rect.top - 4 && e.clientY <= rect.bottom + 4) {
            const dist = Math.abs(e.clientY - (rect.top + rect.height / 2));
            if (!bestCh || dist < bestCh.dist) {
              bestCh = { id: ch.id, catId: ch.category_id, dist };
            }
          }
        }

        if (bestCh) {
          nextHint = { type: 'channel', id: bestCh.id, categoryId: bestCh.catId };
        } else {
          for (const cat of categories) {
            const el = catRefs.current[cat.id];
            if (!el) continue;
            const rect = el.getBoundingClientRect();
            if (e.clientY >= rect.top - 4 && e.clientY <= rect.bottom + 4) {
              nextHint = { type: 'cat-bucket', categoryId: cat.id };
              break;
            }
          }
        }
      }

      dropHintRef.current = nextHint;
      setDropHint(nextHint);
    };

    const onUp = () => {
      const src = dragState;
      const hint = dropHintRef.current;
      dropHintRef.current = null;
      setDragState(null);
      setDropHint(null);
      if (!hint) return;

      if (src.kind === 'category' && hint.type === 'category' && hint.id !== src.id) {
        const fromIdx = categories.findIndex((c) => c.id === src.id);
        const toIdx = categories.findIndex((c) => c.id === hint.id);
        if (fromIdx < 0 || toIdx < 0) return;
        const copy = [...categories];
        const [moved] = copy.splice(fromIdx, 1);
        copy.splice(toIdx, 0, moved);
        void commitCategoryReorder(copy);
      } else if (src.kind === 'channel') {
        if (hint.type === 'channel') {
          void commitChannelReorder(src.id, src.fromCategoryId, hint.categoryId, hint.id);
        } else if (hint.type === 'cat-bucket') {
          void commitChannelReorder(src.id, src.fromCategoryId, hint.categoryId, null);
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragState, categories, channels, commitCategoryReorder, commitChannelReorder]);

  const startDrag = (e: React.PointerEvent<HTMLElement>, state: DragState) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
    setDragState(state);
  };

  const inputStyle = {
    backgroundColor: 'var(--surface-1)',
    border: '1px solid var(--border-default)',
    color: 'var(--text-primary)',
  };

  const targetLabel = (type: 'role' | 'member', id: string) => {
    if (type === 'role') return roles.find((r) => r.id === id)?.name || 'Role';
    const m = members.find((x) => x.user_id === id);
    return m ? m.display_name : 'Member';
  };

  if (loading) {
    return (
      <div className="space-y-3 p-2">
        <SkeletonRow />
        <SkeletonRow />
        <SkeletonRow />
      </div>
    );
  }

  if (error) {
    return (
      <ErrorRetryCard
        title="Could not load channels"
        message={error}
        retrying={retrying}
        onRetry={() => void loadAll(true)}
      />
    );
  }

  const uncategorized = channelsByCategory(null);
  const currentChannelOverrides = selectedChannel ? overridesByChannel[selectedChannel.id] ?? [] : [];

  return (
    <div className="space-y-4" style={{ color: 'var(--text-primary)' }}>
      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className="flex items-center justify-between gap-2 px-3 py-2 rounded-[9px] text-[12.5px]"
          style={{
            backgroundColor: feedback.kind === 'err' ? 'rgba(218, 55, 60, 0.12)' : 'rgba(35, 165, 89, 0.14)',
            border: `1px solid ${feedback.kind === 'err' ? 'rgba(218, 55, 60, 0.30)' : 'rgba(35, 165, 89, 0.32)'}`,
            color: feedback.kind === 'err' ? 'var(--status-dnd)' : 'var(--status-online)',
          }}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notice"
            className="cursor-pointer opacity-80 hover:opacity-100"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Quick Create Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div
          className="p-3 rounded-[11px] space-y-2"
          style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
        >
          <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            <FolderPlus size={14} strokeWidth={1.75} />
            <span>New Category</span>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newCatName}
              maxLength={48}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="e.g. TOURNAMENTS"
              className="flex-1 h-8 px-2.5 rounded-[7px] text-[12.5px]"
              style={inputStyle}
            />
            <button
              type="button"
              disabled={creatingCat || !newCatName.trim()}
              onClick={() => void handleCreateCategory()}
              className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer disabled:opacity-45 shrink-0"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Add
            </button>
          </div>
        </div>

        <div
          className="p-3 rounded-[11px] space-y-2"
          style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
              <Plus size={14} strokeWidth={1.75} />
              <span>New Channel</span>
            </span>
            <label className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <Lock size={11} />
              <span>Private</span>
              <LcSwitch checked={newChPrivate} onCheckedChange={setNewChPrivate} ariaLabel="Create private channel" />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newChName}
              maxLength={80}
              onChange={(e) => setNewChName(e.target.value)}
              placeholder="channel-name"
              className="flex-1 min-w-[120px] h-8 px-2.5 rounded-[7px] text-[12.5px]"
              style={inputStyle}
            />
            <select
              value={newChKind}
              onChange={(e) => setNewChKind(e.target.value as ManagedChannelKind)}
              className="h-8 px-2 rounded-[7px] text-[12px]"
              style={inputStyle}
            >
              <option value="text">Text</option>
              <option value="voice">Voice</option>
              <option value="announcement">Announcement</option>
              <option value="forum">Forum</option>
              <option value="stage">Stage</option>
            </select>
            <select
              value={newChCatId}
              onChange={(e) => setNewChCatId(e.target.value)}
              className="h-8 px-2 rounded-[7px] text-[12px] max-w-[140px]"
              style={inputStyle}
            >
              <option value="">Uncategorized</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={creatingCh || !newChName.trim()}
              onClick={() => void handleCreateChannel()}
              className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer disabled:opacity-45 shrink-0"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Create
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Tree (Drag-and-Drop) + Selected Channel Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-4 items-start">
        {/* Left: Categories & Channels Tree */}
        <div
          className="rounded-[12px] p-2.5 space-y-2 select-none"
          style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between px-1 pb-1">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
              Drag handles to reorder
            </span>
            <button
              type="button"
              onClick={() => void loadAll(true)}
              aria-label="Refresh structure"
              className="w-6 h-6 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <RefreshCw size={12} className={retrying ? 'animate-spin' : undefined} />
            </button>
          </div>

          {categories.length === 0 && uncategorized.length === 0 ? (
            <EmptyState
              compact
              icon={<Hash size={18} />}
              title="No channels yet"
              description="Create a category or channel above."
            />
          ) : (
            <>
              {/* Uncategorized bucket */}
              {uncategorized.length > 0 && (
                <div className="space-y-1">
                  <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    Uncategorized
                  </div>
                  {uncategorized.map((ch, idx) => {
                    const Icon = KIND_META[ch.kind].icon;
                    const active = selectedChannelId === ch.id;
                    const isDrop = dropHint?.type === 'channel' && dropHint.id === ch.id;
                    const isPrivate = isChannelPrivate(ch.id);
                    return (
                      <div
                        key={ch.id}
                        ref={(el) => { chRefs.current[ch.id] = el; }}
                        onClick={() => setSelectedChannelId(ch.id)}
                        className="flex items-center gap-1.5 px-1.5 h-8 rounded-[7px] cursor-pointer"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                          border: `1px solid ${isDrop ? 'var(--accent)' : active ? 'var(--accent)' : 'transparent'}`,
                          opacity: dragState?.kind === 'channel' && dragState.id === ch.id ? 0.45 : 1,
                        }}
                      >
                        <button
                          type="button"
                          onPointerDown={(e) => startDrag(e, { kind: 'channel', id: ch.id, fromCategoryId: null })}
                          aria-label={`Drag ${ch.name}`}
                          className="cursor-grab active:cursor-grabbing p-0.5 shrink-0 touch-none"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <GripVertical size={13} />
                        </button>
                        <Icon size={13} style={{ color: 'var(--text-muted)' }} />
                        <span className="text-[12.5px] truncate flex-1">{ch.name}</span>
                        {isPrivate && <Lock size={11} style={{ color: 'var(--accent-warm)' }} />}
                        <div className="flex items-center shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={(e) => { e.stopPropagation(); moveChannelArrow(ch, 'up'); }}
                            aria-label="Move channel up"
                            className="p-0.5 disabled:opacity-25 cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <ArrowUp size={11} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === uncategorized.length - 1}
                            onClick={(e) => { e.stopPropagation(); moveChannelArrow(ch, 'down'); }}
                            aria-label="Move channel down"
                            className="p-0.5 disabled:opacity-25 cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <ArrowDown size={11} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Categorized lists */}
              {categories.map((cat, catIdx) => {
                const catChs = channelsByCategory(cat.id);
                const isCatDrop =
                  (dropHint?.type === 'category' && dropHint.id === cat.id) ||
                  (dropHint?.type === 'cat-bucket' && dropHint.categoryId === cat.id);

                return (
                  <div
                    key={cat.id}
                    className="space-y-1 rounded-[9px] p-1"
                    style={{
                      backgroundColor: isCatDrop ? 'var(--accent-soft)' : 'transparent',
                      border: `1px solid ${isCatDrop ? 'var(--accent)' : 'transparent'}`,
                      opacity: dragState?.kind === 'category' && dragState.id === cat.id ? 0.45 : 1,
                    }}
                  >
                    <div
                      ref={(el) => { catRefs.current[cat.id] = el; }}
                      className="flex items-center gap-1 px-1 h-7"
                    >
                      <button
                        type="button"
                        onPointerDown={(e) => startDrag(e, { kind: 'category', id: cat.id })}
                        aria-label={`Drag category ${cat.name}`}
                        className="cursor-grab active:cursor-grabbing p-0.5 shrink-0 touch-none"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <GripVertical size={13} />
                      </button>

                      {editingCatId === cat.id ? (
                        <div className="flex items-center gap-1 flex-1 min-w-0">
                          <input
                            type="text"
                            autoFocus
                            value={editingCatName}
                            maxLength={48}
                            onChange={(e) => setEditingCatName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleRenameCategory(cat);
                              if (e.key === 'Escape') setEditingCatId(null);
                            }}
                            onBlur={() => void handleRenameCategory(cat)}
                            className="h-6 px-1.5 rounded-[5px] text-[11px] font-semibold uppercase flex-1 min-w-0"
                            style={inputStyle}
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onDoubleClick={() => {
                            setEditingCatId(cat.id);
                            setEditingCatName(cat.name);
                          }}
                          title="Double-click to rename"
                          className="text-[11px] font-semibold uppercase tracking-[0.05em] truncate flex-1 text-left cursor-text"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {cat.name}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={catIdx === 0}
                        onClick={() => moveCategoryArrow(cat.id, 'up')}
                        aria-label={`Move ${cat.name} up`}
                        className="p-0.5 disabled:opacity-25 cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <ArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        disabled={catIdx === categories.length - 1}
                        onClick={() => moveCategoryArrow(cat.id, 'down')}
                        aria-label={`Move ${cat.name} down`}
                        className="p-0.5 disabled:opacity-25 cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <ArrowDown size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteCatTarget(cat)}
                        aria-label={`Delete category ${cat.name}`}
                        className="p-0.5 cursor-pointer hover:opacity-100 opacity-65"
                        style={{ color: 'var(--status-dnd)' }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>

                    <div className="space-y-1 pl-2">
                      {catChs.length === 0 ? (
                        <div className="text-[11px] px-2 py-1 italic" style={{ color: 'var(--text-muted)' }}>
                          Drop a channel here
                        </div>
                      ) : (
                        catChs.map((ch, idx) => {
                          const Icon = KIND_META[ch.kind].icon;
                          const active = selectedChannelId === ch.id;
                          const isDrop = dropHint?.type === 'channel' && dropHint.id === ch.id;
                          const isPrivate = isChannelPrivate(ch.id);

                          return (
                            <div
                              key={ch.id}
                              ref={(el) => { chRefs.current[ch.id] = el; }}
                              onClick={() => setSelectedChannelId(ch.id)}
                              className="flex items-center gap-1.5 px-1.5 h-8 rounded-[7px] cursor-pointer"
                              style={{
                                backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                                border: `1px solid ${isDrop ? 'var(--accent)' : active ? 'var(--accent)' : 'transparent'}`,
                                opacity: dragState?.kind === 'channel' && dragState.id === ch.id ? 0.45 : 1,
                              }}
                            >
                              <button
                                type="button"
                                onPointerDown={(e) => startDrag(e, { kind: 'channel', id: ch.id, fromCategoryId: cat.id })}
                                aria-label={`Drag channel ${ch.name}`}
                                className="cursor-grab active:cursor-grabbing p-0.5 shrink-0 touch-none"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <GripVertical size={13} />
                              </button>
                              <Icon size={13} style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }} />
                              <span className="text-[12.5px] truncate flex-1">{ch.name}</span>
                              {ch.is_archived && <Archive size={11} style={{ color: 'var(--text-muted)' }} />}
                              {nsfwMap[ch.id] && (
                                <span
                                  className="text-[9.5px] font-bold px-1 rounded-[3px]"
                                  style={{ backgroundColor: 'rgba(218, 55, 60, 0.16)', color: 'var(--status-dnd)' }}
                                >
                                  18+
                                </span>
                              )}
                              {isPrivate && <Lock size={11} style={{ color: 'var(--accent-warm)' }} />}
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={(e) => { e.stopPropagation(); moveChannelArrow(ch, 'up'); }}
                                aria-label="Move channel up"
                                className="p-0.5 disabled:opacity-25 cursor-pointer"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <ArrowUp size={11} />
                              </button>
                              <button
                                type="button"
                                disabled={idx === catChs.length - 1}
                                onClick={(e) => { e.stopPropagation(); moveChannelArrow(ch, 'down'); }}
                                aria-label="Move channel down"
                                className="p-0.5 disabled:opacity-25 cursor-pointer"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <ArrowDown size={11} />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>

        {/* Right: Channel Settings & Permission Overrides */}
        <div
          className="rounded-[12px] overflow-hidden"
          style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
        >
          {!selectedChannel ? (
            <EmptyState
              icon={<Shield size={20} strokeWidth={1.75} />}
              title="Select a channel"
              description="Click any channel on the left to edit its type, slowmode, privacy, voice limit, or permission overrides."
            />
          ) : (
            <div>
              {/* Editor Header */}
              <div
                className="px-4 py-2.5 flex items-center justify-between gap-2 flex-wrap"
                style={{ backgroundColor: 'var(--surface-2)', borderBottom: '1px solid var(--border-subtle)' }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {(() => {
                    const Icon = KIND_META[selectedChannel.kind].icon;
                    return <Icon size={15} style={{ color: 'var(--accent)' }} />;
                  })()}
                  <span className="text-[14px] font-semibold truncate">{selectedChannel.name}</span>
                  <span
                    className="text-[11px] px-2 py-0.5 rounded-full"
                    style={{ backgroundColor: 'var(--surface-4)', color: 'var(--text-secondary)' }}
                  >
                    {KIND_META[selectedChannel.kind].label}
                  </span>
                </div>

                <div
                  className="inline-flex rounded-[7px] p-0.5"
                  style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                >
                  {(['settings', 'permissions'] as const).map((t) => {
                    const active = editorTab === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setEditorTab(t)}
                        className="lc-press h-7 px-3 rounded-[5px] text-[12px] font-medium cursor-pointer"
                        style={{
                          backgroundColor: active ? 'var(--surface-4)' : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {t === 'settings' ? 'Settings' : 'Permissions'}
                      </button>
                    );
                  })}
                </div>
              </div>

              {editorTab === 'settings' ? (
                <div className="p-4 space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1 text-[12px]">
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Channel name</span>
                      <input
                        type="text"
                        maxLength={80}
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                        style={inputStyle}
                      />
                    </label>

                    <label className="block space-y-1 text-[12px]">
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Category</span>
                      <select
                        value={draftCatId}
                        onChange={(e) => setDraftCatId(e.target.value)}
                        className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                        style={inputStyle}
                      >
                        <option value="">Uncategorized</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="block space-y-1 text-[12px]">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Channel type</span>
                    <select
                      value={draftKind}
                      onChange={(e) => setDraftKind(e.target.value as ManagedChannelKind)}
                      className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                      style={inputStyle}
                    >
                      <option value="text">Text</option>
                      <option value="voice">Voice</option>
                      <option value="announcement">Announcement</option>
                      <option value="forum">Forum</option>
                      <option value="stage">Stage</option>
                    </select>
                  </label>

                  <label className="block space-y-1 text-[12px]">
                    <div className="flex justify-between">
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Topic</span>
                      <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {draftTopic.length}/300
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={300}
                      value={draftTopic}
                      onChange={(e) => setDraftTopic(e.target.value)}
                      placeholder="Describe what belongs in this channel"
                      className="w-full p-2.5 rounded-[8px] text-[13px] resize-y"
                      style={inputStyle}
                    />
                  </label>

                  {/* Slowmode */}
                  <div className="space-y-1.5 text-[12px]">
                    <div className="flex items-center justify-between">
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Slowmode (0–21,600 seconds)
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={21600}
                        value={draftSlowmode}
                        onChange={(e) => setDraftSlowmode(Number(e.target.value))}
                        className="w-24 h-7 px-2 rounded-[6px] text-[12px] tabular-nums text-right"
                        style={inputStyle}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {SLOWMODE_PRESETS.map((p) => (
                        <button
                          key={p.seconds}
                          type="button"
                          onClick={() => setDraftSlowmode(p.seconds)}
                          className="lc-press h-6 px-2 rounded-[6px] text-[11px] font-medium cursor-pointer"
                          style={{
                            backgroundColor: draftSlowmode === p.seconds ? 'var(--accent)' : 'var(--surface-2)',
                            color: draftSlowmode === p.seconds ? 'var(--accent-ink)' : 'var(--text-secondary)',
                          }}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Voice / Stage User Limit */}
                  {(draftKind === 'voice' || draftKind === 'stage') && (
                    <label className="flex items-center justify-between gap-3 text-[12px]">
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                        User limit (0 = unlimited, max 99)
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={99}
                        value={draftUserLimit}
                        onChange={(e) => setDraftUserLimit(Number(e.target.value))}
                        className="w-20 h-8 px-2 rounded-[7px] text-[12.5px] tabular-nums text-right"
                        style={inputStyle}
                      />
                    </label>
                  )}

                  {/* Toggles */}
                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13px] font-medium">Private channel</div>
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          Denies View Channel for @everyone via permission override.
                        </div>
                      </div>
                      <LcSwitch checked={draftPrivate} onCheckedChange={setDraftPrivate} ariaLabel="Private channel toggle" />
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13px] font-medium">Age-restricted (NSFW)</div>
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          Saved on this device only (DB column not yet migrated).
                        </div>
                      </div>
                      <LcSwitch checked={draftNsfw} onCheckedChange={setDraftNsfw} ariaLabel="NSFW toggle" />
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13px] font-medium">Archived</div>
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          Marks channel as archived in the database.
                        </div>
                      </div>
                      <LcSwitch checked={draftArchived} onCheckedChange={setDraftArchived} ariaLabel="Archived channel toggle" />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                    <button
                      type="button"
                      onClick={() => setDeleteChTarget(selectedChannel)}
                      className="lc-press inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'rgba(218, 55, 60, 0.12)',
                        border: '1px solid rgba(218, 55, 60, 0.30)',
                        color: 'var(--status-dnd)',
                      }}
                    >
                      <Trash2 size={14} />
                      <span>Delete</span>
                    </button>

                    <button
                      type="button"
                      disabled={savingCh}
                      onClick={() => void handleSaveChannelSettings()}
                      className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-60"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      {savingCh ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                      <span>Save Changes</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-4 space-y-4">
                  {/* Top actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <select
                        value={addOverrideChoice}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAddOverrideChoice('');
                          if (!val) return;
                          const [tType, tId] = val.split(':');
                          if ((tType === 'role' || tType === 'member') && tId) {
                            setSelectedTarget({ type: tType, id: tId });
                          }
                        }}
                        aria-label="Add role or member override"
                        className="h-8 px-2.5 rounded-[7px] text-[12px]"
                        style={inputStyle}
                      >
                        <option value="">+ Select Role / Member…</option>
                        <optgroup label="Roles">
                          {roles.map((r) => (
                            <option key={r.id} value={`role:${r.id}`}>{r.name}</option>
                          ))}
                        </optgroup>
                        <optgroup label="Members">
                          {members.map((m) => (
                            <option key={m.user_id} value={`member:${m.user_id}`}>
                              {m.display_name} (@{m.username})
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>

                    <button
                      type="button"
                      disabled={savingOv}
                      onClick={() => setSyncConfirmOpen(true)}
                      className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <RefreshCw size={12} />
                      <span>Sync with Category</span>
                    </button>
                  </div>

                  {/* Active Target Chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {roles.map((r) => {
                      const active = selectedTarget?.type === 'role' && selectedTarget.id === r.id;
                      const hasOv = currentChannelOverrides.some(
                        (o) => o.target_type === 'role' && o.target_id === r.id,
                      );
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setSelectedTarget({ type: 'role', id: r.id })}
                          className="lc-press inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11.5px] font-medium cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                            color: 'var(--text-primary)',
                          }}
                        >
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: r.color_hex }} />
                          <span>{r.name}</span>
                          {hasOv && <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />}
                        </button>
                      );
                    })}
                    {currentChannelOverrides
                      .filter((o) => o.target_type === 'member')
                      .map((o) => {
                        const active = selectedTarget?.type === 'member' && selectedTarget.id === o.target_id;
                        return (
                          <button
                            key={o.target_id}
                            type="button"
                            onClick={() => setSelectedTarget({ type: 'member', id: o.target_id })}
                            className="lc-press inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11.5px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                              border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                              color: 'var(--text-primary)',
                            }}
                          >
                            <span>@{targetLabel('member', o.target_id)}</span>
                          </button>
                        );
                      })}
                    {selectedTarget?.type === 'member' &&
                      !currentChannelOverrides.some(
                        (o) => o.target_type === 'member' && o.target_id === selectedTarget.id,
                      ) && (
                        <span
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11.5px] font-medium"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            border: '1px solid var(--accent)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          @{targetLabel('member', selectedTarget.id)} (new)
                        </span>
                      )}
                  </div>

                  {/* Permission Tri-State Rows */}
                  {selectedTarget ? (
                    <div className="space-y-1.5 max-h-[340px] overflow-y-auto lc-scroll pr-1">
                      {CHANNEL_PERM_ITEMS.map((item) => {
                        const bit = PERM[item.key];
                        const state: 'deny' | 'inherit' | 'allow' =
                          (overrideDraft.deny & bit) !== 0n
                            ? 'deny'
                            : (overrideDraft.allow & bit) !== 0n
                              ? 'allow'
                              : 'inherit';

                        return (
                          <div
                            key={item.key}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-[8px]"
                            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                          >
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-medium truncate">{item.label}</div>
                              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                                {item.group}
                              </div>
                            </div>

                            <div
                              className="inline-flex items-center rounded-[7px] p-0.5 shrink-0"
                              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                              role="group"
                              aria-label={`${item.label} override`}
                            >
                              {(['deny', 'inherit', 'allow'] as const).map((opt) => {
                                const active = state === opt;
                                const bg = !active
                                  ? 'transparent'
                                  : opt === 'deny'
                                    ? 'var(--status-dnd)'
                                    : opt === 'allow'
                                      ? 'var(--status-online)'
                                      : 'var(--surface-4)';
                                const col = !active
                                  ? 'var(--text-muted)'
                                  : opt === 'inherit'
                                    ? 'var(--text-primary)'
                                    : '#FFFFFF';
                                return (
                                  <button
                                    key={opt}
                                    type="button"
                                    onClick={() => setTriState(bit, opt)}
                                    className="lc-press h-6 px-2 rounded-[5px] text-[11px] font-semibold cursor-pointer capitalize"
                                    style={{ backgroundColor: bg, color: col }}
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  <div className="flex items-center justify-end gap-2 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                    <button
                      type="button"
                      disabled={savingOv || !selectedTarget}
                      onClick={() => void handleSaveOverride()}
                      className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-55"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      {savingOv ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                      <span>Save Overrides</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteCatTarget)}
        onOpenChange={(o) => { if (!o) setDeleteCatTarget(null); }}
        title="Delete category?"
        description={
          deleteCatTarget
            ? `Delete "${deleteCatTarget.name}"? Channels inside it will become uncategorized.`
            : ''
        }
        confirmLabel="Delete Category"
        destructive
        onConfirm={handleDeleteCategory}
      />

      <ConfirmDialog
        open={Boolean(deleteChTarget)}
        onOpenChange={(o) => { if (!o) setDeleteChTarget(null); }}
        title="Delete channel?"
        description={
          deleteChTarget
            ? `Permanently delete #${deleteChTarget.name} and its messages?`
            : ''
        }
        confirmLabel="Delete Channel"
        destructive
        onConfirm={handleDeleteChannel}
      />

      <ConfirmDialog
        open={syncConfirmOpen}
        onOpenChange={setSyncConfirmOpen}
        title="Sync permissions with category?"
        description="Replaces this channel's overrides with the first configured sibling channel in the same category (or clears overrides to inherit server defaults if none exist)."
        confirmLabel="Sync Overrides"
        onConfirm={handleSyncWithCategory}
      />
    </div>
  );
}

export default ChannelManagerPanel;
