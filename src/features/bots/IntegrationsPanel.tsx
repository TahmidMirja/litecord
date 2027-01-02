// Live Bots, Webhooks, Automation, Welcome Settings, Auto-Roles & Support Tickets Panel
// 100% Free Forever · Zero Paywalls · Exact 0013 column compliance.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  LifeBuoy,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Terminal,
  Trash2,
  UserPlus,
  Webhook,
  Workflow,
  X,
} from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  ErrorRetryCard,
  LcSwitch,
  SkeletonRow,
} from '../../components/ui/primitives';
import { getSupabase, getSupabaseUrl } from '../../lib/supabase';
import {
  createWebhookRemote,
  deleteWebhookRemote,
  fetchWebhooksRemote,
  getActiveAuthUserId,
  isUuid,
  type RemoteWebhookRow,
} from '../../lib/supabaseData';

export interface IntegrationsPanelProps {
  serverId: string;
  onChanged?: () => void;
}

type IntegrationTab = 'webhooks' | 'automation' | 'welcome' | 'tickets' | 'commands';
type TicketFilter = 'open' | 'closed' | 'all';
type TicketCategory = 'general' | 'moderation' | 'technical' | 'report' | 'feedback';
type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';
type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

interface ChannelLite {
  id: string;
  name: string;
  kind: string;
}

interface RoleLite {
  id: string;
  name: string;
  color_hex: string;
  is_default: boolean;
}

interface ProfileLite {
  id: string;
  display_name: string;
  username: string;
}

interface WelcomeSettingsRow {
  server_id: string;
  enabled: boolean;
  channel_id: string | null;
  message_template: string;
  rules_list: unknown;
  send_dm: boolean;
}

interface AutoRoleRow {
  id: string;
  server_id: string;
  role_id: string;
  delay_seconds: number;
  created_at: string;
}

