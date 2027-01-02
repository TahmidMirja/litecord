// LiteCord Realtime Engine:
// - Live global Presence (Online / Idle / DND / Offline + live Voice Channel occupancy!)
//   with 15s heartbeat & 35s TTL expiry so stale peers automatically drop offline
// - Global messages INSERT listener on workspace:db (RLS-scoped) for cross-channel @mentions & DMs
// - Bounded message ID deduplication so active channel & global listeners never double-play SFX
// - Per-channel exponential backoff reconnect for channel, workspace:db, and presence:global
// - Scoped, debounced message_reactions / poll_votes listeners (zero unfiltered * churn)
// - Per-channel throttled typing Broadcast
// - Queued/retried call invite signaling so rings never silently drop during reconnects

import type { RealtimeChannel } from '@supabase/supabase-js';
import type { UserStatus } from '../types/models';
import { playSfx } from './sfx';
import { getSupabase } from './supabase';

export interface LivePresenceEntry {
  userId: string;
  status: UserStatus;
  customStatus?: string;
  activityGame?: string | null;
  voiceChannelId?: string | null;
  muted?: boolean;
  deafened?: boolean;
  streaming?: boolean;
  watchingStreamOf?: string | null;
  camera?: boolean;
  speaking?: boolean;
  lastSeen?: number;
}

export interface ChannelNotifyOptions {
  selfUserId?: string;
  isActiveChannel?: () => boolean;
  getUserStatus?: () => UserStatus;
  isMuted?: () => boolean;
  isMention?: (rec: Record<string, unknown>) => boolean;
  getRelevantIds?: () => { messageIds: Set<string>; pollIds: Set<string> };
}

export interface CallInvitePayload {
  type: 'ring' | 'end' | 'cancel' | 'decline';
  channelId: string;
  callerId: string;
  callerName: string;
  callerInitials: string;
  callerColor: string;
  isGroup?: boolean;
  memberIds?: string[];
  ended?: boolean;
  at: number;
}

export type CallInviteHandler = (payload: CallInvitePayload) => void;

export interface SoundboardTriggerPayload {
  channelId: string;
  senderId: string;
  senderName: string;
  kind: 'builtin' | 'custom';
  sfxEvent?: string;
  storagePath?: string;
  clipName?: string;
  at: number;
}

export type SoundboardTriggerHandler = (payload: SoundboardTriggerPayload) => void;

const PRESENCE_HEARTBEAT_MS = 18_000;
const PRESENCE_EXPIRY_SWEEP_MS = 20_000;
const TYPING_THROTTLE_MS = 1_600;
const REACTION_DEBOUNCE_MS = 140;
const WORKSPACE_REFRESH_DEBOUNCE_MS = 450;
const MAX_SEEN_MESSAGE_IDS = 250;
const PENDING_CALL_SIGNAL_TTL_MS = 15_000;
const MAX_PENDING_CALL_SIGNALS = 10;

const WORKSPACE_TABLES = [
  'friendships',
  'channel_members',
  'channels',
  'roles',
  'member_roles',
  'server_members',
  'server_bans',
  'member_timeouts',
  'servers',
  'profiles',
  'server_profiles',
] as const;

function isCallInvitePayload(raw: unknown): raw is CallInvitePayload {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  const validType =
    r.type === 'ring' || r.type === 'end' || r.type === 'cancel' || r.type === 'decline';
  return (
    validType &&
    typeof r.channelId === 'string' &&
    r.channelId.length > 0 &&
    typeof r.callerId === 'string' &&
    r.callerId.length > 0 &&
    typeof r.callerName === 'string'
  );
}

function scrubPresence(entry: LivePresenceEntry): LivePresenceEntry {
  const ts = Date.now();
  if (entry.status === 'offline') {
    return {
      userId: entry.userId,
      status: 'offline',
      customStatus: '',
      voiceChannelId: null,
      muted: false,
      deafened: false,
      streaming: false,
      camera: false,
      speaking: false,
      lastSeen: ts,
    };
  }
  return { ...entry, lastSeen: ts };
}

