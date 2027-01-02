// Full thread drawer: parent message preview, live replies list, draft-persisted composer, close control.
// Zero dangerouslySetInnerHTML, zero blur, strictly safe markdown rendering via src/lib/markdown.ts.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  CornerUpLeft,
  MessageSquareText,
  Paperclip,
  Send,
  X,
} from 'lucide-react';
import { clearDraft, DRAFT_MAX_LENGTH, getDraft, setDraft } from '../../lib/drafts';
import { tokenizeMarkdown, type MarkdownToken } from '../../lib/markdown';
import { computeBasePermissions, hasPerm, PERM } from '../../lib/permissions';
import { getSupabase } from '../../lib/supabase';
import { openSafeUrl } from '../../lib/tauri';
import { ensureMessageThreadRemote, fetchThreadRepliesRemote, insertRemoteMessage, isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import type { ChatMessage, UserProfile } from '../../types/models';
import { Avatar } from '../ui/Avatar';
import { LcTooltip } from '../ui/primitives';

export interface ThreadDrawerProps {
  threadId?: string;
  title: string;
  parentMessage: ChatMessage;
  channelName?: string;
  initialReplies?: ChatMessage[];
  replies?: ChatMessage[];
  canModerate?: boolean;
  onSendReply?: (threadId: string, content: string) => void;
  onClose: () => void;
  onJumpToParent?: (messageId: string) => void;
  onAuthorClick?: (userId: string) => void;
}

function SpoilerInline({ children }: { children: ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setRevealed((r) => !r);
      }}
      aria-label={revealed ? 'Hide spoiler' : 'Reveal spoiler'}
      className="inline px-1.5 py-0.5 rounded-[5px] text-left cursor-pointer lc-press"
      style={{
        backgroundColor: revealed ? 'var(--surface-3)' : 'var(--surface-4)',
        color: revealed ? 'var(--text-primary)' : 'transparent',
        userSelect: revealed ? 'text' : 'none',
      }}
    >
      {children}
    </button>
  );
}

