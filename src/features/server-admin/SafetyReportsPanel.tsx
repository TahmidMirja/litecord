// Live Supabase Private Staff Report Queue & Member Warnings Panel
// Schema verified against migrations 0004 & 0013:
// - public.reports (status CHECK: 'open' | 'reviewed' | 'dismissed'; 'reviewed' = Resolved in UI)
// - public.member_warnings (server_id, target_user_id, issuer_id, reason, acknowledged_at, created_at)
//   Trigger member_warnings_log_trg automatically logs into moderation_actions, audit_logs, and notifications.

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Flag,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UserMinus,
  X,
  XCircle,
} from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import {
  ConfirmDialog,
  EmptyState,
  ErrorRetryCard,
  PermissionDeniedState,
  SkeletonRow,
} from '../../components/ui/primitives';
import { computeBasePermissions, hasPerm, PERM } from '../../lib/permissions';
import { getSupabase } from '../../lib/supabase';
import {
  banMemberRemote,
  getActiveAuthUserId,
  isUuid,
  kickMemberRemote,
  timeoutMemberRemote,
} from '../../lib/supabaseData';

export interface SafetyReportsPanelProps {
  serverId: string;
  onChanged?: () => void;
}

type ReportStatus = 'open' | 'reviewed' | 'dismissed';

interface ReportRow {
  id: string;
  reporter_id: string | null;
  server_id: string | null;
  target_user_id: string | null;
  message_id: string | null;
  reason: string;
  status: ReportStatus;
  created_at: string;
}

interface WarningRow {
  id: string;
  server_id: string;
  target_user_id: string;
  issuer_id: string | null;
  reason: string;
  acknowledged_at: string | null;
  created_at: string;
}

interface LiteProfile {
  id: string;
  display_name: string;
  username: string;
  avatar_url: string | null;
}

interface LiteMember {
  user_id: string;
  display_name: string;
  username: string;
  avatar_url: string | null;
  nickname: string | null;
  highest_pos: number;
}

