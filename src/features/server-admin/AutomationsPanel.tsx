// No-Code Server Automation Rules Panel (Server Settings -> Automations)
// Backed by public.server_automations with MANAGE_SERVER (8192) RLS.
import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, RefreshCw, Trash2, Zap } from 'lucide-react';
import { EmptyState, ErrorRetryCard, LcSwitch } from '../../components/ui/primitives';
import { getSupabase } from '../../lib/supabase';
import { getActiveAuthUserId, isUuid } from '../../lib/supabaseData';

type TriggerType = 'member_join' | 'keyword_match' | 'webhook_event';
type ActionType = 'welcome_message' | 'auto_role' | 'warn_delete' | 'post_embed';

interface AutomationRow {
  id: string;
  server_id: string;
  name: string;
  trigger_type: TriggerType;
  action_type: ActionType;
  config: Record<string, unknown>;
  enabled: boolean;
  created_at: string;
}

const TRIGGER_LABELS: Record<TriggerType, string> = {
  member_join: 'Member Joins',
  keyword_match: 'Keyword Match',
  webhook_event: 'Webhook Event',
};

const ACTION_LABELS: Record<ActionType, string> = {
  welcome_message: 'Send Welcome Message',
  auto_role: 'Auto Assign Role',
  warn_delete: 'Warn & Delete Message',
  post_embed: 'Post Embed to Channel',
};

