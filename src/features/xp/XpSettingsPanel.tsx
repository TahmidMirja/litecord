// Live XP & Leveling Admin Panel — 100% Free Forever, zero paywalls.
// Manages exact 0013 columns on public.xp_settings, public.xp_reward_roles, and calls
// public.adjust_member_xp(p_server_id, p_target_user_id, p_delta, p_reason) RPC (audited).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sliders,
  Trash2,
  Trophy,
  UserCog,
} from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  ErrorRetryCard,
  LcSwitch,
  SkeletonRow,
} from '../../components/ui/primitives';
import { PERM, hasPerm } from '../../lib/permissions';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import XpLeaderboardView from './XpLeaderboardView';

interface XpSettingsRow {
  server_id: string;
  enabled: boolean;
  min_xp: number;
  max_xp: number;
  cooldown_seconds: number;
  announce_channel_id: string | null;
  excluded_channel_ids: string[];
  excluded_role_ids: string[];
}

interface RewardRoleRow {
  id: string;
  server_id: string;
  level: number;
  role_id: string;
  created_at: string;
}

interface RoleLite {
  id: string;
  name: string;
  color_hex: string;
  position: number;
  is_default: boolean;
  permissions: string;
}

interface ChannelLite {
  id: string;
  name: string;
  kind: string;
}

interface MemberLite {
  user_id: string;
  display_name: string;
  username: string;
  nickname: string | null;
}

function safeBits(raw: string): bigint {
  try {
    return BigInt(raw || '0');
  } catch {
    return 0n;
  }
}

