// Live Supabase Scheduled Events modal — list/create/delete events, voice/stage/external
// locations, Interested RSVP toggling, status transitions, Realtime updates, Radix Dialog.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  MapPin,
  Radio,
  Star,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { RollingNumber } from '../../components/ui/RollingNumber';
import {
  ConfirmDialog,
  EmptyState,
  ErrorRetryCard,
  SkeletonRow,
} from '../../components/ui/primitives';
import { getSupabase } from '../../lib/supabase';
import { getActiveAuthUserId, isUuid } from '../../lib/supabaseData';
import { buildSafeCsv, formatDurationCompact } from '../../lib/csvSafe';

export interface EventsModalProps {
  open: boolean;
  serverId: string;
  canManage?: boolean;
  onClose: () => void;
}

type EventLocationType = 'voice' | 'stage' | 'external';
type EventStatus = 'scheduled' | 'live' | 'completed' | 'canceled';

interface ScheduledEventRow {
  id: string;
  server_id: string;
  channel_id: string | null;
  creator_id: string | null;
  title: string;
  description: string;
  location_type: EventLocationType;
  external_location: string | null;
  starts_at: string;
  ends_at: string | null;
  cover_url: string | null;
  status: EventStatus;
  created_at: string;
  updated_at: string;
}

interface EventRsvpRow {
  event_id: string;
  user_id: string;
  status: 'interested' | 'going' | 'not_going';
}

interface ServerChannelLite {
  id: string;
  name: string;
  kind: string;
}