export default function AutomationsPanel({
  serverId,
  canManage,
}: {
  serverId: string;
  canManage: boolean;
}) {
  const [rules, setRules] = useState<AutomationRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState<TriggerType>('member_join');
  const [action, setAction] = useState<ActionType>('welcome_message');
  const [param, setParam] = useState('');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadRules = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(serverId)) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: dbErr } = await sb
        .from('server_automations')
        .select('id,server_id,name,trigger_type,action_type,config,enabled,created_at')
        .eq('server_id', serverId)
        .order('created_at', { ascending: false });
      if (dbErr) throw new Error(dbErr.message);
      setRules((data ?? []) as AutomationRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load automations.');
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabase();
    const uid = await getActiveAuthUserId();
    if (!sb || !uid || !isUuid(serverId)) {
      setFormError('Sign in required.');
      return;
    }
    const cleanName = name.trim().slice(0, 64);
    if (!cleanName) {
      setFormError('Rule name is required.');
      return;
    }
    setCreating(true);
    setFormError(null);
    try {
      const { data, error: insErr } = await sb
        .from('server_automations')
        .insert({
          server_id: serverId,
          name: cleanName,
          trigger_type: trigger,
          action_type: action,
          config: { value: param.trim().slice(0, 500) },
          enabled: true,
          created_by: uid,
        })
        .select('id,server_id,name,trigger_type,action_type,config,enabled,created_at')
        .single();
      if (insErr) throw new Error(insErr.message);
      setRules((prev) => [data as AutomationRow, ...prev]);
      setName('');
      setParam('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create rule.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggle = async (row: AutomationRow, next: boolean) => {
    const sb = getSupabase();
    if (!sb) return;
    setRules((prev) => prev.map((r) => (r.id === row.id ? { ...r, enabled: next } : r)));
    const { error: upErr } = await sb
      .from('server_automations')
      .update({ enabled: next, updated_at: new Date().toISOString() })
      .eq('id', row.id);
    if (upErr) {
      setRules((prev) => prev.map((r) => (r.id === row.id ? { ...r, enabled: !next } : r)));
      setFormError(upErr.message);
    }
  };

  const handleDelete = async (id: string) => {
    const sb = getSupabase();
    if (!sb || deletingId) return;
    setDeletingId(id);
    try {
      const { error: delErr } = await sb.from('server_automations').delete().eq('id', id);
      if (delErr) {
        setFormError(delErr.message);
        return;
      }
      setRules((prev) => prev.filter((r) => r.id !== id));
      setConfirmDeleteId(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to delete rule.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            No-Code Automations
          </h3>
          <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
            Simple trigger → action server rules enforced by Supabase RLS. 100% Free Forever.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadRules()}
          disabled={loading}
          aria-label="Refresh automations"
          className="lc-press w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
          style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
        </button>
      </div>

      {canManage && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="p-4 rounded-[12px] space-y-3"
          style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={64}
            placeholder="Rule name (e.g., Welcome New Members)"
            aria-label="Automation rule name"
            className="w-full h-9 px-3 rounded-[8px] text-[13px]"
            style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={trigger}
              onChange={(e) => setTrigger(e.target.value as TriggerType)}
              aria-label="Trigger event"
              className="h-9 px-3 rounded-[8px] text-[13px]"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            >
              {(Object.keys(TRIGGER_LABELS) as TriggerType[]).map((k) => (
                <option key={k} value={k}>When: {TRIGGER_LABELS[k]}</option>
              ))}
            </select>
            <select
              value={action}
              onChange={(e) => setAction(e.target.value as ActionType)}
              aria-label="Action"
              className="h-9 px-3 rounded-[8px] text-[13px]"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            >
              {(Object.keys(ACTION_LABELS) as ActionType[]).map((k) => (
                <option key={k} value={k}>Then: {ACTION_LABELS[k]}</option>
              ))}
            </select>
          </div>
          <input
            type="text"
            value={param}
            onChange={(e) => setParam(e.target.value)}
            maxLength={500}
            placeholder={
              action === 'auto_role'
                ? 'Role name or ID to assign'
                : trigger === 'keyword_match'
                  ? 'Keyword to match (comma-separated)'
                  : 'Welcome message / embed text'
            }
            aria-label="Automation details"
            className="w-full h-9 px-3 rounded-[8px] text-[13px]"
            style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
          />
          {formError && (
            <div role="alert" className="text-[12px]" style={{ color: 'var(--status-dnd)' }}>
              {formError}
            </div>
          )}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              <span>Add Rule</span>
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-10 flex justify-center">
          <Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-muted)' }} />
        </div>
      ) : error ? (
        <ErrorRetryCard title="Could not load automations" message={error} onRetry={() => void loadRules()} />
      ) : rules.length === 0 ? (
        <EmptyState
          icon={<Zap size={18} />}
          title="No automation rules yet"
          description="Create trigger → action rules above to automate welcome messages, auto-roles, or moderation."
        />
      ) : (
        <div className="space-y-2.5">
          {rules.map((r) => (
            <div
              key={r.id}
              className="p-3.5 rounded-[10px] flex items-center justify-between gap-3"
              style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <Zap size={14} style={{ color: r.enabled ? 'var(--accent)' : 'var(--text-muted)' }} />
                  <span className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                    {r.name}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  <span className="px-2 py-0.5 rounded-[5px]" style={{ backgroundColor: 'var(--surface-2)' }}>
                    {TRIGGER_LABELS[r.trigger_type] ?? r.trigger_type}
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>→</span>
                  <span className="px-2 py-0.5 rounded-[5px]" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                    {ACTION_LABELS[r.action_type] ?? r.action_type}
                  </span>
                  {typeof r.config?.value === 'string' && r.config.value && (
                    <span className="truncate max-w-[220px]" style={{ color: 'var(--text-muted)' }}>
                      · {r.config.value}
                    </span>
                  )}
                </div>
              </div>

              {canManage && (
                <div className="flex items-center gap-2 shrink-0">
                  <LcSwitch
                    checked={r.enabled}
                    onCheckedChange={(v) => void handleToggle(r, v)}
                    ariaLabel={`Toggle ${r.name}`}
                  />
                  {confirmDeleteId === r.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={deletingId === r.id}
                        onClick={() => void handleDelete(r.id)}
                        className="h-7 px-2 rounded-[6px] text-[11px] font-semibold text-white cursor-pointer disabled:opacity-55"
                        style={{ backgroundColor: 'var(--status-dnd)' }}
                      >
                        {deletingId === r.id ? 'Deleting…' : 'Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-7 px-1.5 rounded-[6px] text-[11px] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(r.id)}
                      aria-label={`Delete ${r.name}`}
                      className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
