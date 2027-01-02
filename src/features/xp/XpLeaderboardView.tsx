// Live Server XP Leaderboard — 100% Free Forever, server-verified anti-forgery XP.
// Reads public.member_xp + public.profiles + public.server_members + public.xp_reward_roles + public.roles.
// Level formula mirrors private.calc_xp_level(p_xp): floor(sqrt(greatest(xp, 0) / 100)).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  Trophy,
  X,
} from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { EmptyState, ErrorRetryCard, SkeletonRow } from '../../components/ui/primitives';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';

export interface XpLeaderboardViewProps {
  serverId: string;
  onClose?: () => void;
}

type LeaderboardPeriod = 'all' | 'weekly' | 'monthly';

interface MemberXpRow {
  server_id: string;
  user_id: string;
  xp: number;
  level: number;
  weekly_xp: number;
  monthly_xp: number;
  last_xp_at: string | null;
  updated_at: string;
}

interface ProfileLite {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
}

interface RewardRoleEntry {
  id: string;
  level: number;
  role_id: string;
  role_name: string;
  color_hex: string;
}

interface EnrichedXpEntry extends MemberXpRow {
  rank: number;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  score: number;
  computedLevel: number;
}

const PAGE_SIZE = 20;

const PERIOD_COLUMN: Record<LeaderboardPeriod, 'xp' | 'weekly_xp' | 'monthly_xp'> = {
  all: 'xp',
  weekly: 'weekly_xp',
  monthly: 'monthly_xp',
};

const PERIOD_LABEL: Record<LeaderboardPeriod, string> = {
  all: 'All-Time',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

export function calcXpLevel(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, Number.isFinite(xp) ? xp : 0) / 100));
}