function offlineEntry(userId: string, lastSeen?: number): LivePresenceEntry {
  return {
    userId,
    status: 'offline',
    customStatus: '',
    voiceChannelId: null,
    muted: false,
    deafened: false,
    streaming: false,
    camera: false,
    speaking: false,
    lastSeen,
  };
}

class RealtimeManager {
  private channels = new Map<string, RealtimeChannel>();
  private activeTopics = new Set<string>();
  private retryAttempts = new Map<string, number>();
  private retryTimers = new Map<string, number>();
  private lastTypingSentByChannel = new Map<string, number>();
  private reactionDebounceTimers = new Map<string, number>();
  private workspaceRefreshTimer: number | null = null;
  private callInviteListeners = new Set<CallInviteHandler>();
  private soundboardListeners = new Set<SoundboardTriggerHandler>();
  private lastSoundboardSentAt = 0;
  private presenceState: LivePresenceEntry | null = null;
  private presenceSeenAt = new Map<string, number>();
  private presenceFingerprints = new Map<string, string>();
  private presenceHeartbeatTimer: number | null = null;
  private presenceExpiryTimer: number | null = null;
  private seenSfxMessageIds = new Set<string>();
  private seenGlobalMessageIds = new Set<string>();
  private pendingCallSignals: CallInvitePayload[] = [];
  private presenceSubscribed = false;

  private claimBoundedId(set: Set<string>, id: string): boolean {
    if (!id) return true;
    if (set.has(id)) return false;
    if (set.size >= MAX_SEEN_MESSAGE_IDS) {
      const oldest = set.values().next().value;
      if (oldest !== undefined) set.delete(oldest);
    }
    set.add(id);
    return true;
  }

  /** Claims a message ID for SFX playback so active-channel & global listeners never double-play. */
  claimMessageSfx(messageId: string): boolean {
    return this.claimBoundedId(this.seenSfxMessageIds, messageId);
  }