interface SupportTicketRow {
  id: string;
  server_id: string;
  channel_id: string | null;
  creator_id: string | null;
  assigned_to: string | null;
  subject: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  resolution_note: string;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

const SLASH_COMMANDS: { cmd: string; syntax: string; desc: string; example: string }[] = [
  { cmd: '/help', syntax: '/help [command]', desc: 'List all built-in commands and usage hints.', example: '/help ticket' },
  { cmd: '/ticket', syntax: '/ticket <subject> [category]', desc: 'Open a tracked support ticket in the server queue.', example: '/ticket Voice lag report technical' },
  { cmd: '/poll', syntax: '/poll "Question" "Option A" "Option B"', desc: 'Create a native inline chat poll with live voting.', example: '/poll "Game night?" "Valorant" "Minecraft"' },
  { cmd: '/welcome', syntax: '/welcome [preview]', desc: 'Preview the server welcome message and rules list.', example: '/welcome preview' },
  { cmd: '/status', syntax: '/status [text]', desc: 'Update your custom presence status quickly.', example: '/status In scrims until 9 PM' },
  { cmd: '/ping', syntax: '/ping', desc: 'Check live client-to-Supabase gateway latency.', example: '/ping' },
  { cmd: '/shrug', syntax: '/shrug [message]', desc: 'Append ¯\\_(ツ)_/¯ to your message.', example: '/shrug good game' },
];

const RICH_COMPONENT_SCHEMA = `{
  "content": "Support ticket #1042 triaged by bot",
  "embeds": [{
    "title": "Latency Investigation",
    "description": "Mumbai ap-south-1 node healthy (24 ms avg).",
    "color": "#4F7DF3",
    "fields": [
      { "name": "Priority", "value": "High", "inline": true },
      { "name": "Status", "value": "In Progress", "inline": true }
    ]
  }],
  "components": [
    { "type": "button", "id": "claim_ticket", "label": "Claim", "style": "primary" },
    { "type": "select", "id": "set_priority", "options": ["low", "normal", "high", "urgent"] },
    { "type": "modal", "id": "resolve_note", "title": "Close Ticket", "fields": ["resolution_note"] }
  ]
}`;

const PRIORITY_STYLE: Record<TicketPriority, { bg: string; color: string }> = {
  low: { bg: 'var(--surface-4)', color: 'var(--text-secondary)' },
  normal: { bg: 'var(--accent-soft)', color: 'var(--accent)' },
  high: { bg: 'var(--accent-warm-soft)', color: 'var(--status-idle)' },
  urgent: { bg: 'rgba(218, 55, 60, 0.14)', color: 'var(--status-dnd)' },
};

const STATUS_STYLE: Record<TicketStatus, { label: string; bg: string; color: string }> = {
  open: { label: 'Open', bg: 'rgba(35, 165, 89, 0.14)', color: 'var(--status-online)' },
  in_progress: { label: 'In Progress', bg: 'var(--accent-soft)', color: 'var(--accent)' },
  resolved: { label: 'Resolved', bg: 'var(--surface-4)', color: 'var(--text-primary)' },
  closed: { label: 'Closed', bg: 'var(--surface-4)', color: 'var(--text-muted)' },
};

function formatDelay(seconds: number): string {
  if (seconds <= 0) return 'Instant';
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${(seconds / 3600).toFixed(seconds % 3600 === 0 ? 0 : 1)}h`;
}

function getSupabaseBaseUrl(): string {
  return getSupabaseUrl().replace(/\/+$/, '');
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard?.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function IntegrationsPanel({ serverId, onChanged }: IntegrationsPanelProps) {
  const [activeTab, setActiveTab] = useState<IntegrationTab>('webhooks');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Shared metadata
  const [channels, setChannels] = useState<ChannelLite[]>([]);
  const [roles, setRoles] = useState<RoleLite[]>([]);
  const [profiles, setProfiles] = useState<Record<string, ProfileLite>>({});
  const [serverName, setServerName] = useState('Your Server');

  // Webhooks
  const [webhooks, setWebhooks] = useState<RemoteWebhookRow[]>([]);
  const [whName, setWhName] = useState('');
  const [whChannelId, setWhChannelId] = useState('');
  const [creatingWh, setCreatingWh] = useState(false);
  const [oneTimeCreated, setOneTimeCreated] = useState<{ id: string; name: string; token: string } | null>(null);
  const [sessionTokens, setSessionTokens] = useState<Record<string, string>>({});
  const [tokenInputs, setTokenInputs] = useState<Record<string, string>>({});
  const [testMessages, setTestMessages] = useState<Record<string, string>>({});
  const [testingWhId, setTestingWhId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; status: number; detail: string }>>({});
  const [deleteWhTarget, setDeleteWhTarget] = useState<RemoteWebhookRow | null>(null);

  // Automation Accordion
  const [openDocs, setOpenDocs] = useState<Record<string, boolean>>({});

  // Welcome Settings
  const [welcomeEnabled, setWelcomeEnabled] = useState(false);
  const [welcomeChannelId, setWelcomeChannelId] = useState('');
  const [welcomeTemplate, setWelcomeTemplate] = useState('Welcome to {server}, {user}!');
  const [welcomeRules, setWelcomeRules] = useState<string[]>([]);
  const [newRuleText, setNewRuleText] = useState('');
  const [welcomeSendDm, setWelcomeSendDm] = useState(false);
  const [savingWelcome, setSavingWelcome] = useState(false);
  const [goodbyeNote, setGoodbyeNote] = useState('Goodbye {user}, thanks for hanging out in {server}.');

  // Auto-Roles
  const [autoRoles, setAutoRoles] = useState<AutoRoleRow[]>([]);
  const [newAutoRoleId, setNewAutoRoleId] = useState('');
  const [newAutoRoleDelay, setNewAutoRoleDelay] = useState(0);
  const [addingAutoRole, setAddingAutoRole] = useState(false);
  const [deleteAutoRoleTarget, setDeleteAutoRoleTarget] = useState<AutoRoleRow | null>(null);

  // Support Tickets
  const [tickets, setTickets] = useState<SupportTicketRow[]>([]);
  const [ticketFilter, setTicketFilter] = useState<TicketFilter>('open');
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [tktSubject, setTktSubject] = useState('');
  const [tktDesc, setTktDesc] = useState('');
  const [tktCategory, setTktCategory] = useState<TicketCategory>('general');
  const [tktPriority, setTktPriority] = useState<TicketPriority>('normal');
  const [tktChannelId, setTktChannelId] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);
  const [resolutionDrafts, setResolutionDrafts] = useState<Record<string, string>>({});
  const [deleteTicketTarget, setDeleteTicketTarget] = useState<SupportTicketRow | null>(null);

  const loadSeqRef = useRef(0);
  const supabaseBase = getSupabaseBaseUrl();

  const flash = useCallback((kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
  }, []);

  const handleCopy = useCallback(async (key: string, value: string, label: string) => {
    const ok = await copyText(value);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1600);
      flash('ok', `${label} copied to clipboard.`);
    } else {
      flash('err', 'Clipboard access unavailable in this context.');
    }
  }, [flash]);

  const loadAll = useCallback(async (isRetry = false) => {
    const seq = ++loadSeqRef.current;
    const sb = getSupabase();
    if (!sb) {
      setError('Supabase is not configured. Sign in to manage integrations.');
      setLoading(false);
      setRetrying(false);
      return;
    }
    if (!isUuid(serverId)) {
      setError('Select a synced server to configure integrations.');
      setLoading(false);
      setRetrying(false);
      return;
    }

    if (isRetry) setRetrying(true);
    else setLoading(true);
    setError(null);

    try {
      const uid = await getActiveAuthUserId();
      const [srvRes, chRes, roleRes, whList, wRes, arRes, tktRes] = await Promise.all([
        sb.from('servers').select('name').eq('id', serverId).maybeSingle(),
        sb.from('channels').select('id,name,kind').eq('server_id', serverId).order('position', { ascending: true }),
        sb.from('roles').select('id,name,color_hex,is_default').eq('server_id', serverId).order('position', { ascending: false }),
        fetchWebhooksRemote(serverId),
        sb
          .from('welcome_settings')
          .select('server_id,enabled,channel_id,message_template,rules_list,send_dm')
          .eq('server_id', serverId)
          .maybeSingle(),
        sb
          .from('auto_roles')
          .select('id,server_id,role_id,delay_seconds,created_at')
          .eq('server_id', serverId)
          .order('delay_seconds', { ascending: true }),
        sb
          .from('support_tickets')
          .select('id,server_id,channel_id,creator_id,assigned_to,subject,description,category,priority,status,resolution_note,closed_at,created_at,updated_at')
          .eq('server_id', serverId)
          .order('created_at', { ascending: false }),
      ]);

      if (chRes.error) throw new Error(chRes.error.message);
      if (roleRes.error) throw new Error(roleRes.error.message);
      if (wRes.error) throw new Error(wRes.error.message);
      if (arRes.error) throw new Error(arRes.error.message);
      if (tktRes.error) throw new Error(tktRes.error.message);

      const loadedTickets = (tktRes.data ?? []) as SupportTicketRow[];
      const userIds = Array.from(
        new Set(
          loadedTickets
            .flatMap((t) => [t.creator_id, t.assigned_to])
            .filter((x): x is string => Boolean(x)),
        ),
      );
      const profMap: Record<string, ProfileLite> = {};
      if (userIds.length > 0) {
        const pRes = await sb.from('profiles').select('id,display_name,username').in('id', userIds);
        if (!pRes.error) {
          for (const p of (pRes.data ?? []) as ProfileLite[]) profMap[p.id] = p;
        }
      }

      if (seq !== loadSeqRef.current) return;

      setCurrentUserId(uid);
      if (srvRes.data?.name) setServerName(String(srvRes.data.name));

      const loadedChannels = (chRes.data ?? []) as ChannelLite[];
      const textChs = loadedChannels.filter((c) => c.kind !== 'voice' && c.kind !== 'stage');
      setChannels(loadedChannels);
      if (textChs.length > 0 && !textChs.some((c) => c.id === whChannelId)) {
        setWhChannelId(textChs[0].id);
      }

      const loadedRoles: RoleLite[] = (roleRes.data ?? []).map((r) => ({
        id: r.id as string,
        name: (r.name as string) || 'Role',
        color_hex: (r.color_hex as string) || '#4F7DF3',
        is_default: Boolean(r.is_default),
      }));
      setRoles(loadedRoles);
      const assignable = loadedRoles.filter((r) => !r.is_default);
      if (assignable.length > 0 && !assignable.some((r) => r.id === newAutoRoleId)) {
        setNewAutoRoleId(assignable[0].id);
      }

      setWebhooks(whList);
      setProfiles(profMap);

      const w = wRes.data as WelcomeSettingsRow | null;
      if (w) {
        setWelcomeEnabled(Boolean(w.enabled));
        setWelcomeChannelId(w.channel_id ?? '');
        setWelcomeTemplate(w.message_template || 'Welcome to {server}, {user}!');
        setWelcomeRules(
          Array.isArray(w.rules_list)
            ? w.rules_list.filter((item): item is string => typeof item === 'string')
            : [],
        );
        setWelcomeSendDm(Boolean(w.send_dm));
      } else {
        setWelcomeEnabled(false);
        setWelcomeChannelId('');
        setWelcomeTemplate('Welcome to {server}, {user}!');
        setWelcomeRules([]);
        setWelcomeSendDm(false);
      }

      setAutoRoles((arRes.data ?? []) as AutoRoleRow[]);
      setTickets(loadedTickets);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load integrations.');
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
        setRetrying(false);
      }
    }
  }, [serverId]);

  useEffect(() => {
    setNotice(null);
    setOneTimeCreated(null);
    void loadAll(false);
  }, [loadAll]);

  // Live Realtime refresh for support_tickets
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !isUuid(serverId)) return;

    const ch = sb
      .channel(`tickets:${serverId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'support_tickets', filter: `server_id=eq.${serverId}` },
        () => {
          void loadAll(true);
        },
      )
      .subscribe();