export default function XpSettingsPanel({ serverId }: { serverId: string }) {
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [showLeaderboard, setShowLeaderboard] = useState(false);

  // Settings draft (mirrors public.xp_settings exactly)
  const [enabled, setEnabled] = useState(true);
  const [minXp, setMinXp] = useState(15);
  const [maxXp, setMaxXp] = useState(25);
  const [cooldownSeconds, setCooldownSeconds] = useState(60);
  const [announceChannelId, setAnnounceChannelId] = useState('');
  const [excludedChannelIds, setExcludedChannelIds] = useState<string[]>([]);
  const [excludedRoleIds, setExcludedRoleIds] = useState<string[]>([]);
  const [savingSettings, setSavingSettings] = useState(false);

  // Supporting metadata
  const [channels, setChannels] = useState<ChannelLite[]>([]);
  const [roles, setRoles] = useState<RoleLite[]>([]);
  const [members, setMembers] = useState<MemberLite[]>([]);
  const [rewards, setRewards] = useState<RewardRoleRow[]>([]);

  // Reward role CRUD
  const [newRewardLevel, setNewRewardLevel] = useState(5);
  const [newRewardRoleId, setNewRewardRoleId] = useState('');
  const [addingReward, setAddingReward] = useState(false);
  const [deleteRewardTarget, setDeleteRewardTarget] = useState<RewardRoleRow | null>(null);
  const [editingRewardLevels, setEditingRewardLevels] = useState<Record<string, number>>({});
  const [savingRewardId, setSavingRewardId] = useState<string | null>(null);

  // Admin XP adjustment
  const [adjustUserId, setAdjustUserId] = useState('');
  const [adjustDelta, setAdjustDelta] = useState(100);
  const [adjustReason, setAdjustReason] = useState('');
  const [adjusting, setAdjusting] = useState(false);
  const [leaderboardKey, setLeaderboardKey] = useState(0);

  const loadSeqRef = useRef(0);

  const flash = useCallback((kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
  }, []);

  const loadAll = useCallback(async (isRetry = false) => {
    const seq = ++loadSeqRef.current;
    const sb = getSupabase();
    if (!sb) {
      setError('Supabase is not configured. Sign in to manage XP settings.');
      setLoading(false);
      setRetrying(false);
      return;
    }
    if (!isUuid(serverId)) {
      setError('Select a synced server to configure XP & leveling.');
      setLoading(false);
      setRetrying(false);
      return;
    }

    if (isRetry) setRetrying(true);
    else setLoading(true);
    setError(null);

    try {
      const [settingsRes, rewardsRes, channelsRes, rolesRes, membersRes] = await Promise.all([
        sb
          .from('xp_settings')
          .select('server_id,enabled,min_xp,max_xp,cooldown_seconds,announce_channel_id,excluded_channel_ids,excluded_role_ids')
          .eq('server_id', serverId)
          .maybeSingle(),
        sb
          .from('xp_reward_roles')
          .select('id,server_id,level,role_id,created_at')
          .eq('server_id', serverId)
          .order('level', { ascending: true }),
        sb
          .from('channels')
          .select('id,name,kind')
          .eq('server_id', serverId)
          .order('position', { ascending: true }),
        sb
          .from('roles')
          .select('id,name,color_hex,position,is_default,permissions')
          .eq('server_id', serverId)
          .order('position', { ascending: false }),
        sb
          .from('server_members')
          .select('user_id,nickname')
          .eq('server_id', serverId),
      ]);

      if (settingsRes.error) throw new Error(settingsRes.error.message);
      if (rewardsRes.error) throw new Error(rewardsRes.error.message);
      if (channelsRes.error) throw new Error(channelsRes.error.message);
      if (rolesRes.error) throw new Error(rolesRes.error.message);
      if (membersRes.error) throw new Error(membersRes.error.message);

      const memRows = membersRes.data ?? [];
      const memIds = memRows.map((m) => m.user_id as string);
      const profMap = new Map<string, { display_name: string; username: string }>();
      if (memIds.length > 0) {
        const profRes = await sb.from('profiles').select('id,display_name,username').in('id', memIds);
        if (profRes.error) throw new Error(profRes.error.message);
        for (const p of profRes.data ?? []) {
          profMap.set(p.id as string, {
            display_name: (p.display_name as string) || (p.username as string) || 'Member',
            username: (p.username as string) || 'member',
          });
        }
      }

      if (seq !== loadSeqRef.current) return;

      const s = settingsRes.data as XpSettingsRow | null;
      if (s) {
        setEnabled(Boolean(s.enabled));
        setMinXp(Number(s.min_xp ?? 15));
        setMaxXp(Number(s.max_xp ?? 25));
        setCooldownSeconds(Number(s.cooldown_seconds ?? 60));
        setAnnounceChannelId(s.announce_channel_id ?? '');
        setExcludedChannelIds(Array.isArray(s.excluded_channel_ids) ? s.excluded_channel_ids : []);
        setExcludedRoleIds(Array.isArray(s.excluded_role_ids) ? s.excluded_role_ids : []);
      } else {
        setEnabled(true);
        setMinXp(15);
        setMaxXp(25);
        setCooldownSeconds(60);
        setAnnounceChannelId('');
        setExcludedChannelIds([]);
        setExcludedRoleIds([]);
      }

      const loadedChannels = (channelsRes.data ?? []) as ChannelLite[];
      const loadedRoles: RoleLite[] = (rolesRes.data ?? []).map((r) => ({
        id: r.id as string,
        name: (r.name as string) || 'Role',
        color_hex: (r.color_hex as string) || '#4F7DF3',
        position: Number(r.position ?? 0),
        is_default: Boolean(r.is_default),
        permissions: String(r.permissions ?? '0'),
      }));
      const loadedRewards = (rewardsRes.data ?? []) as RewardRoleRow[];
      const loadedMembers: MemberLite[] = memRows.map((m) => {
        const uid = m.user_id as string;
        const p = profMap.get(uid);
        return {
          user_id: uid,
          display_name: p?.display_name ?? 'Member',
          username: p?.username ?? 'member',
          nickname: (m.nickname as string | null) ?? null,
        };
      });

      setChannels(loadedChannels);
      setRoles(loadedRoles);
      setRewards(loadedRewards);
      setMembers(loadedMembers);

      const levelEdits: Record<string, number> = {};
      for (const rr of loadedRewards) levelEdits[rr.id] = rr.level;
      setEditingRewardLevels(levelEdits);

      const assignable = loadedRoles.filter((r) => !r.is_default);
      if (assignable.length > 0 && !assignable.some((r) => r.id === newRewardRoleId)) {
        setNewRewardRoleId(assignable[0].id);
      }
      if (loadedMembers.length > 0 && !loadedMembers.some((m) => m.user_id === adjustUserId)) {
        setAdjustUserId(loadedMembers[0].user_id);
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load XP settings.');
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
        setRetrying(false);
      }
    }
  }, [serverId]);

  useEffect(() => {
    setNotice(null);
    void loadAll(false);
  }, [loadAll]);

  const textChannels = useMemo(
    () => channels.filter((c) => c.kind === 'text' || c.kind === 'announcement'),
    [channels],
  );
  const assignableRoles = useMemo(() => roles.filter((r) => !r.is_default), [roles]);
  const roleMap = useMemo(() => {
    const m = new Map<string, RoleLite>();
    for (const r of roles) m.set(r.id, r);
    return m;
  }, [roles]);

  const selectedRewardRole = roleMap.get(newRewardRoleId) ?? null;
  const selectedRewardIsAdmin = selectedRewardRole
    ? hasPerm(safeBits(selectedRewardRole.permissions), PERM.ADMINISTRATOR)
    : false;

  const toggleExcludedChannel = (id: string) => {
    setExcludedChannelIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleExcludedRole = (id: string) => {
    setExcludedRoleIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSaveSettings = async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(serverId)) return;

    const safeMin = Math.round(minXp);
    const safeMax = Math.round(maxXp);
    const safeCooldown = Math.round(cooldownSeconds);

    if (safeMin < 1 || safeMin > 100) {
      flash('err', 'Minimum XP must be between 1 and 100.');
      return;
    }
    if (safeMax < 1 || safeMax > 200 || safeMax < safeMin) {
      flash('err', 'Maximum XP must be between Minimum XP and 200.');
      return;
    }
    if (safeCooldown < 5 || safeCooldown > 3600) {
      flash('err', 'Cooldown must be between 5 and 3600 seconds.');
      return;
    }

    setSavingSettings(true);
    setNotice(null);
    try {
      const { error: upErr } = await sb.from('xp_settings').upsert(
        {
          server_id: serverId,
          enabled,
          min_xp: safeMin,
          max_xp: safeMax,
          cooldown_seconds: safeCooldown,
          announce_channel_id: announceChannelId || null,
          excluded_channel_ids: excludedChannelIds,
          excluded_role_ids: excludedRoleIds,
        },
        { onConflict: 'server_id' },
      );
      if (upErr) {
        if (upErr.code === '42501') {
          throw new Error('Requires MANAGE_SERVER permission to update XP settings.');
        }
        throw new Error(upErr.message);
      }
      flash('ok', 'XP settings saved.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save XP settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddRewardRole = async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(serverId) || !newRewardRoleId) return;

    const lvl = Math.round(newRewardLevel);
    if (lvl < 1 || lvl > 500) {
      flash('err', 'Target level must be between 1 and 500.');
      return;
    }

    setAddingReward(true);
    setNotice(null);
    try {
      const { data, error: insErr } = await sb
        .from('xp_reward_roles')
        .insert({
          server_id: serverId,
          level: lvl,
          role_id: newRewardRoleId,
        })
        .select('id,server_id,level,role_id,created_at')
        .single();

      if (insErr) {
        if (insErr.code === '23505') {
          throw new Error('That role is already assigned to that level.');
        }
        if (insErr.code === '42501') {
          throw new Error('Requires MANAGE_ROLES hierarchy permission to add this reward role.');
        }
        throw new Error(insErr.message);
      }
      const created = data as RewardRoleRow;
      setRewards((prev) => [...prev, created].sort((a, b) => a.level - b.level));
      setEditingRewardLevels((prev) => ({ ...prev, [created.id]: created.level }));
      setLeaderboardKey((k) => k + 1);
      flash('ok', `Added reward role for Level ${created.level}.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not add reward role.');
    } finally {
      setAddingReward(false);
    }
  };

  const handleUpdateRewardLevel = async (row: RewardRoleRow) => {
    const sb = getSupabase();
    if (!sb) return;
    const nextLvl = Math.round(editingRewardLevels[row.id] ?? row.level);
    if (nextLvl < 1 || nextLvl > 500) {
      flash('err', 'Level must be between 1 and 500.');
      return;
    }
    if (nextLvl === row.level) return;

    setSavingRewardId(row.id);
    setNotice(null);
    try {
      const { error: updErr } = await sb
        .from('xp_reward_roles')
        .update({ level: nextLvl })
        .eq('id', row.id);
      if (updErr) {
        if (updErr.code === '42501') {
          throw new Error('Requires MANAGE_ROLES hierarchy permission to update reward roles.');
        }
        throw new Error(updErr.message);
      }
      setRewards((prev) =>
        prev.map((item) => (item.id === row.id ? { ...item, level: nextLvl } : item)).sort((a, b) => a.level - b.level),
      );
      setLeaderboardKey((k) => k + 1);
      flash('ok', `Updated reward role to Level ${nextLvl}.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not update reward role.');
    } finally {
      setSavingRewardId(null);
    }
  };

  const handleDeleteRewardRole = async (row: RewardRoleRow) => {
    const sb = getSupabase();
    if (!sb) return;
    setNotice(null);
    const { error: delErr } = await sb.from('xp_reward_roles').delete().eq('id', row.id);
    if (delErr) {
      flash('err', delErr.code === '42501' ? 'Requires MANAGE_ROLES permission.' : delErr.message);
      return;
    }
    setRewards((prev) => prev.filter((item) => item.id !== row.id));
    setLeaderboardKey((k) => k + 1);
    flash('ok', 'Reward role removed.');
  };

  const handleAdjustXp = async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(serverId) || !isUuid(adjustUserId)) {
      flash('err', 'Select a member to adjust XP.');
      return;
    }
    const delta = Math.round(adjustDelta);
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 1_000_000) {
      flash('err', 'Delta must be a non-zero integer within ±1,000,000.');
      return;
    }

    setAdjusting(true);
    setNotice(null);
    try {
      const { data, error: rpcErr } = await sb.rpc('adjust_member_xp', {
        p_server_id: serverId,
        p_target_user_id: adjustUserId,
        p_delta: delta,
        p_reason: adjustReason.trim().slice(0, 300),
      });
      if (rpcErr) {
        if (rpcErr.code === '42501') {
          throw new Error('Requires MANAGE_SERVER permission to adjust member XP.');
        }
        throw new Error(rpcErr.message);
      }
      const resRow = Array.isArray(data) ? (data[0] as { xp?: number; level?: number } | undefined) : undefined;
      const member = members.find((m) => m.user_id === adjustUserId);
      const label = member ? member.nickname || member.display_name : 'Member';
      setAdjustReason('');
      setLeaderboardKey((k) => k + 1);
      flash(
        'ok',
        resRow
          ? `${label} updated to ${Number(resRow.xp ?? 0).toLocaleString()} XP (Level ${Number(resRow.level ?? 0)}) · Logged to Audit Log.`
          : `${label} XP adjusted · Logged to Audit Log.`,
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'XP adjustment failed.');
    } finally {
      setAdjusting(false);
    }
  };

  const inputStyle = {
    backgroundColor: 'var(--surface-1)',
    border: '1px solid var(--border-default)',
    color: 'var(--text-primary)',
  };

  if (loading) {
    return (
      <div className="space-y-2.5">
        {Array.from({ length: 5 }).map((_, i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <ErrorRetryCard
        title="Could not load XP settings"
        message={error}
        onRetry={() => void loadAll(true)}
        retrying={retrying}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Sliders size={16} style={{ color: 'var(--accent)' }} />
          <h3 className="text-[14.5px] font-semibold">XP & Leveling</h3>
          <span
            className="text-[10.5px] font-medium px-2 py-0.5 rounded-full"
            style={{ backgroundColor: 'rgba(35, 165, 89, 0.14)', color: 'var(--status-online)' }}
          >
            Free Forever
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={retrying}
            aria-label="Refresh XP settings"
            className="lc-press w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-45"
            style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
          >
            <RefreshCw size={14} className={retrying ? 'animate-spin' : undefined} />
          </button>
          <button
            type="button"
            onClick={() => setShowLeaderboard((v) => !v)}
            className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
            style={{
              backgroundColor: showLeaderboard ? 'var(--accent)' : 'var(--surface-3)',
              color: showLeaderboard ? 'var(--accent-ink)' : 'var(--text-primary)',
              border: '1px solid var(--border-default)',
            }}
          >
            <Trophy size={13} />
            <span>{showLeaderboard ? 'Hide Leaderboard' : 'Open Leaderboard'}</span>
          </button>
        </div>
      </div>

      {/* Inline Status Notice */}
      {notice && (
        <div
          role={notice.kind === 'err' ? 'alert' : 'status'}
          className="flex items-center justify-between gap-2 px-3 py-2 rounded-[9px] text-[12.5px]"
          style={{
            backgroundColor: notice.kind === 'ok' ? 'rgba(35, 165, 89, 0.12)' : 'rgba(218, 55, 60, 0.12)',
            border: `1px solid ${notice.kind === 'ok' ? 'rgba(35, 165, 89, 0.30)' : 'rgba(218, 55, 60, 0.30)'}`,
            color: notice.kind === 'ok' ? 'var(--status-online)' : 'var(--status-dnd)',
          }}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-[11px] opacity-80 hover:opacity-100 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Inline Leaderboard Preview */}
      {showLeaderboard && (
        <XpLeaderboardView
          key={leaderboardKey}
          serverId={serverId}
          onClose={() => setShowLeaderboard(false)}
        />
      )}

      {/* Core XP Settings Card */}
      <section
        className="p-4 rounded-[12px] space-y-4"
        style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h4 className="text-[13.5px] font-semibold">Message XP Rules</h4>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              XP is calculated server-side by Postgres trigger to prevent forgery. Level formula: floor(sqrt(XP / 100)).
            </p>
          </div>
          <LcSwitch
            checked={enabled}
            onCheckedChange={setEnabled}
            ariaLabel="Enable server XP leveling"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="space-y-1">
            <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Min XP / message (1–100)
            </span>
            <input
              type="number"
              min={1}
              max={100}
              value={minXp}
              onChange={(e) => setMinXp(Number(e.target.value))}
              className="h-9 px-3 rounded-[8px] text-[13px] w-full mono-font"
              style={inputStyle}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Max XP / message (1–200)
            </span>
            <input
              type="number"
              min={1}
              max={200}
              value={maxXp}
              onChange={(e) => setMaxXp(Number(e.target.value))}
              className="h-9 px-3 rounded-[8px] text-[13px] w-full mono-font"
              style={inputStyle}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Cooldown seconds (5–3600)
            </span>
            <input
              type="number"
              min={5}
              max={3600}
              value={cooldownSeconds}
              onChange={(e) => setCooldownSeconds(Number(e.target.value))}
              className="h-9 px-3 rounded-[8px] text-[13px] w-full mono-font"
              style={inputStyle}
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            Level-Up Announce Channel
          </span>
          <select
            value={announceChannelId}
            onChange={(e) => setAnnounceChannelId(e.target.value)}
            className="h-9 px-3 rounded-[8px] text-[13px] w-full"
            style={inputStyle}
          >
            <option value="">None (in-app notifications only)</option>
            {textChannels.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.name}
              </option>
            ))}
          </select>
        </label>

        {/* Excluded Channels */}
        <div className="space-y-1.5">
          <div className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            Excluded Channels ({excludedChannelIds.length})
          </div>
          {textChannels.length === 0 ? (
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>No text channels available.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {textChannels.map((ch) => {
                const selected = excludedChannelIds.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => toggleExcludedChannel(ch.id)}
                    aria-pressed={selected}
                    className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11.5px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-2)',
                      color: selected ? 'var(--accent)' : 'var(--text-secondary)',
                      border: `1px solid ${selected ? 'var(--accent)' : 'var(--border-subtle)'}`,
                    }}
                  >
                    {selected && <Check size={11} />}
                    <span>#{ch.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Excluded Roles */}
        <div className="space-y-1.5">
          <div className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            Excluded Roles ({excludedRoleIds.length})
          </div>
          {assignableRoles.length === 0 ? (
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>Create custom roles first to exclude specific roles from earning XP.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {assignableRoles.map((r) => {
                const selected = excludedRoleIds.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleExcludedRole(r.id)}
                    aria-pressed={selected}
                    className="lc-press inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11.5px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: selected ? `${r.color_hex}24` : 'var(--surface-2)',
                      color: selected ? r.color_hex : 'var(--text-secondary)',
                      border: `1px solid ${selected ? r.color_hex : 'var(--border-subtle)'}`,
                    }}
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: r.color_hex }} />
                    <span>{r.name}</span>
                    {selected && <Check size={11} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={savingSettings}
            onClick={() => void handleSaveSettings()}
            className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-55"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {savingSettings ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            <span>Save XP Settings</span>
          </button>
        </div>
      </section>

      {/* Reward Roles CRUD */}
      <section
        className="p-4 rounded-[12px] space-y-3"
        style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2">
          <Award size={15} style={{ color: 'var(--accent)' }} />
          <div>
            <h4 className="text-[13.5px] font-semibold">Level Reward Roles</h4>
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Automatically granted when members reach the target level. ADMINISTRATOR roles are skipped server-side for safety.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 items-end">
          <label className="w-24 space-y-1">
            <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>Level</span>
            <input
              type="number"
              min={1}
              max={500}
              value={newRewardLevel}
              onChange={(e) => setNewRewardLevel(Number(e.target.value))}
              className="h-9 px-2.5 rounded-[8px] text-[13px] w-full mono-font"
              style={inputStyle}
            />
          </label>
          <label className="flex-1 min-w-[160px] space-y-1">
            <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>Role</span>
            <select
              value={newRewardRoleId}
              onChange={(e) => setNewRewardRoleId(e.target.value)}
              disabled={assignableRoles.length === 0}
              className="h-9 px-3 rounded-[8px] text-[13px] w-full disabled:opacity-50"
              style={inputStyle}
            >
              {assignableRoles.length === 0 ? (
                <option value="">No custom roles yet</option>
              ) : (
                assignableRoles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))
              )}
            </select>
          </label>
          <button
            type="button"
            disabled={addingReward || assignableRoles.length === 0}
            onClick={() => void handleAddRewardRole()}
            className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {addingReward ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            <span>Add Reward</span>
          </button>
        </div>

        {selectedRewardIsAdmin && (
          <div
            className="flex items-center gap-2 px-3 py-2 rounded-[8px] text-[11.5px]"
            style={{ backgroundColor: 'var(--accent-warm-soft)', color: 'var(--status-idle)' }}
          >
            <AlertTriangle size={14} className="shrink-0" />
            <span>This role has ADMINISTRATOR; the XP trigger intentionally skips granting admin roles automatically.</span>
          </div>
        )}

        {rewards.length === 0 ? (
          <EmptyState
            compact
            icon={<Award size={16} />}
            title="No reward roles configured"
            description="Assign a role to a milestone level to reward active members automatically."
          />
        ) : (
          <div className="space-y-1.5">
            {rewards.map((row) => {
              const role = roleMap.get(row.role_id);
              const draftLvl = editingRewardLevels[row.id] ?? row.level;
              const dirty = draftLvl !== row.level;
              return (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-[9px] flex-wrap"
                  style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>LVL</span>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={draftLvl}
                        onChange={(e) =>
                          setEditingRewardLevels((prev) => ({ ...prev, [row.id]: Number(e.target.value) }))
                        }
                        aria-label={`Target level for ${role?.name ?? 'reward role'}`}
                        className="w-16 h-7 px-2 rounded-[6px] text-[12px] mono-font"
                        style={inputStyle}
                      />
                    </div>
                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium"
                      style={{
                        backgroundColor: `${role?.color_hex ?? '#4F7DF3'}22`,
                        color: role?.color_hex ?? '#4F7DF3',
                        border: `1px solid ${role?.color_hex ?? '#4F7DF3'}44`,
                      }}
                    >
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: role?.color_hex ?? '#4F7DF3' }} />
                      <span>{role?.name ?? 'Unknown Role'}</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {dirty && (
                      <button
                        type="button"
                        disabled={savingRewardId === row.id}
                        onClick={() => void handleUpdateRewardLevel(row)}
                        className="lc-press h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        {savingRewardId === row.id ? 'Saving…' : 'Save'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleteRewardTarget(row)}
                      aria-label={`Delete reward role ${role?.name ?? ''}`}
                      className="lc-press w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{ color: 'var(--status-dnd)' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Admin XP Adjustment (audited RPC) */}
      <section
        className="p-4 rounded-[12px] space-y-3"
        style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2">
          <UserCog size={15} style={{ color: 'var(--accent)' }} />
          <div>
            <h4 className="text-[13.5px] font-semibold">Manual XP Adjustment</h4>
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Runs <span className="mono-font">adjust_member_xp</span> (MANAGE_SERVER). Every change is recorded in Audit Log.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>Member</span>
            <select
              value={adjustUserId}
              onChange={(e) => setAdjustUserId(e.target.value)}
              disabled={members.length === 0}
              className="h-9 px-3 rounded-[8px] text-[13px] w-full disabled:opacity-50"
              style={inputStyle}
            >
              {members.length === 0 ? (
                <option value="">No members found</option>
              ) : (
                members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.nickname || m.display_name} (@{m.username})
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              XP Delta (positive or negative)
            </span>
            <input
              type="number"
              min={-1000000}
              max={1000000}
              value={adjustDelta}
              onChange={(e) => setAdjustDelta(Number(e.target.value))}
              className="h-9 px-3 rounded-[8px] text-[13px] w-full mono-font"
              style={inputStyle}
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[-500, -100, 100, 250, 500, 1000].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setAdjustDelta(preset)}
              className="lc-press h-7 px-2.5 rounded-[7px] text-[11.5px] font-medium mono-font cursor-pointer hover:bg-[var(--surface-4)]"
              style={{
                backgroundColor: 'var(--surface-2)',
                border: '1px solid var(--border-subtle)',
                color: preset > 0 ? 'var(--status-online)' : 'var(--status-dnd)',
              }}
            >
              {preset > 0 ? `+${preset}` : preset}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={adjustReason}
            onChange={(e) => setAdjustReason(e.target.value)}
            maxLength={300}
            placeholder="Reason (logged to audit trail)"
            className="flex-1 min-w-[180px] h-9 px-3 rounded-[8px] text-[13px]"
            style={inputStyle}
          />
          <button
            type="button"
            disabled={adjusting || members.length === 0}
            onClick={() => void handleAdjustXp()}
            className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {adjusting ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            <span>Apply XP</span>
          </button>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(deleteRewardTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteRewardTarget(null);
        }}
        title="Remove reward role?"
        description={
          deleteRewardTarget
            ? `Members reaching Level ${deleteRewardTarget.level} will no longer automatically receive "${roleMap.get(deleteRewardTarget.role_id)?.name ?? 'this role'}". Existing members keep roles they already hold.`
            : ''
        }
        confirmLabel="Remove"
        destructive
        onConfirm={async () => {
          if (deleteRewardTarget) await handleDeleteRewardRole(deleteRewardTarget);
        }}
      />
    </div>
  );
}