function renderTokens(tokens: MarkdownToken[], keyPrefix: string): ReactNode[] {
  return tokens.map((tok, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (tok.type) {
      case 'bold':
        return (
          <strong key={key} className="font-semibold">
            {renderTokens(tok.children, key)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {renderTokens(tok.children, key)}
          </em>
        );
      case 'code':
        return (
          <code
            key={key}
            className="mono-font px-1.5 py-0.5 rounded-[5px] text-[0.88em]"
            style={{
              backgroundColor: 'var(--surface-0)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            {tok.value}
          </code>
        );
      case 'spoiler':
        return (
          <SpoilerInline key={key}>
            {renderTokens(tok.children, key)}
          </SpoilerInline>
        );
      case 'mention':
        return (
          <span
            key={key}
            className="px-1 rounded-[4px] font-medium"
            style={{
              backgroundColor: tok.kind === 'role' ? 'var(--accent-warm-soft)' : 'var(--accent-soft)',
              color: tok.kind === 'role' ? 'var(--accent-warm)' : 'var(--accent)',
            }}
          >
            {tok.value}
          </span>
        );
      case 'channel':
        return (
          <span
            key={key}
            className="px-1 rounded-[4px] font-medium"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {tok.value}
          </span>
        );
      case 'link':
        return (
          <button
            key={key}
            type="button"
            onClick={() => void openSafeUrl(tok.href)}
            className="underline cursor-pointer hover:opacity-85 break-all"
            style={{ color: 'var(--accent)' }}
          >
            {tok.value}
          </button>
        );
      case 'text':
      default:
        return <span key={key}>{tok.value}</span>;
    }
  });
}

function SafeMessageText({ text }: { text: string }) {
  const tokens = tokenizeMarkdown(text);
  return <>{renderTokens(tokens, 'th')}</>;
}

function resolveAuthor(usersById: Record<string, UserProfile>, authorId: string) {
  return (
    usersById[authorId] ?? {
      id: authorId,
      username: 'member',
      displayName: 'Member',
      initials: 'MB',
      avatarColor: '#4F7DF3',
      status: 'offline' as const,
      roleColor: undefined,
      avatarFrame: 'none' as const,
    }
  );
}

function formatMessageLabels(isoOrNow?: string) {
  const d = isoOrNow ? new Date(isoOrNow) : new Date();
  const hh = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  return {
    ts: d.getTime(),
    timeLabel: `${hh % 12 || 12}:${mm} ${hh >= 12 ? 'PM' : 'AM'}`,
    dateLabel: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
  };
}

function loadThreadFollow(threadKey: string): boolean {
  try {
    return window.localStorage.getItem(`lc.thread.follow.${threadKey}`) === 'true';
  } catch {
    return false;
  }
}

function saveThreadFollow(threadKey: string, next: boolean) {
  try {
    if (next) {
      window.localStorage.setItem(`lc.thread.follow.${threadKey}`, 'true');
    } else {
      window.localStorage.removeItem(`lc.thread.follow.${threadKey}`);
    }
  } catch {
    // Ignore storage errors
  }
}

const EMPTY_REPLIES: ChatMessage[] = [];

export function ThreadDrawer({
  threadId,
  title,
  parentMessage,
  channelName,
  initialReplies = EMPTY_REPLIES,
  replies: controlledReplies,
  canModerate: canModerateProp,
  onSendReply,
  onClose,
  onJumpToParent,
  onAuthorClick,
}: ThreadDrawerProps) {
  const resolvedId = threadId ?? parentMessage.id;
  const draftKey = `thread:${resolvedId}`;

  const usersById = useAppStore((s) => s.usersById);
  const authUserId = useAppStore((s) => s.authUserId);
  const channels = useAppStore((s) => s.channels);
  const serverOwners = useAppStore((s) => s.serverOwners);
  const addToast = useAppStore((s) => s.addToast);

  const channelServerId = channels.find((c) => c.id === parentMessage.channelId)?.serverId ?? '';
  const isOwner = Boolean(authUserId && channelServerId && serverOwners[channelServerId] === authUserId);

  const [localReplies, setLocalReplies] = useState<ChatMessage[]>(initialReplies);
  const [replyText, setReplyText] = useState(() => getDraft(draftKey));
  const [following, setFollowing] = useState(() => loadThreadFollow(resolvedId));
  const [isArchived, setIsArchived] = useState(false);
  const [canModerateRemote, setCanModerateRemote] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const liveReplies = controlledReplies ?? localReplies;
  const parentAuthor = resolveAuthor(usersById, parentMessage.authorId);
  const canModerate = canModerateProp ?? (isOwner || canModerateRemote);

  useEffect(() => {
    setReplyText(getDraft(draftKey));
    setFollowing(loadThreadFollow(resolvedId));
  }, [draftKey, resolvedId]);

  // Fetch initial replies + subscribe to Supabase Realtime scoped ONLY to thread_parent_id = parentMessage.id
  useEffect(() => {
    if (controlledReplies) return;
    setLocalReplies(initialReplies);
    if (!isUuid(parentMessage.id)) return;

    let cancelled = false;
    void fetchThreadRepliesRemote(parentMessage.id).then((rows) => {
      if (!cancelled && rows.length > 0) setLocalReplies(rows);
    });

    const sb = getSupabase();
    if (!sb) {
      return () => {
        cancelled = true;
      };
    }

    const rtChannel = sb
      .channel(`thread:${parentMessage.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `thread_parent_id=eq.${parentMessage.id}`,
        },
        (payload) => {
          const rec = payload.new as Record<string, unknown>;
          const id = rec.id as string | undefined;
          const authorId = rec.author_id as string | undefined;
          const content = typeof rec.content === 'string' ? rec.content : '';
          if (!id || !authorId || rec.deleted_at) return;
          const labels = formatMessageLabels(typeof rec.created_at === 'string' ? rec.created_at : undefined);
          const incoming: ChatMessage = {
            id,
            channelId: (rec.channel_id as string) || parentMessage.channelId,
            authorId,
            content,
            timestamp: labels.ts,
            timeLabel: labels.timeLabel,
            dateLabel: labels.dateLabel,
            isEdited: Boolean(rec.edited_at),
          };
          setLocalReplies((prev) => {
            if (prev.some((r) => r.id === id)) return prev;
            // Reconcile optimistic reply from same author with matching content
            const tempIdx = prev.findIndex(
              (r) => r.id.startsWith('th-reply-') && r.authorId === authorId && r.content === content,
            );
            if (tempIdx >= 0) {
              const next = prev.slice();
              next[tempIdx] = incoming;
              return next;
            }
            return [...prev, incoming];
          });
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `thread_parent_id=eq.${parentMessage.id}`,
        },
        (payload) => {
          const rec = payload.new as Record<string, unknown>;
          const id = rec.id as string | undefined;
          if (!id) return;
          if (rec.deleted_at) {
            setLocalReplies((prev) => prev.filter((r) => r.id !== id));
            return;
          }
          setLocalReplies((prev) =>
            prev.map((r) =>
              r.id === id
                ? {
                    ...r,
                    content: typeof rec.content === 'string' ? rec.content : r.content,
                    isEdited: Boolean(rec.edited_at) || r.isEdited,
                  }
                : r,
            ),
          );
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'messages',
          filter: `thread_parent_id=eq.${parentMessage.id}`,
        },
        (payload) => {
          const oldRec = payload.old as Record<string, unknown>;
          const id = oldRec?.id as string | undefined;
          if (!id) return;
          setLocalReplies((prev) => prev.filter((r) => r.id !== id));
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      void sb.removeChannel(rtChannel);
    };
  }, [resolvedId, controlledReplies, initialReplies, parentMessage.id, parentMessage.channelId]);

  // Fetch thread archived status & moderator permissions
  useEffect(() => {
    setIsArchived(false);
    setCanModerateRemote(false);
    if (!authUserId || !isUuid(parentMessage.id)) return;
    const sb = getSupabase();
    if (!sb) return;

    let cancelled = false;
    void (async () => {
      const { data: thRow } = await sb
        .from('message_threads')
        .select('id,is_archived,creator_id')
        .eq('parent_message_id', parentMessage.id)
        .maybeSingle();
      if (!cancelled && thRow) {
        setIsArchived(Boolean(thRow.is_archived));
      }

      if (isOwner || canModerateProp !== undefined || !isUuid(channelServerId)) return;
      const [{ data: roles }, { data: mRoles }] = await Promise.all([
        sb.from('roles').select('id,position,permissions').eq('server_id', channelServerId),
        sb.from('member_roles').select('role_id').eq('server_id', channelServerId).eq('user_id', authUserId),
      ]);
      if (cancelled || !roles || !mRoles) return;
      const assignedIds = new Set(mRoles.map((mr) => mr.role_id as string));
      const userRoles = roles
        .filter((r) => assignedIds.has(r.id as string))
        .map((r) => ({
          id: r.id as string,
          position: Number(r.position ?? 0),
          permissions: BigInt(String(r.permissions ?? '0')),
        }));
      const bits = computeBasePermissions(false, userRoles);
      const allowed =
        hasPerm(bits, PERM.MANAGE_MESSAGES) ||
        hasPerm(bits, PERM.MANAGE_CHANNELS) ||
        hasPerm(bits, PERM.ADMINISTRATOR);
      if (!cancelled) {
        setCanModerateRemote(allowed);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authUserId, parentMessage.id, channelServerId, isOwner, canModerateProp]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [liveReplies.length]);

  const handleToggleFollow = () => {
    setFollowing((prev) => {
      const next = !prev;
      saveThreadFollow(resolvedId, next);
      addToast(next ? 'Following thread' : 'Unfollowed thread');
      return next;
    });
  };

  const handleToggleArchive = async () => {
    if (archiveBusy || !canModerate) return;
    const nextArchived = !isArchived;
    if (!isUuid(parentMessage.id) || !isUuid(parentMessage.channelId)) {
      setIsArchived(nextArchived);
      addToast(nextArchived ? 'Thread archived (local)' : 'Thread reopened (local)');
      return;
    }
    const sb = getSupabase();
    if (!sb) {
      addToast('Sign in to archive threads.');
      return;
    }
    setArchiveBusy(true);
    try {
      const srvId = channelServerId || useAppStore.getState().activeServerId;
      if (isUuid(srvId)) {
        await ensureMessageThreadRemote(srvId, parentMessage.channelId, parentMessage.id, title);
      }
      const { error } = await sb
        .from('message_threads')
        .update({ is_archived: nextArchived })
        .eq('parent_message_id', parentMessage.id);
      if (error) {
        addToast(error.message || 'Could not update thread status.');
        return;
      }
      setIsArchived(nextArchived);
      addToast(nextArchived ? 'Thread archived' : 'Thread reopened');
    } finally {
      setArchiveBusy(false);
    }
  };

  const handleDraftChange = (val: string) => {
    const capped = val.length > DRAFT_MAX_LENGTH ? val.slice(0, DRAFT_MAX_LENGTH) : val;
    setReplyText(capped);
    setDraft(draftKey, capped);
  };

  const handleSubmit = () => {
    const trimmed = replyText.trim();
    if (!trimmed || isArchived) return;

    if (!controlledReplies) {
      const { ts, timeLabel, dateLabel } = formatMessageLabels();
      const authUid = useAppStore.getState().authUserId;
      if (!authUid) return;
      const newReply: ChatMessage = {
        id: `th-reply-${resolvedId}-${ts}`,
        channelId: parentMessage.channelId,
        authorId: authUid,
        content: trimmed,
        timestamp: ts,
        timeLabel,
        dateLabel,
      };
      setLocalReplies((prev) => [...prev, newReply]);
      if (authUid && isUuid(parentMessage.channelId) && isUuid(parentMessage.id)) {
        const srvId = channelServerId || useAppStore.getState().activeServerId;
        if (isUuid(srvId)) {
          void ensureMessageThreadRemote(srvId, parentMessage.channelId, parentMessage.id, title);
        }
        void insertRemoteMessage(parentMessage.channelId, trimmed, { threadParentId: parentMessage.id }).then((saved) => {
          if (!saved) {
            setLocalReplies((prev) => prev.filter((r) => r.id !== newReply.id));
            addToast('Failed to send thread reply.');
            return;
          }
          setLocalReplies((prev) => {
            if (prev.some((r) => r.id === saved.id)) {
              return prev.filter((r) => r.id !== newReply.id);
            }
            return prev.map((r) => (r.id === newReply.id ? saved : r));
          });
        });
      }
    }

    onSendReply?.(resolvedId, trimmed);
    setReplyText('');
    clearDraft(draftKey);
    inputRef.current?.focus();
  };

  const remainingChars = DRAFT_MAX_LENGTH - replyText.length;

  return (
    <aside
      aria-label={`Thread: ${title}`}
      className="lc-drawer-in flex flex-col w-full sm:w-[340px] max-w-full shrink-0 h-full overflow-hidden"
      style={{
        backgroundColor: 'var(--surface-1)',
        borderLeft: '1px solid var(--border-subtle)',
      }}
    >
      {/* Header */}
      <div
        className="h-12 px-3.5 flex items-center justify-between gap-2 shrink-0"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="min-w-0 flex items-center gap-2">
          <MessageSquareText
            size={16}
            strokeWidth={1.75}
            className="shrink-0"
            style={{ color: 'var(--accent)' }}
          />
          <div className="min-w-0">
            <div
              className="text-[13.5px] font-semibold truncate leading-tight"
              style={{ color: 'var(--text-primary)' }}
            >
              {title}
            </div>
            {channelName && (
              <div
                className="text-[11px] truncate leading-tight"
                style={{ color: 'var(--text-muted)' }}
              >
                #{channelName.replace(/^#/, '')}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <LcTooltip label={following ? 'Unfollow thread' : 'Follow thread'}>
            <button
              type="button"
              onClick={handleToggleFollow}
              aria-label={following ? 'Unfollow thread' : 'Follow thread'}
              aria-pressed={following}
              className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
              style={{
                color: following ? 'var(--accent)' : 'var(--text-secondary)',
                backgroundColor: following ? 'var(--accent-soft)' : undefined,
              }}
            >
              {following ? <Bell size={15} strokeWidth={1.75} /> : <BellOff size={15} strokeWidth={1.75} />}
            </button>
          </LcTooltip>

          {canModerate && (
            <LcTooltip label={isArchived ? 'Reopen thread' : 'Archive thread'}>
              <button
                type="button"
                disabled={archiveBusy}
                onClick={() => void handleToggleArchive()}
                aria-label={isArchived ? 'Reopen thread' : 'Archive thread'}
                aria-pressed={isArchived}
                className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer shrink-0 disabled:opacity-45"
                style={{
                  color: isArchived ? 'var(--accent-warm)' : 'var(--text-secondary)',
                  backgroundColor: isArchived ? 'var(--accent-warm-soft)' : undefined,
                }}
              >
                {isArchived ? <ArchiveRestore size={15} strokeWidth={1.75} /> : <Archive size={15} strokeWidth={1.75} />}
              </button>
            </LcTooltip>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close thread"
            className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {isArchived && (
        <div
          role="status"
          className="px-3.5 py-2 flex items-center justify-between gap-2 text-[12px] shrink-0"
          style={{
            backgroundColor: 'var(--accent-warm-soft)',
            borderBottom: '1px solid var(--border-subtle)',
            color: 'var(--accent-warm)',
          }}
        >
          <span className="font-medium">This thread is archived.</span>
          {canModerate && (
            <button
              type="button"
              disabled={archiveBusy}
              onClick={() => void handleToggleArchive()}
              className="underline font-semibold cursor-pointer disabled:opacity-50"
            >
              Reopen
            </button>
          )}
        </div>
      )}

      {/* Scrollable Parent Preview + Replies */}
      <div className="flex-1 overflow-y-auto lc-scroll p-3 space-y-3">
        {/* Parent Message Card */}
        <section
          aria-label="Parent message"
          className="p-3 rounded-[10px] space-y-2"
          style={{
            backgroundColor: 'var(--surface-2)',
            border: '1px solid var(--border-default)',
          }}
        >
          <div className="flex items-start gap-2.5">
            <button
              type="button"
              onClick={() => onAuthorClick?.(parentAuthor.id)}
              className="shrink-0 cursor-pointer rounded-full"
              aria-label={`View ${parentAuthor.displayName}'s profile`}
            >
              <Avatar
                initials={parentAuthor.initials}
                color={parentAuthor.avatarColor}
                size={32}
                status={parentAuthor.status}
                frame={parentAuthor.avatarFrame}
                ringBg="var(--surface-2)"
              />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className="lc-role-name text-[13px] font-semibold truncate"
                  style={{ color: parentAuthor.roleColor || 'var(--text-primary)' }}
                >
                  {parentAuthor.displayName}
                </span>
                <span
                  className="text-[11px] tabular-nums shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {parentMessage.timeLabel}
                </span>
              </div>
              <p
                className="mt-1 text-[13px] leading-relaxed break-words selectable"
                style={{ color: 'var(--text-primary)' }}
              >
                <SafeMessageText text={parentMessage.content} />
              </p>

              {parentMessage.hasAttachment && (
                <div
                  className="mt-2 inline-flex items-center gap-1.5 px-2 py-1 rounded-[6px] text-[11.5px]"
                  style={{
                    backgroundColor: 'var(--surface-3)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Paperclip size={12} strokeWidth={1.75} />
                  <span className="truncate max-w-[180px]">
                    {parentMessage.attachmentName ?? 'Attachment'}
                  </span>
                </div>
              )}
            </div>
          </div>

          {onJumpToParent && (
            <div
              className="pt-2 flex justify-end"
              style={{ borderTop: '1px solid var(--border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => onJumpToParent(parentMessage.id)}
                className="lc-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] text-[12px] font-medium hover:bg-[var(--surface-4)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <CornerUpLeft size={13} strokeWidth={1.75} />
                <span>Jump to message</span>
              </button>
            </div>
          )}
        </section>

        {/* Replies Divider */}
        <div className="flex items-center gap-2 px-1">
          <span
            className="text-[11px] font-semibold uppercase tracking-[0.06em] tabular-nums shrink-0"
            style={{ color: 'var(--text-muted)' }}
          >
            {liveReplies.length === 1 ? '1 reply' : `${liveReplies.length} replies`}
          </span>
          <div className="flex-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
        </div>

        {/* Live Replies List */}
        {liveReplies.length === 0 ? (
          <div
            className="p-4 rounded-[10px] text-center space-y-1"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div className="text-[13px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              No replies yet
            </div>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Start the conversation below without cluttering the main channel.
            </p>
          </div>
        ) : (
          <div className="space-y-2" role="list" aria-label="Thread replies">
            {liveReplies.map((reply) => {
              const author = resolveAuthor(usersById, reply.authorId);
              return (
                <div
                  key={reply.id}
                  role="listitem"
                  className="lc-msg-in flex items-start gap-2.5 px-2 py-2 rounded-[8px] hover:bg-[var(--surface-2)]"
                >
                  <button
                    type="button"
                    onClick={() => onAuthorClick?.(author.id)}
                    className="shrink-0 cursor-pointer rounded-full mt-0.5"
                    aria-label={`View ${author.displayName}'s profile`}
                  >
                    <Avatar
                      initials={author.initials}
                      color={author.avatarColor}
                      size={28}
                      ringBg="var(--surface-1)"
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span
                        className="lc-role-name text-[12.5px] font-semibold truncate"
                        style={{ color: author.roleColor || 'var(--text-primary)' }}
                      >
                        {author.displayName}
                      </span>
                      <span
                        className="text-[11px] tabular-nums shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {reply.timeLabel}
                      </span>
                    </div>
                    <p
                      className="mt-0.5 text-[13px] leading-relaxed break-words selectable whitespace-pre-wrap"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <SafeMessageText text={reply.content} />
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div ref={listEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
        className="p-3 shrink-0 space-y-1.5"
        style={{
          backgroundColor: 'var(--surface-1)',
          borderTop: '1px solid var(--border-subtle)',
        }}
      >
        <div
          className="flex items-end gap-2 p-2 rounded-[10px]"
          style={{
            backgroundColor: 'var(--surface-0)',
            border: '1px solid var(--border-default)',
          }}
        >
          <textarea
            ref={inputRef}
            rows={1}
            disabled={isArchived}
            value={replyText}
            onChange={(e) => handleDraftChange(e.target.value)}
            onKeyDown={(e) => {
              const native = e.nativeEvent as KeyboardEvent;
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !native.isComposing &&
                native.keyCode !== 229
              ) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={isArchived ? 'Thread is archived' : 'Reply in thread...'}
            aria-label="Reply in thread"
            className="flex-1 min-w-0 bg-transparent text-[13px] leading-snug resize-none max-h-28 focus:outline-none py-1 px-1 disabled:opacity-50"
            style={{ color: 'var(--text-primary)' }}
          />
          <button
            type="submit"
            disabled={isArchived || replyText.trim().length === 0}
            aria-label="Send thread reply"
            className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Send size={14} strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex items-center justify-between px-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <span>Enter to send · Shift+Enter newline</span>
          {remainingChars <= 400 && (
            <span
              className="tabular-nums font-medium"
              style={{ color: remainingChars <= 80 ? 'var(--status-dnd)' : 'var(--status-idle)' }}
            >
              {remainingChars}
            </span>
          )}
        </div>
      </form>
    </aside>
  );
}