export function xpForLevel(level: number): number {
  const safe = Math.max(0, Math.floor(level));
  return safe * safe * 100;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function rankBadgeStyle(rank: number): { bg: string; color: string; border: string } {
  if (rank === 1) {
    return { bg: 'rgba(229, 160, 48, 0.16)', color: 'var(--status-idle)', border: 'rgba(229, 160, 48, 0.36)' };
  }
  if (rank === 2) {
    return { bg: 'rgba(156, 163, 178, 0.16)', color: 'var(--text-primary)', border: 'var(--border-strong)' };
  }
  if (rank === 3) {
    return { bg: 'rgba(217, 119, 66, 0.16)', color: 'var(--accent-warm)', border: 'rgba(217, 119, 66, 0.36)' };
  }
  return { bg: 'var(--surface-2)', color: 'var(--text-muted)', border: 'var(--border-subtle)' };
}

export default function XpLeaderboardView({ serverId, onClose }: XpLeaderboardViewProps) {
  const [period, setPeriod] = useState<LeaderboardPeriod>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(0);

  const [entries, setEntries] = useState<EnrichedXpEntry[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [rewardRoles, setRewardRoles] = useState<RewardRoleEntry[]>([]);

  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  // Debounce member search and reset to first page
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim().toLowerCase());
      setPage(0);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(0);
  }, [period, serverId]);

  const loadLeaderboard = useCallback(async (isRetry = false) => {
    const reqId = ++requestSeqRef.current;
    const sb = getSupabase();
    if (!sb) {
      setError('Supabase is not configured. Sign in to view the XP leaderboard.');
      setLoading(false);
      setRetrying(false);
      return;
    }
    if (!isUuid(serverId)) {
      setError('Select a synced server to view XP rankings.');
      setLoading(false);
      setRetrying(false);
      return;
    }

    if (isRetry) setRetrying(true);
    else setLoading(true);
    setError(null);

    try {
      const sortCol = PERIOD_COLUMN[period];
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;

      // Load reward roles alongside roles table
      const [rrRes, rolesRes] = await Promise.all([
        sb
          .from('xp_reward_roles')
          .select('id,level,role_id')
          .eq('server_id', serverId)
          .order('level', { ascending: true }),
        sb
          .from('roles')
          .select('id,name,color_hex')
          .eq('server_id', serverId),
      ]);

      if (rrRes.error) throw new Error(rrRes.error.message);
      if (rolesRes.error) throw new Error(rolesRes.error.message);

      const roleMap = new Map<string, { name: string; color_hex: string }>();
      for (const r of rolesRes.data ?? []) {
        roleMap.set(r.id as string, {
          name: (r.name as string) || 'Role',
          color_hex: (r.color_hex as string) || '#4F7DF3',
        });
      }

      const loadedRewards: RewardRoleEntry[] = (rrRes.data ?? [])
        .map((rr) => {
          const role = roleMap.get(rr.role_id as string);
          if (!role) return null;
          return {
            id: rr.id as string,
            level: Number(rr.level ?? 1),
            role_id: rr.role_id as string,
            role_name: role.name,
            color_hex: role.color_hex,
          };
        })
        .filter((item): item is RewardRoleEntry => item !== null);

      let xpRows: MemberXpRow[] = [];
      let count = 0;
      const profileMap = new Map<string, ProfileLite>();
      const nicknameMap = new Map<string, string>();

      if (debouncedQuery.length > 0) {
        // Resolve matching members across the whole server so search spans every page
        const memRes = await sb
          .from('server_members')
          .select('user_id,nickname')
          .eq('server_id', serverId);
        if (memRes.error) throw new Error(memRes.error.message);

        const memIds = (memRes.data ?? []).map((m) => m.user_id as string);
        for (const m of memRes.data ?? []) {
          if (typeof m.nickname === 'string' && m.nickname.trim()) {
            nicknameMap.set(m.user_id as string, m.nickname.trim());
          }
        }

        if (memIds.length > 0) {
          const profRes = await sb
            .from('profiles')
            .select('id,username,display_name,avatar_url')
            .in('id', memIds);
          if (profRes.error) throw new Error(profRes.error.message);

          const matchedIds: string[] = [];
          for (const p of (profRes.data ?? []) as ProfileLite[]) {
            profileMap.set(p.id, p);
            const nick = (nicknameMap.get(p.id) ?? '').toLowerCase();
            if (
              p.display_name.toLowerCase().includes(debouncedQuery) ||
              p.username.toLowerCase().includes(debouncedQuery) ||
              nick.includes(debouncedQuery)
            ) {
              matchedIds.push(p.id);
            }
          }

          if (matchedIds.length > 0) {
            const xpRes = await sb
              .from('member_xp')
              .select('server_id,user_id,xp,level,weekly_xp,monthly_xp,last_xp_at,updated_at', { count: 'exact' })
              .eq('server_id', serverId)
              .in('user_id', matchedIds)
              .order(sortCol, { ascending: false })
              .order('xp', { ascending: false })
              .range(from, to);
            if (xpRes.error) throw new Error(xpRes.error.message);
            xpRows = (xpRes.data ?? []) as MemberXpRow[];
            count = xpRes.count ?? xpRows.length;
          }
        }
      } else {
        const xpRes = await sb
          .from('member_xp')
          .select('server_id,user_id,xp,level,weekly_xp,monthly_xp,last_xp_at,updated_at', { count: 'exact' })
          .eq('server_id', serverId)
          .order(sortCol, { ascending: false })
          .order('xp', { ascending: false })
          .range(from, to);
        if (xpRes.error) throw new Error(xpRes.error.message);
        xpRows = (xpRes.data ?? []) as MemberXpRow[];
        count = xpRes.count ?? xpRows.length;

        const userIds = xpRows.map((r) => r.user_id);
        if (userIds.length > 0) {
          const [profRes, memRes] = await Promise.all([
            sb.from('profiles').select('id,username,display_name,avatar_url').in('id', userIds),
            sb.from('server_members').select('user_id,nickname').eq('server_id', serverId).in('user_id', userIds),
          ]);
          if (profRes.error) throw new Error(profRes.error.message);
          if (memRes.error) throw new Error(memRes.error.message);

          for (const p of (profRes.data ?? []) as ProfileLite[]) {
            profileMap.set(p.id, p);
          }
          for (const m of memRes.data ?? []) {
            if (typeof m.nickname === 'string' && m.nickname.trim()) {
              nicknameMap.set(m.user_id as string, m.nickname.trim());
            }
          }
        }
      }

      if (reqId !== requestSeqRef.current) return;

      const enriched: EnrichedXpEntry[] = xpRows.map((row, idx) => {
        const profile = profileMap.get(row.user_id);
        const nick = nicknameMap.get(row.user_id);
        const displayName = nick || profile?.display_name || profile?.username || 'Member';
        const score = sortCol === 'weekly_xp' ? row.weekly_xp : sortCol === 'monthly_xp' ? row.monthly_xp : row.xp;
        return {
          ...row,
          rank: from + idx + 1,
          displayName,
          username: profile?.username || 'member',
          avatarUrl: profile?.avatar_url ?? null,
          score,
          computedLevel: calcXpLevel(row.xp),
        };
      });

      setRewardRoles(loadedRewards);
      setEntries(enriched);
      setTotalCount(count);
    } catch (err) {
      if (reqId !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load XP leaderboard.');
    } finally {
      if (reqId === requestSeqRef.current) {
        setLoading(false);
        setRetrying(false);
      }
    }
  }, [serverId, period, page, debouncedQuery]);

  useEffect(() => {
    void loadLeaderboard(false);
  }, [loadLeaderboard]);

  // Live Realtime updates when server XP changes
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !isUuid(serverId)) return;

    let refreshTimer: number | null = null;
    const ch = sb
      .channel(`xp_lb:${serverId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'member_xp', filter: `server_id=eq.${serverId}` },
        () => {
          if (refreshTimer !== null) window.clearTimeout(refreshTimer);
          refreshTimer = window.setTimeout(() => {
            void loadLeaderboard(true);
          }, 500);
        },
      )
      .subscribe();

    return () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      void sb.removeChannel(ch);
    };
  }, [serverId, loadLeaderboard]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rewardMilestonesLabel = useMemo(() => {
    if (rewardRoles.length === 0) return null;
    return `${rewardRoles.length} reward role${rewardRoles.length === 1 ? '' : 's'} active`;
  }, [rewardRoles.length]);

  return (
    <div
      className="flex flex-col rounded-[12px] overflow-hidden min-h-0"
      style={{
        backgroundColor: 'var(--surface-2)',
        border: '1px solid var(--border-subtle)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 flex-wrap"
        style={{ borderBottom: '1px solid var(--border-subtle)', backgroundColor: 'var(--surface-1)' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Trophy size={16} strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[14.5px] font-semibold tracking-[-0.01em]">XP Leaderboard</h2>
              <span
                className="text-[10.5px] font-medium px-2 py-0.5 rounded-full"
                style={{ backgroundColor: 'rgba(35, 165, 89, 0.14)', color: 'var(--status-online)' }}
              >
                100% Free
              </span>
            </div>
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {totalCount > 0 ? `${totalCount.toLocaleString()} ranked member${totalCount === 1 ? '' : 's'}` : 'Server-verified XP rankings'}
              {rewardMilestonesLabel ? ` · ${rewardMilestonesLabel}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadLeaderboard(true)}
            disabled={retrying || loading}
            aria-label="Refresh leaderboard"
            className="lc-press w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-45"
            style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
          >
            <RefreshCw size={14} className={retrying ? 'animate-spin' : undefined} />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close leaderboard"
              className="lc-press w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
              style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Controls */}
      <div
        className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div
          role="tablist"
          aria-label="Leaderboard timeframe"
          className="inline-flex p-0.5 rounded-[8px] gap-0.5"
          style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
        >
          {(['all', 'weekly', 'monthly'] as const).map((p) => {
            const active = period === p;
            return (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPeriod(p)}
                className="lc-press px-3 h-7 rounded-[6px] text-[12px] font-medium cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--accent-ink)' : 'var(--text-secondary)',
                }}
              >
                {PERIOD_LABEL[p]}
              </button>
            );
          })}
        </div>

        <label className="relative flex-1 min-w-[180px] max-w-[280px]">
          <Search
            size={14}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search member..."
            aria-label="Search leaderboard members"
            className="w-full h-8 pl-8 pr-3 rounded-[8px] text-[12.5px] focus:outline-none focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
            style={{
              backgroundColor: 'var(--surface-1)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-primary)',
            }}
          />
        </label>
      </div>

      {/* Content */}
      <div className="p-3 space-y-2 overflow-y-auto lc-scroll max-h-[520px]">
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <SkeletonRow key={idx} />
            ))}
          </div>
        ) : error ? (
          <ErrorRetryCard
            title="Could not load leaderboard"
            message={error}
            onRetry={() => void loadLeaderboard(true)}
            retrying={retrying}
          />
        ) : entries.length === 0 ? (
          <EmptyState
            compact
            icon={<Trophy size={18} strokeWidth={1.75} />}
            title={debouncedQuery ? 'No matching members' : 'No XP earned yet'}
            description={
              debouncedQuery
                ? `No ranked members match "${searchInput.trim()}".`
                : 'Send messages in enabled channels to earn server-verified XP and unlock reward roles.'
            }
          />
        ) : (
          entries.map((entry) => {
            const badge = rankBadgeStyle(entry.rank);
            const lvl = entry.computedLevel;
            const currentFloor = xpForLevel(lvl);
            const nextCeil = xpForLevel(lvl + 1);
            const span = Math.max(1, nextCeil - currentFloor);
            const intoLevel = Math.max(0, entry.xp - currentFloor);
            const pct = Math.min(100, Math.round((intoLevel / span) * 100));

            const unlockedRewards = rewardRoles.filter((r) => lvl >= r.level);
            const shownRewards = unlockedRewards.slice(-3);

            return (
              <div
                key={entry.user_id}
                className="flex items-center gap-3 p-3 rounded-[10px]"
                style={{
                  backgroundColor: 'var(--surface-3)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                {/* Rank */}
                <div
                  className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[12px] font-bold mono-font shrink-0"
                  style={{
                    backgroundColor: badge.bg,
                    color: badge.color,
                    border: `1px solid ${badge.border}`,
                  }}
                >
                  #{entry.rank}
                </div>

                {/* Avatar */}
                <Avatar
                  initials={initialsOf(entry.displayName)}
                  imageUrl={entry.avatarUrl}
                  alt={entry.displayName}
                  color="#4F7DF3"
                  size={36}
                  ringBg="var(--surface-3)"
                />

                {/* Name, rewards & progress */}
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span className="text-[13.5px] font-semibold truncate">{entry.displayName}</span>
                      <span className="text-[11.5px] mono-font truncate" style={{ color: 'var(--text-muted)' }}>
                        @{entry.username}
                      </span>
                      {shownRewards.map((reward) => (
                        <span
                          key={reward.id}
                          title={`Unlocked at Level ${reward.level}`}
                          className="inline-flex items-center gap-1 text-[10.5px] font-medium px-1.5 py-0.5 rounded-full"
                          style={{
                            backgroundColor: `${reward.color_hex}20`,
                            color: reward.color_hex,
                            border: `1px solid ${reward.color_hex}44`,
                          }}
                        >
                          <Award size={10} />
                          <span>{reward.role_name}</span>
                        </span>
                      ))}
                      {unlockedRewards.length > shownRewards.length && (
                        <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                          +{unlockedRewards.length - shownRewards.length}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className="text-[11px] font-semibold px-2 py-0.5 rounded-full mono-font"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        LVL {lvl}
                      </span>
                      <span className="text-[12.5px] font-semibold mono-font">
                        {entry.score.toLocaleString()} XP
                      </span>
                    </div>
                  </div>

                  {/* Level Progress Bar (always based on total XP formula) */}
                  <div className="space-y-1">
                    <div
                      className="h-1.5 w-full rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--surface-1)' }}
                      role="progressbar"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`Level ${lvl} progress`}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: entry.rank === 1 ? 'var(--status-idle)' : 'var(--accent)',
                          transition: 'width 180ms var(--ease-out-calm)',
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10.5px] mono-font" style={{ color: 'var(--text-muted)' }}>
                      <span>
                        {intoLevel.toLocaleString()} / {span.toLocaleString()} XP to Level {lvl + 1} ({pct}%)
                      </span>
                      {period !== 'all' && <span>Total: {entry.xp.toLocaleString()} XP</span>}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {totalCount > PAGE_SIZE && (
        <div
          className="flex items-center justify-between px-4 py-2.5 text-[12px]"
          style={{ borderTop: '1px solid var(--border-subtle)', backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}
        >
          <span>
            Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, totalCount)} of {totalCount}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 0 || loading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] font-medium cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            >
              <ChevronLeft size={13} />
              <span>Prev</span>
            </button>
            <span className="mono-font px-1.5">
              {page + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] font-medium cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            >
              <span>Next</span>
              <ChevronRight size={13} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
