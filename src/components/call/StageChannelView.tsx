// Dedicated Stage Channel View (Speakers Grid, Raised Hands, Audience List, Raise/Lower Hand,
// Invite/Promote/Demote via manage_stage_participant RPC, synced live via Supabase Realtime).
// Zero fake participants; automatically refreshes LiveKit token when local stage role changes.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Hand,
  Loader2,
  LogOut,
  Mic,
  MicOff,
  Radio,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { getSfxSettings, setSfxEventEnabled } from '../../lib/sfx';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import { useVoiceStore, type LiveParticipantTile } from '../../stores/useVoiceStore';
import { Avatar } from '../ui/Avatar';
import { ModVoiceMenu } from './ModVoiceMenu';

interface StageSessionRow {
  id: string;
  server_id: string;
  channel_id: string;
  host_id: string | null;
  topic: string;
  status: 'live' | 'ended';
  started_at: string;
}

interface StageParticipantRow {
  session_id: string;
  server_id: string;
  channel_id: string;
  user_id: string;
  role: 'audience' | 'speaker' | 'moderator';
  hand_raised: boolean;
  hand_raised_at: string | null;
  invited_to_speak: boolean;
  joined_at: string;
}

export interface StageChannelViewProps {
  channelId: string;
  channelName: string;
  serverId: string | null;
  canModerate: boolean;
  inThisCall: boolean;
  liveTiles: LiveParticipantTile[];
  onJoinCall: () => void;
  onWatchStream: (identity: string) => void;
}

