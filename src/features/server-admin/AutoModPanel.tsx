// Live Supabase AutoMod & Server Safety Settings Panel
// Schema verified against migration 0013_v1_22_entities_storage_and_realtime.sql:
// - public.automod_rules (action CHECK: 'flag' | 'block' | 'timeout' | 'warn'; 'flag' = Alert/Flag)
// - public.server_safety_settings (verification_level, rules_screening_enabled, rules_text, raid_pause_until, explicit_media_filter, default_notifications)

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  Clock,
  Filter,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  ErrorRetryCard,
  LcSwitch,
  PermissionDeniedState,
  SkeletonRow,
} from '../../components/ui/primitives';
import { computeBasePermissions, hasPerm, PERM } from '../../lib/permissions';
import { getSupabase } from '../../lib/supabase';
import { getActiveAuthUserId, isUuid } from '../../lib/supabaseData';

export interface AutoModPanelProps {
  serverId: string;
  onChanged?: () => void;
}

type AutoModRuleType = 'keyword' | 'spam' | 'mention_spam' | 'invite_filter';
type AutoModAction = 'block' | 'warn' | 'timeout' | 'flag';
type VerificationLevel = 'none' | 'low' | 'medium' | 'high';
type DefaultNotifications = 'all' | 'mentions' | 'none';

interface AutoModRuleRow {
  id: string;
  server_id: string;
  name: string;
  rule_type: AutoModRuleType;
  keywords: string[];
  spam_rate_per_10s: number | null;
  mention_spam_limit: number | null;
  action: AutoModAction;
  timeout_seconds: number;
  exempt_channel_ids: string[];
  exempt_role_ids: string[];
  log_channel_id: string | null;
  enabled: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface SafetySettingsRow {
  server_id: string;
  verification_level: VerificationLevel;
  rules_screening_enabled: boolean;
  rules_text: string;
  raid_pause_until: string | null;
  explicit_media_filter: boolean;
  default_notifications: DefaultNotifications;
  updated_by: string | null;
  updated_at: string | null;
}

interface LiteChannel {
  id: string;
  name: string;
  kind: string;
}

interface LiteRole {
  id: string;
  name: string;
  color_hex: string;
  position: number;
  is_default: boolean;
  permissions: string;
}

const RULE_TYPE_META: Record<AutoModRuleType, { label: string; desc: string }> = {
  keyword: { label: 'Keyword Filter', desc: 'Block or flag messages containing listed words or phrases.' },
  spam: { label: 'Spam Rate', desc: 'Limit how many messages a member can send per 10 seconds.' },
  mention_spam: { label: 'Mention Spam', desc: 'Guard against mass @user or @role pings in one message.' },
  invite_filter: { label: 'Invite Filter', desc: 'Detect external server invite links posted in chat.' },
};

const ACTION_META: Record<AutoModAction, { label: string; badgeBg: string; badgeColor: string }> = {
  block: { label: 'Block', badgeBg: 'rgba(218,55,60,0.16)', badgeColor: '#F28B8B' },
  warn: { label: 'Warn', badgeBg: 'rgba(229,160,48,0.16)', badgeColor: '#F0C060' },
  timeout: { label: 'Timeout', badgeBg: 'rgba(217,119,66,0.16)', badgeColor: '#F0A070' },
  flag: { label: 'Alert', badgeBg: 'var(--accent-soft)', badgeColor: 'var(--accent)' },
};

const TIMEOUT_OPTIONS = [
  { label: '1 minute', seconds: 60 },
  { label: '5 minutes', seconds: 300 },
  { label: '10 minutes', seconds: 600 },
  { label: '1 hour', seconds: 3600 },
  { label: '1 day', seconds: 86400 },
  { label: '1 week', seconds: 604800 },
];

const RAID_PAUSE_PRESETS = [
  { label: '15m', minutes: 15 },
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '6h', minutes: 360 },
  { label: '24h', minutes: 1440 },
];

const VERIFICATION_OPTIONS: { value: VerificationLevel; label: string; desc: string }[] = [
  { value: 'none', label: 'None', desc: 'Unrestricted access for anyone with an invite.' },
  { value: 'low', label: 'Low', desc: 'Requires a verified LiteCord email address.' },
  { value: 'medium', label: 'Medium', desc: 'Account must also be registered for 5+ minutes.' },
  { value: 'high', label: 'High', desc: 'Strict screening before sending messages or joining voice.' },
];

function parseRulesList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\d+[.)]\s*/, '').trim())
    .filter(Boolean);
}

function serializeRulesList(rules: string[]): string {
  return rules
    .map((r) => r.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, 4000);
}

