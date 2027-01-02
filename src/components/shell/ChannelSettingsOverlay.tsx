// Discord-style Full-Screen Channel Settings Overlay with REAL inline tabs:
// Overview · Permissions (channel_permission_overrides) · Invites · Integrations (webhooks) · Delete Channel
// Never kicks the user out to Server Settings when switching tabs.
import { useCallback, useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Check,
  Copy,
  Hash,
  Link2,
  Loader2,
  Plus,
  Settings,
  Shield,
  Trash2,
  UserPlus,
  Webhook,
  X,
} from 'lucide-react';
import type { ChannelItem, ServerCategoryItem } from '../../types/models';
import { getSupabase } from '../../lib/supabase';
import {
  createServerInviteRemote,
  createWebhookRemote,
  deleteWebhookRemote,
  fetchServerInvitesRemote,
  fetchServerRolesRemote,
  fetchWebhooksRemote,
  isUuid,
  revokeServerInviteRemote,
  type RemoteInviteRow,
  type RemoteServerRole,
  type RemoteWebhookRow,
} from '../../lib/supabaseData';
import { PERM, PERM_LABELS } from '../../lib/permissions';

type ChannelTab = 'overview' | 'permissions' | 'invites' | 'integrations';

const SLOWMODE_OPTIONS = [
  { label: 'Off', seconds: 0 },
  { label: '5 seconds', seconds: 5 },
  { label: '15 seconds', seconds: 15 },
  { label: '30 seconds', seconds: 30 },
  { label: '1 minute', seconds: 60 },
  { label: '5 minutes', seconds: 300 },
  { label: '1 hour', seconds: 3600 },
];

const CHANNEL_PERM_KEYS: ReadonlyArray<keyof typeof PERM> = [
  'VIEW_CHANNEL',
  'CREATE_INVITE',
  'SEND_MESSAGES',
  'ATTACH_FILES',
  'EMBED_LINKS',
  'ADD_REACTIONS',
  'MENTION_EVERYONE',
  'MANAGE_MESSAGES',
  'CONNECT_VOICE',
  'SPEAK',
  'STREAM_VIDEO',
  'MUTE_MEMBERS',
  'DEAFEN_MEMBERS',
  'MOVE_MEMBERS',
  'DISCONNECT_MEMBERS',
  'MANAGE_WEBHOOKS',
];