interface CreatorSummary {
  id: string;
  display_name: string;
  username: string;
  avatar_url: string | null;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function defaultStartLocal(): string {
  const d = new Date(Date.now() + 3600 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatEventWindow(startsAt: string, endsAt: string | null): string {
  const start = new Date(startsAt);
  const startStr = start.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  if (!endsAt) return startStr;
  const end = new Date(endsAt);
  const sameDay = start.toDateString() === end.toDateString();
  const endStr = sameDay
    ? end.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : end.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
  return `${startStr} – ${endStr}`;
}

const STATUS_STYLE: Record<EventStatus, { label: string; bg: string; color: string }> = {
  live: { label: 'Live Now', bg: 'rgba(35, 165, 89, 0.16)', color: 'var(--status-online)' },
  scheduled: { label: 'Scheduled', bg: 'var(--accent-soft)', color: 'var(--accent)' },
  completed: { label: 'Completed', bg: 'var(--surface-4)', color: 'var(--text-secondary)' },
  canceled: { label: 'Canceled', bg: 'rgba(218, 55, 60, 0.14)', color: 'var(--status-dnd)' },
};

export default function EventsModal({
  open,
  serverId,
  canManage = false,
  onClose,
}: EventsModalProps) {
  const [events, setEvents] = useState<ScheduledEventRow[]>([]);
  const [rsvpsByEvent, setRsvpsByEvent] = useState<Record<string, EventRsvpRow[]>>({});
  const [channels, setChannels] = useState<ServerChannelLite[]>([]);
  const [creators, setCreators] = useState<Record<string, CreatorSummary>>({});
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [viewFilter, setViewFilter] = useState<'upcoming' | 'past'>('upcoming');
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ScheduledEventRow | null>(null);
  const [busyRsvpIds, setBusyRsvpIds] = useState<Record<string, boolean>>({});

  // Create form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [locationType, setLocationType] = useState<EventLocationType>('voice');
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [externalLocation, setExternalLocation] = useState('');
  const [startsAtLocal, setStartsAtLocal] = useState(defaultStartLocal);
  const [endsAtLocal, setEndsAtLocal] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitRef = useRef(false);

  const loadData = useCallback(async (isRetry = false) => {
    const sb = getSupabase();
    if (!sb) {
      setError('Supabase is not configured. Sign in to view server events.');
      setLoading(false);
      return;
    }
    if (!isUuid(serverId)) {
      setError('Select a synced server to view events.');
      setLoading(false);
      return;
    }

    if (isRetry) setRetrying(true);
    else setLoading(true);
    setError(null);

    try {
      const uid = await getActiveAuthUserId();
      setCurrentUserId(uid);

      const [evRes, chRes] = await Promise.all([
        sb
          .from('scheduled_events')
          .select(
            'id,server_id,channel_id,creator_id,title,description,location_type,external_location,starts_at,ends_at,cover_url,status,created_at,updated_at',
          )
          .eq('server_id', serverId)
          .order('starts_at', { ascending: true }),
        sb
          .from('channels')
          .select('id,name,kind')
          .eq('server_id', serverId)
          .in('kind', ['voice', 'stage', 'text', 'announcement'])
          .order('position', { ascending: true }),
      ]);

      if (evRes.error) throw new Error(evRes.error.message);
      if (chRes.error) throw new Error(chRes.error.message);

      const loadedEvents = (evRes.data ?? []) as ScheduledEventRow[];
      const loadedChannels = (chRes.data ?? []) as ServerChannelLite[];
      setEvents(loadedEvents);
      setChannels(loadedChannels);

      if (loadedEvents.length > 0) {
        const eventIds = loadedEvents.map((e) => e.id);
        const creatorIds = Array.from(
          new Set(loadedEvents.map((e) => e.creator_id).filter((x): x is string => Boolean(x))),
        );

        const [rsvpRes, profRes] = await Promise.all([
          sb.from('event_rsvps').select('event_id,user_id,status').in('event_id', eventIds),
          creatorIds.length > 0
            ? sb.from('profiles').select('id,display_name,username,avatar_url').in('id', creatorIds)
            : Promise.resolve({ data: [] as CreatorSummary[] }),
        ]);

        const grouped: Record<string, EventRsvpRow[]> = {};
        for (const r of (rsvpRes.data ?? []) as EventRsvpRow[]) {
          if (!grouped[r.event_id]) grouped[r.event_id] = [];
          grouped[r.event_id].push(r);
        }
        setRsvpsByEvent(grouped);

        const cMap: Record<string, CreatorSummary> = {};
        for (const p of (profRes.data ?? []) as CreatorSummary[]) {
          cMap[p.id] = p;
        }
        setCreators(cMap);
      } else {
        setRsvpsByEvent({});
        setCreators({});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load scheduled events.');
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [serverId]);

  useEffect(() => {
    if (!open) return;
    setActionError(null);
    setFormError(null);
    void loadData(false);
  }, [open, loadData]);

  // Realtime refresh while modal is open
  useEffect(() => {
    if (!open) return;
    const sb = getSupabase();
    if (!sb || !isUuid(serverId)) return;

    const ch = sb
      .channel(`events:${serverId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'scheduled_events', filter: `server_id=eq.${serverId}` },
        () => {
          void loadData(true);
        },
      )
      .subscribe();

    return () => {
      void sb.removeChannel(ch);
    };
  }, [open, serverId, loadData]);

  const channelMap = useMemo(() => {
    const m = new Map<string, ServerChannelLite>();
    for (const c of channels) m.set(c.id, c);
    return m;
  }, [channels]);

  const matchingChannels = useMemo(() => {
    if (locationType === 'stage') return channels.filter((c) => c.kind === 'stage');
    if (locationType === 'voice') return channels.filter((c) => c.kind === 'voice');
    return channels;
  }, [channels, locationType]);

  useEffect(() => {
    if (locationType === 'external') return;
    if (matchingChannels.length > 0 && !matchingChannels.some((c) => c.id === selectedChannelId)) {
      setSelectedChannelId(matchingChannels[0].id);
    } else if (matchingChannels.length === 0) {
      setSelectedChannelId('');
    }
  }, [locationType, matchingChannels, selectedChannelId]);

  const filteredEvents = useMemo(() => {
    return events.filter((e) =>
      viewFilter === 'upcoming'
        ? e.status === 'scheduled' || e.status === 'live'
        : e.status === 'completed' || e.status === 'canceled',
    );
  }, [events, viewFilter]);

  const handleToggleInterested = async (ev: ScheduledEventRow) => {
    if (!currentUserId || busyRsvpIds[ev.id]) return;
    const sb = getSupabase();
    if (!sb) return;

    const existingList = rsvpsByEvent[ev.id] ?? [];
    const mine = existingList.find((r) => r.user_id === currentUserId);
    const isInterested = mine && mine.status !== 'not_going';

    setBusyRsvpIds((prev) => ({ ...prev, [ev.id]: true }));
    setActionError(null);

    // Optimistic toggle
    setRsvpsByEvent((prev) => {
      const cur = prev[ev.id] ?? [];
      if (isInterested) {
        return { ...prev, [ev.id]: cur.filter((r) => r.user_id !== currentUserId) };
      }
      const withoutMine = cur.filter((r) => r.user_id !== currentUserId);
      return {
        ...prev,
        [ev.id]: [...withoutMine, { event_id: ev.id, user_id: currentUserId, status: 'interested' }],
      };
    });

    try {
      if (isInterested) {
        const { error: delErr } = await sb
          .from('event_rsvps')
          .delete()
          .eq('event_id', ev.id)
          .eq('user_id', currentUserId);
        if (delErr) throw new Error(delErr.message);
      } else {
        const { error: upErr } = await sb
          .from('event_rsvps')
          .upsert({ event_id: ev.id, user_id: currentUserId, status: 'interested' });
        if (upErr) throw new Error(upErr.message);
      }
    } catch (err) {
      // Rollback
      setRsvpsByEvent((prev) => ({ ...prev, [ev.id]: existingList }));
      setActionError(err instanceof Error ? err.message : 'Could not update RSVP.');
    } finally {
      setBusyRsvpIds((prev) => ({ ...prev, [ev.id]: false }));
    }
  };

  const handleCreateEvent = async () => {
    if (submitRef.current) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError('Event title is required.');
      return;
    }
    if (!startsAtLocal) {
      setFormError('Choose a start date and time.');
      return;
    }
    const startDate = new Date(startsAtLocal);
    if (Number.isNaN(startDate.getTime())) {
      setFormError('Invalid start date.');
      return;
    }
    let endIso: string | null = null;
    if (endsAtLocal) {
      const endDate = new Date(endsAtLocal);
      if (Number.isNaN(endDate.getTime())) {
        setFormError('Invalid end date.');
        return;
      }
      if (endDate <= startDate) {
        setFormError('End time must be after start time.');
        return;
      }
      endIso = endDate.toISOString();
    }
    if (locationType === 'external' && !externalLocation.trim()) {
      setFormError('Enter an external location or meeting link.');
      return;
    }

    const sb = getSupabase();
    const uid = await getActiveAuthUserId();
    if (!sb || !uid) {
      setFormError('Sign in to create events.');
      return;
    }

    submitRef.current = true;
    setSubmitting(true);
    setFormError(null);

    try {
      const payload = {
        server_id: serverId,
        channel_id: locationType === 'external' ? null : (selectedChannelId || null),
        creator_id: uid,
        title: cleanTitle.slice(0, 100),
        description: description.trim().slice(0, 2000),
        location_type: locationType,
        external_location: locationType === 'external' ? externalLocation.trim().slice(0, 200) : null,
        starts_at: startDate.toISOString(),
        ends_at: endIso,
        status: 'scheduled' as const,
      };
      const { data, error: insErr } = await sb
        .from('scheduled_events')
        .insert(payload)
        .select(
          'id,server_id,channel_id,creator_id,title,description,location_type,external_location,starts_at,ends_at,cover_url,status,created_at,updated_at',
        )
        .single();

      if (insErr || !data) throw new Error(insErr?.message || 'Could not create event.');
      const created = data as ScheduledEventRow;
      setEvents((prev) =>
        [...prev, created].sort(
          (a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime(),
        ),
      );
      setTitle('');
      setDescription('');
      setExternalLocation('');
      setStartsAtLocal(defaultStartLocal());
      setEndsAtLocal('');
      setCreating(false);
      setViewFilter('upcoming');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create event.');
    } finally {
      submitRef.current = false;
      setSubmitting(false);
    }
  };

  const handleUpdateStatus = async (ev: ScheduledEventRow, status: EventStatus) => {
    const sb = getSupabase();
    if (!sb) return;
    setActionError(null);
    const { error: updErr } = await sb.from('scheduled_events').update({ status }).eq('id', ev.id);
    if (updErr) {
      setActionError(updErr.message);
      return;
    }
    setEvents((prev) => prev.map((x) => (x.id === ev.id ? { ...x, status } : x)));
  };

  const handleDeleteEvent = async () => {
    if (!deleteTarget) return;
    const sb = getSupabase();
    if (!sb) return;
    setActionError(null);
    const { error: delErr } = await sb.from('scheduled_events').delete().eq('id', deleteTarget.id);
    if (delErr) {
      setActionError(delErr.message);
      return;
    }
    setEvents((prev) => prev.filter((x) => x.id !== deleteTarget.id));
    setDeleteTarget(null);
  };

  const inputStyle = {
    backgroundColor: 'var(--surface-1)',
    border: '1px solid var(--border-default)',
    color: 'var(--text-primary)',
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[65]" style={{ backgroundColor: 'rgba(0,0,0,0.64)' }} />
        <Dialog.Content
          aria-describedby={undefined}
          className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[66] w-[94vw] max-w-[680px] max-h-[86vh] flex flex-col rounded-[14px] overflow-hidden focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-2)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-popover)',
            color: 'var(--text-primary)',
          }}
        >
          {/* Header */}
          <div
            className="px-5 py-3.5 flex items-center justify-between gap-3 shrink-0"
            style={{ backgroundColor: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <Calendar size={16} strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <Dialog.Title className="text-[15px] font-semibold leading-tight">
                  Server Events
                </Dialog.Title>
                <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  {events.filter((e) => e.status === 'scheduled' || e.status === 'live').length} upcoming
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {canManage && !creating && (
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setCreating(true);
                  }}
                  className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  <CalendarPlus size={14} strokeWidth={1.75} />
                  <span>Create Event</span>
                </button>
              )}
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close events modal"
                  className="w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X size={16} />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {/* Sub-tabs */}
          {!creating && (
            <div
              className="px-5 py-2 flex items-center gap-2 shrink-0"
              style={{ borderBottom: '1px solid var(--border-subtle)', backgroundColor: 'var(--surface-1)' }}
            >
              {(['upcoming', 'past'] as const).map((tab) => {
                const active = viewFilter === tab;
                const count = events.filter((e) =>
                  tab === 'upcoming'
                    ? e.status === 'scheduled' || e.status === 'live'
                    : e.status === 'completed' || e.status === 'canceled',
                ).length;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setViewFilter(tab)}
                    className="lc-press h-7 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer inline-flex items-center gap-1.5"
                    style={{
                      backgroundColor: active ? 'var(--surface-4)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <span>{tab === 'upcoming' ? 'Upcoming' : 'Past & Canceled'}</span>
                    <span
                      className="text-[11px] tabular-nums px-1.5 rounded-full"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                    >
                      <RollingNumber value={count} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Body */}
          <div className="flex-1 overflow-y-auto lc-scroll p-5 space-y-3">
            {actionError && (
              <ErrorRetryCard
                title="Event action failed"
                message={actionError}
                onRetry={() => setActionError(null)}
                retryLabel="Dismiss"
              />
            )}

            {creating ? (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[14px] font-semibold">Schedule a New Event</h3>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setCreating(false)}
                    className="lc-press h-7 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                  >
                    Back to list
                  </button>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-[8px] text-[12.5px]"
                    style={{
                      backgroundColor: 'rgba(218, 55, 60, 0.12)',
                      border: '1px solid rgba(218, 55, 60, 0.30)',
                      color: 'var(--status-dnd)',
                    }}
                  >
                    {formError}
                  </div>
                )}

                <label className="block space-y-1.5 text-[12px]">
                  <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Event title</span>
                  <input
                    type="text"
                    maxLength={100}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Weekend Scrims · Community Town Hall"
                    className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                    style={inputStyle}
                  />
                </label>

                <div className="space-y-1.5 text-[12px]">
                  <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Location type</span>
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { id: 'voice', label: 'Voice Channel', icon: Volume2 },
                      { id: 'stage', label: 'Stage Channel', icon: Radio },
                      { id: 'external', label: 'External', icon: MapPin },
                    ] as const).map((opt) => {
                      const Icon = opt.icon;
                      const active = locationType === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setLocationType(opt.id)}
                          className="lc-press h-9 px-2.5 rounded-[8px] inline-flex items-center justify-center gap-1.5 text-[12px] font-medium cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--border-default)'}`,
                            color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                          }}
                        >
                          <Icon size={13} strokeWidth={1.75} />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {locationType === 'external' ? (
                  <label className="block space-y-1.5 text-[12px]">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Location / link</span>
                    <input
                      type="text"
                      maxLength={200}
                      value={externalLocation}
                      onChange={(e) => setExternalLocation(e.target.value)}
                      placeholder="https://... or venue name"
                      className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                      style={inputStyle}
                    />
                  </label>
                ) : (
                  <label className="block space-y-1.5 text-[12px]">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {locationType === 'stage' ? 'Stage channel' : 'Voice channel'}
                    </span>
                    {matchingChannels.length === 0 ? (
                      <p className="text-[12px] py-1.5" style={{ color: 'var(--text-muted)' }}>
                        No {locationType} channels exist yet. Create one in Channel Manager or choose External.
                      </p>
                    ) : (
                      <select
                        value={selectedChannelId}
                        onChange={(e) => setSelectedChannelId(e.target.value)}
                        className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                        style={inputStyle}
                      >
                        {matchingChannels.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    )}
                  </label>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1.5 text-[12px]">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Starts at</span>
                    <input
                      type="datetime-local"
                      value={startsAtLocal}
                      onChange={(e) => setStartsAtLocal(e.target.value)}
                      className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                      style={inputStyle}
                    />
                  </label>
                  <label className="block space-y-1.5 text-[12px]">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Ends at (optional)</span>
                    <input
                      type="datetime-local"
                      value={endsAtLocal}
                      onChange={(e) => setEndsAtLocal(e.target.value)}
                      className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                      style={inputStyle}
                    />
                  </label>
                </div>

                <label className="block space-y-1.5 text-[12px]">
                  <div className="flex justify-between">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Description</span>
                    <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {description.length}/2000
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    maxLength={2000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="What should members know before joining?"
                    className="w-full p-3 rounded-[8px] text-[13px] resize-y"
                    style={inputStyle}
                  />
                </label>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setCreating(false)}
                    className="lc-press h-9 px-3.5 rounded-[8px] text-[13px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface-3)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleCreateEvent()}
                    className="lc-press h-9 px-4 rounded-[8px] inline-flex items-center gap-2 text-[13px] font-semibold cursor-pointer disabled:opacity-60"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    {submitting && <Loader2 size={14} className="animate-spin" />}
                    <span>Publish Event</span>
                  </button>
                </div>
              </div>
            ) : loading ? (
              <div className="space-y-2.5">
                <SkeletonRow />
                <SkeletonRow />
              </div>
            ) : error ? (
              <ErrorRetryCard
                title="Could not load events"
                message={error}
                retrying={retrying}
                onRetry={() => void loadData(true)}
              />
            ) : filteredEvents.length === 0 ? (
              <EmptyState
                icon={<Calendar size={20} strokeWidth={1.75} />}
                title={viewFilter === 'upcoming' ? 'No upcoming events' : 'No past events'}
                description={
                  viewFilter === 'upcoming'
                    ? 'Plan game nights, tournaments, or stage AMAs so members can RSVP.'
                    : 'Completed and canceled events appear here.'
                }
                action={
                  viewFilter === 'upcoming' && canManage ? (
                    <button
                      type="button"
                      onClick={() => setCreating(true)}
                      className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      <CalendarPlus size={14} />
                      <span>Schedule Event</span>
                    </button>
                  ) : undefined
                }
              />
            ) : (
              filteredEvents.map((ev) => {
                const rsvps = rsvpsByEvent[ev.id] ?? [];
                const activeCount = rsvps.filter((r) => r.status !== 'not_going').length;
                const isInterested = Boolean(
                  currentUserId && rsvps.some((r) => r.user_id === currentUserId && r.status !== 'not_going'),
                );
                const creator = ev.creator_id ? creators[ev.creator_id] : undefined;
                const creatorName = creator?.display_name || creator?.username || 'Host';
                const ch = ev.channel_id ? channelMap.get(ev.channel_id) : undefined;
                const badge = STATUS_STYLE[ev.status];
                const canControl = canManage || (Boolean(currentUserId) && ev.creator_id === currentUserId);

                return (
                  <article
                    key={ev.id}
                    className="p-4 rounded-[12px] space-y-2.5"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: `1px solid ${ev.status === 'live' ? 'rgba(35, 165, 89, 0.40)' : 'var(--border-subtle)'}`,
                    }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold"
                            style={{ backgroundColor: badge.bg, color: badge.color }}
                          >
                            {badge.label}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 text-[11.5px]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <Clock size={12} strokeWidth={1.75} />
                            {formatEventWindow(ev.starts_at, ev.ends_at)}
                          </span>
                        </div>
                        <h3 className="text-[15px] font-semibold leading-snug break-words">{ev.title}</h3>
                      </div>

                      <div
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[7px] text-[12px] tabular-nums shrink-0"
                        style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                        title="Interested members"
                      >
                        <Users size={13} strokeWidth={1.75} />
                        <span>{activeCount}</span>
                      </div>
                    </div>

                    {ev.description && (
                      <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words" style={{ color: 'var(--text-secondary)' }}>
                        {ev.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                      <div className="flex flex-wrap items-center gap-3 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                        <span className="inline-flex items-center gap-1.5">
                          {ev.location_type === 'stage' ? (
                            <Radio size={13} strokeWidth={1.75} />
                          ) : ev.location_type === 'voice' ? (
                            <Volume2 size={13} strokeWidth={1.75} />
                          ) : (
                            <MapPin size={13} strokeWidth={1.75} />
                          )}
                          <span>
                            {ev.location_type === 'external'
                              ? ev.external_location || 'External location'
                              : ch?.name || 'Deleted channel'}
                          </span>
                        </span>

                        <span className="inline-flex items-center gap-1.5">
                          <Avatar initials={initialsOf(creatorName)} imageUrl={creator?.avatar_url} color="#4F7DF3" size={18} />
                          <span>{creatorName}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {(ev.status === 'scheduled' || ev.status === 'live') && (
                          <>
                            <button
                              type="button"
                              disabled={Boolean(busyRsvpIds[ev.id]) || !currentUserId}
                              onClick={() => void handleToggleInterested(ev)}
                              className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                              style={{
                                backgroundColor: isInterested ? 'var(--accent)' : 'var(--surface-3)',
                                color: isInterested ? 'var(--accent-ink)' : 'var(--text-primary)',
                                border: `1px solid ${isInterested ? 'transparent' : 'var(--border-default)'}`,
                              }}
                            >
                              <Star size={13} fill={isInterested ? 'currentColor' : 'none'} strokeWidth={1.75} />
                              <span>{isInterested ? 'Interested' : 'Interested?'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={!currentUserId}
                              onClick={() => {
                                const sb = getSupabase();
                                if (!sb || !currentUserId) return;
                                const nowIso = new Date().toISOString();
                                void sb.from('event_attendance').upsert({
                                  event_id: ev.id,
                                  server_id: serverId,
                                  user_id: currentUserId,
                                  rsvp_status: 'checked_in',
                                  joined_at: nowIso,
                                  updated_at: nowIso,
                                }, { onConflict: 'event_id,user_id' });
                              }}
                              className="lc-press inline-flex items-center gap-1 h-8 px-2.5 rounded-[8px] text-[12px] font-medium cursor-pointer disabled:opacity-50"
                              style={{
                                backgroundColor: 'rgba(35, 165, 89, 0.14)',
                                color: 'var(--status-online)',
                              }}
                            >
                              <CheckCircle2 size={13} strokeWidth={1.75} />
                              <span>Check In</span>
                            </button>
                          </>
                        )}

                        {canControl && (
                          <button
                            type="button"
                            title="Export Attendance CSV (formula-safe)"
                            onClick={() => {
                              const sb = getSupabase();
                              if (!sb) return;
                              void sb.from('event_attendance').select('user_id,rsvp_status,joined_at,left_at,total_seconds').eq('event_id', ev.id).then(({ data }) => {
                                const csv = buildSafeCsv(
                                  ['Event', 'User ID', 'Status', 'Joined At', 'Left At', 'Duration'],
                                  (data ?? []).map((r) => [
                                    ev.title,
                                    r.user_id,
                                    r.rsvp_status,
                                    r.joined_at ?? '',
                                    r.left_at ?? '',
                                    formatDurationCompact(Number(r.total_seconds ?? 0)),
                                  ]),
                                );
                                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = `${ev.title.replace(/[^a-zA-Z0-9_-]/g, '_') || 'event'}-attendance.csv`;
                                a.click();
                                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                              });
                            }}
                            className="lc-press inline-flex items-center gap-1 h-8 px-2.5 rounded-[8px] text-[12px] font-medium cursor-pointer"
                            style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                          >
                            <Download size={12} /> CSV
                          </button>
                        )}

                        {canControl && ev.status === 'scheduled' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateStatus(ev, 'live')}
                            className="lc-press h-8 px-2.5 rounded-[8px] text-[12px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'rgba(35, 165, 89, 0.14)',
                              color: 'var(--status-online)',
                            }}
                          >
                            Start
                          </button>
                        )}

                        {canControl && ev.status === 'live' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateStatus(ev, 'completed')}
                            className="lc-press h-8 px-2.5 rounded-[8px] text-[12px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'var(--surface-3)',
                              border: '1px solid var(--border-default)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            End
                          </button>
                        )}

                        {canControl && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(ev)}
                            aria-label={`Delete event ${ev.title}`}
                            className="lc-press w-8 h-8 rounded-[8px] flex items-center justify-center cursor-pointer"
                            style={{
                              backgroundColor: 'rgba(218, 55, 60, 0.12)',
                              color: 'var(--status-dnd)',
                            }}
                          >
                            <Trash2 size={14} strokeWidth={1.75} />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}
        title="Delete event?"
        description={deleteTarget ? `Permanently delete "${deleteTarget.title}" and all RSVPs?` : ''}
        confirmLabel="Delete Event"
        destructive
        onConfirm={handleDeleteEvent}
      />
    </Dialog.Root>
  );
}
