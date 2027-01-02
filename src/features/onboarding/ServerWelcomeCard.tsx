// Live Supabase Server Welcome Card — renders welcome_settings, server_safety_settings
// rules screening gate, auto_roles badges/toggles, and quick-start server guide channels.

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Compass,
  Hash,
  Megaphone,
  MessageSquare,
  Radio,
  ShieldCheck,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import {
  ErrorRetryCard,
  SkeletonRow,
} from '../../components/ui/primitives';
import { getSupabase } from '../../lib/supabase';
import { getActiveAuthUserId, isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

export interface ServerWelcomeCardProps {
  serverId: string;
  serverName: string;
  onDismiss?: () => void;
}

interface WelcomeSettingsRow {
  server_id: string;
  enabled: boolean;
  channel_id: string | null;
  message_template: string;
  rules_list: unknown;
  send_dm: boolean;
}

interface SafetySettingsRow {
  server_id: string;
  verification_level: 'none' | 'low' | 'medium' | 'high';
  rules_screening_enabled: boolean;
  rules_text: string;
  default_notifications: 'all' | 'mentions' | 'none';
}

interface AutoRoleJoined {
  id: string;
  role_id: string;
  delay_seconds: number;
  name: string;
  color_hex: string;
  assigned: boolean;
}

interface GuideChannel {
  id: string;
  name: string;
  kind: 'text' | 'voice' | 'announcement' | 'forum' | 'stage';
  topic: string;
}

function rulesAcceptedKey(serverId: string, userId: string | null): string {
  return `lc.rules_accepted.v1.${serverId}.${userId || 'anon'}`;
}

function selectedChannelsKey(serverId: string, userId: string | null): string {
  return `lc.guide_picks.v1.${serverId}.${userId || 'anon'}`;
}

function parseRulesList(raw: unknown): { title: string; description?: string }[] {
  if (!Array.isArray(raw)) return [];
  const items: { title: string; description?: string }[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.trim()) {
      items.push({ title: entry.trim() });
    } else if (entry && typeof entry === 'object') {
      const obj = entry as { title?: unknown; rule?: unknown; text?: unknown; description?: unknown };
      const title = String(obj.title ?? obj.rule ?? obj.text ?? '').trim();
      const desc = typeof obj.description === 'string' ? obj.description.trim() : undefined;
      if (title) items.push({ title, description: desc });
    }
  }
  return items;
}

function renderChannelIcon(kind: GuideChannel['kind']) {
  switch (kind) {
    case 'announcement':
      return <Megaphone size={14} strokeWidth={1.75} />;
    case 'forum':
      return <MessageSquare size={14} strokeWidth={1.75} />;
    case 'voice':
      return <Volume2 size={14} strokeWidth={1.75} />;
    case 'stage':
      return <Radio size={14} strokeWidth={1.75} />;
    default:
      return <Hash size={14} strokeWidth={1.75} />;
  }
}