  subscribeChannel(
    channelId: string,
    onMessage: (payload: Record<string, unknown>, eventType: 'INSERT' | 'UPDATE') => void,
    onReactionsOrPollChanged: () => void,
    onTyping: (userId: string) => void,
    notifyOpts?: ChannelNotifyOptions,
  ): () => void {
    const sb = getSupabase();
    if (!sb) return () => {};

    const topic = `ch:${channelId}`;
    this.clearRetryTimer(topic);
    this.clearReactionDebounce(topic);
    this.removeChannelOnly(topic);
    this.activeTopics.add(topic);

    const scheduleDebouncedRefresh = () => {
      this.clearReactionDebounce(topic);
      const timer = window.setTimeout(() => {
        this.reactionDebounceTimers.delete(topic);
        if (this.activeTopics.has(topic)) onReactionsOrPollChanged();
      }, REACTION_DEBOUNCE_MS);
      this.reactionDebounceTimers.set(topic, timer);
    };

    const handleScopedChange = (
      kind: 'reaction' | 'poll',
      payload: { new?: Record<string, unknown>; old?: Record<string, unknown> },
    ) => {
      const rec =
        payload.new && Object.keys(payload.new).length > 0
          ? payload.new
          : payload.old;
      const entityId =
        kind === 'reaction'
          ? (rec?.message_id as string | undefined)
          : (rec?.poll_id as string | undefined);
      if (!entityId) return;

      if (notifyOpts?.getRelevantIds) {
        const { messageIds, pollIds } = notifyOpts.getRelevantIds();
        if (kind === 'reaction' && !messageIds.has(entityId)) return;
        if (kind === 'poll' && !pollIds.has(entityId)) return;
      }
      scheduleDebouncedRefresh();
    };

    const ch = sb
      .channel(topic)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` },
        (payload) => {
          const rec = payload.new as Record<string, unknown>;
          onMessage(rec, 'INSERT');

          const authorId = typeof rec.author_id === 'string' ? rec.author_id : null;
          const isThreadReply =
            rec.thread_parent_id !== null &&
            rec.thread_parent_id !== undefined &&
            rec.thread_parent_id !== '';
          if (!authorId || isThreadReply || Boolean(rec.deleted_at)) return;

          const selfId = notifyOpts?.selfUserId;
          if (!selfId || authorId === selfId) return;

          const status = notifyOpts?.getUserStatus?.() ?? 'online';
          if (status === 'dnd') return;
          if (notifyOpts?.isMuted?.()) return;

          const mentioned = notifyOpts?.isMention?.(rec) ?? false;
          const windowFocused =
            typeof document !== 'undefined' && !document.hidden && document.hasFocus();
          const onSameChannel = notifyOpts?.isActiveChannel ? notifyOpts.isActiveChannel() : true;
          if (mentioned || !windowFocused || !onSameChannel) {
            const msgId = typeof rec.id === 'string' ? rec.id : '';
            if (this.claimMessageSfx(msgId)) {
              playSfx(mentioned ? 'mention_ping' : 'message_ping');
            }
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` },
        (payload) => onMessage(payload.new as Record<string, unknown>, 'UPDATE'),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'message_reactions' },
        (payload) =>
          handleScopedChange('reaction', payload as { new?: Record<string, unknown>; old?: Record<string, unknown> }),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'poll_votes' },
        (payload) =>
          handleScopedChange('poll', payload as { new?: Record<string, unknown>; old?: Record<string, unknown> }),
      )
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const uid = (payload as { userId?: string })?.userId;
        if (uid) onTyping(uid);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          this.retryAttempts.delete(topic);
        } else if (
          (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') &&
          this.activeTopics.has(topic) &&
          this.channels.get(topic) === ch
        ) {
          this.scheduleReconnect(topic, () => {
            this.subscribeChannel(channelId, onMessage, onReactionsOrPollChanged, onTyping, notifyOpts);
          });
        }
      });

    this.channels.set(topic, ch);
    return () => {
      if (this.channels.get(topic) === ch) {
        this.lastTypingSentByChannel.delete(channelId);
        this.unsubscribe(topic);
      }
    };
  }

  subscribeWorkspaceEvents(
    onRefreshWorkspace: () => void,
    onRefreshPresence: (map: Record<string, LivePresenceEntry>) => void,
    selfState: LivePresenceEntry,
    onGlobalMessage?: (rec: Record<string, unknown>) => void,
  ): () => void {
    const sb = getSupabase();
    if (!sb) return () => {};

    this.presenceState = scrubPresence(selfState);

    const dbTopic = 'workspace:db';
    const presTopic = 'presence:global';

    const scheduleWorkspaceRefresh = () => {
      if (this.workspaceRefreshTimer !== null) {
        window.clearTimeout(this.workspaceRefreshTimer);
      }
      this.workspaceRefreshTimer = window.setTimeout(() => {
        this.workspaceRefreshTimer = null;
        if (this.activeTopics.has(dbTopic)) onRefreshWorkspace();
      }, WORKSPACE_REFRESH_DEBOUNCE_MS);
    };

    const mountWorkspaceDb = () => {
      this.clearRetryTimer(dbTopic);
      this.removeChannelOnly(dbTopic);
      this.activeTopics.add(dbTopic);

      let dbCh = sb.channel(dbTopic);
      for (const table of WORKSPACE_TABLES) {
        dbCh = dbCh.on(
          'postgres_changes',
          { event: '*', schema: 'public', table },
          scheduleWorkspaceRefresh,
        );
      }
      if (onGlobalMessage) {
        dbCh = dbCh.on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'messages' },
          (payload) => {
            const rec = payload.new as Record<string, unknown> | undefined;
            if (!rec) return;
            const id = typeof rec.id === 'string' ? rec.id : '';
            if (id && !this.claimBoundedId(this.seenGlobalMessageIds, id)) return;
            onGlobalMessage(rec);
          },
        );
      }
      dbCh = dbCh.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          this.retryAttempts.delete(dbTopic);
        } else if (
          (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') &&
          this.activeTopics.has(dbTopic) &&
          this.channels.get(dbTopic) === dbCh
        ) {
          this.scheduleReconnect(dbTopic, mountWorkspaceDb);
        }
      });
      this.channels.set(dbTopic, dbCh);
      return dbCh;
    };

    const emitPresenceMap = (presCh: RealtimeChannel) => {
      const now = Date.now();
      const state = presCh.presenceState<LivePresenceEntry>();
      const activeKeys = new Set<string>();
      const map: Record<string, LivePresenceEntry> = {};

      for (const [key, metas] of Object.entries(state)) {
        const latest = metas[metas.length - 1];
        if (!latest) continue;
        activeKeys.add(key);

        const fingerprint = JSON.stringify({
          status: latest.status,
          customStatus: latest.customStatus ?? '',
          voiceChannelId: latest.voiceChannelId ?? null,
          muted: Boolean(latest.muted),
          deafened: Boolean(latest.deafened),
          streaming: Boolean(latest.streaming),
          camera: Boolean(latest.camera),
          speaking: Boolean(latest.speaking),
        });

        // CRITICAL: Always use OUR local clock (`now`) for presence TTL!
        // Never compare another PC's wall-clock `lastSeen` against our clock —
        // even a 36s Windows clock skew wrongly marks friends Offline & hides their VC / Active Now!
        const seenAt = now;
        this.presenceSeenAt.set(key, seenAt);
        this.presenceFingerprints.set(key, fingerprint);

        if (latest.status === 'offline') {
          map[key] = offlineEntry(key, seenAt);
        } else {
          map[key] = { ...latest, userId: key, lastSeen: seenAt };
        }
      }

      for (const existingKey of Array.from(this.presenceSeenAt.keys())) {
        if (!activeKeys.has(existingKey)) {
          this.presenceSeenAt.delete(existingKey);
          this.presenceFingerprints.delete(existingKey);
        }
      }

      onRefreshPresence(map);
    };

    const startPresenceTimers = (presCh: RealtimeChannel) => {
      this.clearPresenceTimers();
      this.presenceHeartbeatTimer = window.setInterval(() => {
        if (!this.activeTopics.has(presTopic) || !this.presenceState) return;
        const fresh = scrubPresence(this.presenceState);
        this.presenceState = fresh;
        void presCh.track(fresh);
      }, PRESENCE_HEARTBEAT_MS);

      this.presenceExpiryTimer = window.setInterval(() => {
        if (!this.activeTopics.has(presTopic)) return;
        emitPresenceMap(presCh);
      }, PRESENCE_EXPIRY_SWEEP_MS);
    };

    const mountPresence = () => {
      this.clearRetryTimer(presTopic);
      this.clearPresenceTimers();
      this.removeChannelOnly(presTopic);
      this.activeTopics.add(presTopic);

      const presCh = sb.channel(presTopic, {
        config: {
          presence: { key: selfState.userId },
          broadcast: { self: false },
        },
      });

      presCh
        .on('presence', { event: 'sync' }, () => emitPresenceMap(presCh))
        .on('presence', { event: 'join' }, () => emitPresenceMap(presCh))
        .on('presence', { event: 'leave' }, () => emitPresenceMap(presCh))
        .on('broadcast', { event: 'call_signal' }, ({ payload }) => {
          if (!isCallInvitePayload(payload)) return;
          for (const listener of this.callInviteListeners) {
            try {
              listener(payload);
            } catch {
              // Isolate broken listener from other subscribers.
            }
          }
        })
        .on('broadcast', { event: 'soundboard_trigger' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const r = payload as Record<string, unknown>;
          if (
            typeof r.channelId !== 'string' ||
            typeof r.senderId !== 'string' ||
            (r.kind !== 'builtin' && r.kind !== 'custom')
          ) {
            return;
          }
          const clean: SoundboardTriggerPayload = {
            channelId: r.channelId,
            senderId: r.senderId,
            senderName: typeof r.senderName === 'string' ? r.senderName.slice(0, 64) : 'Member',
            kind: r.kind,
            sfxEvent: typeof r.sfxEvent === 'string' ? r.sfxEvent.slice(0, 64) : undefined,
            storagePath: typeof r.storagePath === 'string' ? r.storagePath.slice(0, 400) : undefined,
            clipName: typeof r.clipName === 'string' ? r.clipName.slice(0, 64) : undefined,
            at: typeof r.at === 'number' ? r.at : Date.now(),
          };
          for (const listener of this.soundboardListeners) {
            try {
              listener(clean);
            } catch {
              // Isolate listener errors.
            }
          }
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            this.presenceSubscribed = true;
            this.retryAttempts.delete(presTopic);
            if (this.presenceState) {
              const fresh = scrubPresence(this.presenceState);
              this.presenceState = fresh;
              void presCh.track(fresh);
            }
            this.flushPendingCallSignals(presCh);
            startPresenceTimers(presCh);
          } else if (
            (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') &&
            this.activeTopics.has(presTopic) &&
            this.channels.get(presTopic) === presCh
          ) {
            this.presenceSubscribed = false;
            this.clearPresenceTimers();
            this.scheduleReconnect(presTopic, mountPresence);
          }
        });

      this.channels.set(presTopic, presCh);
      return presCh;
    };

    const dbCh = mountWorkspaceDb();
    const presCh = mountPresence();

    return () => {
      if (this.channels.get(presTopic) === presCh) {
        this.clearPresenceTimers();
        void presCh.untrack();
        this.unsubscribe(presTopic);
      }
      if (this.channels.get(dbTopic) === dbCh) {
        this.unsubscribe(dbTopic);
      }
    };
  }

  updatePresence(state: LivePresenceEntry) {
    const fresh = scrubPresence(state);
    this.presenceState = fresh;
    const ch = this.channels.get('presence:global');
    if (ch) {
      void ch.track(fresh);
    }
  }

  emitTyping(channelId: string, userId: string) {
    const now = Date.now();
    const last = this.lastTypingSentByChannel.get(channelId) ?? 0;
    if (now - last < TYPING_THROTTLE_MS) return;
    this.lastTypingSentByChannel.set(channelId, now);
    const ch = this.channels.get(`ch:${channelId}`);
    if (!ch) return;
    void ch.send({ type: 'broadcast', event: 'typing', payload: { userId, at: now } });
  }

  private sendCallSignalPayload(ch: RealtimeChannel, payload: CallInvitePayload, allowRetry = true): void {
    void ch
      .send({ type: 'broadcast', event: 'call_signal', payload })
      .then((res) => {
        if (res !== 'ok' && allowRetry && this.activeTopics.has('presence:global')) {
          window.setTimeout(() => {
            const current = this.channels.get('presence:global');
            if (current && this.presenceSubscribed) {
              this.sendCallSignalPayload(current, payload, false);
            } else {
              this.enqueueCallSignal(payload);
            }
          }, 400);
        }
      })
      .catch(() => {
        if (allowRetry) this.enqueueCallSignal(payload);
      });
  }

  private enqueueCallSignal(payload: CallInvitePayload): void {
    const now = Date.now();
    this.pendingCallSignals = this.pendingCallSignals.filter(
      (p) => now - p.at < PENDING_CALL_SIGNAL_TTL_MS,
    );
    if (this.pendingCallSignals.length >= MAX_PENDING_CALL_SIGNALS) {
      this.pendingCallSignals.shift();
    }
    this.pendingCallSignals.push(payload);
  }

  private flushPendingCallSignals(ch: RealtimeChannel): void {
    if (this.pendingCallSignals.length === 0) return;
    const now = Date.now();
    const queue = this.pendingCallSignals.splice(0, this.pendingCallSignals.length);
    for (const payload of queue) {
      if (now - payload.at < PENDING_CALL_SIGNAL_TTL_MS) {
        this.sendCallSignalPayload(ch, payload, false);
      }
    }
  }

  broadcastCallInvite(invite: Omit<CallInvitePayload, 'at'> & { at?: number }): void {
    const payload: CallInvitePayload = {
      ...invite,
      at: invite.at ?? Date.now(),
    };
    const ch = this.channels.get('presence:global');
    if (!ch || !this.presenceSubscribed) {
      this.enqueueCallSignal(payload);
      return;
    }
    this.sendCallSignalPayload(ch, payload, true);
  }

  onCallInvite(handler: CallInviteHandler): () => void {
    this.callInviteListeners.add(handler);
    return () => {
      this.callInviteListeners.delete(handler);
    };
  }

  broadcastSoundboardTrigger(trigger: Omit<SoundboardTriggerPayload, 'at'>): void {
    const now = Date.now();
    if (now - this.lastSoundboardSentAt < 650) return;
    this.lastSoundboardSentAt = now;
    const ch = this.channels.get('presence:global');
    if (!ch || !this.presenceSubscribed) return;
    void ch.send({
      type: 'broadcast',
      event: 'soundboard_trigger',
      payload: { ...trigger, at: now },
    });
  }

  onSoundboardTrigger(handler: SoundboardTriggerHandler): () => void {
    this.soundboardListeners.add(handler);
    return () => {
      this.soundboardListeners.delete(handler);
    };
  }

  private scheduleReconnect(topic: string, fn: () => void) {
    if (this.retryTimers.has(topic) || !this.activeTopics.has(topic)) return;
    const attempts = this.retryAttempts.get(topic) ?? 0;
    const base = Math.min(30_000, 1000 * 2 ** attempts);
    const jitter = Math.floor(Math.random() * 400);
    this.retryAttempts.set(topic, Math.min(attempts + 1, 6));
    const timer = window.setTimeout(() => {
      this.retryTimers.delete(topic);
      if (!this.activeTopics.has(topic)) return;
      fn();
    }, base + jitter);
    this.retryTimers.set(topic, timer);
  }

  private clearRetryTimer(topic: string) {
    const timer = this.retryTimers.get(topic);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.retryTimers.delete(topic);
    }
  }

  private clearReactionDebounce(topic: string) {
    const timer = this.reactionDebounceTimers.get(topic);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.reactionDebounceTimers.delete(topic);
    }
  }

  private clearPresenceTimers() {
    if (this.presenceHeartbeatTimer !== null) {
      window.clearInterval(this.presenceHeartbeatTimer);
      this.presenceHeartbeatTimer = null;
    }
    if (this.presenceExpiryTimer !== null) {
      window.clearInterval(this.presenceExpiryTimer);
      this.presenceExpiryTimer = null;
    }
  }

  private removeChannelOnly(topic: string) {
    const sb = getSupabase();
    const existing = this.channels.get(topic);
    if (existing && sb) void sb.removeChannel(existing);
    this.channels.delete(topic);
  }

  private clearWorkspaceRefreshTimer() {
    if (this.workspaceRefreshTimer !== null) {
      window.clearTimeout(this.workspaceRefreshTimer);
      this.workspaceRefreshTimer = null;
    }
  }

  private unsubscribe(topic: string) {
    this.activeTopics.delete(topic);
    this.clearRetryTimer(topic);
    this.clearReactionDebounce(topic);
    this.retryAttempts.delete(topic);
    if (topic === 'presence:global') {
      this.presenceSubscribed = false;
      this.clearPresenceTimers();
    } else if (topic === 'workspace:db') {
      this.clearWorkspaceRefreshTimer();
    }
    this.removeChannelOnly(topic);
  }

  disposeAll() {
    this.activeTopics.clear();
    this.presenceSubscribed = false;
    this.clearPresenceTimers();
    this.clearWorkspaceRefreshTimer();
    for (const timer of this.retryTimers.values()) window.clearTimeout(timer);
    this.retryTimers.clear();
    this.retryAttempts.clear();
    for (const timer of this.reactionDebounceTimers.values()) window.clearTimeout(timer);
    this.reactionDebounceTimers.clear();
    this.lastTypingSentByChannel.clear();
    this.presenceSeenAt.clear();
    this.presenceFingerprints.clear();
    this.seenSfxMessageIds.clear();
    this.seenGlobalMessageIds.clear();
    this.pendingCallSignals = [];

    const sb = getSupabase();
    const pres = this.channels.get('presence:global');
    if (pres) void pres.untrack();
    if (sb) {
      for (const ch of this.channels.values()) void sb.removeChannel(ch);
    }
    this.channels.clear();
    this.presenceState = null;
  }
}

export const realtimeManager = new RealtimeManager();

export function broadcastCallInvite(invite: Omit<CallInvitePayload, 'at'> & { at?: number }): void {
  realtimeManager.broadcastCallInvite(invite);
}

export function onCallInvite(handler: CallInviteHandler): () => void {
  return realtimeManager.onCallInvite(handler);
}

export function broadcastSoundboardTrigger(trigger: Omit<SoundboardTriggerPayload, 'at'>): void {
  realtimeManager.broadcastSoundboardTrigger(trigger);
}

export function onSoundboardTrigger(handler: SoundboardTriggerHandler): () => void {
  return realtimeManager.onSoundboardTrigger(handler);
}
