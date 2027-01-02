// 100% Live Supabase Server Admin Console (Zero mocks, zero localStorage fallback, zero window.confirm, zero paywalls!)
// Tabs: Overview (Edit/Create Server + Join via Invite URL/Code w/ rich preview), Channels (ChannelManagerPanel),
// Roles (Pointer-capture DnD + atomic reorder_server_roles + 25-bit Permission Matrix + Owner Supremacy lock),
// Members (Search, Role chips, Warn, Timeout 1m/5m/10m/1h/1d/1w, Kick, Ban -> Purge P0 fixed order!),
// Bans, Invites, Templates (incl. built-in 7-category DEFAULT_GAMING_COMMUNITY_TEMPLATE + applyTemplateToNewServer),
// AutoMod, Reports & Warnings, Leveling & XP (lazy), Bots & Integrations (lazy), Audit Log (moderation_actions + audit_logs),
// Delete Server (owner-only, exact-name confirmation modal).

import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  Bot,
  Check,
  Clock,
  Copy,
  GripVertical,
  Hash,
  ImagePlus,
  LayoutTemplate,
  Link2,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Server,
  Shield,
  ShieldAlert,
  Smile,
  Sparkles,
  Trash2,
  Trophy,
  Undo2,
  Upload,
  UserMinus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  TEMPLATE_ICON_ASSETS,
  useGeneratedAsset,
  type TemplateIconAssetKey,
} from '../../config/assets';
import { Avatar } from '../../components/ui/Avatar';
import { ImageCropModal } from '../../components/ui/ImageCropModal';
import {
  ConfirmDialog,
  EmptyState,
  ErrorRetryCard,
  LcSwitch,
  PermissionDeniedState,
  SkeletonRow,
} from '../../components/ui/primitives';
import {
  canModifyRole,
  computeBasePermissions,
  hasPerm,
  PERM,
  PERM_LABELS,
  togglePerm,
} from '../../lib/permissions';
import { getSupabase } from '../../lib/supabase';
import {
  banMemberRemote,
  createRoleRemote,
  createServerInviteRemote,
  createServerTemplateRemote,
  deleteRoleRemote,
  deleteServerTemplateRemote,
  fetchServerBansRemote,
  fetchServerInvitesRemote,
  fetchServerMembersRemote,
  fetchServerRolesRemote,
  fetchServerTemplatesRemote,
  isUuid,
  kickMemberRemote,
  purgeMemberMessagesRemote,
  reorderRolesAtomicRemote,
  revokeServerInviteRemote,
  setMemberRoleRemote,
  timeoutMemberRemote,
  unbanMemberRemote,
  updateRoleRemote,
  updateServerRemote,
  uploadServerMedia,
  type RemoteInviteRow,
  type RemoteServerBan,
  type RemoteServerMember,
  type RemoteServerRole,
  type RemoteTemplateRow,
} from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import AutoModPanel from './AutoModPanel';
import {
  applyTemplateToNewServer,
  ChannelManagerPanel,
  DEFAULT_GAMING_COMMUNITY_TEMPLATE,
} from './ChannelManagerPanel';
import SafetyReportsPanel from './SafetyReportsPanel';
import { ServerBackupPanel } from './ServerBackupPanel';

const XpSettingsPanel = lazy(() => import('../xp/XpSettingsPanel'));
const IntegrationsPanel = lazy(() => import('../bots/IntegrationsPanel'));
const CustomEmojisPanel = lazy(() => import('./CustomEmojisPanel'));
const AutomationsPanel = lazy(() => import('./AutomationsPanel'));
const BadgeStudioPanel = lazy(() =>
  import('./BadgeStudioPanel').then((m) => ({ default: m.BadgeStudioPanel })),
);

type AdminTab =
  | 'overview'
  | 'channels'
  | 'roles'
  | 'badges'
  | 'emojis'
  | 'automations'
  | 'members'
  | 'bans'
  | 'invites'
  | 'templates'
  | 'automod'
  | 'safety'
  | 'xp'
  | 'integrations'
  | 'audit'
  | 'delete';

interface UnifiedAuditEntry {
  key: string;
  source: 'mod' | 'audit';
  action: string;
  actorId: string | null;
  targetId: string | null;
  reason: string;
  createdAt: string;
}

interface LiteProfileInfo {
  displayName: string;
  username: string;
}

type InvitePreviewState =
  | { kind: 'idle' }
  | { kind: 'checking'; code: string }
  | { kind: 'invalid-format'; raw: string }
  | { kind: 'already-member'; code: string; serverId: string; serverName: string }
  | { kind: 'expired'; code: string; serverName?: string; expiresAt: string }
  | { kind: 'revoked'; code: string; serverName?: string }
  | { kind: 'exhausted'; code: string; serverName?: string; uses: number; maxUses: number }
  | { kind: 'banned'; code: string; message: string }
  | { kind: 'not-found'; code: string }
  | { kind: 'ready'; code: string; serverName?: string; uses?: number; maxUses?: number | null; expiresAt?: string | null; note?: string };

const ROLE_COLORS = ['#4F7DF3', '#3BA55D', '#E5A030', '#D97742', '#D94F4F', '#8B9FD8', '#6B7280'];
const SERVER_BANNER_SWATCHES = ['#1E2028', '#134E4A', '#1E3A5F', '#3B2F4A', '#4A2C2A', '#2D3A2E', '#4F7DF3'];
const SERVER_CATEGORIES = ['Community', 'Gaming', 'Study', 'Creator', 'Tech'] as const;
const AFK_TIMEOUT_OPTIONS = [
  { value: 60, label: '1 minute' },
  { value: 300, label: '5 minutes' },
  { value: 900, label: '15 minutes' },
  { value: 1800, label: '30 minutes' },
  { value: 3600, label: '1 hour' },
] as const;
const DEFAULT_EVERYONE_BITS = '917735';

const TIMEOUT_PRESETS = [
  { label: '1m', ms: 60_000 },
  { label: '5m', ms: 300_000 },
  { label: '10m', ms: 600_000 },
  { label: '1h', ms: 3_600_000 },
  { label: '1d', ms: 86_400_000 },
  { label: '1w', ms: 604_800_000 },
];

const INVITE_CODE_RE = /^[A-Za-z0-9]{6,12}$/;

function safeBits(raw: string): bigint {
  try { return BigInt(raw || '0'); } catch { return 0n; }
}

function parseInviteCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const queryMatch = trimmed.match(/[?&]invite=([A-Za-z0-9]{4,24})/i);
  if (queryMatch) return queryMatch[1].toUpperCase();
  const pathMatch = trimmed.match(/(?:litecord:\/\/invite\/|\/invite\/|\/i\/)([A-Za-z0-9]{4,24})/i);
  if (pathMatch) return pathMatch[1].toUpperCase();
  return trimmed.replace(/^#/, '').toUpperCase();
}

function pickTemplateIconKey(name: string): TemplateIconAssetKey {
  const lower = name.toLowerCase();
  if (lower.includes('gam') || lower.includes('squad') || lower.includes('esport')) return 'gaming';
  if (lower.includes('creat') || lower.includes('stream') || lower.includes('art')) return 'creator';
  if (lower.includes('study') || lower.includes('learn') || lower.includes('dev')) return 'study';
  if (lower.includes('friend') || lower.includes('hang')) return 'friends';
  return 'community';
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function formatTimeoutLeft(iso: string | null): string | null {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return null;
  const mins = Math.ceil(diff / 60_000);
  if (mins >= 1440) return `${Math.ceil(mins / 1440)}d left`;
  if (mins >= 60) return `${Math.ceil(mins / 60)}h left`;
  return `${mins}m left`;
}

function TemplateIcon({ assetKey, alt }: { assetKey: TemplateIconAssetKey; alt: string }) {
  const url = useGeneratedAsset(TEMPLATE_ICON_ASSETS[assetKey]);
  if (!url) {
    return (
      <div
        className="w-11 h-11 rounded-[10px] flex items-center justify-center shrink-0"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--accent)' }}
      >
        <LayoutTemplate size={18} />
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      decoding="async"
      className="w-11 h-11 rounded-[10px] object-cover shrink-0"
      style={{ border: '1px solid var(--border-subtle)' }}
    />
  );
}

class PanelErrorBoundary extends Component<
  { title: string; children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Unexpected error rendering panel.' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // surfaced via fallback UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <ErrorRetryCard
          title={this.props.title}
          message={this.state.message}
          retryLabel="Reload panel"
          onRetry={() => this.setState({ hasError: false, message: '' })}
        />
      );
    }
    return this.props.children;
  }
}