const STATUS_META: Record<ReportStatus, { label: string; bg: string; color: string }> = {
  open: { label: 'Open', bg: 'rgba(229,160,48,0.16)', color: '#F0C060' },
  reviewed: { label: 'Resolved', bg: 'rgba(35,165,89,0.16)', color: '#6EE09B' },
  dismissed: { label: 'Dismissed', bg: 'var(--surface-2)', color: 'var(--text-muted)' },
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function SafetyReportsPanel({ serverId, onChanged }: SafetyReportsPanelProps) {
  const [subTab, setSubTab] = useState<'reports' | 'warnings'>('reports');

  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [canViewReports, setCanViewReports] = useState(false);
  const [canWarn, setCanWarn] = useState(false);
  const [canDeleteWarning, setCanDeleteWarning] = useState(false);
  const [canTimeout, setCanTimeout] = useState(false);
  const [canKick, setCanKick] = useState(false);
  const [canBan, setCanBan] = useState(false);
  const [myHighestPos, setMyHighestPos] = useState(0);
  const [isOwner, setIsOwner] = useState(false);

  const [reports, setReports] = useState<ReportRow[]>([]);
  const [warnings, setWarnings] = useState<WarningRow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, LiteProfile>>({});
  const [messageSnippets, setMessageSnippets] = useState<Record<string, string>>({});
  const [members, setMembers] = useState<LiteMember[]>([]);

  const [statusFilter, setStatusFilter] = useState<'all' | ReportStatus>('open');
  const [warningSearch, setWarningSearch] = useState('');

  // Issue warning form
  const [warnTargetId, setWarnTargetId] = useState('');
  const [warnReason, setWarnReason] = useState('');
  const [issuingWarn, setIssuingWarn] = useState(false);

  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Confirm dialogs
  const [deleteWarnTarget, setDeleteWarnTarget] = useState<WarningRow | null>(null);
  const [modConfirm, setModConfirm] = useState<{
    action: 'kick' | 'ban';
    targetUserId: string;
    reason: string;
  } | null>(null);

  const loadAll = useCallback(async (isRetry = false) => {
    const sb = getSupabase();
    if (!sb) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }
    if (!isUuid(serverId)) {
      setError('Select a synced server to inspect reports and warnings.');
      setLoading(false);
      return;
    }

    if (isRetry) setRetrying(true);
    else setLoading(true);
    setError(null);

    try {
      const uid = await getActiveAuthUserId();
      setAuthUserId(uid);

      const [srvRes, roleRes, memRes, memRolesRes] = await Promise.all([
        sb.from('servers').select('owner_id').eq('id', serverId).maybeSingle(),
        sb.from('roles').select('id,position,is_default,permissions').eq('server_id', serverId),
        sb.from('server_members').select('user_id,nickname').eq('server_id', serverId),
        sb.from('member_roles').select('user_id,role_id').eq('server_id', serverId),
      ]);

      if (srvRes.error) throw new Error(srvRes.error.message);

      const sOwnerId = (srvRes.data?.owner_id as string | null) ?? null;
      setOwnerId(sOwnerId);
      const ownerFlag = Boolean(uid && sOwnerId === uid);
      setIsOwner(ownerFlag);

      const roleRows = (roleRes.data ?? []) as { id: string; position: number; is_default: boolean; permissions: string | number }[];
      const rolePosMap = new Map<string, number>();
      for (const r of roleRows) rolePosMap.set(r.id, Number(r.position ?? 0));

      const memRoleRows = (memRolesRes.data ?? []) as { user_id: string; role_id: string }[];
      const myRoleIds = new Set(memRoleRows.filter((mr) => mr.user_id === uid).map((mr) => mr.role_id));
      const myRoleLikes = roleRows
        .filter((r) => r.is_default || myRoleIds.has(r.id))
        .map((r) => {
          let bits = 0n;
          try { bits = BigInt(String(r.permissions ?? '0')); } catch { bits = 0n; }
          return { id: r.id, position: Number(r.position ?? 0), permissions: bits };
        });

      const baseBits = computeBasePermissions(ownerFlag, myRoleLikes);
      const actorHighest = myRoleLikes.reduce((m, r) => Math.max(m, r.position), 0);
      setMyHighestPos(actorHighest);

      const viewReports = ownerFlag || hasPerm(baseBits, PERM.VIEW_AUDIT_LOG);
      const timeoutPerm = ownerFlag || hasPerm(baseBits, PERM.TIMEOUT_MEMBERS);
      const kickPerm = ownerFlag || hasPerm(baseBits, PERM.KICK_MEMBERS);
      const banPerm = ownerFlag || hasPerm(baseBits, PERM.BAN_MEMBERS);

      setCanViewReports(viewReports);
      setCanWarn(timeoutPerm);
      setCanTimeout(timeoutPerm);
      setCanKick(kickPerm);
      setCanDeleteWarning(kickPerm);
      setCanBan(banPerm);

      // Fetch reports only when staff has VIEW_AUDIT_LOG (avoids showing misleading own-only queue)
      const [repRes, warnRes] = await Promise.all([
        viewReports
          ? sb
              .from('reports')
              .select('id,reporter_id,server_id,target_user_id,message_id,reason,status,created_at')
              .eq('server_id', serverId)
              .order('created_at', { ascending: false })
              .limit(100)
          : Promise.resolve({ data: [] as ReportRow[], error: null }),
        sb
          .from('member_warnings')
          .select('id,server_id,target_user_id,issuer_id,reason,acknowledged_at,created_at')
          .eq('server_id', serverId)
          .order('created_at', { ascending: false })
          .limit(150),
      ]);

      if (repRes.error) throw new Error(repRes.error.message);
      if (warnRes.error) throw new Error(warnRes.error.message);

      const loadedReports = (repRes.data ?? []) as ReportRow[];
      const loadedWarnings = (warnRes.data ?? []) as WarningRow[];
      setReports(loadedReports);
      setWarnings(loadedWarnings);

      // Resolve all involved user IDs to display names
      const allIds = new Set<string>();
      const memRows = (memRes.data ?? []) as { user_id: string; nickname: string | null }[];
      for (const m of memRows) allIds.add(m.user_id);
      for (const r of loadedReports) {
        if (r.reporter_id) allIds.add(r.reporter_id);
        if (r.target_user_id) allIds.add(r.target_user_id);
      }
      for (const w of loadedWarnings) {
        allIds.add(w.target_user_id);
        if (w.issuer_id) allIds.add(w.issuer_id);
      }

      const profMap: Record<string, LiteProfile> = {};
      if (allIds.size > 0) {
        const { data: profRows } = await sb
          .from('profiles')
          .select('id,display_name,username,avatar_url')
          .in('id', Array.from(allIds));
        for (const p of (profRows ?? []) as LiteProfile[]) {
          profMap[p.id] = {
            id: p.id,
            display_name: p.display_name || p.username || 'Member',
            username: p.username || 'member',
            avatar_url: p.avatar_url ?? null,
          };
        }
      }
      setProfiles(profMap);

      const builtMembers: LiteMember[] = memRows.map((m) => {
        const p = profMap[m.user_id];
        const mPos = memRoleRows
          .filter((mr) => mr.user_id === m.user_id)
          .reduce((max, mr) => Math.max(max, rolePosMap.get(mr.role_id) ?? 0), 0);
        return {
          user_id: m.user_id,
          display_name: p?.display_name || 'Member',
          username: p?.username || 'member',
          avatar_url: p?.avatar_url ?? null,
          nickname: m.nickname,
          highest_pos: mPos,
        };
      });
      setMembers(builtMembers);

      // Hydrate reported message snippets if accessible
      const msgIds = Array.from(
        new Set(loadedReports.map((r) => r.message_id).filter((id): id is string => Boolean(id && isUuid(id)))),
      );
      if (msgIds.length > 0) {
        const { data: msgs } = await sb.from('messages').select('id,content').in('id', msgIds);
        const sMap: Record<string, string> = {};
        for (const m of (msgs ?? []) as { id: string; content: string }[]) {
          sMap[m.id] = m.content || '';
        }
        setMessageSnippets(sMap);
      } else {
        setMessageSnippets({});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reports and warnings.');
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [serverId]);

  useEffect(() => {
    setFeedback(null);
    void loadAll(false);
  }, [loadAll]);

  const warnableMembers = useMemo(
    () =>
      members.filter((m) => {
        if (m.user_id === ownerId || m.user_id === authUserId) return false;
        if (isOwner) return true;
        return canWarn && myHighestPos > m.highest_pos;
      }),
    [members, ownerId, authUserId, isOwner, canWarn, myHighestPos],
  );

  useEffect(() => {
    if (warnableMembers.length > 0 && !warnableMembers.some((m) => m.user_id === warnTargetId)) {
      setWarnTargetId(warnableMembers[0].user_id);
    }
  }, [warnableMembers, warnTargetId]);

  const filteredReports = useMemo(() => {
    if (statusFilter === 'all') return reports;
    return reports.filter((r) => r.status === statusFilter);
  }, [reports, statusFilter]);

  const openReportCount = useMemo(() => reports.filter((r) => r.status === 'open').length, [reports]);

  const filteredWarnings = useMemo(() => {
    const q = warningSearch.trim().toLowerCase();
    if (!q) return warnings;
    return warnings.filter((w) => {
      const target = profiles[w.target_user_id];
      const issuer = w.issuer_id ? profiles[w.issuer_id] : undefined;
      return (
        w.reason.toLowerCase().includes(q) ||
        (target?.display_name ?? '').toLowerCase().includes(q) ||
        (target?.username ?? '').toLowerCase().includes(q) ||
        (issuer?.display_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [warnings, warningSearch, profiles]);

  const canActOnUser = (targetUserId: string): boolean => {
    if (!targetUserId || targetUserId === ownerId || targetUserId === authUserId) return false;
    if (isOwner) return true;
    const member = members.find((m) => m.user_id === targetUserId);
    if (!member) return true; // former member check is enforced by RLS
    return myHighestPos > member.highest_pos;
  };

  const handleUpdateReportStatus = async (reportId: string, status: ReportStatus) => {
    const sb = getSupabase();
    if (!sb) return;
    const prev = reports;
    setReports((curr) => curr.map((r) => (r.id === reportId ? { ...r, status } : r)));
    const { error: updErr } = await sb
      .from('reports')
      .update({ status })
      .eq('id', reportId)
      .eq('server_id', serverId);
    if (updErr) {
      setReports(prev);
      setFeedback({ kind: 'err', text: updErr.message || 'Could not update report status.' });
      return;
    }
    setFeedback({
      kind: 'ok',
      text: status === 'reviewed' ? 'Report marked as Resolved.' : status === 'dismissed' ? 'Report dismissed.' : 'Report reopened.',
    });
    onChanged?.();
  };

  const handleIssueWarning = async (targetId: string, reasonText: string) => {
    const sb = getSupabase();
    if (!sb || !authUserId) return false;
    const cleaned = reasonText.trim();
    if (!targetId || !cleaned) {
      setFeedback({ kind: 'err', text: 'Select a member and provide a warning reason.' });
      return false;
    }
    setIssuingWarn(true);
    setFeedback(null);
    const { error: insErr } = await sb.from('member_warnings').insert({
      server_id: serverId,
      target_user_id: targetId,
      issuer_id: authUserId,
      reason: cleaned.slice(0, 500),
    });
    setIssuingWarn(false);
    if (insErr) {
      setFeedback({ kind: 'err', text: insErr.message || 'Insufficient permission or role hierarchy to warn this member.' });
      return false;
    }
    setWarnReason('');
    const targetName = profiles[targetId]?.display_name || 'member';
    setFeedback({ kind: 'ok', text: `Warning issued to ${targetName} (logged to audit trail & notified).` });
    await loadAll(true);
    onChanged?.();
    return true;
  };

  const handleDeleteWarning = async () => {
    if (!deleteWarnTarget) return;
    const sb = getSupabase();
    if (!sb) return;
    const { error: delErr } = await sb
      .from('member_warnings')
      .delete()
      .eq('id', deleteWarnTarget.id)
      .eq('server_id', serverId);
    if (delErr) {
      setFeedback({ kind: 'err', text: delErr.message || 'Requires KICK_MEMBERS permission and higher role.' });
      return;
    }
    setWarnings((prev) => prev.filter((w) => w.id !== deleteWarnTarget.id));
    setDeleteWarnTarget(null);
    setFeedback({ kind: 'ok', text: 'Warning cleared.' });
    onChanged?.();
  };

  const handleQuickModConfirm = async () => {
    if (!modConfirm) return;
    const { action, targetUserId, reason } = modConfirm;
    if (action === 'kick') {
      const ok = await kickMemberRemote(serverId, targetUserId, reason);
      setFeedback(ok ? { kind: 'ok', text: 'Member kicked from server.' } : { kind: 'err', text: 'Permission denied or hierarchy blocked kick.' });
    } else {
      const ok = await banMemberRemote(serverId, targetUserId, reason);
      setFeedback(ok ? { kind: 'ok', text: 'Member banned from server.' } : { kind: 'err', text: 'Permission denied or hierarchy blocked ban.' });
    }
    setModConfirm(null);
    await loadAll(true);
    onChanged?.();
  };

  const inputStyle = {
    backgroundColor: 'var(--surface-1)',
    border: '1px solid var(--border-default)',
    color: 'var(--text-primary)',
  };

  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true">
        <SkeletonRow />
        <SkeletonRow />
        <SkeletonRow />
      </div>
    );
  }

  if (error) {
    return (
      <ErrorRetryCard
        title="Could not load reports & warnings"
        message={error}
        onRetry={() => void loadAll(true)}
        retrying={retrying}
      />
    );
  }

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-[10px] text-[12.5px]"
          style={{
            backgroundColor: feedback.kind === 'ok' ? 'rgba(35,165,89,0.12)' : 'rgba(218,55,60,0.12)',
            border: `1px solid ${feedback.kind === 'ok' ? 'rgba(35,165,89,0.32)' : 'rgba(218,55,60,0.32)'}`,
            color: feedback.kind === 'ok' ? '#6EE09B' : '#F28B8B',
          }}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss notice" className="cursor-pointer opacity-75 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('reports')}
            className="lc-press h-8 px-3 rounded-[8px] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              backgroundColor: subTab === 'reports' ? 'var(--surface-4)' : 'var(--surface-3)',
              color: subTab === 'reports' ? 'var(--text-primary)' : 'var(--text-secondary)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <Flag size={13} />
            <span>Report Queue</span>
            {canViewReports && openReportCount > 0 && (
              <span
                className="px-1.5 py-0.2 rounded-full text-[10.5px] font-semibold mono-font"
                style={{ backgroundColor: 'rgba(229,160,48,0.2)', color: '#F0C060' }}
              >
                {openReportCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('warnings')}
            className="lc-press h-8 px-3 rounded-[8px] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              backgroundColor: subTab === 'warnings' ? 'var(--surface-4)' : 'var(--surface-3)',
              color: subTab === 'warnings' ? 'var(--text-primary)' : 'var(--text-secondary)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <AlertTriangle size={13} />
            <span>Member Warnings</span>
            <span className="text-[11px] mono-font" style={{ color: 'var(--text-muted)' }}>
              {warnings.length}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadAll(true)}
          disabled={retrying}
          className="lc-press h-8 px-2.5 rounded-[7px] text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}
        >
          <RefreshCw size={12} className={retrying ? 'animate-spin' : undefined} />
          Refresh
        </button>
      </div>

      {/* PRIVATE STAFF REPORT QUEUE */}
      {subTab === 'reports' && (
        !canViewReports ? (
          <PermissionDeniedState
            title="Private Staff Report Queue"
            description="Only moderators with View Audit Log permission can review submitted server reports and take action."
            permissionLabel="VIEW_AUDIT_LOG (bit 32768)"
          />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['open', 'reviewed', 'dismissed', 'all'] as const).map((st) => {
                const active = statusFilter === st;
                const label = st === 'all' ? 'All' : STATUS_META[st].label;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className="h-7 px-2.5 rounded-full text-[11.5px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                      border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                      color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {filteredReports.length === 0 ? (
              <EmptyState
                icon={<Flag size={18} />}
                title={statusFilter === 'open' ? 'Queue is all clear' : 'No matching reports'}
                description={statusFilter === 'open' ? 'There are no open reports waiting for staff review.' : 'Try changing the status filter to inspect other reports.'}
                compact
              />
            ) : (
              <div className="space-y-2.5">
                {filteredReports.map((rep) => {
                  const reporter = rep.reporter_id ? profiles[rep.reporter_id] : undefined;
                  const target = rep.target_user_id ? profiles[rep.target_user_id] : undefined;
                  const stMeta = STATUS_META[rep.status] ?? STATUS_META.open;
                  const snippet = rep.message_id ? messageSnippets[rep.message_id] : undefined;
                  const actAllowed = rep.target_user_id ? canActOnUser(rep.target_user_id) : false;

                  return (
                    <article
                      key={rep.id}
                      className="p-3.5 rounded-[11px] space-y-2.5"
                      style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            initials={(target?.display_name || reporter?.display_name || 'R').slice(0, 2).toUpperCase()}
                            imageUrl={target?.avatar_url}
                            color="#D97742"
                            size={30}
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
                              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                                {target ? target.display_name : rep.target_user_id ? `User ${rep.target_user_id.slice(0, 8)}` : 'General Report'}
                              </span>
                              {target && (
                                <span className="mono-font text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                  @{target.username}
                                </span>
                              )}
                              <span
                                className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold"
                                style={{ backgroundColor: stMeta.bg, color: stMeta.color }}
                              >
                                {stMeta.label}
                              </span>
                            </div>
                            <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                              Reported by {reporter ? `${reporter.display_name} (@${reporter.username})` : 'Former member'} · {formatDate(rep.created_at)}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {rep.status === 'open' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleUpdateReportStatus(rep.id, 'reviewed')}
                                className="h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                style={{ backgroundColor: 'rgba(35,165,89,0.16)', color: '#6EE09B' }}
                              >
                                <CheckCircle2 size={12} /> Resolve
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleUpdateReportStatus(rep.id, 'dismissed')}
                                className="h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                              >
                                <XCircle size={12} /> Dismiss
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleUpdateReportStatus(rep.id, 'open')}
                              className="h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                            >
                              <RotateCcw size={12} /> Reopen
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                        {rep.reason}
                      </p>

                      {snippet && (
                        <blockquote
                          className="px-3 py-2 rounded-[7px] text-[12px] break-words"
                          style={{ backgroundColor: 'var(--surface-1)', borderLeft: '2px solid var(--accent)', color: 'var(--text-secondary)' }}
                        >
                          {snippet}
                        </blockquote>
                      )}

                      {rep.target_user_id && actAllowed && (canWarn || canTimeout || canKick || canBan) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                          <span className="text-[11px] mr-1" style={{ color: 'var(--text-muted)' }}>Quick action:</span>
                          {canWarn && (
                            <button
                              type="button"
                              onClick={() => void handleIssueWarning(rep.target_user_id!, `Report: ${rep.reason}`)}
                              className="h-6 px-2 rounded-[6px] text-[11px] inline-flex items-center gap-1 cursor-pointer"
                              style={{ backgroundColor: 'rgba(229,160,48,0.14)', color: '#F0C060' }}
                            >
                              <AlertTriangle size={11} /> Warn
                            </button>
                          )}
                          {canTimeout && (
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await timeoutMemberRemote(serverId, rep.target_user_id!, 3600_000, `Report: ${rep.reason}`);
                                setFeedback(ok ? { kind: 'ok', text: 'Member timed out for 1 hour.' } : { kind: 'err', text: 'Could not timeout member.' });
                                onChanged?.();
                              }}
                              className="h-6 px-2 rounded-[6px] text-[11px] inline-flex items-center gap-1 cursor-pointer"
                              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--status-idle)' }}
                            >
                              <Clock size={11} /> Timeout 1h
                            </button>
                          )}
                          {canKick && (
                            <button
                              type="button"
                              onClick={() => setModConfirm({ action: 'kick', targetUserId: rep.target_user_id!, reason: `Report: ${rep.reason}` })}
                              className="h-6 px-2 rounded-[6px] text-[11px] inline-flex items-center gap-1 cursor-pointer"
                              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                            >
                              <UserMinus size={11} /> Kick
                            </button>
                          )}
                          {canBan && (
                            <button
                              type="button"
                              onClick={() => setModConfirm({ action: 'ban', targetUserId: rep.target_user_id!, reason: `Report: ${rep.reason}` })}
                              className="h-6 px-2 rounded-[6px] text-[11px] inline-flex items-center gap-1 cursor-pointer"
                              style={{ backgroundColor: 'rgba(218,55,60,0.16)', color: '#F28B8B' }}
                            >
                              <Ban size={11} /> Ban
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )
      )}

      {/* MEMBER WARNINGS */}
      {subTab === 'warnings' && (
        <div className="space-y-4">
          {canWarn ? (
            <section
              className="p-4 rounded-[12px] space-y-3"
              style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
            >
              <h3 className="text-[13.5px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                <AlertTriangle size={14} style={{ color: 'var(--status-idle)' }} />
                Issue Member Warning
              </h3>
              {warnableMembers.length === 0 ? (
                <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                  No eligible members below your role hierarchy to warn.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-2.5">
                    <select
                      value={warnTargetId}
                      onChange={(e) => setWarnTargetId(e.target.value)}
                      className="h-9 px-3 rounded-[8px] text-[13px]"
                      style={inputStyle}
                    >
                      {warnableMembers.map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.nickname || m.display_name} (@{m.username})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={warnReason}
                      maxLength={500}
                      onChange={(e) => setWarnReason(e.target.value)}
                      placeholder="Clear warning reason (sent to member & audit log)"
                      className="h-9 px-3 rounded-[8px] text-[13px]"
                      style={inputStyle}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] mono-font" style={{ color: 'var(--text-muted)' }}>
                      {warnReason.length} / 500 chars
                    </span>
                    <button
                      type="button"
                      disabled={issuingWarn || !warnReason.trim() || !warnTargetId}
                      onClick={() => void handleIssueWarning(warnTargetId, warnReason)}
                      className="lc-press h-8 px-4 rounded-[7px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      style={{ backgroundColor: 'var(--status-idle)', color: '#111317' }}
                    >
                      {issuingWarn && <Loader2 size={13} className="animate-spin" />}
                      Issue Warning
                    </button>
                  </div>
                </>
              )}
            </section>
          ) : (
            <div
              className="px-3.5 py-2.5 rounded-[10px] text-[12.5px]"
              style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              Showing warnings visible to your account. Issuing warnings requires <span className="mono-font">TIMEOUT_MEMBERS</span>.
            </div>
          )}

          {/* Warnings History Search */}
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={warningSearch}
              onChange={(e) => setWarningSearch(e.target.value)}
              placeholder="Filter warnings by member, issuer, or reason..."
              className="h-9 pl-8 pr-3 rounded-[8px] text-[12.5px] w-full"
              style={inputStyle}
            />
          </div>

          {filteredWarnings.length === 0 ? (
            <EmptyState
              icon={<AlertTriangle size={18} />}
              title="No warnings recorded"
              description={warningSearch ? 'No warnings matched your filter.' : 'Issued warnings will appear here with timestamps and acknowledgement state.'}
              compact
            />
          ) : (
            <div className="rounded-[11px] overflow-hidden" style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--surface-2)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}>
                      <th className="py-2.5 px-3 font-medium">Member</th>
                      <th className="py-2.5 px-3 font-medium">Reason</th>
                      <th className="py-2.5 px-3 font-medium">Issuer</th>
                      <th className="py-2.5 px-3 font-medium">Issued</th>
                      <th className="py-2.5 px-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredWarnings.map((w) => {
                      const target = profiles[w.target_user_id];
                      const issuer = w.issuer_id ? profiles[w.issuer_id] : undefined;
                      const allowDelete = canDeleteWarning && canActOnUser(w.target_user_id);
                      return (
                        <tr key={w.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <Avatar
                                initials={(target?.display_name || 'U').slice(0, 2).toUpperCase()}
                                imageUrl={target?.avatar_url}
                                color="#4F7DF3"
                                size={24}
                              />
                              <div>
                                <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                                  {target?.display_name || w.target_user_id.slice(0, 8)}
                                </div>
                                {target && (
                                  <div className="text-[11px] mono-font" style={{ color: 'var(--text-muted)' }}>
                                    @{target.username}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 max-w-[280px]">
                            <p className="break-words" style={{ color: 'var(--text-primary)' }}>{w.reason}</p>
                            {w.acknowledged_at && (
                              <span className="inline-block mt-1 text-[10.5px] px-1.5 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(35,165,89,0.14)', color: '#6EE09B' }}>
                                Acknowledged
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                            {issuer ? issuer.display_name : 'System / Staff'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                            {formatDate(w.created_at)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {allowDelete ? (
                              <button
                                type="button"
                                onClick={() => setDeleteWarnTarget(w)}
                                aria-label="Clear warning"
                                className="inline-flex items-center gap-1 h-7 px-2 rounded-[6px] text-[11.5px] cursor-pointer"
                                style={{ backgroundColor: 'rgba(218,55,60,0.14)', color: '#F28B8B' }}
                              >
                                <Trash2 size={12} /> Clear
                              </button>
                            ) : (
                              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteWarnTarget)}
        onOpenChange={(open) => { if (!open) setDeleteWarnTarget(null); }}
        title="Clear member warning?"
        description="This removes the warning record permanently from this member's history. The original audit log entry remains preserved."
        confirmLabel="Clear warning"
        destructive
        onConfirm={handleDeleteWarning}
      />

      <ConfirmDialog
        open={Boolean(modConfirm)}
        onOpenChange={(open) => { if (!open) setModConfirm(null); }}
        title={modConfirm?.action === 'ban' ? 'Ban member from server?' : 'Kick member from server?'}
        description={
          modConfirm
            ? `${modConfirm.action === 'ban' ? 'Ban' : 'Kick'} ${profiles[modConfirm.targetUserId]?.display_name || 'this member'} for: "${modConfirm.reason}"`
            : ''
        }
        confirmLabel={modConfirm?.action === 'ban' ? 'Ban member' : 'Kick member'}
        destructive
        onConfirm={handleQuickModConfirm}
      />
    </div>
  );
}