function formatRemaining(targetIso: string | null, nowMs: number): string {
  if (!targetIso) return '';
  const diffMs = new Date(targetIso).getTime() - nowMs;
  if (diffMs <= 0) return '';
  const totalSec = Math.ceil(diffMs / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m left`;
  if (mins > 0) return `${mins}m ${secs}s left`;
  return `${secs}s left`;
}

function parseKeywordsInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n]+/)) {
    const cleaned = part.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned.slice(0, 64));
  }
  return out.slice(0, 100);
}

export default function AutoModPanel({ serverId, onChanged }: AutoModPanelProps) {
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [canManageServer, setCanManageServer] = useState(false);
  const [canViewRules, setCanViewRules] = useState(false);

  const [rules, setRules] = useState<AutoModRuleRow[]>([]);
  const [safety, setSafety] = useState<SafetySettingsRow>({
    server_id: serverId,
    verification_level: 'low',
    rules_screening_enabled: false,
    rules_text: '',
    raid_pause_until: null,
    explicit_media_filter: false,
    default_notifications: 'mentions',
    updated_by: null,
    updated_at: null,
  });
  const [rulesList, setRulesList] = useState<string[]>([]);
  const [newRuleLine, setNewRuleLine] = useState('');

  const [channels, setChannels] = useState<LiteChannel[]>([]);
  const [roles, setRoles] = useState<LiteRole[]>([]);

  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rulesError, setRulesError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [savingSafety, setSavingSafety] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Rule editor form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftType, setDraftType] = useState<AutoModRuleType>('keyword');
  const [draftKeywords, setDraftKeywords] = useState('');
  const [draftSpamRate, setDraftSpamRate] = useState(6);
  const [draftMentionLimit, setDraftMentionLimit] = useState(5);
  const [draftAction, setDraftAction] = useState<AutoModAction>('block');
  const [draftTimeoutSec, setDraftTimeoutSec] = useState(300);
  const [draftLogChannelId, setDraftLogChannelId] = useState('');
  const [draftExemptChannels, setDraftExemptChannels] = useState<string[]>([]);
  const [draftExemptRoles, setDraftExemptRoles] = useState<string[]>([]);
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [savingRule, setSavingRule] = useState(false);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<AutoModRuleRow | null>(null);

  // Live raid countdown tick
  useEffect(() => {
    if (!safety.raid_pause_until) return;
    if (new Date(safety.raid_pause_until).getTime() <= Date.now()) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [safety.raid_pause_until]);

  const raidActiveLabel = formatRemaining(safety.raid_pause_until, nowMs);
  const isRaidPaused = Boolean(raidActiveLabel);

  const loadAll = useCallback(async (isRetry = false) => {
    const sb = getSupabase();
    if (!sb) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }
    if (!isUuid(serverId)) {
      setError('Select a synced server to configure AutoMod and safety settings.');
      setLoading(false);
      return;
    }

    if (isRetry) setRetrying(true);
    else setLoading(true);
    setError(null);
    setRulesError(null);

    try {
      const uid = await getActiveAuthUserId();
      setAuthUserId(uid);

      const [srvRes, roleRes, memRoleRes, chRes, safetyRes] = await Promise.all([
        sb.from('servers').select('owner_id').eq('id', serverId).maybeSingle(),
        sb.from('roles').select('id,name,color_hex,position,is_default,permissions').eq('server_id', serverId).order('position', { ascending: false }),
        uid
          ? sb.from('member_roles').select('role_id').eq('server_id', serverId).eq('user_id', uid)
          : Promise.resolve({ data: [] as { role_id: string }[], error: null }),
        sb.from('channels').select('id,name,kind').eq('server_id', serverId).order('position', { ascending: true }),
        sb.from('server_safety_settings').select('server_id,verification_level,rules_screening_enabled,rules_text,raid_pause_until,explicit_media_filter,default_notifications,updated_by,updated_at').eq('server_id', serverId).maybeSingle(),
      ]);

      if (srvRes.error) throw new Error(srvRes.error.message);
      if (safetyRes.error) throw new Error(safetyRes.error.message);

      const loadedRoles = ((roleRes.data ?? []) as Record<string, unknown>[]).map((r) => ({
        id: r.id as string,
        name: r.name as string,
        color_hex: (r.color_hex as string) || '#6B7280',
        position: Number(r.position ?? 0),
        is_default: Boolean(r.is_default),
        permissions: String(r.permissions ?? '0'),
      }));
      setRoles(loadedRoles);

      setChannels(
        ((chRes.data ?? []) as LiteChannel[]).filter((c) => c.kind !== 'voice' && c.kind !== 'stage'),
      );

      const isOwner = Boolean(uid && srvRes.data?.owner_id === uid);
      const assignedIds = new Set(((memRoleRes.data ?? []) as { role_id: string }[]).map((x) => x.role_id));
      const myRoleLikes = loadedRoles
        .filter((r) => r.is_default || assignedIds.has(r.id))
        .map((r) => {
          let bits = 0n;
          try { bits = BigInt(r.permissions || '0'); } catch { bits = 0n; }
          return { id: r.id, position: r.position, permissions: bits };
        });
      const baseBits = computeBasePermissions(isOwner, myRoleLikes);
      const manage = isOwner || hasPerm(baseBits, PERM.MANAGE_SERVER);
      const viewRules =
        manage ||
        hasPerm(baseBits, PERM.VIEW_AUDIT_LOG) ||
        hasPerm(baseBits, PERM.MANAGE_MESSAGES);

      setCanManageServer(manage);
      setCanViewRules(viewRules);

      if (safetyRes.data) {
        const sRow = safetyRes.data as SafetySettingsRow;
        setSafety(sRow);
        setRulesList(parseRulesList(sRow.rules_text || ''));
      } else {
        setSafety({
          server_id: serverId,
          verification_level: 'low',
          rules_screening_enabled: false,
          rules_text: '',
          raid_pause_until: null,
          explicit_media_filter: false,
          default_notifications: 'mentions',
          updated_by: null,
          updated_at: null,
        });
        setRulesList([]);
      }

      if (viewRules) {
        const { data: rRows, error: rErr } = await sb
          .from('automod_rules')
          .select('id,server_id,name,rule_type,keywords,spam_rate_per_10s,mention_spam_limit,action,timeout_seconds,exempt_channel_ids,exempt_role_ids,log_channel_id,enabled,created_by,created_at,updated_at')
          .eq('server_id', serverId)
          .order('created_at', { ascending: false });

        if (rErr) {
          setRulesError(rErr.message);
          setRules([]);
        } else {
          setRules((rRows ?? []) as AutoModRuleRow[]);
        }
      } else {
        setRules([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AutoMod settings.');
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [serverId]);

  useEffect(() => {
    setFeedback(null);
    setFormOpen(false);
    setEditingRuleId(null);
    void loadAll(false);
  }, [loadAll]);

  const channelNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of channels) map.set(c.id, c.name);
    return map;
  }, [channels]);

  const nonDefaultRoles = useMemo(() => roles.filter((r) => !r.is_default), [roles]);

  const openCreateForm = () => {
    setEditingRuleId(null);
    setDraftName('');
    setDraftType('keyword');
    setDraftKeywords('');
    setDraftSpamRate(6);
    setDraftMentionLimit(5);
    setDraftAction('block');
    setDraftTimeoutSec(300);
    setDraftLogChannelId(channels[0]?.id ?? '');
    setDraftExemptChannels([]);
    setDraftExemptRoles([]);
    setDraftEnabled(true);
    setFormOpen(true);
    setFeedback(null);
  };

  const openEditForm = (rule: AutoModRuleRow) => {
    setEditingRuleId(rule.id);
    setDraftName(rule.name);
    setDraftType(rule.rule_type);
    setDraftKeywords((rule.keywords ?? []).join(', '));
    setDraftSpamRate(rule.spam_rate_per_10s ?? 6);
    setDraftMentionLimit(rule.mention_spam_limit ?? 5);
    setDraftAction(rule.action);
    setDraftTimeoutSec(rule.timeout_seconds ?? 300);
    setDraftLogChannelId(rule.log_channel_id ?? '');
    setDraftExemptChannels(rule.exempt_channel_ids ?? []);
    setDraftExemptRoles(rule.exempt_role_ids ?? []);
    setDraftEnabled(Boolean(rule.enabled));
    setFormOpen(true);
    setFeedback(null);
  };

  const toggleInList = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const handleSaveRule = async () => {
    const sb = getSupabase();
    if (!sb || !authUserId) return;
    const name = draftName.trim();
    if (!name) {
      setFeedback({ kind: 'err', text: 'Rule name is required.' });
      return;
    }

    const keywords = draftType === 'keyword' ? parseKeywordsInput(draftKeywords) : [];
    if (draftType === 'keyword' && keywords.length === 0) {
      setFeedback({ kind: 'err', text: 'Add at least one keyword or phrase for a Keyword Filter rule.' });
      return;
    }

    const clampedSpam = Math.max(2, Math.min(60, Math.round(draftSpamRate)));
    const clampedMention = Math.max(1, Math.min(50, Math.round(draftMentionLimit)));
    const clampedTimeout = draftAction === 'timeout' ? Math.max(60, Math.min(2419200, draftTimeoutSec)) : 0;

    setSavingRule(true);
    setFeedback(null);

    const payload = {
      name: name.slice(0, 64),
      rule_type: draftType,
      keywords,
      spam_rate_per_10s: draftType === 'spam' ? clampedSpam : null,
      mention_spam_limit: draftType === 'mention_spam' ? clampedMention : null,
      action: draftAction,
      timeout_seconds: clampedTimeout,
      exempt_channel_ids: draftExemptChannels,
      exempt_role_ids: draftExemptRoles,
      log_channel_id: draftLogChannelId && isUuid(draftLogChannelId) ? draftLogChannelId : null,
      enabled: draftEnabled,
    };

    try {
      if (editingRuleId) {
        const { error: updErr } = await sb
          .from('automod_rules')
          .update(payload)
          .eq('id', editingRuleId)
          .eq('server_id', serverId);
        if (updErr) throw updErr;
        setFeedback({ kind: 'ok', text: `Updated rule "${name}".` });
      } else {
        const { error: insErr } = await sb
          .from('automod_rules')
          .insert({
            ...payload,
            server_id: serverId,
            created_by: authUserId,
          });
        if (insErr) throw insErr;
        setFeedback({ kind: 'ok', text: `Created AutoMod rule "${name}".` });
      }
      setFormOpen(false);
      setEditingRuleId(null);
      await loadAll(true);
      onChanged?.();
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Requires MANAGE_SERVER permission.',
      });
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRuleEnabled = async (rule: AutoModRuleRow, nextEnabled: boolean) => {
    const sb = getSupabase();
    if (!sb) return;
    setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: nextEnabled } : r)));
    const { error: updErr } = await sb
      .from('automod_rules')
      .update({ enabled: nextEnabled })
      .eq('id', rule.id)
      .eq('server_id', serverId);
    if (updErr) {
      setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: !nextEnabled } : r)));
      setFeedback({ kind: 'err', text: updErr.message || 'Could not update rule status.' });
      return;
    }
    onChanged?.();
  };

  const handleDeleteRule = async () => {
    if (!deleteTarget) return;
    const sb = getSupabase();
    if (!sb) return;
    const { error: delErr } = await sb
      .from('automod_rules')
      .delete()
      .eq('id', deleteTarget.id)
      .eq('server_id', serverId);
    if (delErr) {
      setFeedback({ kind: 'err', text: delErr.message || 'Could not delete rule.' });
      return;
    }
    setRules((prev) => prev.filter((r) => r.id !== deleteTarget.id));
    setFeedback({ kind: 'ok', text: `Deleted rule "${deleteTarget.name}".` });
    setDeleteTarget(null);
    onChanged?.();
  };

  const saveSafetyPatch = async (patch: Partial<SafetySettingsRow>, okMsg: string) => {
    const sb = getSupabase();
    if (!sb || !authUserId) return;
    if (!canManageServer) {
      setFeedback({ kind: 'err', text: 'Requires MANAGE_SERVER permission.' });
      return;
    }

    setSavingSafety(true);
    setFeedback(null);

    const merged: SafetySettingsRow = {
      ...safety,
      ...patch,
      server_id: serverId,
      updated_by: authUserId,
    };

    try {
      const { error: upErr } = await sb.from('server_safety_settings').upsert({
        server_id: serverId,
        verification_level: merged.verification_level,
        rules_screening_enabled: merged.rules_screening_enabled,
        rules_text: (merged.rules_text || '').slice(0, 4000),
        raid_pause_until: merged.raid_pause_until,
        explicit_media_filter: merged.explicit_media_filter,
        default_notifications: merged.default_notifications,
        updated_by: authUserId,
      }, { onConflict: 'server_id' });

      if (upErr) throw upErr;
      setSafety(merged);
      setNowMs(Date.now());
      setFeedback({ kind: 'ok', text: okMsg });
      onChanged?.();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to save safety settings.' });
    } finally {
      setSavingSafety(false);
    }
  };

  const handleAddRuleLine = () => {
    const cleaned = newRuleLine.trim();
    if (!cleaned) return;
    const next = [...rulesList, cleaned.slice(0, 240)];
    setRulesList(next);
    setSafety((prev) => ({ ...prev, rules_text: serializeRulesList(next) }));
    setNewRuleLine('');
  };

  const handleMoveRuleLine = (idx: number, dir: 'up' | 'down') => {
    const target = dir === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= rulesList.length) return;
    const next = [...rulesList];
    [next[idx], next[target]] = [next[target], next[idx]];
    setRulesList(next);
    setSafety((prev) => ({ ...prev, rules_text: serializeRulesList(next) }));
  };

  const handleRemoveRuleLine = (idx: number) => {
    const next = rulesList.filter((_, i) => i !== idx);
    setRulesList(next);
    setSafety((prev) => ({ ...prev, rules_text: serializeRulesList(next) }));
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
        title="Could not load AutoMod & safety settings"
        message={error}
        onRetry={() => void loadAll(true)}
        retrying={retrying}
      />
    );
  }

  return (
    <div className="space-y-5">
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

      {/* Raid Protection Pause Banner */}
      <section
        className="p-4 rounded-[12px] space-y-3"
        style={{
          backgroundColor: isRaidPaused ? 'rgba(218,55,60,0.09)' : 'var(--surface-3)',
          border: `1px solid ${isRaidPaused ? 'rgba(218,55,60,0.34)' : 'var(--border-subtle)'}`,
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-[9px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: isRaidPaused ? 'rgba(218,55,60,0.18)' : 'var(--surface-2)',
                color: isRaidPaused ? '#F28B8B' : 'var(--accent)',
              }}
            >
              {isRaidPaused ? <PauseCircle size={18} /> : <ShieldCheck size={18} />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Raid Protection Pause
                </h3>
                {isRaidPaused && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold mono-font"
                    style={{ backgroundColor: 'rgba(218,55,60,0.2)', color: '#F28B8B' }}
                  >
                    <Clock size={11} />
                    Active · {raidActiveLabel}
                  </span>
                )}
              </div>
              <p className="text-[12.5px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Temporarily pause new invites and server joins during coordinated raid activity.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={retrying}
            className="lc-press h-8 px-2.5 rounded-[7px] text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}
          >
            <RefreshCw size={12} className={retrying ? 'animate-spin' : undefined} />
            Refresh
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {RAID_PAUSE_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              disabled={!canManageServer || savingSafety}
              onClick={() => {
                const until = new Date(Date.now() + p.minutes * 60_000).toISOString();
                void saveSafetyPatch({ raid_pause_until: until }, `Raid protection enabled for ${p.label}.`);
              }}
              className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                backgroundColor: 'var(--surface-2)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              Pause {p.label}
            </button>
          ))}
          {isRaidPaused && (
            <button
              type="button"
              disabled={!canManageServer || savingSafety}
              onClick={() => void saveSafetyPatch({ raid_pause_until: null }, 'Raid protection cleared.')}
              className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'rgba(35,165,89,0.16)', color: '#6EE09B', border: '1px solid rgba(35,165,89,0.32)' }}
            >
              <PlayCircle size={13} />
              Resume Joins
            </button>
          )}
        </div>
      </section>

      {/* AutoMod Rules CRUD */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <Filter size={15} style={{ color: 'var(--accent)' }} />
              AutoMod Rules
            </h3>
            <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Automated keyword, spam-rate, mention-spam, and invite link rules.
            </p>
          </div>
          {canManageServer && (
            <button
              type="button"
              onClick={openCreateForm}
              className="lc-press h-8 px-3 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Plus size={14} />
              New Rule
            </button>
          )}
        </div>

        {!canViewRules ? (
          <PermissionDeniedState
            title="AutoMod rules are staff-only"
            description="Only members with Manage Server, Manage Messages, or View Audit Log can view AutoMod rules."
            permissionLabel="MANAGE_SERVER | MANAGE_MESSAGES | VIEW_AUDIT_LOG"
          />
        ) : rulesError ? (
          <ErrorRetryCard
            title="Could not load AutoMod rules"
            message={rulesError}
            onRetry={() => void loadAll(true)}
            retrying={retrying}
          />
        ) : (
          <>
            {formOpen && canManageServer && (
              <div
                className="p-4 rounded-[12px] space-y-3.5"
                style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-strong)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {editingRuleId ? 'Edit AutoMod Rule' : 'Create AutoMod Rule'}
                  </h4>
                  <button
                    type="button"
                    onClick={() => { setFormOpen(false); setEditingRuleId(null); }}
                    className="w-7 h-7 rounded-[6px] flex items-center justify-center cursor-pointer hover:bg-[var(--surface-4)]"
                    aria-label="Close rule editor"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>Rule Name</span>
                    <input
                      type="text"
                      value={draftName}
                      maxLength={64}
                      onChange={(e) => setDraftName(e.target.value)}
                      placeholder="e.g. Block Scam Links"
                      className="h-9 px-3 rounded-[8px] text-[13px] w-full"
                      style={inputStyle}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>Rule Type</span>
                    <select
                      value={draftType}
                      onChange={(e) => setDraftType(e.target.value as AutoModRuleType)}
                      className="h-9 px-3 rounded-[8px] text-[13px] w-full"
                      style={inputStyle}
                    >
                      {(Object.keys(RULE_TYPE_META) as AutoModRuleType[]).map((rt) => (
                        <option key={rt} value={rt}>{RULE_TYPE_META[rt].label}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  {RULE_TYPE_META[draftType].desc}
                </p>

                {draftType === 'keyword' && (
                  <label className="block space-y-1">
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Keywords / phrases (comma or newline separated)
                    </span>
                    <textarea
                      rows={3}
                      value={draftKeywords}
                      onChange={(e) => setDraftKeywords(e.target.value)}
                      placeholder="free nitro, scamword, phishing-domain"
                      className="w-full p-2.5 rounded-[8px] text-[12.5px] mono-font"
                      style={inputStyle}
                    />
                  </label>
                )}

                {draftType === 'spam' && (
                  <label className="block space-y-1 max-w-[260px]">
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Max messages per 10 seconds (2–60)
                    </span>
                    <input
                      type="number"
                      min={2}
                      max={60}
                      value={draftSpamRate}
                      onChange={(e) => setDraftSpamRate(Number(e.target.value))}
                      className="h-9 px-3 rounded-[8px] text-[13px] w-full"
                      style={inputStyle}
                    />
                  </label>
                )}

                {draftType === 'mention_spam' && (
                  <label className="block space-y-1 max-w-[260px]">
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Max mentions per message (1–50)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={draftMentionLimit}
                      onChange={(e) => setDraftMentionLimit(Number(e.target.value))}
                      className="h-9 px-3 rounded-[8px] text-[13px] w-full"
                      style={inputStyle}
                    />
                  </label>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>Action</span>
                    <select
                      value={draftAction}
                      onChange={(e) => setDraftAction(e.target.value as AutoModAction)}
                      className="h-9 px-3 rounded-[8px] text-[13px] w-full"
                      style={inputStyle}
                    >
                      <option value="block">Block message</option>
                      <option value="warn">Issue warning</option>
                      <option value="timeout">Timeout member</option>
                      <option value="flag">Alert / Flag staff</option>
                    </select>
                  </label>

                  {draftAction === 'timeout' && (
                    <label className="space-y-1">
                      <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>Timeout Duration</span>
                      <select
                        value={draftTimeoutSec}
                        onChange={(e) => setDraftTimeoutSec(Number(e.target.value))}
                        className="h-9 px-3 rounded-[8px] text-[13px] w-full"
                        style={inputStyle}
                      >
                        {TIMEOUT_OPTIONS.map((t) => (
                          <option key={t.seconds} value={t.seconds}>{t.label}</option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label className="space-y-1">
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>Alert Log Channel</span>
                    <select
                      value={draftLogChannelId}
                      onChange={(e) => setDraftLogChannelId(e.target.value)}
                      className="h-9 px-3 rounded-[8px] text-[13px] w-full"
                      style={inputStyle}
                    >
                      <option value="">None</option>
                      {channels.map((c) => (
                        <option key={c.id} value={c.id}>#{c.name}</option>
                      ))}
                    </select>
                  </label>
                </div>

                {channels.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Exempt Channels
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {channels.map((c) => {
                        const selected = draftExemptChannels.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setDraftExemptChannels((prev) => toggleInList(prev, c.id))}
                            className="px-2 py-1 rounded-[6px] text-[11.5px] cursor-pointer"
                            style={{
                              backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-1)',
                              border: `1px solid ${selected ? 'var(--accent)' : 'var(--border-subtle)'}`,
                              color: selected ? 'var(--accent)' : 'var(--text-secondary)',
                            }}
                          >
                            #{c.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {nonDefaultRoles.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Exempt Roles
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {nonDefaultRoles.map((r) => {
                        const selected = draftExemptRoles.includes(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setDraftExemptRoles((prev) => toggleInList(prev, r.id))}
                            className="px-2 py-1 rounded-full text-[11.5px] cursor-pointer"
                            style={{
                              backgroundColor: selected ? 'var(--surface-1)' : 'transparent',
                              border: `1px solid ${selected ? r.color_hex : 'var(--border-subtle)'}`,
                              color: selected ? r.color_hex : 'var(--text-muted)',
                            }}
                          >
                            {r.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                  <div className="flex items-center gap-2.5">
                    <LcSwitch
                      checked={draftEnabled}
                      onCheckedChange={setDraftEnabled}
                      ariaLabel="Enable AutoMod rule"
                    />
                    <span className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                      {draftEnabled ? 'Enabled immediately' : 'Saved as disabled'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => { setFormOpen(false); setEditingRuleId(null); }}
                      className="h-8 px-3 rounded-[7px] text-[12.5px] cursor-pointer"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)', border: '1px solid var(--border-default)' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingRule}
                      onClick={() => void handleSaveRule()}
                      className="lc-press h-8 px-4 rounded-[7px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      {savingRule && <Loader2 size={13} className="animate-spin" />}
                      {editingRuleId ? 'Save Rule' : 'Create Rule'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {rules.length === 0 ? (
              <EmptyState
                icon={<Shield size={18} />}
                title="No AutoMod rules yet"
                description="Add keyword filters, spam-rate caps, or mention-spam guards to protect chat automatically."
                compact
                action={canManageServer ? (
                  <button
                    type="button"
                    onClick={openCreateForm}
                    className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    Create first rule
                  </button>
                ) : undefined}
              />
            ) : (
              <div className="space-y-2">
                {rules.map((rule) => {
                  const act = ACTION_META[rule.action] ?? ACTION_META.flag;
                  return (
                    <div
                      key={rule.id}
                      className="p-3.5 rounded-[10px] space-y-2"
                      style={{
                        backgroundColor: 'var(--surface-3)',
                        border: '1px solid var(--border-subtle)',
                        opacity: rule.enabled ? 1 : 0.72,
                      }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                              {rule.name}
                            </span>
                            <span
                              className="px-2 py-0.5 rounded-full text-[10.5px] font-medium"
                              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                            >
                              {RULE_TYPE_META[rule.rule_type]?.label ?? rule.rule_type}
                            </span>
                            <span
                              className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold"
                              style={{ backgroundColor: act.badgeBg, color: act.badgeColor }}
                            >
                              {act.label}{rule.action === 'timeout' ? ` (${Math.round(rule.timeout_seconds / 60)}m)` : ''}
                            </span>
                          </div>
                          <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                            {rule.rule_type === 'keyword' && `${rule.keywords?.length ?? 0} keyword${(rule.keywords?.length ?? 0) === 1 ? '' : 's'}`}
                            {rule.rule_type === 'spam' && `Trigger at ${rule.spam_rate_per_10s ?? 6} msgs / 10s`}
                            {rule.rule_type === 'mention_spam' && `Trigger at ${rule.mention_spam_limit ?? 5} mentions / msg`}
                            {rule.rule_type === 'invite_filter' && 'Flags/blocks external invite URLs'}
                            {rule.log_channel_id && channelNameById.has(rule.log_channel_id) && ` · Alerts → #${channelNameById.get(rule.log_channel_id)}`}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <LcSwitch
                            checked={Boolean(rule.enabled)}
                            disabled={!canManageServer}
                            onCheckedChange={(v) => void handleToggleRuleEnabled(rule, v)}
                            ariaLabel={`Toggle ${rule.name}`}
                          />
                          {canManageServer && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditForm(rule)}
                                className="h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(rule)}
                                aria-label={`Delete ${rule.name}`}
                                className="w-7 h-7 rounded-[6px] flex items-center justify-center cursor-pointer"
                                style={{ backgroundColor: 'rgba(218,55,60,0.14)', color: '#F28B8B' }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {rule.rule_type === 'keyword' && rule.keywords && rule.keywords.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {rule.keywords.slice(0, 10).map((kw) => (
                            <span
                              key={kw}
                              className="mono-font text-[11px] px-1.5 py-0.5 rounded"
                              style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}
                            >
                              {kw}
                            </span>
                          ))}
                          {rule.keywords.length > 10 && (
                            <span className="text-[11px] px-1.5 py-0.5" style={{ color: 'var(--text-muted)' }}>
                              +{rule.keywords.length - 10} more
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>

      {/* Server Safety Settings */}
      <section
        className="p-4 rounded-[12px] space-y-4"
        style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <ShieldAlert size={15} style={{ color: 'var(--accent)' }} />
              Server Safety & Screening
            </h3>
            <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {canManageServer
                ? 'Configure verification level, member rules screening, media filtering, and default alerts.'
                : 'Read-only preview. Requires MANAGE_SERVER to modify.'}
            </p>
          </div>
          {!canManageServer && (
            <span className="text-[11px] px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}>
              Read-only
            </span>
          )}
        </div>

        {/* Verification Level */}
        <div className="space-y-2">
          <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>Verification Level</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {VERIFICATION_OPTIONS.map((opt) => {
              const selected = safety.verification_level === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={!canManageServer}
                  onClick={() => setSafety((prev) => ({ ...prev, verification_level: opt.value }))}
                  className="text-left p-2.5 rounded-[9px] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{
                    backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-2)',
                    border: `1px solid ${selected ? 'var(--accent)' : 'var(--border-subtle)'}`,
                  }}
                >
                  <div className="text-[12.5px] font-semibold" style={{ color: selected ? 'var(--accent)' : 'var(--text-primary)' }}>
                    {opt.label}
                  </div>
                  <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {opt.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Explicit Media + Default Notifications */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex items-center justify-between gap-3 p-3 rounded-[9px]" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
            <div>
              <div className="text-[12.5px] font-medium flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                <AlertTriangle size={13} style={{ color: 'var(--status-idle)' }} />
                Explicit Media Filter
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Flag potentially explicit attachments for review.
              </div>
            </div>
            <LcSwitch
              checked={safety.explicit_media_filter}
              disabled={!canManageServer}
              onCheckedChange={(v) => setSafety((prev) => ({ ...prev, explicit_media_filter: v }))}
              ariaLabel="Toggle explicit media filter"
            />
          </div>

          <div className="p-3 rounded-[9px] space-y-1.5" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
            <div className="text-[12.5px] font-medium flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
              <Bell size={13} style={{ color: 'var(--accent)' }} />
              Default Notifications
            </div>
            <select
              value={safety.default_notifications}
              disabled={!canManageServer}
              onChange={(e) => setSafety((prev) => ({ ...prev, default_notifications: e.target.value as DefaultNotifications }))}
              className="h-8 px-2.5 rounded-[7px] text-[12.5px] w-full disabled:opacity-60"
              style={inputStyle}
            >
              <option value="all">All messages</option>
              <option value="mentions">Only @mentions</option>
              <option value="none">Muted by default</option>
            </select>
          </div>
        </div>

        {/* Rules Screening Toggle + Rules List */}
        <div className="p-3.5 rounded-[10px] space-y-3" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Rules Screening
              </div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Require new members to review and accept these server rules before chatting.
              </div>
            </div>
            <LcSwitch
              checked={safety.rules_screening_enabled}
              disabled={!canManageServer}
              onCheckedChange={(v) => setSafety((prev) => ({ ...prev, rules_screening_enabled: v }))}
              ariaLabel="Toggle rules screening"
            />
          </div>

          <div className="space-y-1.5">
            {rulesList.length === 0 ? (
              <div className="text-[12px] py-2" style={{ color: 'var(--text-muted)' }}>
                No rules added yet. Add clear community expectations below.
              </div>
            ) : (
              rulesList.map((ruleText, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-[8px]"
                  style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                >
                  <span className="mono-font text-[11px] font-semibold w-5 text-center shrink-0" style={{ color: 'var(--text-muted)' }}>
                    {idx + 1}.
                  </span>
                  <input
                    type="text"
                    disabled={!canManageServer}
                    value={ruleText}
                    onChange={(e) => {
                      const next = rulesList.map((item, i) => (i === idx ? e.target.value : item));
                      setRulesList(next);
                      setSafety((prev) => ({ ...prev, rules_text: serializeRulesList(next) }));
                    }}
                    className="flex-1 min-w-0 bg-transparent text-[12.5px] focus:outline-none disabled:opacity-70"
                    style={{ color: 'var(--text-primary)' }}
                  />
                  {canManageServer && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button type="button" disabled={idx === 0} onClick={() => handleMoveRuleLine(idx, 'up')} aria-label="Move rule up" className="p-1 disabled:opacity-25 cursor-pointer">
                        <ArrowUp size={12} />
                      </button>
                      <button type="button" disabled={idx === rulesList.length - 1} onClick={() => handleMoveRuleLine(idx, 'down')} aria-label="Move rule down" className="p-1 disabled:opacity-25 cursor-pointer">
                        <ArrowDown size={12} />
                      </button>
                      <button type="button" onClick={() => handleRemoveRuleLine(idx)} aria-label="Remove rule" className="p-1 cursor-pointer" style={{ color: '#F28B8B' }}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}

            {canManageServer && (
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={newRuleLine}
                  onChange={(e) => setNewRuleLine(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddRuleLine();
                    }
                  }}
                  placeholder="Add a rule (e.g. Respect everyone in voice & text)"
                  className="flex-1 h-8 px-2.5 rounded-[7px] text-[12.5px]"
                  style={inputStyle}
                />
                <button
                  type="button"
                  onClick={handleAddRuleLine}
                  className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer shrink-0"
                  style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                >
                  Add
                </button>
              </div>
            )}

            <div className="text-[11px] text-right mono-font" style={{ color: 'var(--text-muted)' }}>
              {serializeRulesList(rulesList).length} / 4000 chars
            </div>
          </div>
        </div>

        {canManageServer && (
          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingSafety}
              onClick={() =>
                void saveSafetyPatch(
                  { rules_text: serializeRulesList(rulesList) },
                  'Server safety settings saved!',
                )
              }
              className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {savingSafety && <Loader2 size={14} className="animate-spin" />}
              Save Safety Settings
            </button>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title="Delete AutoMod rule?"
        description={
          deleteTarget
            ? `Delete "${deleteTarget.name}" permanently? Messages will no longer be checked against this rule.`
            : ''
        }
        confirmLabel="Delete rule"
        destructive
        onConfirm={handleDeleteRule}
      />
    </div>
  );
}