export default function ServerAdminModal({ onClose }: { onClose: () => void }) {
  const authUserId = useAppStore((s) => s.authUserId);
  const servers = useAppStore((s) => s.servers);
  const channels = useAppStore((s) => s.channels);
  const serverOwners = useAppStore((s) => s.serverOwners);
  const activeServerId = useAppStore((s) => s.activeServerId);
  const createLiveServer = useAppStore((s) => s.createLiveServer);
  const redeemLiveInvite = useAppStore((s) => s.redeemLiveInvite);
  const refreshWorkspace = useAppStore((s) => s.refreshWorkspace);
  const selectServer = useAppStore((s) => s.selectServer);
  const addToast = useAppStore((s) => s.addToast);

  const [managedServerId, setManagedServerId] = useState(activeServerId || servers[0]?.id || '');
  const [tab, setTab] = useState<AdminTab>('overview');

  const currentServer = servers.find((s) => s.id === managedServerId) ?? null;
  const serverOwnerId = currentServer ? serverOwners[currentServer.id] : undefined;
  const isOwner = Boolean(authUserId && serverOwnerId && authUserId === serverOwnerId);
  const isLiveServer = Boolean(authUserId && currentServer && isUuid(currentServer.id));

  // Overview state
  const [ovName, setOvName] = useState('');
  const [ovDesc, setOvDesc] = useState('');
  const [ovColor, setOvColor] = useState('#1E2028');
  const [ovIconUrl, setOvIconUrl] = useState<string | null>(null);
  const [ovBannerUrl, setOvBannerUrl] = useState<string | null>(null);
  const [ovIsPublic, setOvIsPublic] = useState(false);
  const [ovCategory, setOvCategory] = useState('Community');
  const [ovAfkChannelId, setOvAfkChannelId] = useState('');
  const [ovAfkTimeout, setOvAfkTimeout] = useState(300);
  const [ovSystemChannelId, setOvSystemChannelId] = useState('');
  const [ovMediaError, setOvMediaError] = useState<string | null>(null);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [cropTarget, setCropTarget] = useState<{ file: File; kind: 'icon' | 'banner' } | null>(null);
  const iconInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const [savingOv, setSavingOv] = useState(false);
  const [newSrvName, setNewSrvName] = useState('');
  const [newSrvDesc, setNewSrvDesc] = useState('');
  const [creatingSrv, setCreatingSrv] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [invitePreview, setInvitePreview] = useState<InvitePreviewState>({ kind: 'idle' });
  const [joiningInvite, setJoiningInvite] = useState(false);

  // Remote data
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [roles, setRoles] = useState<RemoteServerRole[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [newRoleName, setNewRoleName] = useState('');
  const [roleNameDraft, setRoleNameDraft] = useState('');
  const [roleColorDraft, setRoleColorDraft] = useState('#4F7DF3');
  const [permSearch, setPermSearch] = useState('');
  const [savingRole, setSavingRole] = useState(false);

  const [invites, setInvites] = useState<RemoteInviteRow[]>([]);
  const [showAllInvites, setShowAllInvites] = useState(false);
  const [invExpiryHrs, setInvExpiryHrs] = useState<number>(168);
  const [invMaxUses, setInvMaxUses] = useState<number>(0);

  const [templates, setTemplates] = useState<RemoteTemplateRow[]>([]);
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [tplCreateTarget, setTplCreateTarget] = useState<{ id: string; name: string } | null>(null);
  const [tplServerName, setTplServerName] = useState('');
  const [applyingTpl, setApplyingTpl] = useState(false);

  const [members, setMembers] = useState<RemoteServerMember[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [timeoutTarget, setTimeoutTarget] = useState<RemoteServerMember | null>(null);
  const [timeoutMs, setTimeoutMs] = useState<number>(TIMEOUT_PRESETS[2].ms);
  const [timeoutReason, setTimeoutReason] = useState('');
  const [warnTarget, setWarnTarget] = useState<RemoteServerMember | null>(null);
  const [warnReason, setWarnReason] = useState('');
  const [kickTarget, setKickTarget] = useState<RemoteServerMember | null>(null);
  const [kickReason, setKickReason] = useState('');
  const [banTarget, setBanTarget] = useState<RemoteServerMember | null>(null);
  const [banReason, setBanReason] = useState('');
  const [banPurgeHours, setBanPurgeHours] = useState<number>(0);

  const [bans, setBans] = useState<RemoteServerBan[]>([]);
  const [banSearch, setBanSearch] = useState('');
  const [unbanTarget, setUnbanTarget] = useState<RemoteServerBan | null>(null);

  const [auditEntries, setAuditEntries] = useState<UnifiedAuditEntry[]>([]);
  const [auditActionFilter, setAuditActionFilter] = useState('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditProfiles, setAuditProfiles] = useState<Record<string, LiteProfileInfo>>({});
  const [auditDenied, setAuditDenied] = useState(false);

  // Confirm dialogs for roles / invites / templates / server deletion
  const [deleteRoleTarget, setDeleteRoleTarget] = useState<RemoteServerRole | null>(null);
  const [revokeInviteCode, setRevokeInviteCode] = useState<string | null>(null);
  const [deleteTemplateTarget, setDeleteTemplateTarget] = useState<RemoteTemplateRow | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingServer, setDeletingServer] = useState(false);

  // Pointer-capture drag-and-drop state for roles (Tauri WebView2 safe!)
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const dropTargetRef = useRef<string | null>(null);
  const roleRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const serverChannels = useMemo(
    () => (currentServer ? channels.filter((c) => c.serverId === currentServer.id) : []),
    [channels, currentServer],
  );
  const voiceChannels = useMemo(
    () => serverChannels.filter((c) => c.kind === 'voice' || c.kind === 'stage'),
    [serverChannels],
  );
  const textChannels = useMemo(
    () => serverChannels.filter((c) => c.kind === 'text' || c.kind === 'announcement'),
    [serverChannels],
  );

  const syncOverviewFromServer = useCallback(() => {
    setOvName(currentServer?.name || '');
    setOvDesc(currentServer?.description || '');
    setOvColor(currentServer?.bannerColor || '#1E2028');
    setOvIconUrl(currentServer?.iconUrl ?? null);
    setOvBannerUrl(currentServer?.bannerUrl ?? null);
    setOvIsPublic(Boolean(currentServer?.isPublic));
    setOvCategory(currentServer?.category || 'Community');
    setOvAfkChannelId(currentServer?.afkChannelId ?? '');
    setOvAfkTimeout(currentServer?.afkTimeoutSeconds ?? 300);
    setOvSystemChannelId(currentServer?.systemChannelId ?? '');
    setOvMediaError(null);
  }, [currentServer]);

  useEffect(() => {
    syncOverviewFromServer();
  }, [
    currentServer?.id,
    currentServer?.name,
    currentServer?.description,
    currentServer?.bannerColor,
    currentServer?.iconUrl,
    currentServer?.bannerUrl,
    currentServer?.isPublic,
    currentServer?.category,
    currentServer?.afkChannelId,
    currentServer?.afkTimeoutSeconds,
    currentServer?.systemChannelId,
    syncOverviewFromServer,
  ]);

  const overviewDirty = useMemo(() => {
    if (!currentServer || !isLiveServer) return false;
    return (
      ovName.trim() !== (currentServer.name || '').trim() ||
      ovDesc.trim() !== (currentServer.description || '').trim() ||
      ovColor.toLowerCase() !== (currentServer.bannerColor || '#1E2028').toLowerCase() ||
      ovIsPublic !== Boolean(currentServer.isPublic) ||
      ovCategory !== (currentServer.category || 'Community') ||
      (ovAfkChannelId || null) !== (currentServer.afkChannelId ?? null) ||
      ovAfkTimeout !== Number(currentServer.afkTimeoutSeconds ?? 300) ||
      (ovSystemChannelId || null) !== (currentServer.systemChannelId ?? null)
    );
  }, [
    currentServer,
    isLiveServer,
    ovName,
    ovDesc,
    ovColor,
    ovIsPublic,
    ovCategory,
    ovAfkChannelId,
    ovAfkTimeout,
    ovSystemChannelId,
  ]);

  const handleUploadCroppedIcon = async (file: File) => {
    if (!currentServer) return;
    setOvMediaError(null);
    setUploadingIcon(true);
    const res = await uploadServerMedia(currentServer.id, 'icon', file);
    if (!res.url) {
      setUploadingIcon(false);
      const msg = res.error || 'Could not upload server icon.';
      setOvMediaError(msg);
      addToast(msg);
      return;
    }
    const saved = await updateServerRemote(currentServer.id, { icon_url: res.url });
    setUploadingIcon(false);
    if (saved) {
      setOvIconUrl(res.url);
      await refreshWorkspace();
      addToast('Server icon updated!');
    } else {
      const msg = 'Uploaded icon, but saving to server failed.';
      setOvMediaError(msg);
      addToast(msg);
    }
  };

  const handleUploadCroppedBanner = async (file: File) => {
    if (!currentServer) return;
    setOvMediaError(null);
    setUploadingBanner(true);
    const res = await uploadServerMedia(currentServer.id, 'banner', file);
    if (!res.url) {
      setUploadingBanner(false);
      const msg = res.error || 'Could not upload server banner.';
      setOvMediaError(msg);
      addToast(msg);
      return;
    }
    const saved = await updateServerRemote(currentServer.id, { banner_url: res.url });
    setUploadingBanner(false);
    if (saved) {
      setOvBannerUrl(res.url);
      await refreshWorkspace();
      addToast('Server banner updated!');
    } else {
      const msg = 'Uploaded banner, but saving to server failed.';
      setOvMediaError(msg);
      addToast(msg);
    }
  };

  const handleSaveOverview = async () => {
    if (!currentServer || !canManageServer || savingOv) return;
    setSavingOv(true);
    const ok = await updateServerRemote(currentServer.id, {
      name: ovName.trim() || currentServer.name,
      description: ovDesc.trim(),
      banner_color: ovColor,
      icon_url: ovIconUrl,
      banner_url: ovBannerUrl,
      is_public: ovIsPublic,
      category: ovCategory,
      afk_channel_id: ovAfkChannelId || null,
      afk_timeout_seconds: ovAfkTimeout,
      system_channel_id: ovSystemChannelId || null,
    });
    setSavingOv(false);
    if (ok) {
      await refreshWorkspace();
      addToast('Server settings saved!');
    } else {
      addToast('Requires MANAGE_SERVER permission.');
    }
  };

  // Keep managedServerId synced when servers change (e.g. after deletion)
  useEffect(() => {
    if (servers.length > 0 && !servers.some((s) => s.id === managedServerId)) {
      setManagedServerId(servers[0].id);
    }
  }, [servers, managedServerId]);

  const loadAll = useCallback(async (sid: string) => {
    if (!authUserId || !isUuid(sid)) return;
    setLoadingRemote(true);
    setRemoteError(null);

    try {
      const sb = getSupabase();
      const [r, i, t, m, b] = await Promise.all([
        fetchServerRolesRemote(sid),
        fetchServerInvitesRemote(sid),
        fetchServerTemplatesRemote(),
        fetchServerMembersRemote(sid),
        fetchServerBansRemote(sid),
      ]);

      setRoles(r);
      setSelectedRoleId((prev) => (prev && r.some((x) => x.id === prev) ? prev : r[0]?.id || ''));
      setInvites(i);
      setTemplates(t);
      setMembers(m);
      setBans(b);

      // Compute audit permission locally before reading both moderation_actions + audit_logs
      const me = m.find((x) => x.user_id === authUserId);
      const myRoleSet = new Set(me?.role_ids ?? []);
      const actorOwner = serverOwners[sid] === authUserId;
      const myRoleLikes = r
        .filter((rl) => rl.is_default || myRoleSet.has(rl.id))
        .map((rl) => ({ id: rl.id, position: rl.position, permissions: safeBits(rl.permissions) }));
      const baseBits = computeBasePermissions(actorOwner, myRoleLikes);
      const canReadAudit = actorOwner || hasPerm(baseBits, PERM.VIEW_AUDIT_LOG);
      setAuditDenied(!canReadAudit);

      if (sb && canReadAudit) {
        const [modRes, logRes] = await Promise.all([
          sb
            .from('moderation_actions')
            .select('id,action,actor_id,target_user_id,reason,created_at')
            .eq('server_id', sid)
            .order('created_at', { ascending: false })
            .limit(80),
          sb
            .from('audit_logs')
            .select('id,action,actor_id,target_id,metadata,created_at')
            .eq('server_id', sid)
            .order('created_at', { ascending: false })
            .limit(80),
        ]);

        const unified: UnifiedAuditEntry[] = [];
        const userIds = new Set<string>();

        for (const row of (modRes.data ?? []) as Record<string, unknown>[]) {
          const aid = (row.actor_id as string | null) ?? null;
          const tid = (row.target_user_id as string | null) ?? null;
          if (aid && isUuid(aid)) userIds.add(aid);
          if (tid && isUuid(tid)) userIds.add(tid);
          unified.push({
            key: `mod-${String(row.id)}`,
            source: 'mod',
            action: String(row.action || 'action'),
            actorId: aid,
            targetId: tid,
            reason: String(row.reason || ''),
            createdAt: String(row.created_at || ''),
          });
        }

        for (const row of (logRes.data ?? []) as Record<string, unknown>[]) {
          const aid = (row.actor_id as string | null) ?? null;
          const tid = (row.target_id as string | null) ?? null;
          if (aid && isUuid(aid)) userIds.add(aid);
          if (tid && isUuid(tid)) userIds.add(tid);
          const meta = (row.metadata ?? {}) as Record<string, unknown>;
          const summary = meta.reason
            ? String(meta.reason)
            : meta.deleted_count !== undefined
              ? `Deleted ${String(meta.deleted_count)} messages (${String(meta.hours ?? '?')}h)`
              : meta.delta !== undefined
                ? `XP ${Number(meta.delta) >= 0 ? '+' : ''}${String(meta.delta)} → ${String(meta.new_xp ?? '?')} XP`
                : meta.role_count !== undefined
                  ? `Reordered ${String(meta.role_count)} roles`
                  : '';
          unified.push({
            key: `log-${String(row.id)}`,
            source: 'audit',
            action: String(row.action || 'event'),
            actorId: aid,
            targetId: tid,
            reason: summary,
            createdAt: String(row.created_at || ''),
          });
        }

        unified.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setAuditEntries(unified);

        const profMap: Record<string, LiteProfileInfo> = {};
        for (const mem of m) {
          profMap[mem.user_id] = { displayName: mem.nickname || mem.display_name, username: mem.username };
        }
        const missing = Array.from(userIds).filter((id) => !profMap[id]);
        if (missing.length > 0) {
          const { data: extraProfs } = await sb
            .from('profiles')
            .select('id,display_name,username')
            .in('id', missing);
          for (const p of (extraProfs ?? []) as { id: string; display_name: string; username: string }[]) {
            profMap[p.id] = { displayName: p.display_name || p.username, username: p.username };
          }
        }
        setAuditProfiles(profMap);
      } else {
        setAuditEntries([]);
      }
    } catch (err) {
      setRemoteError(err instanceof Error ? err.message : 'Failed to load server admin data.');
    } finally {
      setLoadingRemote(false);
    }
  }, [authUserId, serverOwners]);

  useEffect(() => {
    if (isLiveServer && currentServer) void loadAll(currentServer.id);
  }, [currentServer?.id, isLiveServer, loadAll]);

  // Compute current actor permissions & role hierarchy
  const myMember = useMemo(
    () => members.find((m) => m.user_id === authUserId) ?? null,
    [members, authUserId],
  );
  const myRoleLikes = useMemo(() => {
    const mySet = new Set(myMember?.role_ids ?? []);
    return roles
      .filter((r) => r.is_default || mySet.has(r.id))
      .map((r) => ({ id: r.id, position: r.position, permissions: safeBits(r.permissions) }));
  }, [roles, myMember]);
  const myBasePerms = useMemo(() => computeBasePermissions(isOwner, myRoleLikes), [isOwner, myRoleLikes]);
  const myHighestPos = useMemo(
    () => myRoleLikes.reduce((max, r) => Math.max(max, r.position), 0),
    [myRoleLikes],
  );
  const isAdmin = isOwner || hasPerm(myBasePerms, PERM.ADMINISTRATOR);
  const canManageRoles = isOwner || hasPerm(myBasePerms, PERM.MANAGE_ROLES);
  const canManageEmojis = isOwner || hasPerm(myBasePerms, PERM.MANAGE_EMOJIS);
  const canManageServer = isOwner || hasPerm(myBasePerms, PERM.MANAGE_SERVER);
  const canKick = isOwner || hasPerm(myBasePerms, PERM.KICK_MEMBERS);
  const canBan = isOwner || hasPerm(myBasePerms, PERM.BAN_MEMBERS);
  const canTimeout = isOwner || hasPerm(myBasePerms, PERM.TIMEOUT_MEMBERS);

  const memberHighestPos = useCallback(
    (m: RemoteServerMember) => {
      const mSet = new Set(m.role_ids);
      return roles
        .filter((r) => r.is_default || mSet.has(r.id))
        .reduce((max, r) => Math.max(max, r.position), 0);
    },
    [roles],
  );

  const canActOnMemberRow = (m: RemoteServerMember): boolean => {
    if (m.user_id === serverOwnerId || m.user_id === authUserId) return false;
    if (isOwner) return true;
    return myHighestPos > memberHighestPos(m);
  };

  const selectedRole = roles.find((r) => r.id === selectedRoleId) ?? null;
  const canEditSelectedRole = selectedRole
    ? canModifyRole(isOwner, myHighestPos, myBasePerms, selectedRole.position)
    : false;

  useEffect(() => {
    if (selectedRole) {
      setRoleNameDraft(selectedRole.name);
      setRoleColorDraft(selectedRole.color_hex);
    }
  }, [selectedRole?.id, selectedRole?.name, selectedRole?.color_hex]);

  // Role reorder commit (atomic bottom-to-top non-default IDs)
  const commitReorder = useCallback(
    async (nextDesc: RemoteServerRole[]) => {
      if (!currentServer) return;
      const nonDefault = nextDesc.filter((r) => !r.is_default);
      const defaultRole = nextDesc.find((r) => r.is_default);
      const rebuiltDesc = [
        ...nonDefault.map((r, idx) => ({ ...r, position: nonDefault.length - idx })),
        ...(defaultRole ? [{ ...defaultRole, position: 0 }] : []),
      ];
      setRoles(rebuiltDesc);

      const bottomToTopIds = [...nonDefault].reverse().map((r) => r.id);
      const ok = await reorderRolesAtomicRemote(currentServer.id, bottomToTopIds);
      if (ok) {
        addToast('Role order saved!');
        await loadAll(currentServer.id);
      } else {
        addToast('Could not reorder role (check hierarchy / MANAGE_ROLES).');
        await loadAll(currentServer.id);
      }
    },
    [currentServer, addToast, loadAll],
  );

  const handleMoveArrow = (roleId: string, dir: 'up' | 'down') => {
    const editable = roles.filter((r) => !r.is_default);
    const idx = editable.findIndex((r) => r.id === roleId);
    if (idx < 0) return;
    const target = dir === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= editable.length) return;
    const moved = editable[idx];
    const swapped = editable[target];
    if (!canModifyRole(isOwner, myHighestPos, myBasePerms, moved.position) ||
        !canModifyRole(isOwner, myHighestPos, myBasePerms, swapped.position)) {
      addToast('Cannot reorder roles at or above your highest role.');
      return;
    }
    const copy = [...editable];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    const def = roles.find((r) => r.is_default);
    void commitReorder(def ? [...copy, def] : copy);
  };

  // Pointer drag events across role hierarchy list
  useEffect(() => {
    if (!draggingId) return;
    const onMove = (e: PointerEvent) => {
      let bestId: string | null = null;
      let bestDist = Infinity;
      for (const r of roles) {
        if (r.is_default || r.id === draggingId) continue;
        if (!canModifyRole(isOwner, myHighestPos, myBasePerms, r.position)) continue;
        const el = roleRefs.current[r.id];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const mid = rect.top + rect.height / 2;
        const dist = Math.abs(e.clientY - mid);
        if (dist < bestDist && dist < rect.height + 16) {
          bestDist = dist;
          bestId = r.id;
        }
      }
      dropTargetRef.current = bestId;
      setDropTargetId(bestId);
    };
    const onUp = () => {
      const src = draggingId;
      const tgt = dropTargetRef.current;
      setDraggingId(null);
      dropTargetRef.current = null;
      setDropTargetId(null);
      if (!src || !tgt || src === tgt) return;
      const editable = roles.filter((r) => !r.is_default);
      const fromIdx = editable.findIndex((r) => r.id === src);
      const toIdx = editable.findIndex((r) => r.id === tgt);
      if (fromIdx < 0 || toIdx < 0) return;
      const moved = [...editable];
      const [item] = moved.splice(fromIdx, 1);
      moved.splice(toIdx, 0, item);
      const def = roles.find((r) => r.is_default);
      void commitReorder(def ? [...moved, def] : moved);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingId, roles, isOwner, myHighestPos, myBasePerms, commitReorder]);

  // Invite URL / Code Preview
  const handlePreviewInvite = async () => {
    const code = parseInviteCode(joinInput);
    if (!code || !INVITE_CODE_RE.test(code)) {
      setInvitePreview({ kind: 'invalid-format', raw: joinInput.trim() });
      return;
    }
    setInvitePreview({ kind: 'checking', code });
    const sb = getSupabase();
    if (!sb) {
      setInvitePreview({ kind: 'ready', code, note: 'Supabase client unavailable.' });
      return;
    }

    const { data: invRow } = await sb
      .from('server_invites')
      .select('code,server_id,max_uses,uses,expires_at,revoked_at')
      .eq('code', code)
      .maybeSingle();

    if (invRow) {
      const srv = servers.find((s) => s.id === invRow.server_id);
      if (invRow.revoked_at) {
        setInvitePreview({ kind: 'revoked', code, serverName: srv?.name });
        return;
      }
      if (invRow.expires_at && new Date(invRow.expires_at).getTime() < Date.now()) {
        setInvitePreview({ kind: 'expired', code, serverName: srv?.name, expiresAt: invRow.expires_at });
        return;
      }
      if (invRow.max_uses !== null && invRow.uses >= invRow.max_uses) {
        setInvitePreview({ kind: 'exhausted', code, serverName: srv?.name, uses: invRow.uses, maxUses: invRow.max_uses });
        return;
      }
      if (srv) {
        setInvitePreview({ kind: 'already-member', code, serverId: srv.id, serverName: srv.name });
        return;
      }
      setInvitePreview({
        kind: 'ready',
        code,
        uses: invRow.uses,
        maxUses: invRow.max_uses,
        expiresAt: invRow.expires_at,
      });
      return;
    }

    // RLS hides server_invites rows for non-members before redeeming; show honest ready card.
    setInvitePreview({
      kind: 'ready',
      code,
      note: 'Code format looks valid. Server membership, ban status, expiry, and remaining uses are verified atomically when you click Join.',
    });
  };

  const handleJoinInvite = async () => {
    const code = parseInviteCode(joinInput);
    if (!code || !INVITE_CODE_RE.test(code)) {
      setInvitePreview({ kind: 'invalid-format', raw: joinInput.trim() });
      return;
    }
    setJoiningInvite(true);
    try {
      const joinedId = await redeemLiveInvite(code);
      setManagedServerId(joinedId);
      setJoinInput('');
      setInvitePreview({ kind: 'idle' });
      addToast('Joined server!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid invite';
      const lower = msg.toLowerCase();
      if (lower.includes('not found')) setInvitePreview({ kind: 'not-found', code });
      else if (lower.includes('revoked')) setInvitePreview({ kind: 'revoked', code });
      else if (lower.includes('expired')) setInvitePreview({ kind: 'expired', code, expiresAt: 'Past expiry' });
      else if (lower.includes('maxed')) setInvitePreview({ kind: 'exhausted', code, uses: 0, maxUses: 0 });
      else if (lower.includes('banned')) setInvitePreview({ kind: 'banned', code, message: msg });
      else addToast(msg);
    } finally {
      setJoiningInvite(false);
    }
  };

  // Create server from template
  const handleConfirmTemplateServer = async () => {
    if (!tplCreateTarget || !tplServerName.trim()) return;
    setApplyingTpl(true);
    try {
      const newId = await applyTemplateToNewServer(tplServerName.trim(), tplCreateTarget.id);
      await refreshWorkspace();
      selectServer(newId);
      setManagedServerId(newId);
      setTplCreateTarget(null);
      setTplServerName('');
      setTab('channels');
      addToast('Server created from template!');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not create server from template.');
    } finally {
      setApplyingTpl(false);
    }
  };

  // Delete server (owner-only exact name check)
  const handleDeleteServer = async () => {
    if (!currentServer || !isOwner || deleteConfirmText !== currentServer.name) return;
    const sb = getSupabase();
    if (!sb) return;
    setDeletingServer(true);
    try {
      const { error } = await sb.from('servers').delete().eq('id', currentServer.id);
      if (error) {
        addToast(`Delete failed: ${error.message}`);
        return;
      }
      setDeleteDialogOpen(false);
      setDeleteConfirmText('');
      addToast(`Deleted "${currentServer.name}".`);
      await refreshWorkspace();
      onClose();
    } catch (err) {
      addToast(err instanceof Error ? `Delete failed: ${err.message}` : 'Delete failed.');
    } finally {
      setDeletingServer(false);
    }
  };

  // Filtered lists
  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => {
      const roleNames = m.role_ids
        .map((id) => roles.find((r) => r.id === id)?.name ?? '')
        .join(' ')
        .toLowerCase();
      return (
        m.display_name.toLowerCase().includes(q) ||
        (m.nickname ?? '').toLowerCase().includes(q) ||
        m.username.toLowerCase().includes(q) ||
        roleNames.includes(q)
      );
    });
  }, [members, memberSearch, roles]);

  const filteredBans = useMemo(() => {
    const q = banSearch.trim().toLowerCase();
    if (!q) return bans;
    return bans.filter(
      (b) =>
        b.display_name.toLowerCase().includes(q) ||
        b.username.toLowerCase().includes(q) ||
        b.reason.toLowerCase().includes(q),
    );
  }, [bans, banSearch]);

  const visibleInvites = useMemo(
    () => (showAllInvites ? invites : invites.filter((i) => !i.revoked_at)),
    [invites, showAllInvites],
  );

  const uniqueAuditActions = useMemo(
    () => Array.from(new Set(auditEntries.map((a) => a.action))).sort(),
    [auditEntries],
  );

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditEntries.filter((entry) => {
      if (auditActionFilter !== 'all' && entry.action !== auditActionFilter) return false;
      if (!q) return true;
      const actor = entry.actorId ? auditProfiles[entry.actorId] : undefined;
      const target = entry.targetId ? auditProfiles[entry.targetId] : undefined;
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.reason.toLowerCase().includes(q) ||
        (entry.actorId ?? '').toLowerCase().includes(q) ||
        (entry.targetId ?? '').toLowerCase().includes(q) ||
        (actor?.displayName ?? '').toLowerCase().includes(q) ||
        (actor?.username ?? '').toLowerCase().includes(q) ||
        (target?.displayName ?? '').toLowerCase().includes(q) ||
        (target?.username ?? '').toLowerCase().includes(q)
      );
    });
  }, [auditEntries, auditActionFilter, auditSearch, auditProfiles]);

  const filteredPermLabels = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    if (!q) return PERM_LABELS;
    return PERM_LABELS.filter(
      (p) => p.label.toLowerCase().includes(q) || p.group.toLowerCase().includes(q) || p.key.toLowerCase().includes(q),
    );
  }, [permSearch]);

  const groupedPermLabels = useMemo(() => {
    const map = new Map<string, typeof PERM_LABELS>();
    for (const pl of filteredPermLabels) {
      const list = map.get(pl.group) ?? [];
      list.push(pl);
      map.set(pl.group, list);
    }
    return Array.from(map.entries());
  }, [filteredPermLabels]);

  const NAV_GROUPS: { heading: string; items: { id: AdminTab; label: string; icon: typeof Server; ownerOnly?: boolean; danger?: boolean }[] }[] = [
    {
      heading: 'Server',
      items: [
        { id: 'overview', label: 'Overview', icon: Server },
        { id: 'channels', label: 'Channels', icon: Hash },
        { id: 'roles', label: 'Roles', icon: Shield },
        { id: 'badges', label: 'Badges', icon: Sparkles },
        { id: 'emojis', label: 'Emojis & Stickers', icon: Smile },
        { id: 'invites', label: 'Invites', icon: Link2 },
        { id: 'templates', label: 'Templates', icon: LayoutTemplate },
      ],
    },
    {
      heading: 'Moderation & Safety',
      items: [
        { id: 'members', label: 'Members', icon: Users },
        { id: 'bans', label: 'Bans', icon: Ban },
        { id: 'automod', label: 'AutoMod', icon: ShieldAlert },
        { id: 'safety', label: 'Reports & Warnings', icon: AlertTriangle },
        { id: 'audit', label: 'Audit Log', icon: ScrollText },
      ],
    },
    {
      heading: 'Extensions',
      items: [
        { id: 'xp', label: 'Leveling & XP', icon: Trophy },
        { id: 'automations', label: 'Automations', icon: Zap },
        { id: 'integrations', label: 'Bots & Integrations', icon: Bot },
      ],
    },
    {
      heading: 'Danger Zone',
      items: [
        { id: 'delete', label: 'Delete Server', icon: Trash2, ownerOnly: true, danger: true },
      ],
    },
  ];

  const allTabs = NAV_GROUPS.flatMap((g) => g.items);
  const inputCls = 'h-9 px-3 rounded-[8px] text-[13px] w-full';
  const inputStyle = {
    backgroundColor: 'var(--surface-1)',
    border: '1px solid var(--border-default)',
    color: 'var(--text-primary)',
  };

  const resolveUserLabel = (id: string | null) => {
    if (!id) return 'System';
    const info = auditProfiles[id];
    if (info) return `${info.displayName} (@${info.username})`;
    return isUuid(id) ? id.slice(0, 8) : id;
  };

  const hasSubDialog = Boolean(
    warnTarget ||
    timeoutTarget ||
    kickTarget ||
    banTarget ||
    tplCreateTarget ||
    deleteDialogOpen ||
    deleteRoleTarget ||
    unbanTarget ||
    revokeInviteCode ||
    deleteTemplateTarget ||
    cropTarget,
  );

  return (
    <>
    <Dialog.Root open onOpenChange={(o) => { if (!o && !hasSubDialog) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50" style={{ backgroundColor: 'var(--surface-0)' }} />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => { if (hasSubDialog) e.preventDefault(); }}
          onInteractOutside={(e) => { if (hasSubDialog) e.preventDefault(); }}
          className="fixed inset-0 z-50 w-screen h-screen flex flex-col sm:flex-row overflow-hidden focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-2)',
            color: 'var(--text-primary)',
          }}
        >
          <Dialog.Title className="sr-only">Server Management</Dialog.Title>

          {/* Full-screen Left Navigation Rail (218px Discord-style) */}
          <aside
            className="w-full sm:w-[218px] shrink-0 px-3 py-5 flex flex-col gap-2 overflow-y-auto lc-scroll max-h-[180px] sm:max-h-none"
            style={{ backgroundColor: 'var(--surface-1)', borderRight: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)' }}
          >
            <div className="px-2 pt-0.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                Server Settings
              </span>
              {isOwner && currentServer && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-soft)] font-semibold" style={{ color: 'var(--accent)' }}>
                  Owner
                </span>
              )}
            </div>

            {servers.length > 0 && (
              <select
                value={currentServer?.id || ''}
                onChange={(e) => setManagedServerId(e.target.value)}
                aria-label="Select server"
                className="h-8 px-2 rounded-[7px] text-[12.5px] mb-1 shrink-0"
                style={inputStyle}
              >
                {servers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            )}

            <nav className="space-y-3 flex-1">
              {NAV_GROUPS.map((group) => (
                <div key={group.heading} className="space-y-0.5">
                  <div className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    {group.heading}
                  </div>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = tab === item.id;
                    const disabled = item.id !== 'overview' && !isLiveServer;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTab(item.id)}
                        disabled={disabled}
                        className="lc-press w-full flex items-center gap-2.5 px-2.5 h-8 rounded-[7px] text-[12.5px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        style={{
                          backgroundColor: active
                            ? (item.danger ? 'rgba(218,55,60,0.16)' : 'var(--surface-4)')
                            : 'transparent',
                          color: item.danger
                            ? '#F28B8B'
                            : active
                              ? 'var(--text-primary)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        <Icon size={14} strokeWidth={1.75} className="shrink-0" />
                        <span className="truncate">{item.label}</span>
                        {item.ownerOnly && !isOwner && <Lock size={11} className="ml-auto opacity-60 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </aside>

          {/* Main Content Pane (max-w-[740px] + circular ESC close button top-right) */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
            {/* Circular ESC Close Button top-right (positioned cleanly below 30px WindowControls) */}
            <div className="absolute top-10 right-5 z-20 flex flex-col items-center gap-1">
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close server settings (ESC)"
                  className="lc-press w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{
                    backgroundColor: 'var(--surface-1)',
                    border: '1.5px solid var(--border-strong)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <X size={16} strokeWidth={2} />
                </button>
              </Dialog.Close>
              <span className="text-[10px] font-semibold tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                ESC
              </span>
            </div>

            <div className="flex-1 overflow-y-auto lc-scroll px-5 sm:px-10 py-6 sm:py-8 pb-28">
              <div className="max-w-[740px] w-full mx-auto space-y-5 pr-12 sm:pr-14">
                <header className="flex items-center justify-between gap-3 pb-3" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <div className="flex items-center gap-2 min-w-0">
                    <h1 className="text-[20px] font-semibold tracking-[-0.015em] truncate" style={{ color: 'var(--text-primary)' }}>
                      {allTabs.find((t) => t.id === tab)?.label}
                    </h1>
                    {currentServer && (
                      <span className="text-[13px] truncate" style={{ color: 'var(--text-muted)' }}>
                        · {currentServer.name}
                      </span>
                    )}
                  </div>
                  {isLiveServer && currentServer && (
                    <button
                      type="button"
                      onClick={() => void loadAll(currentServer.id)}
                      disabled={loadingRemote}
                      aria-label="Refresh server data"
                      className="w-8 h-8 flex items-center justify-center rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50 shrink-0"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <RefreshCw size={14} className={loadingRemote ? 'animate-spin' : undefined} />
                    </button>
                  )}
                </header>

                {remoteError && (
                  <ErrorRetryCard
                    title="Sync issue"
                    message={remoteError}
                    onRetry={currentServer ? () => void loadAll(currentServer.id) : undefined}
                  />
                )}

              {/* OVERVIEW */}
              {tab === 'overview' && (
                <div className="space-y-5">
                  {!isLiveServer && (
                    <>
                  <section className="p-4 rounded-[12px] space-y-3" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
                    <h3 className="text-[14px] font-semibold">Create New Server</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
                      <input
                        type="text"
                        value={newSrvName}
                        onChange={(e) => setNewSrvName(e.target.value)}
                        placeholder="My Squad Server"
                        className={inputCls}
                        style={inputStyle}
                      />
                      <input
                        type="text"
                        value={newSrvDesc}
                        onChange={(e) => setNewSrvDesc(e.target.value)}
                        placeholder="Short description (optional)"
                        className={inputCls}
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        disabled={creatingSrv || !newSrvName.trim()}
                        onClick={async () => {
                          if (!newSrvName.trim()) return;
                          setCreatingSrv(true);
                          const id = await createLiveServer(newSrvName.trim(), newSrvDesc.trim());
                          setCreatingSrv(false);
                          if (id) {
                            setNewSrvName('');
                            setNewSrvDesc('');
                            setManagedServerId(id);
                            addToast('Server created!');
                          } else {
                            addToast('Could not create server.');
                          }
                        }}
                        className="lc-press px-4 h-9 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50 shrink-0 inline-flex items-center justify-center gap-1.5"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        {creatingSrv && <Loader2 size={13} className="animate-spin" />}
                        Create
                      </button>
                    </div>
                  </section>

                  {/* Join via Invite URL / Code w/ rich preview */}
                  <section className="p-4 rounded-[12px] space-y-3" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
                    <div>
                      <h3 className="text-[14px] font-semibold">Join Server via Invite URL or Code</h3>
                      <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Paste a code like <span className="mono-font">AB12CD34</span> or a link like <span className="mono-font">litecord://invite/AB12CD34</span>.
                      </p>
                    </div>

                    <div className="flex flex-wrap sm:flex-nowrap gap-2">
                      <input
                        type="text"
                        value={joinInput}
                        onChange={(e) => {
                          setJoinInput(e.target.value);
                          if (invitePreview.kind !== 'idle') setInvitePreview({ kind: 'idle' });
                        }}
                        placeholder="litecord://invite/AB12CD34 or AB12CD34"
                        className={`${inputCls} mono-font`}
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        onClick={() => void handlePreviewInvite()}
                        className="lc-press px-3.5 h-9 rounded-[8px] text-[13px] font-medium cursor-pointer shrink-0"
                        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        disabled={joiningInvite || !joinInput.trim()}
                        onClick={() => void handleJoinInvite()}
                        className="lc-press px-4 h-9 rounded-[8px] text-[13px] font-semibold cursor-pointer shrink-0 disabled:opacity-50 inline-flex items-center gap-1.5"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        {joiningInvite && <Loader2 size={13} className="animate-spin" />}
                        Join
                      </button>
                    </div>

                    {invitePreview.kind !== 'idle' && (
                      <div
                        className="p-3 rounded-[9px] text-[12.5px] flex flex-wrap items-center justify-between gap-3"
                        style={{
                          backgroundColor:
                            invitePreview.kind === 'ready' || invitePreview.kind === 'already-member'
                              ? 'var(--surface-2)'
                              : invitePreview.kind === 'checking'
                                ? 'var(--surface-2)'
                                : 'rgba(218,55,60,0.10)',
                          border:
                            invitePreview.kind === 'ready' || invitePreview.kind === 'already-member' || invitePreview.kind === 'checking'
                              ? '1px solid var(--border-default)'
                              : '1px solid rgba(218,55,60,0.32)',
                        }}
                      >
                        {invitePreview.kind === 'checking' && (
                          <span className="inline-flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                            <Loader2 size={14} className="animate-spin" /> Checking invite <span className="mono-font">{invitePreview.code}</span>…
                          </span>
                        )}
                        {invitePreview.kind === 'invalid-format' && (
                          <span style={{ color: '#F28B8B' }}>
                            Invalid invite format. Codes must be 6–12 alphanumeric characters.
                          </span>
                        )}
                        {invitePreview.kind === 'not-found' && (
                          <span style={{ color: '#F28B8B' }}>
                            Invite <span className="mono-font font-semibold">{invitePreview.code}</span> was not found. Double-check for typos.
                          </span>
                        )}
                        {invitePreview.kind === 'revoked' && (
                          <span style={{ color: '#F28B8B' }}>
                            Invite <span className="mono-font font-semibold">{invitePreview.code}</span>{invitePreview.serverName ? ` for ${invitePreview.serverName}` : ''} has been revoked by staff.
                          </span>
                        )}
                        {invitePreview.kind === 'expired' && (
                          <span style={{ color: '#F28B8B' }}>
                            Invite <span className="mono-font font-semibold">{invitePreview.code}</span>{invitePreview.serverName ? ` for ${invitePreview.serverName}` : ''} expired ({formatDateTime(invitePreview.expiresAt)}).
                          </span>
                        )}
                        {invitePreview.kind === 'exhausted' && (
                          <span style={{ color: '#F28B8B' }}>
                            Invite <span className="mono-font font-semibold">{invitePreview.code}</span> has reached its maximum uses{invitePreview.maxUses ? ` (${invitePreview.uses}/${invitePreview.maxUses})` : ''}.
                          </span>
                        )}
                        {invitePreview.kind === 'banned' && (
                          <span style={{ color: '#F28B8B' }}>
                            Cannot join via <span className="mono-font font-semibold">{invitePreview.code}</span>: you are banned from this server.
                          </span>
                        )}
                        {invitePreview.kind === 'already-member' && (
                          <>
                            <span style={{ color: 'var(--text-primary)' }}>
                              You are already a member of <strong>{invitePreview.serverName}</strong>.
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                selectServer(invitePreview.serverId);
                                setManagedServerId(invitePreview.serverId);
                                setInvitePreview({ kind: 'idle' });
                                setJoinInput('');
                              }}
                              className="h-7 px-3 rounded-[6px] text-[12px] font-semibold cursor-pointer"
                              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                            >
                              Open Server
                            </button>
                          </>
                        )}
                        {invitePreview.kind === 'ready' && (
                          <div className="space-y-0.5">
                            <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                              Invite <span className="mono-font">{invitePreview.code}</span> ready to join
                            </div>
                            <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                              {invitePreview.note
                                ? invitePreview.note
                                : `Uses: ${invitePreview.uses ?? 0}${invitePreview.maxUses ? ` / ${invitePreview.maxUses}` : ' (unlimited)'} · Expires: ${formatDateTime(invitePreview.expiresAt ?? null)}`}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                    </>
                  )}

                  {isLiveServer && currentServer && (
                    <>
                    <section className="p-5 rounded-[12px] space-y-4" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[14px] font-semibold">Server Profile</h3>
                        {!canManageServer && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}>
                            Read-only (MANAGE_SERVER required)
                          </span>
                        )}
                      </div>

                      {/* Live Discord-style Server Icon & Banner preview + uploaders */}
                      <div
                        className="rounded-[12px] overflow-hidden"
                        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                      >
                        <div className="relative h-32 w-full overflow-hidden flex items-end p-4" style={{ backgroundColor: ovColor }}>
                          {ovBannerUrl && (
                            <img
                              src={ovBannerUrl}
                              alt={`${ovName || currentServer.name} banner`}
                              className="absolute inset-0 w-full h-full object-cover"
                            />
                          )}
                          <div
                            aria-hidden="true"
                            className="absolute inset-0"
                            style={{
                              background: 'linear-gradient(to top, rgba(10,12,16,0.82) 0%, rgba(10,12,16,0.22) 60%, rgba(10,12,16,0.38) 100%)',
                            }}
                          />
                          <div className="relative z-10 flex items-end justify-between gap-3 w-full">
                            <div className="flex items-center gap-3 min-w-0">
                              <button
                                type="button"
                                disabled={!canManageServer || uploadingIcon}
                                onClick={(e) => { e.preventDefault(); iconInputRef.current?.click(); }}
                                title="Upload server icon (1:1)"
                                className="relative w-16 h-16 rounded-[18px] overflow-hidden flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-default group"
                                style={{
                                  backgroundColor: ovColor,
                                  border: '2px solid rgba(255,255,255,0.22)',
                                  color: '#FFFFFF',
                                }}
                              >
                                {ovIconUrl ? (
                                  <img src={ovIconUrl} alt="" className="w-full h-full object-cover" />
                                ) : (
                                  <span className="text-[20px] font-bold">
                                    {(ovName || currentServer.name).trim().slice(0, 2).toUpperCase() || 'LC'}
                                  </span>
                                )}
                                {canManageServer && (
                                  <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity">
                                    {uploadingIcon ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />}
                                  </span>
                                )}
                              </button>
                              <div className="min-w-0">
                                <div className="text-[16px] font-semibold text-white truncate">
                                  {ovName || currentServer.name}
                                </div>
                                <div className="text-[11.5px] text-white/75 truncate">
                                  {ovCategory} · {ovIsPublic ? 'Public in Discover' : 'Invite only'}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              ref={iconInputRef}
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file || !currentServer) return;
                                const lower = file.name.trim().toLowerCase();
                                const mime = (file.type || '').trim().toLowerCase();
                                if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(mime) && !/\.(png|jpe?g|webp|gif)$/i.test(lower)) {
                                  const msg = 'Please choose a PNG, JPG, WebP, or GIF image.';
                                  setOvMediaError(msg);
                                  addToast(msg);
                                  return;
                                }
                                setOvMediaError(null);
                                setCropTarget({ file, kind: 'icon' });
                              }}
                            />
                            <input
                              ref={bannerInputRef}
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file || !currentServer) return;
                                const lower = file.name.trim().toLowerCase();
                                const mime = (file.type || '').trim().toLowerCase();
                                if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(mime) && !/\.(png|jpe?g|webp|gif)$/i.test(lower)) {
                                  const msg = 'Please choose a PNG, JPG, WebP, or GIF image.';
                                  setOvMediaError(msg);
                                  addToast(msg);
                                  return;
                                }
                                setOvMediaError(null);
                                setCropTarget({ file, kind: 'banner' });
                              }}
                            />

                            <button
                              type="button"
                              disabled={!canManageServer || uploadingIcon}
                              onClick={(e) => { e.preventDefault(); iconInputRef.current?.click(); }}
                              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer disabled:opacity-50"
                              style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                            >
                              {uploadingIcon ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                              Upload Icon (1:1)
                            </button>
                            {ovIconUrl && canManageServer && (
                              <button
                                type="button"
                                disabled={uploadingIcon}
                                onClick={async (e) => {
                                  e.preventDefault();
                                  setOvMediaError(null);
                                  setUploadingIcon(true);
                                  const ok = await updateServerRemote(currentServer.id, { icon_url: null });
                                  setUploadingIcon(false);
                                  if (ok) {
                                    setOvIconUrl(null);
                                    await refreshWorkspace();
                                    addToast('Server icon removed.');
                                  } else {
                                    setOvMediaError('Could not remove server icon.');
                                  }
                                }}
                                className="lc-press inline-flex items-center gap-1 h-8 px-2.5 rounded-[7px] text-[12px] cursor-pointer disabled:opacity-50"
                                style={{ color: 'var(--status-dnd)' }}
                              >
                                <Trash2 size={12} />
                                Remove Icon
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={!canManageServer || uploadingBanner}
                              onClick={(e) => { e.preventDefault(); bannerInputRef.current?.click(); }}
                              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer disabled:opacity-50"
                              style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                            >
                              {uploadingBanner ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />}
                              Upload Banner (16:9)
                            </button>
                            {ovBannerUrl && canManageServer && (
                              <button
                                type="button"
                                disabled={uploadingBanner}
                                onClick={async (e) => {
                                  e.preventDefault();
                                  setOvMediaError(null);
                                  setUploadingBanner(true);
                                  const ok = await updateServerRemote(currentServer.id, { banner_url: null });
                                  setUploadingBanner(false);
                                  if (ok) {
                                    setOvBannerUrl(null);
                                    await refreshWorkspace();
                                    addToast('Server banner removed.');
                                  } else {
                                    setOvMediaError('Could not remove server banner.');
                                  }
                                }}
                                className="lc-press inline-flex items-center gap-1 h-8 px-2.5 rounded-[7px] text-[12px] cursor-pointer disabled:opacity-50"
                                style={{ color: 'var(--status-dnd)' }}
                              >
                                <Trash2 size={12} />
                                Remove Banner
                              </button>
                            )}
                            <span className="text-[11px] ml-auto" style={{ color: 'var(--text-muted)' }}>
                              PNG, JPG, WebP, GIF · max 5 MB
                            </span>
                          </div>

                          {ovMediaError && (
                            <div
                              role="alert"
                              className="px-3 py-2 rounded-[8px] flex items-center justify-between gap-2 text-[12px]"
                              style={{
                                backgroundColor: 'rgba(218,55,60,0.12)',
                                border: '1px solid rgba(218,55,60,0.34)',
                                color: '#F6A5A5',
                              }}
                            >
                              <span>{ovMediaError}</span>
                              <button
                                type="button"
                                onClick={() => setOvMediaError(null)}
                                aria-label="Dismiss upload error"
                                className="shrink-0 cursor-pointer"
                              >
                                <X size={13} />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      <label className="block space-y-1">
                        <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>Server Name</span>
                        <input
                          type="text"
                          disabled={!canManageServer}
                          value={ovName}
                          onChange={(e) => setOvName(e.target.value)}
                          placeholder="Server name"
                          className={`${inputCls} disabled:opacity-60`}
                          style={inputStyle}
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>Description</span>
                        <textarea
                          disabled={!canManageServer}
                          value={ovDesc}
                          onChange={(e) => setOvDesc(e.target.value)}
                          placeholder="Tell members what this server is about"
                          rows={2}
                          maxLength={300}
                          className="w-full p-3 rounded-[8px] text-[13px] disabled:opacity-60"
                          style={inputStyle}
                        />
                      </label>
                      <div className="space-y-1.5">
                        <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>Banner Accent</span>
                        <div className="flex flex-wrap items-center gap-2">
                          {SERVER_BANNER_SWATCHES.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              disabled={!canManageServer}
                              onClick={() => setOvColor(hex)}
                              aria-label={`Select banner color ${hex}`}
                              className="w-7 h-7 rounded-[7px] cursor-pointer disabled:opacity-50"
                              style={{
                                backgroundColor: hex,
                                border: ovColor.toLowerCase() === hex.toLowerCase() ? '2px solid #FFFFFF' : '1px solid var(--border-default)',
                              }}
                            />
                          ))}
                          <input
                            type="color"
                            disabled={!canManageServer}
                            value={/^#[0-9A-Fa-f]{6}$/.test(ovColor) ? ovColor : '#1E2028'}
                            onChange={(e) => setOvColor(e.target.value)}
                            className="w-8 h-7 rounded cursor-pointer bg-transparent border-0 disabled:opacity-50"
                          />
                        </div>
                      </div>
                    </section>

                    {/* Discovery Settings */}
                    <section className="p-5 rounded-[12px] space-y-4" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
                      <div>
                        <h3 className="text-[14px] font-semibold">Discovery</h3>
                        <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          Control whether anyone on LiteCord can find and join this server from the Discover page.
                        </p>
                      </div>
                      <div
                        className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-[10px]"
                        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium">Public in Discover</div>
                          <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                            Lists your server publicly in Discover. Banned users remain blocked.
                          </div>
                        </div>
                        <LcSwitch
                          checked={ovIsPublic}
                          onCheckedChange={setOvIsPublic}
                          disabled={!canManageServer}
                          ariaLabel="List server publicly in Discover"
                        />
                      </div>
                      <label className="block space-y-1">
                        <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>Category</span>
                        <select
                          disabled={!canManageServer}
                          value={ovCategory}
                          onChange={(e) => setOvCategory(e.target.value)}
                          className={`${inputCls} disabled:opacity-60`}
                          style={inputStyle}
                        >
                          {SERVER_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                        </select>
                      </label>
                    </section>

                    {/* System & AFK Settings */}
                    <section className="p-5 rounded-[12px] space-y-4" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
                      <div>
                        <h3 className="text-[14px] font-semibold">System &amp; Inactive Channel</h3>
                        <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          Configure where idle voice members move and where welcome/system notices appear.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>AFK Channel</span>
                          <select
                            disabled={!canManageServer}
                            value={ovAfkChannelId}
                            onChange={(e) => setOvAfkChannelId(e.target.value)}
                            className={`${inputCls} disabled:opacity-60`}
                            style={inputStyle}
                          >
                            <option value="">No inactive channel</option>
                            {voiceChannels.map((ch) => (
                              <option key={ch.id} value={ch.id}>{ch.name}</option>
                            ))}
                          </select>
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>AFK Timeout</span>
                          <select
                            disabled={!canManageServer}
                            value={ovAfkTimeout}
                            onChange={(e) => setOvAfkTimeout(Number(e.target.value))}
                            className={`${inputCls} disabled:opacity-60`}
                            style={inputStyle}
                          >
                            {AFK_TIMEOUT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label className="block space-y-1">
                        <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>System Messages Channel</span>
                        <select
                          disabled={!canManageServer}
                          value={ovSystemChannelId}
                          onChange={(e) => setOvSystemChannelId(e.target.value)}
                          className={`${inputCls} disabled:opacity-60`}
                          style={inputStyle}
                        >
                          <option value="">No system messages channel</option>
                          {textChannels.map((ch) => (
                            <option key={ch.id} value={ch.id}>#{ch.name}</option>
                          ))}
                        </select>
                      </label>
                    </section>
                    {currentServer && canManageServer && (
                      <ServerBackupPanel serverId={currentServer.id} serverName={currentServer.name} />
                    )}
                    </>
                  )}
                </div>
              )}

              {/* CHANNELS (ChannelManagerPanel from SA-06) */}
              {tab === 'channels' && currentServer && (
                <ChannelManagerPanel
                  serverId={currentServer.id}
                  onChanged={() => {
                    void loadAll(currentServer.id);
                    void refreshWorkspace();
                  }}
                />
              )}

              {/* DYNAMIC BADGE STUDIO (Phase 4) */}
              {tab === 'badges' && currentServer && (
                <Suspense fallback={<div className="py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>Loading Badge Studio…</div>}>
                  <BadgeStudioPanel
                    serverId={currentServer.id}
                    members={members.map((m) => ({
                      id: m.user_id,
                      username: m.username,
                      friendCode: '',
                      displayName: m.display_name || m.username,
                      initials: (m.display_name || m.username || '?').slice(0, 2).toUpperCase(),
                      avatarColor: '#4F7DF3',
                      avatarUrl: m.avatar_url ?? null,
                      bannerColor: '#1E2028',
                      bio: '',
                      status: 'online',
                    }))}
                    onNotify={(msg) => addToast(msg)}
                  />
                </Suspense>
              )}

              {/* ROLES (Pointer DnD + Atomic reorder_server_roles + Full 25-bit Matrix + Owner Supremacy) */}
              {tab === 'roles' && currentServer && (
                <div className="space-y-3">
                  {!isOwner && (
                    <div
                      className="flex items-center gap-2 px-3.5 py-2.5 rounded-[10px] text-[12px]"
                      style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
                    >
                      <Lock size={14} style={{ color: 'var(--accent)' }} />
                      <span>
                        <strong>Owner Supremacy active:</strong> You can only reorder or edit roles ranked strictly below your highest role (pos {myHighestPos}) and grant permissions you already hold.
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-[250px_1fr] gap-4">
                    <div className="space-y-2">
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          disabled={!canManageRoles}
                          value={newRoleName}
                          onChange={(e) => setNewRoleName(e.target.value)}
                          placeholder="New role name..."
                          className="flex-1 h-8 px-2.5 rounded-[7px] text-[12.5px] disabled:opacity-50"
                          style={inputStyle}
                        />
                        <button
                          type="button"
                          disabled={!canManageRoles || !newRoleName.trim()}
                          onClick={async () => {
                            if (!newRoleName.trim()) return;
                            const nextPos = isOwner
                              ? roles.filter((r) => !r.is_default).length + 1
                              : Math.max(1, Math.min(roles.filter((r) => !r.is_default).length + 1, myHighestPos - 1));
                            const created = await createRoleRemote(
                              currentServer.id,
                              newRoleName.trim(),
                              ROLE_COLORS[roles.length % ROLE_COLORS.length],
                              nextPos,
                              DEFAULT_EVERYONE_BITS,
                            );
                            if (created) {
                              setNewRoleName('');
                              await loadAll(currentServer.id);
                              setSelectedRoleId(created.id);
                              addToast(`Created role "${created.name}"`);
                            } else {
                              addToast('Permission denied or hierarchy blocked.');
                            }
                          }}
                          aria-label="Create role"
                          className="w-8 h-8 rounded-[7px] flex items-center justify-center cursor-pointer disabled:opacity-40"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          <Plus size={15} />
                        </button>
                      </div>

                      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        Drag grip handle (or use arrows) to reorder atomically.
                      </p>

                      <div className="space-y-1.5">
                        {roles.map((r) => {
                          const editableList = roles.filter((x) => !x.is_default);
                          const editableIdx = editableList.findIndex((x) => x.id === r.id);
                          const canTouch = !r.is_default && canModifyRole(isOwner, myHighestPos, myBasePerms, r.position);
                          const active = selectedRoleId === r.id;
                          const isDragging = draggingId === r.id;
                          const isDrop = dropTargetId === r.id;
                          return (
                            <div
                              key={r.id}
                              ref={(el) => { roleRefs.current[r.id] = el; }}
                              onClick={() => setSelectedRoleId(r.id)}
                              className="flex items-center gap-1.5 px-2 py-2 rounded-[8px] cursor-pointer select-none"
                              style={{
                                backgroundColor: active ? 'var(--surface-4)' : 'var(--surface-3)',
                                border: isDrop ? '1.5px solid var(--accent)' : '1px solid var(--border-subtle)',
                                opacity: isDragging ? 0.55 : 1,
                              }}
                            >
                              {canTouch ? (
                                <span
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    e.currentTarget.setPointerCapture?.(e.pointerId);
                                    setDraggingId(r.id);
                                  }}
                                  title="Drag to reorder"
                                  className="cursor-grab active:cursor-grabbing p-0.5 shrink-0"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  <GripVertical size={14} />
                                </span>
                              ) : (
                                <span className="w-5 flex items-center justify-center shrink-0" style={{ color: 'var(--text-muted)' }}>
                                  <Lock size={11} />
                                </span>
                              )}
                              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: r.color_hex }} />
                              <span className="text-[12.5px] font-medium truncate flex-1">{r.name}</span>
                              {!r.is_default && canTouch && (
                                <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                  <button type="button" disabled={editableIdx <= 0} onClick={() => handleMoveArrow(r.id, 'up')} className="p-0.5 disabled:opacity-25 cursor-pointer" aria-label={`Move ${r.name} up`}>
                                    <ArrowUp size={12} />
                                  </button>
                                  <button type="button" disabled={editableIdx >= editableList.length - 1} onClick={() => handleMoveArrow(r.id, 'down')} className="p-0.5 disabled:opacity-25 cursor-pointer" aria-label={`Move ${r.name} down`}>
                                    <ArrowDown size={12} />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Selected Role Editor */}
                    {selectedRole ? (
                      <div className="p-4 rounded-[12px] space-y-4" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            disabled={selectedRole.is_default || !canEditSelectedRole}
                            value={roleNameDraft}
                            onChange={(e) => setRoleNameDraft(e.target.value)}
                            className="flex-1 min-w-[140px] h-9 px-3 rounded-[8px] text-[13px] disabled:opacity-60"
                            style={inputStyle}
                          />
                          <input
                            type="color"
                            disabled={!canEditSelectedRole}
                            value={roleColorDraft}
                            onChange={(e) => setRoleColorDraft(e.target.value)}
                            className="w-9 h-9 rounded cursor-pointer bg-transparent border-0 disabled:opacity-50"
                          />
                          <button
                            type="button"
                            disabled={!canEditSelectedRole || savingRole}
                            onClick={async () => {
                              setSavingRole(true);
                              const ok = await updateRoleRemote(selectedRole.id, {
                                name: selectedRole.is_default ? '@everyone' : roleNameDraft.trim(),
                                color_hex: roleColorDraft,
                              });
                              setSavingRole(false);
                              if (ok) {
                                await loadAll(currentServer.id);
                                addToast('Role saved!');
                              } else {
                                addToast('Permission denied.');
                              }
                            }}
                            className="lc-press px-3.5 h-9 rounded-[8px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
                            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                          >
                            Save
                          </button>
                          {!selectedRole.is_default && canEditSelectedRole && (
                            <button
                              type="button"
                              onClick={() => setDeleteRoleTarget(selectedRole)}
                              aria-label="Delete role"
                              className="w-9 h-9 rounded-[8px] flex items-center justify-center cursor-pointer"
                              style={{ backgroundColor: 'rgba(218,55,60,0.16)', color: '#F28B8B' }}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>

                        {/* Quick Role Color Swatches */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ROLE_COLORS.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              disabled={!canEditSelectedRole}
                              onClick={() => setRoleColorDraft(hex)}
                              aria-label={`Set role color ${hex}`}
                              className="w-5 h-5 rounded-full cursor-pointer disabled:opacity-40"
                              style={{
                                backgroundColor: hex,
                                border: roleColorDraft.toLowerCase() === hex.toLowerCase() ? '2px solid #FFFFFF' : '1px solid var(--border-default)',
                              }}
                            />
                          ))}
                        </div>

                        {/* Honest Role Appearance metadata slot (columns hoist/mentionable/icon_url not yet in DB schema 0001-0013) */}
                        <div
                          className="p-3 rounded-[9px] grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11.5px]"
                          style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span>Hoist (group separately)</span>
                            <span className="mono-font text-[10px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--surface-1)' }}>Schema pending</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span>Mentionable (@role)</span>
                            <span className="mono-font text-[10px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--surface-1)' }}>Schema pending</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span>Role Icon</span>
                            <span className="mono-font text-[10px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--surface-1)' }}>Schema pending</span>
                          </div>
                        </div>

                        {/* Permission Matrix Search */}
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="relative flex-1 min-w-[180px]">
                            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-muted)' }} />
                            <input
                              type="text"
                              value={permSearch}
                              onChange={(e) => setPermSearch(e.target.value)}
                              placeholder={`Search ${PERM_LABELS.length} permissions...`}
                              className="h-8 pl-8 pr-2.5 rounded-[7px] text-[12px] w-full"
                              style={inputStyle}
                            />
                          </div>
                          <span className="text-[11px] mono-font" style={{ color: 'var(--text-muted)' }}>
                            {PERM_LABELS.length} permissions · bitmask {selectedRole.permissions}
                          </span>
                        </div>

                        <div className="space-y-3 max-h-[340px] overflow-y-auto lc-scroll pr-1">
                          {groupedPermLabels.map(([groupName, perms]) => (
                            <div key={groupName} className="space-y-1.5">
                              <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] px-1" style={{ color: 'var(--text-muted)' }}>
                                {groupName}
                              </div>
                              {perms.map((pl) => {
                                const bit = PERM[pl.key];
                                const currentBits = safeBits(selectedRole.permissions);
                                const enabled = hasPerm(currentBits, bit);
                                const actorHoldsBit = isAdmin || (myBasePerms & bit) === bit;
                                const canToggle = canEditSelectedRole && actorHoldsBit && !(pl.key === 'ADMINISTRATOR' && !isOwner && !hasPerm(myBasePerms, PERM.ADMINISTRATOR));
                                return (
                                  <label
                                    key={pl.key}
                                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-[8px]"
                                    style={{
                                      backgroundColor: 'var(--surface-2)',
                                      opacity: canToggle ? 1 : 0.6,
                                      cursor: canToggle ? 'pointer' : 'not-allowed',
                                    }}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[12.5px] font-medium flex items-center gap-1.5">
                                        <span>{pl.label}</span>
                                        {!canToggle && <Lock size={11} style={{ color: 'var(--text-muted)' }} />}
                                      </div>
                                      <div className="text-[10.5px] mono-font" style={{ color: 'var(--text-muted)' }}>{pl.key}</div>
                                    </div>
                                    <input
                                      type="checkbox"
                                      disabled={!canToggle}
                                      checked={enabled}
                                      onChange={async () => {
                                        if (!canToggle) return;
                                        const nextBits = togglePerm(currentBits, bit).toString();
                                        setRoles((prev) => prev.map((r) => (r.id === selectedRole.id ? { ...r, permissions: nextBits } : r)));
                                        const ok = await updateRoleRemote(selectedRole.id, { permissions: nextBits });
                                        if (!ok) {
                                          addToast('Permission denied (cannot grant bits you do not hold).');
                                          await loadAll(currentServer.id);
                                        }
                                      }}
                                      className="w-4 h-4 accent-[#4F7DF3] shrink-0"
                                    />
                                  </label>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <EmptyState icon={<Shield size={18} />} title="Select a role" description="Pick a role on the left to inspect and edit its permissions." compact />
                    )}
                  </div>
                </div>
              )}

              {/* MEMBERS (Search, Role Chips, Warn, Timeout picker 1m/5m/10m/1h/1d/1w, Kick, Ban P0 order!) */}
              {tab === 'members' && currentServer && (
                <div className="space-y-3">
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-muted)' }} />
                    <input
                      type="text"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Search members by name, nickname, @username, or role..."
                      className="h-9 pl-9 pr-3 rounded-[8px] text-[13px] w-full"
                      style={inputStyle}
                    />
                  </div>

                  {loadingRemote && members.length === 0 ? (
                    <div className="space-y-2"><SkeletonRow /><SkeletonRow /><SkeletonRow /></div>
                  ) : filteredMembers.length === 0 ? (
                    <EmptyState icon={<Users size={18} />} title="No members found" description="Try adjusting your search query." compact />
                  ) : (
                    <div className="space-y-2">
                      {filteredMembers.map((m) => {
                        const mIsOwner = m.user_id === serverOwnerId;
                        const canAct = canActOnMemberRow(m);
                        const timeoutLeft = formatTimeoutLeft(m.timeout_until);
                        return (
                          <div key={m.user_id} className="p-3 rounded-[10px] space-y-2" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar initials={m.display_name.slice(0, 2).toUpperCase()} imageUrl={m.avatar_url} color="#4F7DF3" size={32} />
                                <div className="min-w-0">
                                  <div className="text-[13.5px] font-medium flex flex-wrap items-center gap-1.5">
                                    <span>{m.nickname || m.display_name}</span>
                                    {mIsOwner && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-soft)] font-semibold" style={{ color: 'var(--accent)' }}>
                                        Owner
                                      </span>
                                    )}
                                    {timeoutLeft && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded-full inline-flex items-center gap-1" style={{ backgroundColor: 'rgba(229,160,48,0.16)', color: '#F0C060' }}>
                                        <Clock size={10} /> Timed out ({timeoutLeft})
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11.5px] mono-font" style={{ color: 'var(--text-muted)' }}>@{m.username}</div>
                                </div>
                              </div>

                              {canAct && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {canTimeout && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => { setWarnTarget(m); setWarnReason(''); }}
                                        className="h-7 px-2 rounded-[6px] text-[11px] flex items-center gap-1 cursor-pointer"
                                        style={{ backgroundColor: 'rgba(229,160,48,0.14)', color: '#F0C060' }}
                                      >
                                        <AlertTriangle size={12} /> Warn
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => { setTimeoutTarget(m); setTimeoutMs(TIMEOUT_PRESETS[2].ms); setTimeoutReason(''); }}
                                        className="h-7 px-2 rounded-[6px] text-[11px] flex items-center gap-1 cursor-pointer"
                                        style={{ backgroundColor: 'var(--surface-2)', color: 'var(--status-idle)' }}
                                      >
                                        <Clock size={12} /> Timeout
                                      </button>
                                    </>
                                  )}
                                  {canKick && (
                                    <button
                                      type="button"
                                      onClick={() => { setKickTarget(m); setKickReason(''); }}
                                      className="h-7 px-2 rounded-[6px] text-[11px] flex items-center gap-1 cursor-pointer"
                                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                                    >
                                      <UserMinus size={12} /> Kick
                                    </button>
                                  )}
                                  {canBan && (
                                    <button
                                      type="button"
                                      onClick={() => { setBanTarget(m); setBanReason(''); setBanPurgeHours(0); }}
                                      className="h-7 px-2 rounded-[6px] text-[11px] flex items-center gap-1 cursor-pointer"
                                      style={{ backgroundColor: 'rgba(218,55,60,0.16)', color: '#F28B8B' }}
                                    >
                                      <Ban size={12} /> Ban
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Live Role Assignment Chips */}
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {roles.filter((r) => !r.is_default).map((r) => {
                                const has = m.role_ids.includes(r.id);
                                const canAssignRole =
                                  isOwner ||
                                  (canManageRoles &&
                                    canModifyRole(isOwner, myHighestPos, myBasePerms, r.position) &&
                                    canAct);
                                return (
                                  <button
                                    key={r.id}
                                    type="button"
                                    disabled={!canAssignRole}
                                    onClick={async () => {
                                      const ok = await setMemberRoleRemote(currentServer.id, m.user_id, r.id, !has);
                                      if (ok) await loadAll(currentServer.id);
                                      else addToast('Permission denied to modify role.');
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                    style={{
                                      backgroundColor: has ? 'var(--surface-1)' : 'transparent',
                                      border: `1px solid ${has ? r.color_hex : 'var(--border-subtle)'}`,
                                      color: has ? r.color_hex : 'var(--text-muted)',
                                    }}
                                  >
                                    {has && <Check size={10} />}
                                    <span>{r.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* BANS */}
              {tab === 'bans' && currentServer && (
                !canBan ? (
                  <PermissionDeniedState
                    title="Ban list restricted"
                    description="Viewing and revoking bans requires the BAN_MEMBERS permission."
                    permissionLabel="BAN_MEMBERS (bit 512)"
                  />
                ) : (
                  <div className="space-y-3">
                    <div className="relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-muted)' }} />
                      <input
                        type="text"
                        value={banSearch}
                        onChange={(e) => setBanSearch(e.target.value)}
                        placeholder="Search banned users or reasons..."
                        className="h-9 pl-9 pr-3 rounded-[8px] text-[13px] w-full"
                        style={inputStyle}
                      />
                    </div>

                    {filteredBans.length === 0 ? (
                      <EmptyState icon={<Ban size={18} />} title="No banned members" description="Users banned from this server will appear here." compact />
                    ) : (
                      filteredBans.map((b) => (
                        <div key={b.user_id} className="flex items-center justify-between gap-3 px-4 py-3 rounded-[10px]" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
                          <div className="min-w-0">
                            <div className="text-[13.5px] font-medium truncate">
                              {b.display_name} <span className="mono-font text-[12px]" style={{ color: 'var(--text-muted)' }}>@{b.username}</span>
                            </div>
                            <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {b.reason || 'No reason provided'} · Banned {formatDateTime(b.created_at)}{b.expires_at ? ` · Expires ${formatDateTime(b.expires_at)}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setUnbanTarget(b)}
                            className="h-8 px-3 rounded-[7px] text-[12px] flex items-center gap-1.5 cursor-pointer shrink-0"
                            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-primary)', border: '1px solid var(--border-default)' }}
                          >
                            <Undo2 size={13} /> Unban
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )
              )}

              {/* INVITES */}
              {tab === 'invites' && currentServer && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2 items-center justify-between p-4 rounded-[12px]" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
                    <div className="flex flex-wrap gap-2 items-center">
                      <select value={invExpiryHrs} onChange={(e) => setInvExpiryHrs(Number(e.target.value))} className="h-9 px-3 rounded-[8px] text-[12.5px]" style={inputStyle}>
                        <option value={0.5}>30 minutes</option>
                        <option value={1}>1 hour</option>
                        <option value={6}>6 hours</option>
                        <option value={24}>24 hours</option>
                        <option value={168}>7 days</option>
                        <option value={0}>Never expires</option>
                      </select>
                      <select value={invMaxUses} onChange={(e) => setInvMaxUses(Number(e.target.value))} className="h-9 px-3 rounded-[8px] text-[12.5px]" style={inputStyle}>
                        <option value={0}>Unlimited uses</option>
                        <option value={1}>1 use</option>
                        <option value={5}>5 uses</option>
                        <option value={10}>10 uses</option>
                        <option value={25}>25 uses</option>
                        <option value={50}>50 uses</option>
                        <option value={100}>100 uses</option>
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          const expiresIso = invExpiryHrs === 0 ? null : new Date(Date.now() + invExpiryHrs * 3600_000).toISOString();
                          const created = await createServerInviteRemote(currentServer.id, invMaxUses === 0 ? null : invMaxUses, expiresIso);
                          if (created) {
                            const url = `litecord://invite/${created.code}`;
                            void navigator.clipboard?.writeText(url);
                            await loadAll(currentServer.id);
                            addToast(`Invite ${created.code} created & URL copied!`);
                          } else {
                            addToast('Requires CREATE_INVITE permission.');
                          }
                        }}
                        className="lc-press px-4 h-9 rounded-[8px] text-[13px] font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        Generate Invite
                      </button>
                    </div>

                    <label className="inline-flex items-center gap-1.5 text-[12px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                      <input type="checkbox" checked={showAllInvites} onChange={(e) => setShowAllInvites(e.target.checked)} className="accent-[#4F7DF3]" />
                      Show revoked
                    </label>
                  </div>

                  {visibleInvites.length === 0 ? (
                    <EmptyState icon={<Link2 size={18} />} title="No invites yet" description="Generate an invite link above to bring friends into your server." compact />
                  ) : (
                    visibleInvites.map((inv) => {
                      const isRevoked = Boolean(inv.revoked_at);
                      const isExpired = Boolean(inv.expires_at && new Date(inv.expires_at).getTime() < Date.now());
                      const isMaxed = Boolean(inv.max_uses !== null && inv.uses >= inv.max_uses);
                      const pct = inv.max_uses ? Math.min(100, Math.round((inv.uses / inv.max_uses) * 100)) : 0;
                      const inviteUrl = `litecord://invite/${inv.code}`;
                      return (
                        <div
                          key={inv.code}
                          className="p-3.5 rounded-[10px] space-y-2"
                          style={{
                            backgroundColor: 'var(--surface-3)',
                            border: '1px solid var(--border-subtle)',
                            opacity: isRevoked || isExpired ? 0.68 : 1,
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="mono-font text-[13.5px] font-semibold">{inv.code}</span>
                                {isRevoked && <span className="text-[10px] px-1.5 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(218,55,60,0.16)', color: '#F28B8B' }}>Revoked</span>}
                                {!isRevoked && isExpired && <span className="text-[10px] px-1.5 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(229,160,48,0.16)', color: '#F0C060' }}>Expired</span>}
                                {!isRevoked && !isExpired && isMaxed && <span className="text-[10px] px-1.5 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(229,160,48,0.16)', color: '#F0C060' }}>Maxed out</span>}
                              </div>
                              <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                Uses: {inv.uses}{inv.max_uses ? ` / ${inv.max_uses}` : ' (∞)'} · Expires: {formatDateTime(inv.expires_at)}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => { void navigator.clipboard?.writeText(inviteUrl); addToast(`Copied ${inviteUrl}`); }}
                                className="h-7 px-2.5 rounded-[6px] text-[11.5px] inline-flex items-center gap-1 cursor-pointer hover:bg-[var(--surface-4)]"
                                style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
                              >
                                <Copy size={12} /> Copy URL
                              </button>
                              <button
                                type="button"
                                onClick={() => { void navigator.clipboard?.writeText(inv.code); addToast(`Copied ${inv.code}`); }}
                                className="h-7 px-2 rounded-[6px] text-[11.5px] cursor-pointer hover:bg-[var(--surface-4)]"
                                style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
                              >
                                Code
                              </button>
                              {!isRevoked && (
                                <button
                                  type="button"
                                  onClick={() => setRevokeInviteCode(inv.code)}
                                  className="w-7 h-7 rounded-[6px] flex items-center justify-center cursor-pointer"
                                  style={{ backgroundColor: 'rgba(218,55,60,0.14)', color: '#F28B8B' }}
                                  aria-label={`Revoke invite ${inv.code}`}
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                          {inv.max_uses !== null && (
                            <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-1)' }}>
                              <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: isMaxed ? 'var(--status-idle)' : 'var(--accent)' }} />
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* TEMPLATES (Built-in 7-category DEFAULT_GAMING_COMMUNITY_TEMPLATE + DB Templates + Create New Server from Template) */}
              {tab === 'templates' && currentServer && (
                <div className="space-y-4">
                  {/* Featured Built-in 7-category Gaming Community Template */}
                  <section className="p-4 rounded-[12px] space-y-3" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)' }}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <TemplateIcon assetKey="gaming" alt="Gaming Community template" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-[14px] font-semibold">{DEFAULT_GAMING_COMMUNITY_TEMPLATE.name}</h3>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-soft)] font-semibold" style={{ color: 'var(--accent)' }}>
                              Built-in · 7 Categories
                            </span>
                          </div>
                          <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {DEFAULT_GAMING_COMMUNITY_TEMPLATE.description}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setTplCreateTarget({ id: 'gaming-community', name: DEFAULT_GAMING_COMMUNITY_TEMPLATE.name });
                          setTplServerName(`${DEFAULT_GAMING_COMMUNITY_TEMPLATE.name} Server`);
                        }}
                        className="lc-press h-8 px-3.5 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        <Sparkles size={13} />
                        Create New Server
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-1.5">
                      {DEFAULT_GAMING_COMMUNITY_TEMPLATE.categories.map((cat) => {
                        const hasPrivate = cat.channels.some((c) => c.isPrivate);
                        return (
                          <div
                            key={cat.name}
                            className="p-2 rounded-[8px] text-[11px]"
                            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                          >
                            <div className="font-semibold truncate flex items-center gap-1" style={{ color: 'var(--text-primary)' }}>
                              {hasPrivate && <Lock size={10} style={{ color: 'var(--status-idle)' }} />}
                              <span className="truncate">{cat.name}</span>
                            </div>
                            <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {cat.channels.length} ch{cat.channels.some((c) => c.kind === 'stage') ? ' · stage' : ''}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {/* Save Current Server Snapshot */}
                  <section className="p-4 rounded-[12px] space-y-2.5" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
                    <h3 className="text-[13.5px] font-semibold">Save Snapshot of {currentServer.name}</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
                      <input type="text" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Template name..." className={inputCls} style={inputStyle} />
                      <input type="text" value={tplDesc} onChange={(e) => setTplDesc(e.target.value)} placeholder="Description (optional)" className={inputCls} style={inputStyle} />
                      <button
                        type="button"
                        disabled={!canManageServer || !tplName.trim()}
                        onClick={async () => {
                          if (!tplName.trim()) return;
                          const saved = await createServerTemplateRemote(
                            currentServer.id,
                            tplName.trim(),
                            tplDesc.trim() || `Snapshot of ${currentServer.name}`,
                            {
                              channels: serverChannels.map((c) => ({ category: c.category, name: c.name, kind: c.kind })),
                              roles: roles.map((r) => ({ name: r.name, color: r.color_hex, position: r.position, permissions: r.permissions, isEveryone: r.is_default })),
                            },
                          );
                          if (saved) {
                            setTplName('');
                            setTplDesc('');
                            await loadAll(currentServer.id);
                            addToast('Template saved to Supabase!');
                          } else {
                            addToast('Requires MANAGE_SERVER permission.');
                          }
                        }}
                        className="lc-press px-4 h-9 rounded-[8px] text-[13px] font-semibold cursor-pointer shrink-0 disabled:opacity-50"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        Save Snapshot
                      </button>
                    </div>
                  </section>

                  {/* Saved Database Templates */}
                  {templates.length === 0 ? (
                    <EmptyState icon={<LayoutTemplate size={18} />} title="No custom snapshots yet" description="Save a snapshot of your server layout above to clone it anytime." compact />
                  ) : (
                    <div className="space-y-2">
                      {templates.map((t) => (
                        <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-[10px]" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
                          <div className="flex items-center gap-3 min-w-0">
                            <TemplateIcon assetKey={pickTemplateIconKey(t.name)} alt={t.name} />
                            <div className="min-w-0">
                              <div className="text-[13.5px] font-semibold truncate">{t.name}</div>
                              <div className="text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                                <span className="mono-font">{t.code}</span> · {t.serialized_state?.channels?.length ?? 0} channels · {t.serialized_state?.roles?.length ?? 0} roles
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setTplCreateTarget({ id: t.id, name: t.name });
                                setTplServerName(`${t.name} Server`);
                              }}
                              className="h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer"
                              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                            >
                              Use Template
                            </button>
                            <button
                              type="button"
                              onClick={() => { void navigator.clipboard?.writeText(t.code); addToast(`Copied code ${t.code}`); }}
                              className="w-8 h-8 flex items-center justify-center rounded-[7px] cursor-pointer hover:bg-[var(--surface-4)]"
                              aria-label="Copy template code"
                            >
                              <Copy size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTemplateTarget(t)}
                              className="w-8 h-8 flex items-center justify-center rounded-[7px] cursor-pointer"
                              style={{ color: '#F28B8B' }}
                              aria-label="Delete template"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* AUTOMOD */}
              {tab === 'automod' && currentServer && (
                <AutoModPanel serverId={currentServer.id} onChanged={() => void loadAll(currentServer.id)} />
              )}

              {/* REPORTS & WARNINGS */}
              {tab === 'safety' && currentServer && (
                <SafetyReportsPanel serverId={currentServer.id} onChanged={() => void loadAll(currentServer.id)} />
              )}

              {/* LEVELING & XP (Lazy SA-10) */}
              {tab === 'xp' && currentServer && (
                <PanelErrorBoundary title="Leveling & XP panel failed to load">
                  <Suspense fallback={<div className="space-y-2"><SkeletonRow /><SkeletonRow /><SkeletonRow /></div>}>
                    <XpSettingsPanel serverId={currentServer.id} />
                  </Suspense>
                </PanelErrorBoundary>
              )}

              {/* BOTS & INTEGRATIONS (Lazy SA-10) */}
              {tab === 'integrations' && currentServer && (
                <PanelErrorBoundary title="Bots & Integrations panel failed to load">
                  <Suspense fallback={<div className="space-y-2"><SkeletonRow /><SkeletonRow /><SkeletonRow /></div>}>
                    <IntegrationsPanel serverId={currentServer.id} onChanged={() => void loadAll(currentServer.id)} />
                  </Suspense>
                </PanelErrorBoundary>
              )}

              {/* AUDIT LOG (moderation_actions + audit_logs merged & filterable) */}
              {tab === 'audit' && currentServer && (
                auditDenied ? (
                  <PermissionDeniedState
                    title="Audit Log is restricted"
                    description="You need the View Audit Log permission to inspect moderation actions and server change history."
                    permissionLabel="VIEW_AUDIT_LOG (bit 32768)"
                  />
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={auditActionFilter}
                        onChange={(e) => setAuditActionFilter(e.target.value)}
                        aria-label="Filter by action"
                        className="h-9 px-3 rounded-[8px] text-[12.5px] min-w-[160px]"
                        style={inputStyle}
                      >
                        <option value="all">All actions ({auditEntries.length})</option>
                        {uniqueAuditActions.map((act) => (
                          <option key={act} value={act}>{act}</option>
                        ))}
                      </select>
                      <div className="relative flex-1 min-w-[200px]">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-muted)' }} />
                        <input
                          type="text"
                          value={auditSearch}
                          onChange={(e) => setAuditSearch(e.target.value)}
                          placeholder="Filter by actor, target, or reason..."
                          className="h-9 pl-9 pr-3 rounded-[8px] text-[12.5px] w-full"
                          style={inputStyle}
                        />
                      </div>
                    </div>

                    {filteredAudit.length === 0 ? (
                      <EmptyState icon={<ScrollText size={18} />} title="No matching log entries" description="Moderation actions and server audit events will appear here." compact />
                    ) : (
                      <div className="space-y-1.5">
                        {filteredAudit.map((entry) => (
                          <div
                            key={entry.key}
                            className="px-3.5 py-2.5 rounded-[9px] text-[12.5px] space-y-1"
                            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className="mono-font text-[10.5px] px-1.5 py-0.5 rounded uppercase font-semibold"
                                  style={{
                                    backgroundColor: entry.source === 'mod' ? 'rgba(229,160,48,0.16)' : 'var(--accent-soft)',
                                    color: entry.source === 'mod' ? '#F0C060' : 'var(--accent)',
                                  }}
                                >
                                  {entry.action}
                                </span>
                                <span style={{ color: 'var(--text-primary)' }}>
                                  <strong>{resolveUserLabel(entry.actorId)}</strong>
                                  {entry.targetId && (
                                    <>
                                      <span style={{ color: 'var(--text-muted)' }}> → </span>
                                      <span>{resolveUserLabel(entry.targetId)}</span>
                                    </>
                                  )}
                                </span>
                              </div>
                              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {entry.source === 'mod' ? 'Mod' : 'Audit'} · {formatDateTime(entry.createdAt)}
                              </span>
                            </div>
                            {entry.reason && (
                              <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                                {entry.reason}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              )}

              {/* NO-CODE SERVER AUTOMATIONS */}
              {tab === 'automations' && currentServer && (
                !isLiveServer ? (
                  <EmptyState
                    icon={<Zap size={18} />}
                    title="Sign in to configure automations"
                    description="Create trigger → action rules enforced by Supabase RLS."
                  />
                ) : (
                  <PanelErrorBoundary title="No-Code Automations">
                    <Suspense
                      fallback={
                        <div className="py-10 flex justify-center">
                          <Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-muted)' }} />
                        </div>
                      }
                    >
                      <AutomationsPanel serverId={currentServer.id} canManage={canManageServer} />
                    </Suspense>
                  </PanelErrorBoundary>
                )
              )}

              {/* CUSTOM EMOJIS & STICKERS */}
              {tab === 'emojis' && currentServer && (
                !isLiveServer ? (
                  <EmptyState
                    icon={<Smile size={18} />}
                    title="Sign in to manage custom emojis"
                    description="Custom server emojis and stickers sync across every server you join."
                  />
                ) : (
                  <PanelErrorBoundary title="Custom Emojis & Stickers">
                    <Suspense
                      fallback={
                        <div className="py-10 flex justify-center">
                          <Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-muted)' }} />
                        </div>
                      }
                    >
                      <CustomEmojisPanel serverId={currentServer.id} canManage={canManageEmojis} />
                    </Suspense>
                  </PanelErrorBoundary>
                )
              )}

              {/* DELETE SERVER (Owner-only strong exact-name confirmation) */}
              {tab === 'delete' && currentServer && (
                !isOwner ? (
                  <PermissionDeniedState
                    title="Server Owner Only"
                    description="Only the server owner can permanently delete this server."
                    permissionLabel="SERVER_OWNER"
                  />
                ) : (
                  <section
                    className="p-5 rounded-[12px] space-y-4"
                    style={{ backgroundColor: 'rgba(218,55,60,0.08)', border: '1px solid rgba(218,55,60,0.34)' }}
                  >
                    <div className="space-y-1">
                      <h3 className="text-[15px] font-semibold flex items-center gap-2" style={{ color: '#F28B8B' }}>
                        <Trash2 size={16} />
                        Permanently Delete {currentServer.name}
                      </h3>
                      <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        This action is irreversible. Every channel, message, thread, role, invite, ban, warning, AutoMod rule, and setting associated with this server will be permanently deleted.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setDeleteConfirmText(''); setDeleteDialogOpen(true); }}
                      className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--status-dnd)', color: '#FFFFFF' }}
                    >
                      Delete Server…
                    </button>
                  </section>
                )
              )}
              </div>
            </div>

            {/* Sticky floating bottom Unsaved Changes bar (Reset LEFT, Save Changes RIGHT) */}
            {tab === 'overview' && isLiveServer && canManageServer && overviewDirty && (
              <div className="pointer-events-none fixed bottom-5 left-0 sm:left-[218px] right-0 z-[60] flex justify-center px-5">
                <div
                  role="status"
                  aria-live="polite"
                  className="pointer-events-auto lc-pop-in w-full max-w-[740px] flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-[12px]"
                  style={{
                    backgroundColor: 'var(--surface-3)',
                    border: '1px solid var(--border-strong)',
                    boxShadow: 'var(--shadow-popover)',
                  }}
                >
                  <span className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    Careful — you have unsaved changes!
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingOv}
                      onClick={syncOverviewFromServer}
                      className="lc-press h-8 px-3.5 rounded-[8px] text-[12.5px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      disabled={savingOv}
                      onClick={() => void handleSaveOverview()}
                      className="lc-press h-8 px-4 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      {savingOv && <Loader2 size={13} className="animate-spin" />}
                      Save Changes
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>

      {/* WARN MEMBER DIALOG */}
      <Dialog.Root open={Boolean(warnTarget)} onOpenChange={(o) => { if (!o) setWarnTarget(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[80]" style={{ backgroundColor: 'rgba(10,12,16,0.62)' }} />
          <Dialog.Content
            aria-describedby={undefined}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[81] w-[calc(100vw-32px)] max-w-[420px] rounded-[12px] p-5 space-y-3 focus:outline-none"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', boxShadow: 'var(--shadow-popover)' }}
          >
            <Dialog.Title className="text-[15px] font-semibold">
              Warn {warnTarget?.display_name}
            </Dialog.Title>
            <textarea
              rows={3}
              maxLength={500}
              value={warnReason}
              onChange={(e) => setWarnReason(e.target.value)}
              placeholder="Explain why this warning is being issued..."
              className="w-full p-2.5 rounded-[8px] text-[13px]"
              style={inputStyle}
            />
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" className="h-8 px-3 rounded-[7px] text-[12.5px] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}>
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={!warnReason.trim()}
                onClick={async () => {
                  const sb = getSupabase();
                  if (!sb || !currentServer || !warnTarget || !authUserId) return;
                  const { error } = await sb.from('member_warnings').insert({
                    server_id: currentServer.id,
                    target_user_id: warnTarget.user_id,
                    issuer_id: authUserId,
                    reason: warnReason.trim().slice(0, 500),
                  });
                  if (error) addToast(error.message || 'Could not issue warning.');
                  else {
                    addToast(`Warned ${warnTarget.display_name}`);
                    await loadAll(currentServer.id);
                  }
                  setWarnTarget(null);
                }}
                className="h-8 px-4 rounded-[7px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--status-idle)', color: '#111317' }}
              >
                Issue Warning
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* TIMEOUT MEMBER DIALOG (1m / 5m / 10m / 1h / 1d / 1w + reason) */}
      <Dialog.Root open={Boolean(timeoutTarget)} onOpenChange={(o) => { if (!o) setTimeoutTarget(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[80]" style={{ backgroundColor: 'rgba(10,12,16,0.62)' }} />
          <Dialog.Content
            aria-describedby={undefined}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[81] w-[calc(100vw-32px)] max-w-[420px] rounded-[12px] p-5 space-y-3 focus:outline-none"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', boxShadow: 'var(--shadow-popover)' }}
          >
            <Dialog.Title className="text-[15px] font-semibold">
              Timeout {timeoutTarget?.display_name}
            </Dialog.Title>
            <div className="grid grid-cols-3 gap-1.5">
              {TIMEOUT_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setTimeoutMs(p.ms)}
                  className="h-8 rounded-[7px] text-[12.5px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: timeoutMs === p.ms ? 'var(--accent-soft)' : 'var(--surface-2)',
                    border: `1px solid ${timeoutMs === p.ms ? 'var(--accent)' : 'var(--border-subtle)'}`,
                    color: timeoutMs === p.ms ? 'var(--accent)' : 'var(--text-primary)',
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              maxLength={300}
              value={timeoutReason}
              onChange={(e) => setTimeoutReason(e.target.value)}
              placeholder="Optional reason"
              className={inputCls}
              style={inputStyle}
            />
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" className="h-8 px-3 rounded-[7px] text-[12.5px] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}>
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={async () => {
                  if (!currentServer || !timeoutTarget) return;
                  const label = TIMEOUT_PRESETS.find((x) => x.ms === timeoutMs)?.label ?? '';
                  const ok = await timeoutMemberRemote(currentServer.id, timeoutTarget.user_id, timeoutMs, timeoutReason.trim());
                  addToast(ok ? `Timed out ${timeoutTarget.display_name} (${label})` : 'Permission denied');
                  setTimeoutTarget(null);
                  await loadAll(currentServer.id);
                }}
                className="h-8 px-4 rounded-[7px] text-[12.5px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                Apply Timeout
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* KICK CONFIRM DIALOG */}
      <Dialog.Root open={Boolean(kickTarget)} onOpenChange={(o) => { if (!o) setKickTarget(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[80]" style={{ backgroundColor: 'rgba(10,12,16,0.62)' }} />
          <Dialog.Content
            aria-describedby={undefined}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[81] w-[calc(100vw-32px)] max-w-[420px] rounded-[12px] p-5 space-y-3 focus:outline-none"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', boxShadow: 'var(--shadow-popover)' }}
          >
            <Dialog.Title className="text-[15px] font-semibold">
              Kick {kickTarget?.display_name}?
            </Dialog.Title>
            <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              They will be removed from the server and can rejoin with a valid invite.
            </p>
            <input
              type="text"
              maxLength={300}
              value={kickReason}
              onChange={(e) => setKickReason(e.target.value)}
              placeholder="Optional kick reason"
              className={inputCls}
              style={inputStyle}
            />
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" className="h-8 px-3 rounded-[7px] text-[12.5px] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}>
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={async () => {
                  if (!currentServer || !kickTarget) return;
                  const ok = await kickMemberRemote(currentServer.id, kickTarget.user_id, kickReason.trim());
                  addToast(ok ? `Kicked ${kickTarget.display_name}` : 'Permission denied');
                  setKickTarget(null);
                  await loadAll(currentServer.id);
                }}
                className="h-8 px-4 rounded-[7px] text-[12.5px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--status-dnd)', color: '#FFFFFF' }}
              >
                Kick Member
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* BAN MEMBER DIALOG — P0 FIXED ORDER: banMemberRemote FIRST, THEN purgeMemberMessagesRemote! */}
      <Dialog.Root open={Boolean(banTarget)} onOpenChange={(o) => { if (!o) setBanTarget(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[80]" style={{ backgroundColor: 'rgba(10,12,16,0.62)' }} />
          <Dialog.Content
            aria-describedby={undefined}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[81] w-[calc(100vw-32px)] max-w-[440px] rounded-[12px] p-5 space-y-3 focus:outline-none"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', boxShadow: 'var(--shadow-popover)' }}
          >
            <Dialog.Title className="text-[15px] font-semibold">
              Ban {banTarget?.display_name}?
            </Dialog.Title>
            <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              The member is banned first; optional message purging only runs after the ban succeeds.
            </p>
            <select value={banPurgeHours} onChange={(e) => setBanPurgeHours(Number(e.target.value))} className={inputCls} style={inputStyle}>
              <option value={0}>Do not purge messages</option>
              <option value={1}>Purge messages from last 1 hour</option>
              <option value={24}>Purge messages from last 24 hours</option>
              <option value={168}>Purge messages from last 7 days</option>
            </select>
            <input
              type="text"
              maxLength={300}
              value={banReason}
              onChange={(e) => setBanReason(e.target.value)}
              placeholder="Optional ban reason"
              className={inputCls}
              style={inputStyle}
            />
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" className="h-8 px-3 rounded-[7px] text-[12.5px] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}>
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={async () => {
                  if (!currentServer || !banTarget) return;
                  const target = banTarget;
                  // P0 FIX: Execute ban FIRST; ONLY purge messages after ban succeeds!
                  const ok = await banMemberRemote(currentServer.id, target.user_id, banReason.trim());
                  if (!ok) {
                    addToast('Ban denied (check BAN_MEMBERS & role hierarchy). No messages were purged.');
                    setBanTarget(null);
                    return;
                  }
                  const purged = banPurgeHours > 0
                    ? await purgeMemberMessagesRemote(currentServer.id, target.user_id, banPurgeHours)
                    : 0;
                  addToast(`Banned ${target.display_name}${purged ? ` (${purged} msgs purged)` : ''}`);
                  setBanTarget(null);
                  await loadAll(currentServer.id);
                }}
                className="h-8 px-4 rounded-[7px] text-[12.5px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--status-dnd)', color: '#FFFFFF' }}
              >
                Ban Member
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* CREATE NEW SERVER FROM TEMPLATE DIALOG */}
      <Dialog.Root open={Boolean(tplCreateTarget)} onOpenChange={(o) => { if (!o && !applyingTpl) setTplCreateTarget(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[80]" style={{ backgroundColor: 'rgba(10,12,16,0.62)' }} />
          <Dialog.Content
            aria-describedby={undefined}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[81] w-[calc(100vw-32px)] max-w-[420px] rounded-[12px] p-5 space-y-3 focus:outline-none"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', boxShadow: 'var(--shadow-popover)' }}
          >
            <Dialog.Title className="text-[15px] font-semibold">
              Create Server from Template
            </Dialog.Title>
            <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              Cloning blueprint: <strong>{tplCreateTarget?.name}</strong>
            </p>
            <input
              type="text"
              value={tplServerName}
              onChange={(e) => setTplServerName(e.target.value)}
              placeholder="New server name"
              className={inputCls}
              style={inputStyle}
            />
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild disabled={applyingTpl}>
                <button type="button" className="h-8 px-3 rounded-[7px] text-[12.5px] cursor-pointer disabled:opacity-50" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}>
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={applyingTpl || !tplServerName.trim()}
                onClick={() => void handleConfirmTemplateServer()}
                className="h-8 px-4 rounded-[7px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {applyingTpl && <Loader2 size={13} className="animate-spin" />}
                Create Server
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* OWNER-ONLY DELETE SERVER EXACT-NAME CONFIRM DIALOG */}
      <Dialog.Root open={deleteDialogOpen} onOpenChange={(o) => { if (!o && !deletingServer) setDeleteDialogOpen(false); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[90]" style={{ backgroundColor: 'rgba(10,12,16,0.72)' }} />
          <Dialog.Content
            role="alertdialog"
            aria-modal="true"
            aria-describedby={undefined}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[91] w-[calc(100vw-32px)] max-w-[440px] rounded-[12px] p-5 space-y-3 focus:outline-none"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid rgba(218,55,60,0.4)', boxShadow: 'var(--shadow-popover)' }}
          >
            <Dialog.Title className="text-[16px] font-semibold" style={{ color: '#F28B8B' }}>
              Confirm Server Deletion
            </Dialog.Title>
            <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
              Type the exact server name <strong className="mono-font" style={{ color: 'var(--text-primary)' }}>{currentServer?.name}</strong> to permanently delete it.
            </p>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder={currentServer?.name}
              className={inputCls}
              style={inputStyle}
            />
            <div className="flex justify-end gap-2 pt-1">
              <Dialog.Close asChild disabled={deletingServer}>
                <button type="button" className="h-9 px-3.5 rounded-[8px] text-[13px] cursor-pointer disabled:opacity-50" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}>
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={deletingServer || deleteConfirmText !== currentServer?.name}
                onClick={() => void handleDeleteServer()}
                className="h-9 px-4 rounded-[8px] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--status-dnd)', color: '#FFFFFF' }}
              >
                {deletingServer && <Loader2 size={14} className="animate-spin" />}
                Delete Forever
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Reusable ConfirmDialogs (zero window.confirm!) */}
      <ConfirmDialog
        open={Boolean(deleteRoleTarget)}
        onOpenChange={(o) => { if (!o) setDeleteRoleTarget(null); }}
        title="Delete role?"
        description={deleteRoleTarget ? `Delete role "${deleteRoleTarget.name}"? Members holding it will lose its permissions immediately.` : ''}
        confirmLabel="Delete role"
        destructive
        onConfirm={async () => {
          if (!currentServer || !deleteRoleTarget) return;
          const ok = await deleteRoleRemote(deleteRoleTarget.id);
          if (ok) {
            await loadAll(currentServer.id);
            addToast('Role deleted');
          } else {
            addToast('Cannot delete role.');
          }
          setDeleteRoleTarget(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(unbanTarget)}
        onOpenChange={(o) => { if (!o) setUnbanTarget(null); }}
        title="Unban member?"
        description={unbanTarget ? `Allow ${unbanTarget.display_name} (@${unbanTarget.username}) to rejoin this server with a valid invite?` : ''}
        confirmLabel="Unban"
        onConfirm={async () => {
          if (!currentServer || !unbanTarget) return;
          const ok = await unbanMemberRemote(currentServer.id, unbanTarget.user_id);
          addToast(ok ? 'Member unbanned' : 'Permission denied');
          setUnbanTarget(null);
          await loadAll(currentServer.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(revokeInviteCode)}
        onOpenChange={(o) => { if (!o) setRevokeInviteCode(null); }}
        title="Revoke invite?"
        description={revokeInviteCode ? `Invite code ${revokeInviteCode} will immediately stop working for anyone trying to join.` : ''}
        confirmLabel="Revoke"
        destructive
        onConfirm={async () => {
          if (!currentServer || !revokeInviteCode) return;
          const ok = await revokeServerInviteRemote(revokeInviteCode);
          addToast(ok ? 'Invite revoked' : 'Permission denied');
          setRevokeInviteCode(null);
          await loadAll(currentServer.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTemplateTarget)}
        onOpenChange={(o) => { if (!o) setDeleteTemplateTarget(null); }}
        title="Delete template?"
        description={deleteTemplateTarget ? `Delete template snapshot "${deleteTemplateTarget.name}" permanently?` : ''}
        confirmLabel="Delete template"
        destructive
        onConfirm={async () => {
          if (!currentServer || !deleteTemplateTarget) return;
          const ok = await deleteServerTemplateRemote(deleteTemplateTarget.id);
          addToast(ok ? 'Template deleted' : 'Permission denied');
          setDeleteTemplateTarget(null);
          await loadAll(currentServer.id);
        }}
      />

      <ImageCropModal
        file={cropTarget?.file ?? null}
        shape={cropTarget?.kind === 'banner' ? 'banner' : 'squircle'}
        title={cropTarget?.kind === 'banner' ? 'Crop Server Banner' : 'Crop Server Icon'}
        aspect={cropTarget?.kind === 'banner' ? 2.4 : 1}
        outputWidth={cropTarget?.kind === 'banner' ? 1280 : 512}
        outputHeight={cropTarget?.kind === 'banner' ? 534 : 512}
        onCancel={() => setCropTarget(null)}
        onConfirm={async (croppedFile) => {
          const target = cropTarget;
          if (!target) return;
          setCropTarget(null);
          if (target.kind === 'banner') await handleUploadCroppedBanner(croppedFile);
          else await handleUploadCroppedIcon(croppedFile);
        }}
      />
    </>
  );
}