    return () => {
      void sb.removeChannel(ch);
    };
  }, [serverId, loadAll]);

  const textChannels = useMemo(
    () => channels.filter((c) => c.kind !== 'voice' && c.kind !== 'stage'),
    [channels],
  );
  const channelMap = useMemo(() => {
    const m = new Map<string, ChannelLite>();
    for (const c of channels) m.set(c.id, c);
    return m;
  }, [channels]);
  const assignableRoles = useMemo(() => roles.filter((r) => !r.is_default), [roles]);
  const roleMap = useMemo(() => {
    const m = new Map<string, RoleLite>();
    for (const r of roles) m.set(r.id, r);
    return m;
  }, [roles]);

  const filteredTickets = useMemo(() => {
    if (ticketFilter === 'open') return tickets.filter((t) => t.status === 'open' || t.status === 'in_progress');
    if (ticketFilter === 'closed') return tickets.filter((t) => t.status === 'resolved' || t.status === 'closed');
    return tickets;
  }, [tickets, ticketFilter]);

  const sampleWebhookId = oneTimeCreated?.id ?? webhooks[0]?.id ?? '<WEBHOOK_ID>';
  const webhookEndpointBase = supabaseBase
    ? `${supabaseBase}/functions/v1/webhook`
    : 'https://<PROJECT_REF>.supabase.co/functions/v1/webhook';
  const sampleEndpoint = `${webhookEndpointBase}/${sampleWebhookId}`;

  const automationDocs = useMemo(
    () => [
      {
        id: 'n8n',
        title: 'n8n Workflow Node',
        subtitle: 'HTTP Request node with Bearer Auth header',
        snippet: JSON.stringify(
          {
            method: 'POST',
            url: sampleEndpoint,
            authentication: 'genericCredentialType',
            headers: { Authorization: 'Bearer <YOUR_WEBHOOK_TOKEN>', 'Content-Type': 'application/json' },
            body: { content: 'n8n automation fired: {{ $json.eventTitle }}' },
          },
          null,
          2,
        ),
      },
      {
        id: 'make',
        title: 'Make (Integromat)',
        subtitle: 'HTTP → Make a request module',
        snippet: JSON.stringify(
          {
            URL: sampleEndpoint,
            Method: 'POST',
            Headers: [
              { Name: 'Authorization', Value: 'Bearer <YOUR_WEBHOOK_TOKEN>' },
              { Name: 'Content-Type', Value: 'application/json' },
            ],
            BodyType: 'Raw',
            ContentType: 'JSON',
            RequestContent: '{"content":"Make scenario completed: {{1.summary}}"}',
          },
          null,
          2,
        ),
      },
      {
        id: 'zapier',
        title: 'Zapier Webhooks',
        subtitle: 'Webhooks by Zapier → Custom Request (POST)',
        snippet: `Method: POST\nURL: ${sampleEndpoint}\nHeaders:\n  Authorization: Bearer <YOUR_WEBHOOK_TOKEN>\n  Content-Type: application/json\nData:\n  {"content": "New Zapier event: {{step_title}}"}`,
      },
      {
        id: 'media',
        title: 'YouTube & Twitch Live Alerts',
        subtitle: 'RSS feed / EventSub relay payload',
        snippet: JSON.stringify(
          {
            content: 'Live now on Twitch: CreatorName is playing Ranked — watch at https://twitch.tv/creator',
          },
          null,
          2,
        ),
      },
      {
        id: 'ai-agent',
        title: 'AI Support Agents',
        subtitle: 'Automated triage summaries & escalation alerts',
        snippet: JSON.stringify(
          {
            content: 'Ticket triage summary: High priority audio issue reported. Suggested category: technical.',
          },
          null,
          2,
        ),
      },
      {
        id: 'crm',
        title: 'CRM & Incident Alerts',
        subtitle: 'HubSpot, Salesforce, Linear, or GitHub Actions',
        snippet: `curl -X POST "${sampleEndpoint}" \\\n  -H "Authorization: Bearer <YOUR_WEBHOOK_TOKEN>" \\\n  -H "Content-Type: application/json" \\\n  -d '{"content":"CRM Update: Deal Acme Corp moved to Closed-Won"}'`,
      },
    ],
    [sampleEndpoint],
  );

  // ---- Webhook Handlers ----
  const handleCreateWebhook = async () => {
    const cleanName = whName.trim();
    if (!cleanName || !whChannelId) {
      flash('err', 'Enter a webhook name and choose a target channel.');
      return;
    }
    setCreatingWh(true);
    setNotice(null);
    try {
      const created = await createWebhookRemote(serverId, whChannelId, cleanName);
      if (!created) {
        flash('err', 'Could not create webhook (requires MANAGE_WEBHOOKS permission).');
        return;
      }
      setWhName('');
      setOneTimeCreated({ id: created.row.id, name: created.row.name, token: created.oneTimeToken });
      setSessionTokens((prev) => ({ ...prev, [created.row.id]: created.oneTimeToken }));
      setWebhooks((prev) => [created.row, ...prev]);
      void copyText(created.oneTimeToken);
      flash('ok', 'Webhook created — one-time Bearer token copied. Save it securely!');
      onChanged?.();
    } finally {
      setCreatingWh(false);
    }
  };

  const handleTestSend = async (wh: RemoteWebhookRow) => {
    if (!supabaseBase) {
      setTestResults((prev) => ({
        ...prev,
        [wh.id]: { ok: false, status: 0, detail: 'VITE_SUPABASE_URL is not configured.' },
      }));
      return;
    }
    const token = (sessionTokens[wh.id] || tokenInputs[wh.id] || '').trim();
    if (!token) {
      flash('err', 'Paste the webhook Bearer token into the field to run Test Send (DB stores only SHA-256 hash).');
      return;
    }
    const content = (testMessages[wh.id] || `Test ping from LiteCord Integrations (${wh.name})`).trim();
    if (!content) return;

    setTestingWhId(wh.id);
    setNotice(null);
    try {
      const res = await fetch(`${webhookEndpointBase}/${wh.id}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content: content.slice(0, 2000) }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; messageId?: string; error?: string } | null;
      if (res.ok && json?.ok) {
        setTestResults((prev) => ({
          ...prev,
          [wh.id]: { ok: true, status: res.status, detail: `Delivered (message ${String(json.messageId ?? '').slice(0, 8)})` },
        }));
      } else {
        setTestResults((prev) => ({
          ...prev,
          [wh.id]: { ok: false, status: res.status, detail: json?.error || `HTTP ${res.status}` },
        }));
      }
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [wh.id]: { ok: false, status: 0, detail: err instanceof Error ? err.message : 'Network error' },
      }));
    } finally {
      setTestingWhId(null);
    }
  };

  const handleDeleteWebhook = async (wh: RemoteWebhookRow) => {
    const ok = await deleteWebhookRemote(wh.id);
    if (!ok) {
      flash('err', 'Failed to delete webhook (requires MANAGE_WEBHOOKS).');
      return;
    }
    setWebhooks((prev) => prev.filter((item) => item.id !== wh.id));
    setSessionTokens((prev) => {
      const copy = { ...prev };
      delete copy[wh.id];
      return copy;
    });
    if (oneTimeCreated?.id === wh.id) setOneTimeCreated(null);
    flash('ok', `Deleted webhook "${wh.name}".`);
    onChanged?.();
  };

  // ---- Welcome & Auto-Roles Handlers ----
  const handleAddRule = () => {
    const trimmed = newRuleText.trim();
    if (!trimmed) return;
    setWelcomeRules((prev) => [...prev, trimmed.slice(0, 160)]);
    setNewRuleText('');
  };

  const handleSaveWelcome = async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(serverId)) return;
    if (welcomeTemplate.trim().length > 1000) {
      flash('err', 'Welcome message must be 1,000 characters or fewer.');
      return;
    }
    setSavingWelcome(true);
    setNotice(null);
    try {
      const { error: upErr } = await sb.from('welcome_settings').upsert(
        {
          server_id: serverId,
          enabled: welcomeEnabled,
          channel_id: welcomeChannelId || null,
          message_template: welcomeTemplate.trim() || 'Welcome to {server}, {user}!',
          rules_list: welcomeRules,
          send_dm: welcomeSendDm,
        },
        { onConflict: 'server_id' },
      );
      if (upErr) {
        throw new Error(upErr.code === '42501' ? 'Requires MANAGE_SERVER permission.' : upErr.message);
      }
      flash('ok', 'Welcome settings saved.');
      onChanged?.();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not save welcome settings.');
    } finally {
      setSavingWelcome(false);
    }
  };

  const handleAddAutoRole = async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(serverId) || !newAutoRoleId) return;
    const delay = Math.max(0, Math.min(86400, Math.round(newAutoRoleDelay)));

    setAddingAutoRole(true);
    setNotice(null);
    try {
      const { data, error: insErr } = await sb
        .from('auto_roles')
        .insert({ server_id: serverId, role_id: newAutoRoleId, delay_seconds: delay })
        .select('id,server_id,role_id,delay_seconds,created_at')
        .single();
      if (insErr) {
        if (insErr.code === '23505') throw new Error('That role is already an auto-role.');
        if (insErr.code === '42501') throw new Error('Requires MANAGE_ROLES hierarchy permission.');
        throw new Error(insErr.message);
      }
      setAutoRoles((prev) => [...prev, data as AutoRoleRow].sort((a, b) => a.delay_seconds - b.delay_seconds));
      flash('ok', 'Auto-role added.');
      onChanged?.();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not add auto-role.');
    } finally {
      setAddingAutoRole(false);
    }
  };

  const handleDeleteAutoRole = async (row: AutoRoleRow) => {
    const sb = getSupabase();
    if (!sb) return;
    const { error: delErr } = await sb.from('auto_roles').delete().eq('id', row.id);
    if (delErr) {
      flash('err', delErr.code === '42501' ? 'Requires MANAGE_ROLES permission.' : delErr.message);
      return;
    }
    setAutoRoles((prev) => prev.filter((item) => item.id !== row.id));
    flash('ok', 'Auto-role removed.');
    onChanged?.();
  };

  // ---- Ticket Handlers ----
  const handleCreateTicket = async () => {
    const sb = getSupabase();
    if (!sb || !currentUserId) {
      flash('err', 'Sign in to open a support ticket.');
      return;
    }
    const cleanSubject = tktSubject.trim();
    if (!cleanSubject) {
      flash('err', 'Ticket subject is required.');
      return;
    }
    setSubmittingTicket(true);
    setNotice(null);
    try {
      const { error: insErr } = await sb.from('support_tickets').insert({
        server_id: serverId,
        channel_id: tktChannelId || null,
        creator_id: currentUserId,
        subject: cleanSubject.slice(0, 120),
        description: tktDesc.trim().slice(0, 2000),
        category: tktCategory,
        priority: tktPriority,
        status: 'open',
      });
      if (insErr) throw new Error(insErr.message);
      setTktSubject('');
      setTktDesc('');
      setCreatingTicket(false);
      flash('ok', 'Support ticket created.');
      await loadAll(true);
      onChanged?.();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to create ticket.');
    } finally {
      setSubmittingTicket(false);
    }
  };

  const handleUpdateTicket = async (
    ticket: SupportTicketRow,
    patch: Partial<{ assigned_to: string | null; status: TicketStatus; resolution_note: string }>,
    successMsg: string,
  ) => {
    const sb = getSupabase();
    if (!sb) return;
    setBusyTicketId(ticket.id);
    setNotice(null);
    try {
      const { error: updErr } = await sb.from('support_tickets').update(patch).eq('id', ticket.id);
      if (updErr) {
        if (updErr.code === '42501') {
          throw new Error('Only server staff can claim, resolve, or reopen tickets.');
        }
        throw new Error(updErr.message);
      }
      flash('ok', successMsg);
      await loadAll(true);
      onChanged?.();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not update ticket.');
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleDeleteTicket = async (ticket: SupportTicketRow) => {
    const sb = getSupabase();
    if (!sb) return;
    const { error: delErr } = await sb.from('support_tickets').delete().eq('id', ticket.id);
    if (delErr) {
      flash('err', delErr.code === '42501' ? 'Requires MANAGE_SERVER permission.' : delErr.message);
      return;
    }
    setTickets((prev) => prev.filter((item) => item.id !== ticket.id));
    flash('ok', 'Ticket deleted.');
    onChanged?.();
  };

  const inputStyle = {
    backgroundColor: 'var(--surface-1)',
    border: '1px solid var(--border-default)',
    color: 'var(--text-primary)',
  };

  const tabs: { id: IntegrationTab; label: string; icon: typeof Webhook }[] = [
    { id: 'webhooks', label: 'Webhooks', icon: Webhook },
    { id: 'automation', label: 'Automation', icon: Workflow },
    { id: 'welcome', label: 'Welcome & Roles', icon: Sparkles },
    { id: 'tickets', label: 'Tickets', icon: LifeBuoy },
    { id: 'commands', label: 'Slash Commands', icon: Terminal },
  ];

  const welcomePreview = welcomeTemplate
    .replaceAll('{server}', serverName)
    .replaceAll('{user}', '@NewMember');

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
        title="Could not load integrations"
        message={error}
        onRetry={() => void loadAll(true)}
        retrying={retrying}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Bot size={16} style={{ color: 'var(--accent)' }} />
          <h3 className="text-[14.5px] font-semibold">Bots & Integrations</h3>
          <span
            className="text-[10.5px] font-medium px-2 py-0.5 rounded-full"
            style={{ backgroundColor: 'rgba(35, 165, 89, 0.14)', color: 'var(--status-online)' }}
          >
            Free Forever
          </span>
        </div>
        <button
          type="button"
          onClick={() => void loadAll(true)}
          disabled={retrying}
          aria-label="Refresh integrations"
          className="lc-press w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-45"
          style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
        >
          <RefreshCw size={14} className={retrying ? 'animate-spin' : undefined} />
        </button>
      </div>

      {/* Sub-navigation */}
      <div
        role="tablist"
        aria-label="Integrations sections"
        className="flex flex-wrap gap-1 p-1 rounded-[10px]"
        style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--surface-4)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <Icon size={13} />
              <span>{t.label}</span>
              {t.id === 'tickets' && tickets.some((tk) => tk.status === 'open') && (
                <span
                  className="text-[10px] font-bold px-1.5 py-0.2 rounded-full mono-font"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {tickets.filter((tk) => tk.status === 'open' || tk.status === 'in_progress').length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Notice */}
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

      {/* ---------------- TAB 1: WEBHOOKS ---------------- */}
      {activeTab === 'webhooks' && (
        <div className="space-y-3">
          <section
            className="p-4 rounded-[12px] space-y-3"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
          >
            <div>
              <h4 className="text-[13.5px] font-semibold">Create Incoming Webhook</h4>
              <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Only a SHA-256 hash is stored in Supabase. Limit: 15 requests / 60s per webhook. Mass mentions are auto-neutralized.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                maxLength={64}
                placeholder="e.g. GitHub Deploys"
                className="flex-1 min-w-[160px] h-9 px-3 rounded-[8px] text-[13px]"
                style={inputStyle}
              />
              <select
                value={whChannelId}
                onChange={(e) => setWhChannelId(e.target.value)}
                className="h-9 px-3 rounded-[8px] text-[13px]"
                style={inputStyle}
              >
                {textChannels.map((c) => (
                  <option key={c.id} value={c.id}>#{c.name}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={creatingWh || textChannels.length === 0}
                onClick={() => void handleCreateWebhook()}
                className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {creatingWh ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                <span>Create</span>
              </button>
            </div>
          </section>

          {oneTimeCreated && (
            <div
              className="p-3.5 rounded-[10px] space-y-2"
              style={{ backgroundColor: 'rgba(35, 165, 89, 0.10)', border: '1px solid rgba(35, 165, 89, 0.34)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-semibold" style={{ color: 'var(--status-online)' }}>
                  One-Time Token for "{oneTimeCreated.name}" — Copy & Save Now
                </span>
                <button
                  type="button"
                  aria-label="Dismiss one-time token"
                  onClick={() => setOneTimeCreated(null)}
                  className="p-1 cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X size={14} />
                </button>
              </div>
              <div className="mono-font text-[11px] break-all p-2 rounded-[7px]" style={{ backgroundColor: 'var(--surface-1)' }}>
                POST {webhookEndpointBase}/{oneTimeCreated.id}
              </div>
              <div className="mono-font text-[11px] break-all p-2 rounded-[7px]" style={{ backgroundColor: 'var(--surface-1)' }}>
                Authorization: Bearer {oneTimeCreated.token}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy('wh-url', `${webhookEndpointBase}/${oneTimeCreated.id}`, 'Endpoint URL')}
                  className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)' }}
                >
                  {copiedKey === 'wh-url' ? <Check size={12} /> : <Copy size={12} />}
                  <span>Copy URL</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy('wh-tok', oneTimeCreated.token, 'Bearer token')}
                  className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)' }}
                >
                  {copiedKey === 'wh-tok' ? <Check size={12} /> : <Copy size={12} />}
                  <span>Copy Token</span>
                </button>
              </div>
            </div>
          )}

          {webhooks.length === 0 ? (
            <EmptyState
              compact
              icon={<Webhook size={18} />}
              title="No webhooks yet"
              description="Create an incoming webhook to post automated messages from n8n, Make, Zapier, or CI pipelines."
            />
          ) : (
            <div className="space-y-2.5">
              {webhooks.map((wh) => {
                const ch = channelMap.get(wh.channel_id);
                const hasSessionTok = Boolean(sessionTokens[wh.id]);
                const result = testResults[wh.id];
                return (
                  <div
                    key={wh.id}
                    className="p-3.5 rounded-[10px] space-y-2.5"
                    style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
                  >
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[13.5px] font-semibold">{wh.name}</span>
                          <span
                            className="text-[10.5px] px-2 py-0.5 rounded-full"
                            style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}
                          >
                            #{ch?.name ?? 'channel'}
                          </span>
                          <span
                            className="text-[10.5px] px-2 py-0.5 rounded-full"
                            style={{
                              backgroundColor: wh.is_active ? 'rgba(35, 165, 89, 0.14)' : 'var(--surface-4)',
                              color: wh.is_active ? 'var(--status-online)' : 'var(--text-muted)',
                            }}
                          >
                            {wh.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                        <div className="mono-font text-[10.5px] mt-0.5 break-all" style={{ color: 'var(--text-muted)' }}>
                          ID: {wh.id}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopy(`id-${wh.id}`, `${webhookEndpointBase}/${wh.id}`, 'Webhook URL')}
                          className="lc-press w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                          title="Copy endpoint URL"
                          aria-label={`Copy URL for ${wh.name}`}
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {copiedKey === `id-${wh.id}` ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteWhTarget(wh)}
                          aria-label={`Delete webhook ${wh.name}`}
                          className="lc-press w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                          style={{ color: 'var(--status-dnd)' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    {/* Live Test Send Row */}
                    <div className="flex flex-wrap gap-2 items-center pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                      {!hasSessionTok && (
                        <input
                          type="password"
                          autoComplete="off"
                          value={tokenInputs[wh.id] ?? ''}
                          onChange={(e) => setTokenInputs((prev) => ({ ...prev, [wh.id]: e.target.value }))}
                          placeholder="Paste Bearer token"
                          aria-label={`Bearer token for testing ${wh.name}`}
                          className="h-8 px-2.5 rounded-[7px] text-[12px] mono-font w-44"
                          style={inputStyle}
                        />
                      )}
                      <input
                        type="text"
                        value={testMessages[wh.id] ?? ''}
                        onChange={(e) => setTestMessages((prev) => ({ ...prev, [wh.id]: e.target.value }))}
                        placeholder="Test message payload..."
                        className="flex-1 min-w-[160px] h-8 px-2.5 rounded-[7px] text-[12px]"
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        disabled={testingWhId === wh.id}
                        onClick={() => void handleTestSend(wh)}
                        className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        {testingWhId === wh.id ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                        <span>Test Send</span>
                      </button>
                    </div>

                    {result && (
                      <div
                        className="text-[11.5px] mono-font px-2.5 py-1.5 rounded-[6px]"
                        style={{
                          backgroundColor: result.ok ? 'rgba(35, 165, 89, 0.12)' : 'rgba(218, 55, 60, 0.12)',
                          color: result.ok ? 'var(--status-online)' : 'var(--status-dnd)',
                        }}
                      >
                        HTTP {result.status || 'ERR'} · {result.detail}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ---------------- TAB 2: AUTOMATION READY DOCS ---------------- */}
      {activeTab === 'automation' && (
        <div className="space-y-2.5">
          <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            Connect external workflows to <span className="mono-font">{sampleEndpoint}</span> using your webhook's one-time Bearer token. All integrations are 100% free with zero vendor lock-in.
          </p>
          {automationDocs.map((doc) => {
            const expanded = Boolean(openDocs[doc.id]);
            return (
              <div
                key={doc.id}
                className="rounded-[10px] overflow-hidden"
                style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
              >
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpenDocs((prev) => ({ ...prev, [doc.id]: !prev[doc.id] }))}
                  className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left hover:bg-[var(--surface-4)] cursor-pointer"
                >
                  <div>
                    <div className="text-[13px] font-semibold">{doc.title}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{doc.subtitle}</div>
                  </div>
                  {expanded ? <ChevronDown size={16} style={{ color: 'var(--text-secondary)' }} /> : <ChevronRight size={16} style={{ color: 'var(--text-secondary)' }} />}
                </button>
                {expanded && (
                  <div className="px-4 pb-3.5 pt-1 space-y-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                    <pre
                      className="p-3 rounded-[8px] text-[11px] mono-font overflow-x-auto lc-scroll"
                      style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-primary)' }}
                    >
                      {doc.snippet}
                    </pre>
                    <button
                      type="button"
                      onClick={() => void handleCopy(`doc-${doc.id}`, doc.snippet, `${doc.title} payload`)}
                      className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
                    >
                      {copiedKey === `doc-${doc.id}` ? <Check size={12} /> : <Copy size={12} />}
                      <span>Copy Snippet</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ---------------- TAB 3: WELCOME & AUTO-ROLES ---------------- */}
      {activeTab === 'welcome' && (
        <div className="space-y-4">
          <section
            className="p-4 rounded-[12px] space-y-3"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-[13.5px] font-semibold">Welcome Settings</h4>
                <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  Supports <span className="mono-font">{'{user}'}</span> and <span className="mono-font">{'{server}'}</span> placeholders.
                </p>
              </div>
              <LcSwitch
                checked={welcomeEnabled}
                onCheckedChange={setWelcomeEnabled}
                ariaLabel="Enable welcome messages"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>Welcome Channel</span>
                <select
                  value={welcomeChannelId}
                  onChange={(e) => setWelcomeChannelId(e.target.value)}
                  className="h-9 px-3 rounded-[8px] text-[13px] w-full"
                  style={inputStyle}
                >
                  <option value="">No channel selected</option>
                  {textChannels.map((c) => (
                    <option key={c.id} value={c.id}>#{c.name}</option>
                  ))}
                </select>
              </label>
              <div className="flex items-center justify-between px-3 rounded-[8px] h-9 self-end" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
                <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>Send Welcome DM</span>
                <LcSwitch checked={welcomeSendDm} onCheckedChange={setWelcomeSendDm} ariaLabel="Send welcome direct message" />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>Welcome Template</span>
                <div className="flex gap-1">
                  {['{user}', '{server}'].map((tok) => (
                    <button
                      key={tok}
                      type="button"
                      onClick={() => setWelcomeTemplate((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${tok}`)}
                      className="lc-press px-2 py-0.5 rounded-[5px] text-[11px] mono-font cursor-pointer"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      +{tok}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={2}
                maxLength={1000}
                value={welcomeTemplate}
                onChange={(e) => setWelcomeTemplate(e.target.value)}
                className="w-full p-2.5 rounded-[8px] text-[13px]"
                style={inputStyle}
              />
              <div className="px-3 py-2 rounded-[8px] text-[12px]" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}>
                <span className="font-semibold" style={{ color: 'var(--text-muted)' }}>Preview: </span>
                {welcomePreview}
              </div>
            </div>

            {/* Rules List (jsonb array) */}
            <div className="space-y-2">
              <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Onboarding Rules List ({welcomeRules.length})
              </span>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newRuleText}
                  onChange={(e) => setNewRuleText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddRule();
                    }
                  }}
                  placeholder="Add a rule (e.g. Be respectful in voice channels)"
                  className="flex-1 h-8 px-3 rounded-[7px] text-[12.5px]"
                  style={inputStyle}
                />
                <button
                  type="button"
                  onClick={handleAddRule}
                  className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
                >
                  Add
                </button>
              </div>
              {welcomeRules.length > 0 && (
                <ul className="space-y-1">
                  {welcomeRules.map((rule, idx) => (
                    <li
                      key={`${rule}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-[7px] text-[12.5px]"
                      style={{ backgroundColor: 'var(--surface-2)' }}
                    >
                      <span className="truncate">{idx + 1}. {rule}</span>
                      <button
                        type="button"
                        aria-label={`Remove rule ${idx + 1}`}
                        onClick={() => setWelcomeRules((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-0.5 cursor-pointer"
                        style={{ color: 'var(--status-dnd)' }}
                      >
                        <X size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingWelcome}
                onClick={() => void handleSaveWelcome()}
                className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {savingWelcome ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                <span>Save Welcome Settings</span>
              </button>
            </div>
          </section>

          {/* Honest Goodbye Webhook Helper Card (no goodbye column in 0013 welcome_settings) */}
          <section
            className="p-4 rounded-[12px] space-y-2.5"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h4 className="text-[13px] font-semibold">Goodbye / Farewell Automation</h4>
              <button
                type="button"
                onClick={() => setActiveTab('webhooks')}
                className="lc-press text-[11.5px] font-medium px-2.5 py-1 rounded-[6px] cursor-pointer"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                Use Incoming Webhook →
              </button>
            </div>
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Database schema stores welcome settings directly; send farewell announcements via an Incoming Webhook from n8n, Make, or Zapier using this ready template.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={goodbyeNote}
                onChange={(e) => setGoodbyeNote(e.target.value)}
                className="flex-1 h-8 px-2.5 rounded-[7px] text-[12px]"
                style={inputStyle}
              />
              <button
                type="button"
                onClick={() => void handleCopy('goodbye-tpl', JSON.stringify({ content: goodbyeNote }), 'Goodbye JSON payload')}
                className="lc-press inline-flex items-center gap-1 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
              >
                {copiedKey === 'goodbye-tpl' ? <Check size={12} /> : <Copy size={12} />}
                <span>Copy JSON</span>
              </button>
            </div>
          </section>

          {/* Auto-Roles */}
          <section
            className="p-4 rounded-[12px] space-y-3"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2">
              <UserPlus size={15} style={{ color: 'var(--accent)' }} />
              <div>
                <h4 className="text-[13.5px] font-semibold">Auto-Roles on Join</h4>
                <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  Automatically assign starter roles immediately or after a delay (0–86,400 seconds).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 items-end">
              <label className="flex-1 min-w-[160px] space-y-1">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>Role</span>
                <select
                  value={newAutoRoleId}
                  onChange={(e) => setNewAutoRoleId(e.target.value)}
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
              <label className="w-32 space-y-1">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>Delay (sec)</span>
                <input
                  type="number"
                  min={0}
                  max={86400}
                  value={newAutoRoleDelay}
                  onChange={(e) => setNewAutoRoleDelay(Number(e.target.value))}
                  className="h-9 px-2.5 rounded-[8px] text-[13px] w-full mono-font"
                  style={inputStyle}
                />
              </label>
              <button
                type="button"
                disabled={addingAutoRole || assignableRoles.length === 0}
                onClick={() => void handleAddAutoRole()}
                className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {addingAutoRole ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                <span>Add</span>
              </button>
            </div>

            {autoRoles.length === 0 ? (
              <EmptyState compact icon={<UserPlus size={16} />} title="No auto-roles configured" />
            ) : (
              <div className="space-y-1.5">
                {autoRoles.map((row) => {
                  const role = roleMap.get(row.role_id);
                  return (
                    <div
                      key={row.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-[8px]"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium"
                          style={{
                            backgroundColor: `${role?.color_hex ?? '#4F7DF3'}22`,
                            color: role?.color_hex ?? '#4F7DF3',
                          }}
                        >
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: role?.color_hex ?? '#4F7DF3' }} />
                          <span>{role?.name ?? 'Unknown Role'}</span>
                        </span>
                        <span className="text-[11.5px] mono-font" style={{ color: 'var(--text-muted)' }}>
                          Delay: {formatDelay(row.delay_seconds)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDeleteAutoRoleTarget(row)}
                        aria-label={`Remove auto-role ${role?.name ?? ''}`}
                        className="lc-press w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                        style={{ color: 'var(--status-dnd)' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ---------------- TAB 4: SUPPORT TICKETS ---------------- */}
      {activeTab === 'tickets' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex p-0.5 rounded-[8px] gap-0.5" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
              {(['open', 'closed', 'all'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTicketFilter(f)}
                  className="lc-press px-3 h-7 rounded-[6px] text-[12px] font-medium capitalize cursor-pointer"
                  style={{
                    backgroundColor: ticketFilter === f ? 'var(--accent)' : 'transparent',
                    color: ticketFilter === f ? 'var(--accent-ink)' : 'var(--text-secondary)',
                  }}
                >
                  {f}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setCreatingTicket((v) => !v)}
              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Plus size={13} />
              <span>{creatingTicket ? 'Cancel' : 'New Ticket'}</span>
            </button>
          </div>

          {creatingTicket && (
            <section
              className="p-4 rounded-[12px] space-y-2.5"
              style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)' }}
            >
              <input
                type="text"
                maxLength={120}
                value={tktSubject}
                onChange={(e) => setTktSubject(e.target.value)}
                placeholder="Ticket subject"
                className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                style={inputStyle}
              />
              <textarea
                rows={3}
                maxLength={2000}
                value={tktDesc}
                onChange={(e) => setTktDesc(e.target.value)}
                placeholder="Describe the issue or request..."
                className="w-full p-2.5 rounded-[8px] text-[13px]"
                style={inputStyle}
              />
              <div className="flex flex-wrap gap-2">
                <select value={tktCategory} onChange={(e) => setTktCategory(e.target.value as TicketCategory)} className="h-9 px-3 rounded-[8px] text-[12.5px]" style={inputStyle}>
                  <option value="general">General</option>
                  <option value="moderation">Moderation</option>
                  <option value="technical">Technical</option>
                  <option value="report">Report</option>
                  <option value="feedback">Feedback</option>
                </select>
                <select value={tktPriority} onChange={(e) => setTktPriority(e.target.value as TicketPriority)} className="h-9 px-3 rounded-[8px] text-[12.5px]" style={inputStyle}>
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
                <select value={tktChannelId} onChange={(e) => setTktChannelId(e.target.value)} className="h-9 px-3 rounded-[8px] text-[12.5px]" style={inputStyle}>
                  <option value="">No linked channel</option>
                  {textChannels.map((c) => (
                    <option key={c.id} value={c.id}>#{c.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={submittingTicket}
                  onClick={() => void handleCreateTicket()}
                  className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50 ml-auto"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {submittingTicket ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  <span>Submit Ticket</span>
                </button>
              </div>
            </section>
          )}

          {filteredTickets.length === 0 ? (
            <EmptyState
              compact
              icon={<LifeBuoy size={18} />}
              title={`No ${ticketFilter === 'all' ? '' : `${ticketFilter} `}tickets`}
              description="Open a ticket to track member help requests, reports, and moderation escalations."
            />
          ) : (
            <div className="space-y-2.5">
              {filteredTickets.map((t) => {
                const st = STATUS_STYLE[t.status];
                const pr = PRIORITY_STYLE[t.priority];
                const creator = t.creator_id ? profiles[t.creator_id] : null;
                const assignee = t.assigned_to ? profiles[t.assigned_to] : null;
                const isClosed = t.status === 'resolved' || t.status === 'closed';
                const busy = busyTicketId === t.id;
                return (
                  <div
                    key={t.id}
                    className="p-3.5 rounded-[10px] space-y-2"
                    style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
                  >
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[13.5px] font-semibold">{t.subject}</span>
                          <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: st.bg, color: st.color }}>
                            {st.label}
                          </span>
                          <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full capitalize" style={{ backgroundColor: pr.bg, color: pr.color }}>
                            {t.priority}
                          </span>
                          <span className="text-[10.5px] px-2 py-0.5 rounded-full capitalize" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-muted)' }}>
                            {t.category}
                          </span>
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          By {creator?.display_name ?? 'Member'} · {new Date(t.created_at).toLocaleString()}
                          {assignee ? ` · Claimed by ${assignee.display_name}` : ''}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setDeleteTicketTarget(t)}
                        aria-label={`Delete ticket ${t.subject}`}
                        className="lc-press w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                        style={{ color: 'var(--status-dnd)' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    {t.description && (
                      <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {t.description}
                      </p>
                    )}

                    {t.resolution_note && (
                      <div className="text-[11.5px] px-2.5 py-1.5 rounded-[7px]" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}>
                        <span className="font-semibold">Resolution:</span> {t.resolution_note}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 items-center pt-1.5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                      {!isClosed && (
                        <>
                          <input
                            type="text"
                            value={resolutionDrafts[t.id] ?? ''}
                            onChange={(e) => setResolutionDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                            placeholder="Optional resolution note (staff)"
                            className="flex-1 min-w-[160px] h-7 px-2.5 rounded-[6px] text-[11.5px]"
                            style={inputStyle}
                          />
                          {currentUserId && t.assigned_to !== currentUserId && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleUpdateTicket(
                                  t,
                                  { assigned_to: currentUserId, status: 'in_progress' },
                                  'Ticket claimed.',
                                )
                              }
                              className="lc-press h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer disabled:opacity-50"
                              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                            >
                              Claim
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleUpdateTicket(
                                t,
                                {
                                  status: 'closed',
                                  ...(resolutionDrafts[t.id]?.trim() ? { resolution_note: resolutionDrafts[t.id].trim().slice(0, 1000) } : {}),
                                },
                                'Ticket closed.',
                              )
                            }
                            className="lc-press h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer disabled:opacity-50"
                            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
                          >
                            Close Ticket
                          </button>
                        </>
                      )}
                      {isClosed && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleUpdateTicket(t, { status: 'open' }, 'Ticket reopened.')}
                          className="lc-press h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer disabled:opacity-50"
                          style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
                        >
                          Reopen
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ---------------- TAB 5: SLASH COMMANDS REFERENCE ---------------- */}
      {activeTab === 'commands' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SLASH_COMMANDS.map((c) => (
              <div
                key={c.cmd}
                className="p-3 rounded-[10px] space-y-1.5"
                style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="mono-font text-[13px] font-bold" style={{ color: 'var(--accent)' }}>
                    {c.cmd}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(`cmd-${c.cmd}`, c.example, c.cmd)}
                    aria-label={`Copy example for ${c.cmd}`}
                    className="lc-press w-6 h-6 rounded-[5px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {copiedKey === `cmd-${c.cmd}` ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                </div>
                <div className="mono-font text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {c.syntax}
                </div>
                <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{c.desc}</p>
              </div>
            ))}
          </div>

          <section
            className="p-4 rounded-[12px] space-y-2"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h4 className="text-[13px] font-semibold">Embeds, Buttons, Select Menus & Modals Schema</h4>
                <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  Structured payload reference for custom bots and workflow integrations (webhooks post <span className="mono-font">content</span> today; rich interactive blocks follow this schema).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy('rich-schema', RICH_COMPONENT_SCHEMA, 'Component schema')}
                className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
              >
                {copiedKey === 'rich-schema' ? <Check size={12} /> : <Copy size={12} />}
                <span>Copy JSON</span>
              </button>
            </div>
            <pre
              className="p-3 rounded-[8px] text-[11px] mono-font overflow-x-auto lc-scroll"
              style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-primary)' }}
            >
              {RICH_COMPONENT_SCHEMA}
            </pre>
          </section>
        </div>
      )}

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={Boolean(deleteWhTarget)}
        onOpenChange={(open) => { if (!open) setDeleteWhTarget(null); }}
        title="Delete webhook?"
        description={deleteWhTarget ? `External services using "${deleteWhTarget.name}" will immediately receive HTTP 401.` : ''}
        confirmLabel="Delete"
        destructive
        onConfirm={async () => { if (deleteWhTarget) await handleDeleteWebhook(deleteWhTarget); }}
      />
      <ConfirmDialog
        open={Boolean(deleteAutoRoleTarget)}
        onOpenChange={(open) => { if (!open) setDeleteAutoRoleTarget(null); }}
        title="Remove auto-role?"
        description="New members will no longer receive this role automatically on join."
        confirmLabel="Remove"
        destructive
        onConfirm={async () => { if (deleteAutoRoleTarget) await handleDeleteAutoRole(deleteAutoRoleTarget); }}
      />
      <ConfirmDialog
        open={Boolean(deleteTicketTarget)}
        onOpenChange={(open) => { if (!open) setDeleteTicketTarget(null); }}
        title="Delete support ticket?"
        description={deleteTicketTarget ? `Permanently delete "${deleteTicketTarget.subject}"?` : ''}
        confirmLabel="Delete"
        destructive
        onConfirm={async () => { if (deleteTicketTarget) await handleDeleteTicket(deleteTicketTarget); }}
      />
    </div>
  );
}