export default function ServerWelcomeCard({
  serverId,
  serverName,
  onDismiss,
}: ServerWelcomeCardProps) {
  const selectChannel = useAppStore((s) => s.selectChannel);
  const remoteProfile = useAppStore((s) => s.remoteProfile);

  const [welcome, setWelcome] = useState<WelcomeSettingsRow | null>(null);
  const [safety, setSafety] = useState<SafetySettingsRow | null>(null);
  const [autoRoles, setAutoRoles] = useState<AutoRoleJoined[]>([]);
  const [guideChannels, setGuideChannels] = useState<GuideChannel[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(false);

  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roleBusyId, setRoleBusyId] = useState<string | null>(null);
  const [roleNote, setRoleNote] = useState<string | null>(null);

  const [rulesChecked, setRulesChecked] = useState(false);
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [pickedChannelIds, setPickedChannelIds] = useState<string[]>([]);

  const loadData = useCallback(async (isRetry = false) => {
    const sb = getSupabase();
    if (!sb) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }
    if (!isUuid(serverId)) {
      setError('Server guide is unavailable until the server is synced.');
      setLoading(false);
      return;
    }

    if (isRetry) setRetrying(true);
    else setLoading(true);
    setError(null);

    try {
      const uid = await getActiveAuthUserId();
      setCurrentUserId(uid);

      try {
        setRulesAccepted(localStorage.getItem(rulesAcceptedKey(serverId, uid)) === 'true');
        const rawPicks = localStorage.getItem(selectedChannelsKey(serverId, uid));
        if (rawPicks) {
          const parsed = JSON.parse(rawPicks);
          if (Array.isArray(parsed)) setPickedChannelIds(parsed.filter((x) => typeof x === 'string'));
        }
      } catch {
        // ignore storage errors
      }

      const [srvRes, welcomeRes, safetyRes, autoRes, rolesRes, myRolesRes, chRes] = await Promise.all([
        sb.from('servers').select('owner_id').eq('id', serverId).maybeSingle(),
        sb
          .from('welcome_settings')
          .select('server_id,enabled,channel_id,message_template,rules_list,send_dm')
          .eq('server_id', serverId)
          .maybeSingle(),
        sb
          .from('server_safety_settings')
          .select('server_id,verification_level,rules_screening_enabled,rules_text,default_notifications')
          .eq('server_id', serverId)
          .maybeSingle(),
        sb
          .from('auto_roles')
          .select('id,server_id,role_id,delay_seconds')
          .eq('server_id', serverId)
          .order('delay_seconds', { ascending: true }),
        sb.from('roles').select('id,name,color_hex,is_default').eq('server_id', serverId),
        uid
          ? sb.from('member_roles').select('role_id').eq('server_id', serverId).eq('user_id', uid)
          : Promise.resolve({ data: [] as { role_id: string }[] }),
        sb
          .from('channels')
          .select('id,name,kind,topic,position')
          .eq('server_id', serverId)
          .in('kind', ['text', 'voice', 'announcement', 'forum', 'stage'])
          .order('position', { ascending: true })
          .limit(12),
      ]);

      if (welcomeRes.error) throw new Error(welcomeRes.error.message);
      if (safetyRes.error) throw new Error(safetyRes.error.message);
      if (autoRes.error) throw new Error(autoRes.error.message);
      if (chRes.error) throw new Error(chRes.error.message);

      setIsOwner(Boolean(uid && srvRes.data?.owner_id === uid));
      setWelcome((welcomeRes.data as WelcomeSettingsRow | null) ?? null);
      setSafety((safetyRes.data as SafetySettingsRow | null) ?? null);

      const roleLookup = new Map<string, { name: string; color_hex: string }>();
      for (const r of (rolesRes.data ?? []) as { id: string; name: string; color_hex: string; is_default: boolean }[]) {
        roleLookup.set(r.id, { name: r.name, color_hex: r.color_hex || '#64748B' });
      }
      const heldSet = new Set<string>(((myRolesRes.data ?? []) as { role_id: string }[]).map((x) => x.role_id));

      const joinedRoles: AutoRoleJoined[] = ((autoRes.data ?? []) as { id: string; role_id: string; delay_seconds: number }[])
        .map((ar) => {
          const meta = roleLookup.get(ar.role_id);
          if (!meta) return null;
          return {
            id: ar.id,
            role_id: ar.role_id,
            delay_seconds: ar.delay_seconds,
            name: meta.name,
            color_hex: meta.color_hex,
            assigned: heldSet.has(ar.role_id),
          };
        })
        .filter((x): x is AutoRoleJoined => Boolean(x));

      setAutoRoles(joinedRoles);
      setGuideChannels((chRes.data ?? []) as GuideChannel[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load server welcome guide.');
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [serverId]);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const rulesList = useMemo(() => parseRulesList(welcome?.rules_list), [welcome?.rules_list]);
  const requiresRulesGate = Boolean(
    (safety?.rules_screening_enabled && (safety.rules_text.trim() || rulesList.length > 0)) ||
      (welcome?.enabled && rulesList.length > 0),
  );
  const gateBlocking = requiresRulesGate && !rulesAccepted;

  const welcomeMessage = useMemo(() => {
    const template = welcome?.message_template?.trim() || `Welcome to ${serverName}, {user}!`;
    const userLabel = remoteProfile?.display_name || remoteProfile?.username || 'friend';
    return template.replaceAll('{server}', serverName).replaceAll('{user}', userLabel);
  }, [welcome?.message_template, serverName, remoteProfile?.display_name, remoteProfile?.username]);

  const handleAcceptRules = () => {
    if (!rulesChecked) return;
    setRulesAccepted(true);
    try {
      localStorage.setItem(rulesAcceptedKey(serverId, currentUserId), 'true');
    } catch {
      // ignore
    }
    onDismiss?.();
  };

  const togglePickedChannel = (chId: string) => {
    setPickedChannelIds((prev) => {
      const next = prev.includes(chId) ? prev.filter((x) => x !== chId) : [...prev, chId];
      try {
        localStorage.setItem(selectedChannelsKey(serverId, currentUserId), JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleToggleAutoRole = async (ar: AutoRoleJoined) => {
    if (!isOwner || !currentUserId) {
      setRoleNote('Auto-roles are assigned automatically by server rules (admins can toggle directly).');
      return;
    }
    const sb = getSupabase();
    if (!sb) return;
    setRoleBusyId(ar.role_id);
    setRoleNote(null);
    try {
      if (ar.assigned) {
        const { error: delErr } = await sb
          .from('member_roles')
          .delete()
          .eq('server_id', serverId)
          .eq('user_id', currentUserId)
          .eq('role_id', ar.role_id);
        if (delErr) throw new Error(delErr.message);
      } else {
        const { error: insErr } = await sb
          .from('member_roles')
          .insert({ server_id: serverId, user_id: currentUserId, role_id: ar.role_id });
        if (insErr) throw new Error(insErr.message);
      }
      setAutoRoles((prev) =>
        prev.map((x) => (x.role_id === ar.role_id ? { ...x, assigned: !x.assigned } : x)),
      );
    } catch (err) {
      setRoleNote(err instanceof Error ? err.message : 'Could not update role assignment.');
    } finally {
      setRoleBusyId(null);
    }
  };

  if (loading) {
    return (
      <div
        className="rounded-[14px] p-4 space-y-3"
        style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
      >
        <SkeletonRow />
        <SkeletonRow />
      </div>
    );
  }

  if (error) {
    return (
      <ErrorRetryCard
        title="Welcome guide unavailable"
        message={error}
        retrying={retrying}
        onRetry={() => void loadData(true)}
      />
    );
  }

  const welcomeChannel = welcome?.channel_id
    ? guideChannels.find((c) => c.id === welcome.channel_id)
    : undefined;

  return (
    <section
      aria-label={`Welcome to ${serverName}`}
      className="rounded-[14px] overflow-hidden"
      style={{
        backgroundColor: 'var(--surface-1)',
        border: '1px solid var(--border-default)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Header */}
      <div
        className="p-4 flex items-start justify-between gap-3"
        style={{
          backgroundColor: 'var(--surface-2)',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-[10px] flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Sparkles size={18} strokeWidth={1.75} />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-[16px] font-semibold leading-tight break-words">{serverName}</h2>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {welcomeMessage}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {safety && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full"
                  style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
                >
                  <ShieldCheck size={11} />
                  Verification: {safety.verification_level}
                </span>
              )}
              {safety && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full"
                  style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
                >
                  Default alerts: {safety.default_notifications}
                </span>
              )}
              {welcomeChannel && (
                <button
                  type="button"
                  onClick={() => selectChannel(welcomeChannel.id)}
                  className="lc-press inline-flex items-center gap-1 px-2 py-0.5 rounded-full cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent)',
                  }}
                >
                  <Hash size={10} />
                  <span>{welcomeChannel.name}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {onDismiss && !gateBlocking && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss welcome card"
            className="w-7 h-7 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X size={15} />
          </button>
        )}
      </div>

      <div className="p-4 space-y-4">
        {/* Server Guide / Channel Picker */}
        {guideChannels.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
              <Compass size={13} strokeWidth={1.75} />
              <span>Explore Channels</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {guideChannels.slice(0, 6).map((ch) => {
                const picked = pickedChannelIds.includes(ch.id);
                return (
                  <div
                    key={ch.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-[9px]"
                    style={{
                      backgroundColor: picked ? 'var(--accent-soft)' : 'var(--surface-2)',
                      border: `1px solid ${picked ? 'var(--accent)' : 'var(--border-subtle)'}`,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => selectChannel(ch.id)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span style={{ color: 'var(--text-muted)' }}>{renderChannelIcon(ch.kind)}</span>
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium truncate">{ch.name}</div>
                        {ch.topic && (
                          <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                            {ch.topic}
                          </div>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePickedChannel(ch.id)}
                      aria-label={picked ? `Unmark ${ch.name}` : `Bookmark ${ch.name}`}
                      className="w-6 h-6 rounded-[6px] flex items-center justify-center cursor-pointer shrink-0"
                      style={{
                        backgroundColor: picked ? 'var(--accent)' : 'var(--surface-3)',
                        color: picked ? 'var(--accent-ink)' : 'var(--text-muted)',
                      }}
                    >
                      <Check size={12} strokeWidth={2} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Auto-Roles */}
        {autoRoles.length > 0 && (
          <div className="space-y-2">
            <div className="text-[11.5px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
              Starter & Auto-Assigned Roles
            </div>
            <div className="flex flex-wrap gap-2">
              {autoRoles.map((ar) => (
                <button
                  key={ar.id}
                  type="button"
                  disabled={roleBusyId === ar.role_id}
                  onClick={() => void handleToggleAutoRole(ar)}
                  className="lc-press inline-flex items-center gap-2 h-8 px-3 rounded-full text-[12px] font-medium cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: ar.assigned ? `${ar.color_hex}28` : 'var(--surface-2)',
                    border: `1px solid ${ar.assigned ? ar.color_hex : 'var(--border-default)'}`,
                    color: 'var(--text-primary)',
                  }}
                >
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ar.color_hex }} />
                  <span>{ar.name}</span>
                  <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    {ar.assigned
                      ? 'Active'
                      : ar.delay_seconds > 0
                        ? `after ${ar.delay_seconds}s`
                        : 'on join'}
                  </span>
                </button>
              ))}
            </div>
            {roleNote && (
              <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {roleNote}
              </p>
            )}
          </div>
        )}

        {/* Rules Screening Gate */}
        {(requiresRulesGate || safety?.rules_text?.trim() || rulesList.length > 0) && (
          <div
            className="p-3.5 rounded-[10px] space-y-3"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: `1px solid ${gateBlocking ? 'var(--accent)' : 'var(--border-subtle)'}`,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                <ShieldCheck size={15} style={{ color: gateBlocking ? 'var(--accent)' : 'var(--status-online)' }} />
                <span>Server Rules</span>
              </div>
              {rulesAccepted && (
                <span
                  className="inline-flex items-center gap-1 text-[11px] font-medium"
                  style={{ color: 'var(--status-online)' }}
                >
                  <CheckCircle2 size={12} />
                  Accepted
                </span>
              )}
            </div>

            {safety?.rules_text?.trim() && (
              <p className="text-[12.5px] leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--text-secondary)' }}>
                {safety.rules_text}
              </p>
            )}

            {rulesList.length > 0 && (
              <ol className="space-y-1.5 list-decimal list-inside text-[12.5px]">
                {rulesList.map((rule, idx) => (
                  <li key={`${idx}-${rule.title}`} style={{ color: 'var(--text-primary)' }}>
                    <span className="font-medium">{rule.title}</span>
                    {rule.description && (
                      <p className="pl-5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                        {rule.description}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}

            {gateBlocking && (
              <div className="space-y-2.5 pt-1">
                <label className="flex items-start gap-2.5 text-[12.5px] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rulesChecked}
                    onChange={(e) => setRulesChecked(e.target.checked)}
                    className="mt-0.5 accent-[var(--accent)]"
                  />
                  <span style={{ color: 'var(--text-primary)' }}>
                    I have read and agree to follow {serverName}&apos;s rules.
                  </span>
                </label>

                <button
                  type="button"
                  disabled={!rulesChecked}
                  onClick={handleAcceptRules}
                  className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  Accept &amp; Continue
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