export function StageChannelView({
  channelId,
  channelName,
  serverId,
  canModerate,
  inThisCall,
  liveTiles,
  onJoinCall,
  onWatchStream,
}: StageChannelViewProps) {
  const authUserId = useAppStore((s) => s.authUserId);
  const usersById = useAppStore((s) => s.usersById);
  const addToast = useAppStore((s) => s.addToast);
  const setStageRole = useVoiceStore((s) => s.setStageRole);

  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [session, setSession] = useState<StageSessionRow | null>(null);
  const [rows, setRows] = useState<StageParticipantRow[]>([]);
  const [topicDraft, setTopicDraft] = useState('');
  const [requestsOpen, setRequestsOpen] = useState(false);
  const prevSelfStageRoleRef = useRef<'audience' | 'speaker' | 'moderator' | null>(null);
  const joinedRowOnceRef = useRef<string | null>(null);

  const fetchStageState = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(channelId)) {
      setSession(null);
      setRows([]);
      setLoading(false);
      return;
    }

    try {
      const { data: sessRows } = await sb
        .from('stage_sessions')
        .select('id,server_id,channel_id,host_id,topic,status,started_at')
        .eq('channel_id', channelId)
        .eq('status', 'live')
        .limit(1);

      const live = (sessRows && sessRows[0] ? (sessRows[0] as StageSessionRow) : null) ?? null;
      setSession(live);

      if (!live) {
        setRows([]);
        prevSelfStageRoleRef.current = null;
        return;
      }

      const { data: partRows } = await sb
        .from('stage_participants')
        .select('session_id,server_id,channel_id,user_id,role,hand_raised,hand_raised_at,invited_to_speak,joined_at')
        .eq('session_id', live.id)
        .order('joined_at', { ascending: true });

      const list = (partRows ?? []) as StageParticipantRow[];
      setRows(list);

      // Sync local stage role & refresh LiveKit JWT automatically on promotion/demotion
      if (authUserId) {
        const selfRow = list.find((r) => r.user_id === authUserId);
        const nextRole: 'audience' | 'speaker' | 'moderator' | null = selfRow?.role ?? (canModerate ? 'moderator' : 'audience');
        const mappedVoiceRole = nextRole === 'speaker' || nextRole === 'moderator' ? 'speaker' : 'audience';
        setStageRole(mappedVoiceRole);

        const prevRole = prevSelfStageRoleRef.current;
        prevSelfStageRoleRef.current = nextRole;

        if (prevRole && nextRole && prevRole !== nextRole && inThisCall) {
          const wasSpeaker = prevRole === 'speaker' || prevRole === 'moderator';
          const isSpeakerNow = nextRole === 'speaker' || nextRole === 'moderator';
          if (wasSpeaker !== isSpeakerNow) {
            addToast(
              isSpeakerNow
                ? 'You were promoted to Speaker — refreshing voice connection…'
                : 'You moved to the Audience — switching to listen-only.',
            );
            useVoiceStore.getState().triggerRetry();
          }
        }
      }
    } catch {
      // Keep UI calm if stage query fails transiently.
    } finally {
      setLoading(false);
    }
  }, [channelId, authUserId, canModerate, inThisCall, setStageRole, addToast]);

  // Initial load + Realtime subscription
  useEffect(() => {
    setLoading(true);
    joinedRowOnceRef.current = null;
    void fetchStageState();

    const sb = getSupabase();
    if (!sb || !isUuid(channelId)) return;

    const ch = sb
      .channel(`stage:${channelId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stage_sessions', filter: `channel_id=eq.${channelId}` },
        () => void fetchStageState(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stage_participants', filter: `channel_id=eq.${channelId}` },
        () => void fetchStageState(),
      )
      .subscribe();

    return () => {
      void sb.removeChannel(ch);
    };
  }, [channelId, fetchStageState]);

  // Ensure local user appears in stage_participants when joining a live stage session
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !inThisCall || !session || !authUserId || !serverId || !isUuid(channelId)) return;
    if (joinedRowOnceRef.current === session.id) return;
    if (rows.some((r) => r.user_id === authUserId)) {
      joinedRowOnceRef.current = session.id;
      return;
    }

    joinedRowOnceRef.current = session.id;
    const role: 'audience' | 'moderator' = canModerate ? 'moderator' : 'audience';
    void sb
      .from('stage_participants')
      .upsert(
        {
          session_id: session.id,
          server_id: serverId,
          channel_id: channelId,
          user_id: authUserId,
          role,
        },
        { onConflict: 'session_id,user_id', ignoreDuplicates: true },
      )
      .then(() => void fetchStageState());
  }, [inThisCall, session, authUserId, serverId, channelId, canModerate, rows, fetchStageState]);

  const callStageRpc = async (
    targetUserId: string,
    action: 'raise_hand' | 'lower_hand' | 'invite' | 'promote' | 'demote',
    successLabel: string,
  ) => {
    const sb = getSupabase();
    if (!sb || !isUuid(channelId) || !isUuid(targetUserId)) {
      addToast('Sign in on a live stage channel first.');
      return;
    }
    const key = `${action}:${targetUserId}`;
    setBusyKey(key);
    try {
      const { data, error } = await sb.rpc('manage_stage_participant', {
        p_channel_id: channelId,
        p_target_user_id: targetUserId,
        p_action: action,
      });
      if (error || data !== true) {
        addToast(error?.message || `Stage action (${action}) failed.`);
        return;
      }
      addToast(successLabel);
      await fetchStageState();
    } finally {
      setBusyKey(null);
    }
  };

  const handleAcceptInvite = async () => {
    const sb = getSupabase();
    if (!sb || !session || !authUserId) return;
    setBusyKey(`accept:${authUserId}`);
    try {
      const { error } = await sb
        .from('stage_participants')
        .update({ role: 'speaker', hand_raised: false, hand_raised_at: null, invited_to_speak: false })
        .eq('session_id', session.id)
        .eq('user_id', authUserId);
      if (error) {
        addToast(error.message || 'Could not accept speaker invite.');
        return;
      }
      addToast('You are now a Speaker!');
      await fetchStageState();
    } finally {
      setBusyKey(null);
    }
  };

  const handleStartStage = async () => {
    const sb = getSupabase();
    if (!sb || !authUserId || !serverId || !isUuid(channelId)) return;
    setBusyKey('start_stage');
    try {
      const { data: created, error } = await sb
        .from('stage_sessions')
        .insert({
          server_id: serverId,
          channel_id: channelId,
          host_id: authUserId,
          topic: topicDraft.trim() || channelName,
          status: 'live',
        })
        .select('id')
        .single();
      if (error || !created?.id) {
        addToast(error?.message || 'Could not start stage session.');
        return;
      }
      await sb.from('stage_participants').upsert({
        session_id: created.id as string,
        server_id: serverId,
        channel_id: channelId,
        user_id: authUserId,
        role: 'moderator',
      });
      setTopicDraft('');
      addToast('Stage session is now live.');
      await fetchStageState();
    } finally {
      setBusyKey(null);
    }
  };

  const handleEndStage = async () => {
    const sb = getSupabase();
    if (!sb || !session) return;
    setBusyKey('end_stage');
    try {
      const { error } = await sb
        .from('stage_sessions')
        .update({ status: 'ended', ended_at: new Date().toISOString() })
        .eq('id', session.id);
      if (error) {
        addToast(error.message || 'Could not end stage session.');
        return;
      }
      addToast('Stage session ended.');
      await fetchStageState();
    } finally {
      setBusyKey(null);
    }
  };

  const liveByIdentity = useMemo(() => {
    const m = new Map<string, LiveParticipantTile>();
    for (const t of liveTiles) m.set(t.identity, t);
    return m;
  }, [liveTiles]);

  const selfRow = authUserId ? rows.find((r) => r.user_id === authUserId) ?? null : null;
  const selfIsSpeaker = selfRow ? selfRow.role === 'speaker' || selfRow.role === 'moderator' : canModerate;
  const selfHandRaised = Boolean(selfRow?.hand_raised);
  const selfInvited = Boolean(selfRow?.invited_to_speak && selfRow.role === 'audience');

  // Ensure audience always stays muted by default while listening on Stage
  useEffect(() => {
    if (!inThisCall || canModerate || selfIsSpeaker) return;
    setStageRole('audience');
    const st = useAppStore.getState();
    if (st.activeCall && st.activeCall.channelId === channelId && !st.activeCall.muted) {
      useAppStore.setState({ activeCall: { ...st.activeCall, muted: true } });
    }
  }, [inThisCall, canModerate, selfIsSpeaker, channelId, setStageRole]);

  const handleJoinAudience = () => {
    onJoinCall();
    if (!canModerate) {
      setStageRole('audience');
      const st = useAppStore.getState();
      if (st.activeCall) {
        useAppStore.setState({ activeCall: { ...st.activeCall, muted: true } });
      }
    }
  };

  // Exit Quietly: leave stage immediately with ZERO disconnect chime
  const handleExitQuietly = () => {
    const sb = getSupabase();
    if (sb && session && authUserId && isUuid(session.id)) {
      void sb
        .from('stage_participants')
        .delete()
        .eq('session_id', session.id)
        .eq('user_id', authUserId);
    }
    const prevLeaveEnabled = getSfxSettings().enabledEvents.vc_leave;
    if (prevLeaveEnabled) {
      setSfxEventEnabled('vc_leave', false);
    }
    useAppStore.getState().leaveCall();
    addToast('Left stage quietly.');
    if (prevLeaveEnabled) {
      window.setTimeout(() => {
        setSfxEventEnabled('vc_leave', true);
      }, 300);
    }
  };

  const speakers = useMemo(
    () => rows.filter((r) => r.role === 'speaker' || r.role === 'moderator'),
    [rows],
  );
  const raisedHands = useMemo(
    () =>
      rows
        .filter((r) => r.role === 'audience' && r.hand_raised)
        .sort((a, b) => (a.hand_raised_at || '').localeCompare(b.hand_raised_at || '')),
    [rows],
  );
  const audience = useMemo(
    () => rows.filter((r) => r.role === 'audience' && !r.hand_raised),
    [rows],
  );

  const labelFor = (uid: string) => {
    const live = liveByIdentity.get(uid);
    const prof = usersById[uid];
    return prof?.serverNickname || prof?.displayName || live?.name || 'Member';
  };

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
        <Loader2 size={22} className="animate-spin" style={{ color: 'var(--accent)' }} />
        <span>Loading stage…</span>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto lc-scroll p-5 space-y-6">
      {/* Stage Session Header Card */}
      <div
        className="rounded-[12px] p-4 flex flex-wrap items-center justify-between gap-4"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <Radio
              size={15}
              strokeWidth={1.9}
              style={{ color: session ? 'var(--status-online)' : 'var(--text-muted)' }}
            />
            <span
              className="text-[11px] font-bold uppercase tracking-[0.06em]"
              style={{ color: session ? 'var(--status-online)' : 'var(--text-muted)' }}
            >
              {session ? 'Stage Live' : 'Stage Offline'}
            </span>
          </div>
          <h2 className="text-[16px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
            {session?.topic || channelName}
          </h2>
          <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
            {session
              ? `${speakers.length} speaking · ${raisedHands.length + audience.length} listening`
              : canModerate
                ? 'Start a stage session to let members join the audience and raise their hand to speak.'
                : 'No live stage session is running right now. Moderators can start one anytime.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!inThisCall && (
            <button
              type="button"
              onClick={handleJoinAudience}
              className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Join Audience
            </button>
          )}

          {session && canModerate && (
            <button
              type="button"
              onClick={() => setRequestsOpen((o) => !o)}
              aria-pressed={requestsOpen}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-[13px] font-medium cursor-pointer"
              style={{
                backgroundColor: requestsOpen ? 'var(--accent-soft)' : 'var(--surface-3)',
                color: requestsOpen ? 'var(--accent)' : 'var(--text-primary)',
                border: `1px solid ${requestsOpen ? 'var(--accent)' : 'var(--border-default)'}`,
              }}
            >
              <Hand size={15} strokeWidth={1.75} />
              <span>{requestsOpen ? 'Hide Requests' : 'Show Requests'}</span>
              {raisedHands.length > 0 && (
                <span
                  className="min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-bold flex items-center justify-center tabular-nums"
                  style={{ backgroundColor: 'var(--status-idle)', color: '#111317' }}
                >
                  {raisedHands.length}
                </span>
              )}
            </button>
          )}

          {inThisCall && (
            <button
              type="button"
              onClick={handleExitQuietly}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-[13px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
              style={{
                backgroundColor: 'var(--surface-3)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border-default)',
              }}
            >
              <LogOut size={14} strokeWidth={1.75} />
              <span>Exit Quietly</span>
            </button>
          )}

          {session && !canModerate && !selfIsSpeaker && authUserId && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                void callStageRpc(
                  authUserId,
                  selfHandRaised ? 'lower_hand' : 'raise_hand',
                  selfHandRaised ? 'Hand lowered.' : 'Hand raised — moderators have been notified.',
                )
              }
              className="lc-press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-[13px] font-medium cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: selfHandRaised ? 'var(--accent-soft)' : 'var(--surface-3)',
                color: selfHandRaised ? 'var(--accent)' : 'var(--text-primary)',
                border: `1px solid ${selfHandRaised ? 'var(--accent)' : 'var(--border-default)'}`,
              }}
            >
              <Hand size={15} strokeWidth={1.75} />
              <span>{selfHandRaised ? 'Lower Hand' : 'Raise Hand'}</span>
            </button>
          )}

          {session && selfIsSpeaker && !canModerate && authUserId && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void callStageRpc(authUserId, 'demote', 'Moved back to audience.')}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-[13px] font-medium cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--surface-3)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-default)',
              }}
            >
              <ArrowDownToLine size={15} strokeWidth={1.75} />
              <span>Move to Audience</span>
            </button>
          )}

          {!session && canModerate && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={topicDraft}
                onChange={(e) => setTopicDraft(e.target.value)}
                placeholder="Stage topic…"
                maxLength={120}
                className="h-9 w-48 px-3 rounded-[8px] text-[12.5px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                style={{
                  backgroundColor: 'var(--surface-1)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-default)',
                }}
              />
              <button
                type="button"
                disabled={busyKey === 'start_stage'}
                onClick={() => void handleStartStage()}
                className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                Start Stage
              </button>
            </div>
          )}

          {session && canModerate && (
            <button
              type="button"
              disabled={busyKey === 'end_stage'}
              onClick={() => void handleEndStage()}
              className="lc-press h-9 px-3.5 rounded-[8px] text-[13px] font-semibold text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--status-dnd)' }}
            >
              End Stage
            </button>
          )}
        </div>
      </div>

      {/* Invite Banner for current user */}
      {session && selfInvited && (
        <div
          className="rounded-[10px] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{ backgroundColor: 'var(--accent-soft)', border: '1px solid var(--accent)' }}
        >
          <div className="flex items-center gap-2 text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
            <Sparkles size={15} style={{ color: 'var(--accent)' }} />
            <span>A moderator invited you to speak on stage.</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void handleAcceptInvite()}
              className="lc-press h-8 px-3.5 rounded-[7px] text-[12.5px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Accept &amp; Speak
            </button>
          </div>
        </div>
      )}

      {/* Speakers Grid */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Mic size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
          <h3 className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
            Speakers ({speakers.length})
          </h3>
        </div>

        {speakers.length === 0 ? (
          <div
            className="rounded-[12px] p-6 text-center text-[13px]"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            No active speakers on stage yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {speakers.map((sp) => {
              const live = liveByIdentity.get(sp.user_id);
              const prof = usersById[sp.user_id];
              const name = labelFor(sp.user_id);
              const speaking = Boolean(live?.isSpeaking);
              const muted = live ? live.isMuted : false;
              const isSelf = sp.user_id === authUserId;
              return (
                <ModVoiceMenu
                  key={sp.user_id}
                  asContextMenu
                  userId={sp.user_id}
                  displayName={name}
                  currentChannelId={channelId}
                  canModerate={canModerate}
                  isSelf={isSelf}
                >
                  <div
                    className="relative rounded-[12px] p-5 flex flex-col items-center gap-3 transition-colors"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      border: speaking ? '2px solid var(--status-online)' : '1px solid var(--border-default)',
                    }}
                  >
                    <Avatar
                      initials={prof?.initials || name.slice(0, 2).toUpperCase()}
                      imageUrl={prof?.avatarUrl}
                      color={prof?.avatarColor || '#4F7DF3'}
                      size={68}
                      speaking={speaking}
                      frame={prof?.avatarFrame}
                      ringBg="var(--surface-2)"
                    />

                    <div className="text-center min-w-0 w-full space-y-1">
                      <div
                        className="text-[13.5px] font-semibold truncate"
                        style={{ color: speaking ? '#FFFFFF' : 'var(--text-primary)' }}
                      >
                        {name}
                        {isSelf ? ' (You)' : ''}
                      </div>
                      <div className="flex items-center justify-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <span
                          className="px-1.5 py-0.5 rounded uppercase font-semibold tracking-wider text-[10px]"
                          style={{
                            backgroundColor: sp.role === 'moderator' ? 'var(--accent-soft)' : 'var(--surface-3)',
                            color: sp.role === 'moderator' ? 'var(--accent)' : 'var(--text-secondary)',
                          }}
                        >
                          {sp.role === 'moderator' ? 'Mod' : 'Speaker'}
                        </span>
                        {muted && <MicOff size={12} style={{ color: 'var(--status-dnd)' }} />}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {live?.isScreenSharing && live.screenTrack && (
                        <button
                          type="button"
                          onClick={() => onWatchStream(sp.user_id)}
                          className="lc-press h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold text-white cursor-pointer"
                          style={{ backgroundColor: 'var(--status-dnd)' }}
                        >
                          Watch Stream
                        </button>
                      )}
                      {canModerate && !isSelf && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void callStageRpc(sp.user_id, 'demote', `Moved ${name} to audience.`)}
                          className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                          style={{
                            backgroundColor: 'var(--surface-3)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--border-subtle)',
                          }}
                        >
                          <ArrowDownToLine size={12} />
                          <span>Move to Audience</span>
                        </button>
                      )}
                    </div>
                  </div>
                </ModVoiceMenu>
              );
            })}
          </div>
        )}
      </section>

      {/* Raised Hands / Requests Queue (toggled by Mods via "Show Requests") */}
      {((canModerate && requestsOpen) || (!canModerate && raisedHands.length > 0)) && (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2">
            <Hand size={14} strokeWidth={1.75} style={{ color: 'var(--status-idle)' }} />
            <h3 className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
              Speaker Requests ({raisedHands.length})
            </h3>
          </div>

          {raisedHands.length === 0 ? (
            <div
              className="rounded-[10px] p-4 text-center text-[12.5px]"
              style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
            >
              No speaker requests right now.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {raisedHands.map((rh) => {
                const prof = usersById[rh.user_id];
                const name = labelFor(rh.user_id);
                const isSelf = rh.user_id === authUserId;
                return (
                  <div
                    key={rh.user_id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-[10px]"
                    style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        initials={prof?.initials || name.slice(0, 2).toUpperCase()}
                        imageUrl={prof?.avatarUrl}
                        color={prof?.avatarColor || '#4F7DF3'}
                        size={32}
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                          {name}
                          {isSelf ? ' (You)' : ''}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--status-idle)' }}>
                          {rh.invited_to_speak ? 'Invited to speak' : 'Requested to speak'}
                        </div>
                      </div>
                    </div>

                    {canModerate && !isSelf && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!rh.invited_to_speak && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void callStageRpc(rh.user_id, 'invite', `Invited ${name} to speak.`)}
                            className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'var(--surface-3)',
                              color: 'var(--text-primary)',
                              border: '1px solid var(--border-default)',
                            }}
                          >
                            <UserCheck size={12} />
                            <span>Invite to Speak</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void callStageRpc(rh.user_id, 'promote', `Promoted ${name} to Speaker.`)}
                          className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold cursor-pointer"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          <ArrowUpFromLine size={12} />
                          <span>Promote</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void callStageRpc(rh.user_id, 'lower_hand', `Lowered ${name}'s hand.`)}
                          className="lc-press h-7 px-2 rounded-[6px] text-[11px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Audience List */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Users size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
          <h3 className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
            Audience ({audience.length})
          </h3>
        </div>

        {audience.length === 0 ? (
          <div className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            No listeners in the audience yet.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {audience.map((aud) => {
              const prof = usersById[aud.user_id];
              const name = labelFor(aud.user_id);
              const isSelf = aud.user_id === authUserId;
              return (
                <ModVoiceMenu
                  key={aud.user_id}
                  asContextMenu
                  userId={aud.user_id}
                  displayName={name}
                  currentChannelId={channelId}
                  canModerate={canModerate}
                  isSelf={isSelf}
                >
                  <div
                    className="group rounded-[10px] p-3 flex flex-col items-center gap-2 text-center"
                    style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                  >
                    <Avatar
                      initials={prof?.initials || name.slice(0, 2).toUpperCase()}
                      imageUrl={prof?.avatarUrl}
                      color={prof?.avatarColor || '#4F7DF3'}
                      size={42}
                    />
                    <div className="w-full min-w-0">
                      <div className="text-[12.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                        {name}
                        {isSelf ? ' (You)' : ''}
                      </div>
                      {aud.invited_to_speak && (
                        <div className="text-[10.5px] font-medium" style={{ color: 'var(--accent)' }}>
                          Invited
                        </div>
                      )}
                    </div>
                    {canModerate && !isSelf && (
                      <div className="flex items-center gap-1 pt-0.5">
                        {!aud.invited_to_speak && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void callStageRpc(aud.user_id, 'invite', `Invited ${name} to speak.`)}
                            className="lc-press h-6 px-2 rounded text-[11px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                            style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                          >
                            Invite to Speak
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void callStageRpc(aud.user_id, 'promote', `Promoted ${name} to Speaker.`)}
                          className="lc-press h-6 px-2 rounded text-[11px] font-semibold cursor-pointer"
                          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          Promote
                        </button>
                      </div>
                    )}
                  </div>
                </ModVoiceMenu>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