export interface ChannelSettingsOverlayProps {
  channel: ChannelItem | null;
  serverId: string | null;
  categories: ServerCategoryItem[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onDeleteRequest: (channel: ChannelItem) => void;
  onToast: (msg: string) => void;
}

export function ChannelSettingsOverlay({
  channel,
  serverId,
  categories,
  onClose,
  onSaved,
  onDeleteRequest,
  onToast,
}: ChannelSettingsOverlayProps) {
  const [tab, setTab] = useState<ChannelTab>('overview');

  // Overview state
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [slowmode, setSlowmode] = useState(0);
  const [ephemeralTtl, setEphemeralTtl] = useState(0);
  const [userLimit, setUserLimit] = useState(0);
  const [savingOverview, setSavingOverview] = useState(false);

  // Permissions state (real channel_permission_overrides rows)
  const [roles, setRoles] = useState<RemoteServerRole[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [overridesByRole, setOverridesByRole] = useState<Record<string, { allow: bigint; deny: bigint }>>({});
  const [loadingPerms, setLoadingPerms] = useState(false);
  const [savingPerms, setSavingPerms] = useState(false);
  const [permsError, setPermsError] = useState<string | null>(null);

  // Invites state
  const [invites, setInvites] = useState<RemoteInviteRow[]>([]);
  const [loadingInvites, setLoadingInvites] = useState(false);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Integrations (channel webhooks) state
  const [webhooks, setWebhooks] = useState<RemoteWebhookRow[]>([]);
  const [loadingWebhooks, setLoadingWebhooks] = useState(false);
  const [newWebhookName, setNewWebhookName] = useState('');
  const [creatingWebhook, setCreatingWebhook] = useState(false);
  const [oneTimeToken, setOneTimeToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const isVoiceLike = channel?.kind === 'voice' || channel?.kind === 'stage';

  // Reset form when opening a new channel
  useEffect(() => {
    if (!channel) return;
    setTab('overview');
    setName(channel.name);
    setTopic(channel.topic || '');
    setCategoryId(channel.categoryId || '');
    setSlowmode(0);
    setEphemeralTtl(0);
    setUserLimit(0);
    setOneTimeToken(null);
    setPermsError(null);

    const sb = getSupabase();
    if (!sb || !isUuid(channel.id)) return;
    let cancelled = false;
    void sb
      .from('channels')
      .select('slowmode_seconds,topic,category_id,user_limit,ephemeral_ttl_seconds')
      .eq('id', channel.id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        setSlowmode(Number(data.slowmode_seconds ?? 0));
        setEphemeralTtl(Number((data as { ephemeral_ttl_seconds?: number }).ephemeral_ttl_seconds ?? 0));
        setTopic(String(data.topic ?? ''));
        setCategoryId(String(data.category_id ?? ''));
        setUserLimit(Number(data.user_limit ?? 0));
      });
    return () => {
      cancelled = true;
    };
  }, [channel]);

  const loadPermissions = useCallback(async () => {
    if (!channel || !serverId || !isUuid(channel.id) || !isUuid(serverId)) return;
    const sb = getSupabase();
    if (!sb) return;
    setLoadingPerms(true);
    setPermsError(null);
    try {
      const [roleRows, { data: ovRows, error }] = await Promise.all([
        fetchServerRolesRemote(serverId),
        sb
          .from('channel_permission_overrides')
          .select('target_id,allow_bits,deny_bits')
          .eq('channel_id', channel.id)
          .eq('target_type', 'role'),
      ]);
      if (error) {
        setPermsError(error.message || 'Could not load channel permission overrides.');
      }
      const sorted = [...roleRows].sort((a, b) => b.position - a.position);
      setRoles(sorted);
      setSelectedRoleId((prev) => (prev && sorted.some((r) => r.id === prev) ? prev : sorted[0]?.id ?? ''));
      const map: Record<string, { allow: bigint; deny: bigint }> = {};
      for (const row of ovRows ?? []) {
        try {
          map[String(row.target_id)] = {
            allow: BigInt(String(row.allow_bits ?? '0')),
            deny: BigInt(String(row.deny_bits ?? '0')),
          };
        } catch {
          map[String(row.target_id)] = { allow: 0n, deny: 0n };
        }
      }
      setOverridesByRole(map);
    } catch (err) {
      setPermsError(err instanceof Error ? err.message : 'Failed to load permissions.');
    } finally {
      setLoadingPerms(false);
    }
  }, [channel, serverId]);

  const loadInvites = useCallback(async () => {
    if (!serverId || !isUuid(serverId)) return;
    setLoadingInvites(true);
    try {
      const rows = await fetchServerInvitesRemote(serverId);
      setInvites(rows.filter((r) => !r.revoked_at));
    } finally {
      setLoadingInvites(false);
    }
  }, [serverId]);

  const loadWebhooks = useCallback(async () => {
    if (!channel || !serverId || !isUuid(serverId)) return;
    setLoadingWebhooks(true);
    try {
      const rows = await fetchWebhooksRemote(serverId);
      setWebhooks(rows.filter((w) => w.channel_id === channel.id));
    } finally {
      setLoadingWebhooks(false);
    }
  }, [channel, serverId]);

  useEffect(() => {
    if (!channel) return;
    if (tab === 'permissions') void loadPermissions();
    else if (tab === 'invites') void loadInvites();
    else if (tab === 'integrations') void loadWebhooks();
  }, [channel, tab, loadPermissions, loadInvites, loadWebhooks]);

  const handleSaveOverview = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb || !channel || savingOverview) return;
    const cleanName = isVoiceLike
      ? name.trim().slice(0, 40)
      : name.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 40);
    if (!cleanName) return;
    setSavingOverview(true);
    try {
      const { error } = await sb
        .from('channels')
        .update({
          name: cleanName,
          topic: topic.trim().slice(0, 1024),
          slowmode_seconds: isVoiceLike ? 0 : Math.max(0, Math.min(21600, slowmode)),
          ephemeral_ttl_seconds: isVoiceLike ? 0 : ephemeralTtl,
          user_limit: isVoiceLike ? Math.max(0, Math.min(99, userLimit)) : 0,
          category_id: categoryId || null,
        })
        .eq('id', channel.id);
      if (error) {
        onToast(error.message || 'Could not update channel.');
        return;
      }
      await onSaved();
      onToast(`Updated ${isVoiceLike ? '' : '#'}${cleanName}`);
      onClose();
    } finally {
      setSavingOverview(false);
    }
  };

  const setRolePermState = (roleId: string, bit: bigint, state: 'allow' | 'inherit' | 'deny') => {
    setOverridesByRole((prev) => {
      const cur = prev[roleId] ?? { allow: 0n, deny: 0n };
      let allow = cur.allow & ~bit;
      let deny = cur.deny & ~bit;
      if (state === 'allow') allow |= bit;
      else if (state === 'deny') deny |= bit;
      return { ...prev, [roleId]: { allow, deny } };
    });
  };

  const handleSaveRolePermissions = async () => {
    if (!channel || !selectedRoleId || savingPerms) return;
    const sb = getSupabase();
    if (!sb) return;
    const ov = overridesByRole[selectedRoleId] ?? { allow: 0n, deny: 0n };
    setSavingPerms(true);
    setPermsError(null);
    try {
      if (ov.allow === 0n && ov.deny === 0n) {
        const { error } = await sb
          .from('channel_permission_overrides')
          .delete()
          .eq('channel_id', channel.id)
          .eq('target_type', 'role')
          .eq('target_id', selectedRoleId);
        if (error) throw error;
      } else {
        const { error } = await sb.from('channel_permission_overrides').upsert(
          {
            channel_id: channel.id,
            target_type: 'role',
            target_id: selectedRoleId,
            allow_bits: ov.allow.toString(),
            deny_bits: ov.deny.toString(),
          },
          { onConflict: 'channel_id,target_type,target_id' },
        );
        if (error) throw error;
      }
      await onSaved();
      onToast('Channel permissions saved!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save permissions (check Manage Roles/Channels permission).';
      setPermsError(msg);
      onToast(msg);
    } finally {
      setSavingPerms(false);
    }
  };

  const handleCreateInvite = async () => {
    if (!serverId || creatingInvite) return;
    setCreatingInvite(true);
    try {
      const created = await createServerInviteRemote(serverId, null, null);
      if (!created) {
        onToast('Could not create invite (check Create Invite permission).');
        return;
      }
      setInvites((prev) => [created, ...prev]);
      onToast('Invite link created!');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvite = async (code: string) => {
    const ok = await revokeServerInviteRemote(code);
    if (!ok) {
      onToast('Could not revoke invite.');
      return;
    }
    setInvites((prev) => prev.filter((r) => r.code !== code));
    onToast('Invite revoked.');
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!channel || !serverId || !newWebhookName.trim() || creatingWebhook) return;
    setCreatingWebhook(true);
    try {
      const res = await createWebhookRemote(serverId, channel.id, newWebhookName.trim());
      if (!res) {
        onToast('Could not create webhook (check Manage Webhooks permission).');
        return;
      }
      setWebhooks((prev) => [res.row, ...prev]);
      setOneTimeToken(res.oneTimeToken);
      setNewWebhookName('');
      onToast('Webhook created — copy its token now (shown once).');
    } finally {
      setCreatingWebhook(false);
    }
  };

  const handleDeleteWebhook = async (id: string) => {
    const ok = await deleteWebhookRemote(id);
    if (!ok) {
      onToast('Could not delete webhook.');
      return;
    }
    setWebhooks((prev) => prev.filter((w) => w.id !== id));
    onToast('Webhook deleted.');
  };

  const selectedOverride = overridesByRole[selectedRoleId] ?? { allow: 0n, deny: 0n };
  const visiblePermDefs = PERM_LABELS.filter((p) => CHANNEL_PERM_KEYS.includes(p.key));

  return (
    <Dialog.Root open={channel !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[95]" style={{ backgroundColor: 'rgba(10, 12, 16, 0.78)' }} />
        <Dialog.Content
          aria-describedby={undefined}
          className="lc-pop-in fixed inset-0 z-[96] flex flex-col sm:flex-row overflow-hidden focus:outline-none"
          style={{ backgroundColor: 'var(--surface-2)' }}
        >
          {channel && (
            <>
              {/* Left Discord-style Navigation Rail */}
              <aside
                className="w-full sm:w-[230px] shrink-0 p-3 sm:p-4 sm:pt-12 flex flex-row sm:flex-col gap-1 overflow-x-auto sm:overflow-y-auto lc-scroll"
                style={{ backgroundColor: 'var(--surface-1)', borderRight: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)' }}
              >
                <div className="hidden sm:block px-2.5 pb-2 text-[11.5px] font-bold uppercase tracking-[0.06em] truncate" style={{ color: 'var(--text-muted)' }}>
                  {isVoiceLike ? '🔊 ' : '# '}
                  {channel.name}
                </div>
                {([
                  { id: 'overview', label: 'Overview', icon: Settings },
                  { id: 'permissions', label: 'Permissions', icon: Shield },
                  { id: 'invites', label: 'Invites', icon: UserPlus },
                  { id: 'integrations', label: 'Integrations', icon: Webhook },
                ] as const).map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className="shrink-0 sm:w-full flex items-center gap-2.5 px-3 h-9 rounded-[8px] text-[13.5px] cursor-pointer text-left transition-colors hover:bg-[var(--surface-3)]"
                      style={{
                        backgroundColor: active ? 'var(--surface-3)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        fontWeight: active ? 600 : 500,
                      }}
                    >
                      <Icon size={15} strokeWidth={1.8} style={{ color: active ? 'var(--accent)' : undefined }} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
                <div className="hidden sm:block my-2 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                <button
                  type="button"
                  onClick={() => onDeleteRequest(channel)}
                  className="shrink-0 sm:w-full flex items-center gap-2.5 px-3 h-9 rounded-[8px] text-[13.5px] font-medium cursor-pointer text-left hover:bg-[rgba(218,55,60,0.14)]"
                  style={{ color: 'var(--status-dnd)' }}
                >
                  <Trash2 size={15} strokeWidth={1.8} />
                  <span>Delete Channel</span>
                </button>
              </aside>

              {/* Main Content Area */}
              <main className="flex-1 min-w-0 overflow-y-auto lc-scroll px-5 sm:px-8 md:px-14 pt-6 sm:pt-12 pb-16 relative">
                <div className="fixed top-10 right-5 sm:top-10 sm:right-8 flex flex-col items-center gap-1 z-10">
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      aria-label="Close channel settings"
                      className="lc-press w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-1)',
                        border: '1.5px solid var(--border-strong)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <X size={18} strokeWidth={1.8} />
                    </button>
                  </Dialog.Close>
                  <span className="hidden sm:inline text-[10.5px] font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    ESC
                  </span>
                </div>

                <div className="max-w-[700px] space-y-6">
                  {tab === 'overview' && (
                    <form onSubmit={(e) => void handleSaveOverview(e)} className="space-y-6">
                      <div>
                        <Dialog.Title className="text-[22px] font-bold tracking-[-0.015em]" style={{ color: 'var(--text-primary)' }}>
                          Overview
                        </Dialog.Title>
                        <p className="text-[13px] mt-1" style={{ color: 'var(--text-muted)' }}>
                          Supports Unicode, fancy fonts, and emojis in channel names.
                        </p>
                      </div>

                      <label className="block space-y-2">
                        <span className="text-[12px] font-bold uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                          Channel Name
                        </span>
                        <input
                          autoFocus
                          type="text"
                          required
                          maxLength={80}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className="w-full h-11 px-3.5 rounded-[9px] text-[15px] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                          style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        />
                      </label>

                      <label className="block space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[12px] font-bold uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                            Channel Topic
                          </span>
                          <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            {topic.length} / 1024
                          </span>
                        </div>
                        <textarea
                          rows={4}
                          maxLength={1024}
                          value={topic}
                          onChange={(e) => setTopic(e.target.value)}
                          placeholder="Let everyone know how to use this channel!"
                          className="w-full p-3.5 rounded-[9px] text-[14.5px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                          style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        />
                      </label>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {!isVoiceLike && (
                          <label className="block space-y-2 sm:col-span-2">
                            <span className="text-[12px] font-bold uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                              Disappearing Messages (Auto-Delete Timer)
                            </span>
                            <select
                              value={ephemeralTtl}
                              onChange={(e) => setEphemeralTtl(Number(e.target.value))}
                              className="w-full h-11 px-3 rounded-[9px] text-[14px]"
                              style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                            >
                              <option value={0}>Off (keep permanently)</option>
                              <option value={300}>5 minutes</option>
                              <option value={3600}>1 hour</option>
                              <option value={86400}>24 hours</option>
                              <option value={604800}>7 days</option>
                            </select>
                          </label>
                        )}
                        {categories.length > 0 && (
                          <label className="block space-y-2">
                            <span className="text-[12px] font-bold uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                              Category
                            </span>
                            <select
                              value={categoryId}
                              onChange={(e) => setCategoryId(e.target.value)}
                              className="w-full h-11 px-3 rounded-[9px] text-[14px]"
                              style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                            >
                              <option value="">Uncategorized</option>
                              {categories.map((c) => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                              ))}
                            </select>
                          </label>
                        )}
                        {isVoiceLike ? (
                          <label className="block space-y-2">
                            <span className="text-[12px] font-bold uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                              User Limit (0 = Unlimited)
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={99}
                              value={userLimit}
                              onChange={(e) => setUserLimit(Math.max(0, Math.min(99, Number(e.target.value) || 0)))}
                              className="w-full h-11 px-3.5 rounded-[9px] text-[14px] tabular-nums"
                              style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                            />
                          </label>
                        ) : (
                          <label className="block space-y-2">
                            <span className="text-[12px] font-bold uppercase tracking-[0.05em]" style={{ color: 'var(--text-secondary)' }}>
                              Slowmode
                            </span>
                            <select
                              value={slowmode}
                              onChange={(e) => setSlowmode(Number(e.target.value))}
                              className="w-full h-11 px-3 rounded-[9px] text-[14px]"
                              style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                            >
                              {SLOWMODE_OPTIONS.map((opt) => (
                                <option key={opt.seconds} value={opt.seconds}>{opt.label}</option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-2.5 pt-4" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                        <Dialog.Close asChild>
                          <button
                            type="button"
                            className="lc-press h-10 px-4 rounded-[9px] text-[13.5px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                            style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                          >
                            Cancel
                          </button>
                        </Dialog.Close>
                        <button
                          type="submit"
                          disabled={savingOverview}
                          className="lc-press h-10 px-5 rounded-[9px] text-[13.5px] font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          {savingOverview && <Loader2 size={15} strokeWidth={1.75} className="animate-spin" />}
                          Save Changes
                        </button>
                      </div>
                    </form>
                  )}

                  {tab === 'permissions' && (
                    <div className="space-y-5">
                      <div>
                        <Dialog.Title className="text-[22px] font-bold tracking-[-0.015em]" style={{ color: 'var(--text-primary)' }}>
                          Channel Permissions
                        </Dialog.Title>
                        <p className="text-[13px] mt-1" style={{ color: 'var(--text-muted)' }}>
                          Configure per-role Allow / Inherit / Deny overrides for {isVoiceLike ? channel.name : `#${channel.name}`}.
                        </p>
                      </div>

                      {permsError && (
                        <div className="px-3.5 py-2.5 rounded-[9px] text-[12.5px]" style={{ backgroundColor: 'rgba(218,55,60,0.12)', border: '1px solid rgba(218,55,60,0.3)', color: '#F59B9B' }}>
                          {permsError}
                        </div>
                      )}

                      {loadingPerms ? (
                        <div className="py-12 flex items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                          <Loader2 size={16} className="animate-spin" />
                          <span>Loading roles &amp; overrides…</span>
                        </div>
                      ) : roles.length === 0 ? (
                        <div className="p-6 rounded-[12px] text-[13px]" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
                          No server roles found.
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap gap-2">
                            {roles.map((r) => {
                              const active = r.id === selectedRoleId;
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  onClick={() => setSelectedRoleId(r.id)}
                                  className="lc-press inline-flex items-center gap-2 h-8 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                                  style={{
                                    backgroundColor: active ? 'var(--surface-3)' : 'var(--surface-1)',
                                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                                  }}
                                >
                                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: r.color_hex || '#80848E' }} />
                                  <span>{r.name}</span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="rounded-[12px] divide-y overflow-hidden" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)' }}>
                            {visiblePermDefs.map((def) => {
                              const bit = PERM[def.key];
                              const state: 'allow' | 'inherit' | 'deny' =
                                (selectedOverride.deny & bit) !== 0n
                                  ? 'deny'
                                  : (selectedOverride.allow & bit) !== 0n
                                    ? 'allow'
                                    : 'inherit';
                              return (
                                <div key={def.key} className="px-4 py-2.5 flex items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
                                  <div className="min-w-0">
                                    <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                                      {def.label}
                                    </div>
                                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                      {def.group}
                                    </div>
                                  </div>
                                  <div className="inline-flex items-center rounded-[7px] p-0.5 shrink-0" style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-subtle)' }}>
                                    <button
                                      type="button"
                                      aria-label={`Deny ${def.label}`}
                                      onClick={() => setRolePermState(selectedRoleId, bit, 'deny')}
                                      className="w-7 h-7 rounded-[5px] flex items-center justify-center cursor-pointer text-[12px] font-bold"
                                      style={{
                                        backgroundColor: state === 'deny' ? 'var(--status-dnd)' : 'transparent',
                                        color: state === 'deny' ? '#FFFFFF' : 'var(--text-muted)',
                                      }}
                                    >
                                      <X size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Inherit ${def.label}`}
                                      onClick={() => setRolePermState(selectedRoleId, bit, 'inherit')}
                                      className="w-7 h-7 rounded-[5px] flex items-center justify-center cursor-pointer text-[12px] font-bold"
                                      style={{
                                        backgroundColor: state === 'inherit' ? 'var(--surface-3)' : 'transparent',
                                        color: state === 'inherit' ? 'var(--text-primary)' : 'var(--text-muted)',
                                      }}
                                    >
                                      /
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Allow ${def.label}`}
                                      onClick={() => setRolePermState(selectedRoleId, bit, 'allow')}
                                      className="w-7 h-7 rounded-[5px] flex items-center justify-center cursor-pointer text-[12px] font-bold"
                                      style={{
                                        backgroundColor: state === 'allow' ? 'var(--status-online)' : 'transparent',
                                        color: state === 'allow' ? '#FFFFFF' : 'var(--text-muted)',
                                      }}
                                    >
                                      <Check size={13} />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex items-center justify-end gap-2.5 pt-2">
                            <button
                              type="button"
                              onClick={() => void loadPermissions()}
                              className="lc-press h-10 px-4 rounded-[9px] text-[13.5px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                              style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                            >
                              Reset
                            </button>
                            <button
                              type="button"
                              disabled={savingPerms}
                              onClick={() => void handleSaveRolePermissions()}
                              className="lc-press h-10 px-5 rounded-[9px] text-[13.5px] font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
                              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                            >
                              {savingPerms && <Loader2 size={15} className="animate-spin" />}
                              Save Permissions
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {tab === 'invites' && (
                    <div className="space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <Dialog.Title className="text-[22px] font-bold tracking-[-0.015em]" style={{ color: 'var(--text-primary)' }}>
                            Invites
                          </Dialog.Title>
                          <p className="text-[13px] mt-1" style={{ color: 'var(--text-muted)' }}>
                            Manage active invite links for this server right here.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={creatingInvite}
                          onClick={() => void handleCreateInvite()}
                          className="lc-press inline-flex items-center gap-2 h-9 px-4 rounded-[9px] text-[13px] font-semibold cursor-pointer disabled:opacity-60"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          {creatingInvite ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                          <span>Create Invite</span>
                        </button>
                      </div>

                      {loadingInvites ? (
                        <div className="py-10 flex items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                          <Loader2 size={16} className="animate-spin" />
                          <span>Loading invites…</span>
                        </div>
                      ) : invites.length === 0 ? (
                        <div className="p-6 rounded-[12px] text-[13px] text-center" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
                          No active invites yet — click Create Invite to generate one.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {invites.map((inv) => {
                            const url = `litecord://invite/${inv.code}`;
                            const copied = copiedCode === inv.code;
                            return (
                              <div
                                key={inv.code}
                                className="p-3.5 rounded-[10px] flex flex-wrap items-center justify-between gap-3"
                                style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                              >
                                <div className="min-w-0 flex items-center gap-2.5">
                                  <Link2 size={15} style={{ color: 'var(--accent)' }} className="shrink-0" />
                                  <div className="min-w-0">
                                    <div className="mono-font text-[13px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                      {url}
                                    </div>
                                    <div className="text-[11.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                      Uses: {inv.uses}{inv.max_uses ? ` / ${inv.max_uses}` : ' (unlimited)'}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void navigator.clipboard?.writeText(url);
                                      setCopiedCode(inv.code);
                                      onToast('Invite link copied!');
                                      window.setTimeout(() => setCopiedCode((c) => (c === inv.code ? null : c)), 1600);
                                    }}
                                    className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer"
                                    style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)' }}
                                  >
                                    {copied ? <Check size={13} style={{ color: 'var(--status-online)' }} /> : <Copy size={13} />}
                                    <span>{copied ? 'Copied' : 'Copy'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleRevokeInvite(inv.code)}
                                    className="lc-press h-8 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer hover:bg-[rgba(218,55,60,0.16)]"
                                    style={{ color: 'var(--status-dnd)' }}
                                  >
                                    Revoke
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {tab === 'integrations' && (
                    <div className="space-y-5">
                      <div>
                        <Dialog.Title className="text-[22px] font-bold tracking-[-0.015em]" style={{ color: 'var(--text-primary)' }}>
                          Integrations &amp; Webhooks
                        </Dialog.Title>
                        <p className="text-[13px] mt-1" style={{ color: 'var(--text-muted)' }}>
                          Create SHA-256 secured webhooks to post automated updates into {isVoiceLike ? channel.name : `#${channel.name}`}.
                        </p>
                      </div>

                      <form onSubmit={(e) => void handleCreateWebhook(e)} className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          maxLength={64}
                          value={newWebhookName}
                          onChange={(e) => setNewWebhookName(e.target.value)}
                          placeholder="Webhook name (e.g. GitHub Alerts)"
                          className="flex-1 min-w-[200px] h-10 px-3.5 rounded-[9px] text-[13.5px] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                          style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                        />
                        <button
                          type="submit"
                          disabled={creatingWebhook || !newWebhookName.trim()}
                          className="lc-press inline-flex items-center gap-2 h-10 px-4 rounded-[9px] text-[13px] font-semibold cursor-pointer disabled:opacity-60"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          {creatingWebhook ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                          <span>Create Webhook</span>
                        </button>
                      </form>

                      {oneTimeToken && (
                        <div
                          className="p-3.5 rounded-[10px] space-y-2"
                          style={{ backgroundColor: 'rgba(35,165,89,0.12)', border: '1px solid rgba(35,165,89,0.34)' }}
                        >
                          <div className="text-[12.5px] font-semibold" style={{ color: 'var(--status-online)' }}>
                            One-time Webhook Token (copy now — never shown again):
                          </div>
                          <div className="flex items-center gap-2">
                            <code className="flex-1 min-w-0 truncate mono-font text-[12px] px-2.5 py-1.5 rounded-[6px]" style={{ backgroundColor: 'var(--surface-0)', color: 'var(--text-primary)' }}>
                              {oneTimeToken}
                            </code>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(oneTimeToken);
                                setCopiedToken(true);
                                onToast('Webhook token copied!');
                                window.setTimeout(() => setCopiedToken(false), 1600);
                              }}
                              className="lc-press inline-flex items-center gap-1 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer shrink-0"
                              style={{ backgroundColor: 'var(--status-online)', color: '#FFFFFF' }}
                            >
                              {copiedToken ? <Check size={13} /> : <Copy size={13} />}
                              <span>{copiedToken ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {loadingWebhooks ? (
                        <div className="py-10 flex items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                          <Loader2 size={16} className="animate-spin" />
                          <span>Loading webhooks…</span>
                        </div>
                      ) : webhooks.length === 0 ? (
                        <div className="p-6 rounded-[12px] text-[13px] text-center" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
                          No webhooks attached to this channel yet.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {webhooks.map((wh) => (
                            <div
                              key={wh.id}
                              className="p-3.5 rounded-[10px] flex items-center justify-between gap-3"
                              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                                  <Hash size={15} />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                    {wh.name}
                                  </div>
                                  <div className="text-[11px]" style={{ color: wh.is_active ? 'var(--status-online)' : 'var(--text-muted)' }}>
                                    {wh.is_active ? 'Active' : 'Paused'}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleDeleteWebhook(wh.id)}
                                className="lc-press inline-flex items-center gap-1 h-8 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer hover:bg-[rgba(218,55,60,0.16)]"
                                style={{ color: 'var(--status-dnd)' }}
                              >
                                <Trash2 size={13} />
                                <span>Delete</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </main>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
