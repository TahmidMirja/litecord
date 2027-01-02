// Full-pane Discover Public Servers page (triggered by the Compass icon in the rail).
// Uses public.discover_public_servers and public.join_public_server RPCs (Migration 0015).

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Compass,
  Loader2,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { EmptyState, ErrorRetryCard } from '../../components/ui/primitives';
import { SmoothInput } from '../../components/ui/SmoothCaret';
import {
  discoverPublicServersRemote,
  joinPublicServerRemote,
  type DiscoverServerRow,
} from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

export const DISCOVER_CATEGORIES = [
  'All',
  'Community',
  'Gaming',
  'Study',
  'Creator',
  'Tech',
] as const;

export type DiscoverCategory = (typeof DISCOVER_CATEGORIES)[number];

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function DiscoverPage() {
  const authUserId = useAppStore((s) => s.authUserId);
  const refreshWorkspace = useAppStore((s) => s.refreshWorkspace);
  const selectServer = useAppStore((s) => s.selectServer);
  const addToast = useAppStore((s) => s.addToast);

  const [category, setCategory] = useState<DiscoverCategory>('All');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [servers, setServers] = useState<DiscoverServerRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchInput.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadServers = useCallback(async () => {
    if (!authUserId) {
      setServers([]);
      setErrorText(null);
      setLoading(false);
      return;
    }
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setErrorText(null);
    try {
      const rows = await discoverPublicServersRemote(debouncedQuery, category);
      if (seq !== reqSeqRef.current) return;
      setServers(rows);
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setErrorText(err instanceof Error ? err.message : 'Could not load public servers.');
    } finally {
      if (seq === reqSeqRef.current) setLoading(false);
    }
  }, [authUserId, debouncedQuery, category]);

  useEffect(() => {
    void loadServers();
  }, [loadServers]);

  const handleJoin = async (srv: DiscoverServerRow) => {
    if (joiningId) return;
    if (srv.already_member) {
      selectServer(srv.id);
      return;
    }
    setJoiningId(srv.id);
    setErrorText(null);
    try {
      const joinedId = await joinPublicServerRemote(srv.id);
      setServers((prev) =>
        prev.map((row) =>
          row.id === srv.id
            ? { ...row, already_member: true, member_count: row.member_count + 1 }
            : row,
        ),
      );
      await refreshWorkspace();
      selectServer(joinedId);
      addToast(`Joined ${srv.name}!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not join server.';
      setErrorText(msg);
      addToast(msg);
    } finally {
      setJoiningId(null);
    }
  };

  const hasFilters = category !== 'All' || debouncedQuery.length > 0;

  return (
    <div
      className="flex-1 min-w-0 min-h-0 h-full overflow-y-auto lc-scroll"
      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-primary)' }}
    >
      <div className="max-w-[1120px] mx-auto px-5 sm:px-8 py-6 space-y-6">
        {/* Hero Header */}
        <section
          className="relative overflow-hidden rounded-[16px] px-6 py-7 sm:py-8"
          style={{
            background:
              'linear-gradient(135deg, color-mix(in srgb, var(--accent) 18%, var(--surface-1)) 0%, var(--surface-1) 55%, var(--surface-3) 100%)',
            border: '1px solid var(--border-default)',
          }}
        >
          <div className="max-w-[600px] space-y-2.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--accent)' }}>
              <Compass size={14} strokeWidth={2} />
              <span>Server Discovery</span>
            </div>
            <h1 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.02em] leading-tight">
              Find your next community on LiteCord
            </h1>
            <p className="text-[13.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Browse public servers for gaming, study groups, creator circles, and open-source teams.
            </p>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 max-w-[540px]">
            <div className="relative flex-1 min-w-[220px]">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--text-muted)' }}
              />
              <SmoothInput
                type="search"
                wrapperClassName="w-full"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search communities by name or description…"
                aria-label="Search public servers"
                className="w-full h-10 pl-10 pr-9 rounded-[10px] text-[13.5px]"
                style={{
                  backgroundColor: 'var(--surface-0)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => void loadServers()}
              disabled={loading || !authUserId}
              aria-label="Refresh public servers"
              className="lc-press h-10 px-3.5 rounded-[10px] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
              style={{
                backgroundColor: 'var(--surface-3)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
              <span>Refresh</span>
            </button>
          </div>
        </section>

        {/* Category Tabs */}
        <div
          role="tablist"
          aria-label="Filter servers by category"
          className="flex flex-wrap items-center gap-1.5"
        >
          {DISCOVER_CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(cat)}
                className="lc-press h-8 px-3.5 rounded-full text-[12.5px] font-medium cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'var(--surface-3)',
                  color: active ? 'var(--accent-ink)' : 'var(--text-secondary)',
                  border: `1px solid ${active ? 'transparent' : 'var(--border-subtle)'}`,
                }}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {/* Inline Error */}
        {errorText && (
          <ErrorRetryCard
            title="Could not load public servers"
            message={errorText}
            onRetry={() => void loadServers()}
          />
        )}

        {/* Content Grid / States */}
        {!authUserId ? (
          <EmptyState
            icon={<Compass size={22} />}
            title="Sign in to explore Discover"
            description="Public server discovery requires an active LiteCord account."
          />
        ) : loading && servers.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="rounded-[14px] overflow-hidden"
                style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
              >
                <div className="h-28 relative overflow-hidden lc-skeleton" style={{ backgroundColor: 'var(--surface-3)' }} />
                <div className="p-4 pt-9 space-y-2.5">
                  <div className="h-4 w-2/3 rounded relative overflow-hidden lc-skeleton" style={{ backgroundColor: 'var(--surface-3)' }} />
                  <div className="h-3 w-full rounded relative overflow-hidden lc-skeleton" style={{ backgroundColor: 'var(--surface-3)' }} />
                  <div className="h-3 w-4/5 rounded relative overflow-hidden lc-skeleton" style={{ backgroundColor: 'var(--surface-3)' }} />
                </div>
              </div>
            ))}
          </div>
        ) : servers.length === 0 && !errorText ? (
          <EmptyState
            icon={<Compass size={22} />}
            title={hasFilters ? 'No matching communities' : 'No public servers yet'}
            description={
              hasFilters
                ? 'Try a different keyword or switch back to All categories.'
                : 'No servers are currently marked public. Server owners can list their server from Server Settings → Overview → Public in Discover.'
            }
            action={
              hasFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setCategory('All');
                    setSearchInput('');
                    setDebouncedQuery('');
                  }}
                  className="lc-press h-8 px-3.5 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  Clear filters
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {servers.map((srv) => {
              const busy = joiningId === srv.id;
              return (
                <article
                  key={srv.id}
                  className="flex flex-col rounded-[14px] overflow-hidden"
                  style={{
                    backgroundColor: 'var(--surface-1)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {/* Banner */}
                  <div
                    className="relative h-28 w-full shrink-0 overflow-hidden"
                    style={{ backgroundColor: srv.banner_color || '#1E2028' }}
                  >
                    {srv.banner_url ? (
                      <img
                        src={srv.banner_url}
                        alt={`${srv.name} banner`}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="w-full h-full"
                        style={{
                          background: `linear-gradient(135deg, ${srv.banner_color || '#1E2028'} 0%, rgba(17,19,23,0.72) 100%)`,
                        }}
                      />
                    )}
                    <span
                      className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold"
                      style={{
                        backgroundColor: 'rgba(12, 14, 18, 0.72)',
                        color: '#FFFFFF',
                        backdropFilter: 'blur(8px)',
                        border: '1px solid rgba(255,255,255,0.14)',
                      }}
                    >
                      {srv.category || 'Community'}
                    </span>
                  </div>

                  {/* Overlapping Icon + Card Body */}
                  <div className="relative px-4 pt-9 pb-4 flex flex-col flex-1 gap-3">
                    <div
                      className="absolute -top-7 left-4 w-14 h-14 rounded-[16px] overflow-hidden flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: srv.banner_color || '#4F7DF3',
                        border: '4px solid var(--surface-1)',
                        color: '#FFFFFF',
                      }}
                    >
                      {srv.icon_url ? (
                        <img
                          src={srv.icon_url}
                          alt={srv.name}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[17px] font-bold">{initialsOf(srv.name)}</span>
                      )}
                    </div>

                    <div className="space-y-1 flex-1">
                      <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] truncate">
                        {srv.name}
                      </h2>
                      <p
                        className="text-[12.5px] leading-relaxed line-clamp-2 min-h-[38px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {srv.description || 'No description provided yet.'}
                      </p>
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 pt-2.5"
                      style={{ borderTop: '1px solid var(--border-subtle)' }}
                    >
                      <span
                        className="inline-flex items-center gap-1.5 text-[12px] tabular-nums"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Users size={13} strokeWidth={1.75} />
                        {srv.member_count} {srv.member_count === 1 ? 'member' : 'members'}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleJoin(srv)}
                        className="lc-press h-8 px-4 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        style={
                          srv.already_member
                            ? {
                                backgroundColor: 'var(--surface-3)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--border-default)',
                              }
                            : {
                                backgroundColor: 'var(--accent)',
                                color: 'var(--accent-ink)',
                              }
                        }
                      >
                        {busy && <Loader2 size={13} className="animate-spin" />}
                        <span>{srv.already_member ? 'Open' : busy ? 'Joining…' : 'Join'}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default DiscoverPage;
