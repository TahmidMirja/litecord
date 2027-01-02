// Live Supabase Forum Channel view — tags, search, sort, new post dialog, detail drawer,
// pin/lock/archive moderation, tag management, Realtime updates, and honest states.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Archive,
  Hash,
  Loader2,
  Lock,
  MessageSquare,
  Pin,
  Plus,
  Search,
  Tag,
  Trash2,
  Unlock,
  X,
  ExternalLink,
  Pencil,
  Check,
} from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import {
  ConfirmDialog,
  EmptyState,
  ErrorRetryCard,
  LcSwitch,
  SkeletonRow,
} from '../../components/ui/primitives';
import { getSupabase } from '../../lib/supabase';
import { getActiveAuthUserId, isUuid } from '../../lib/supabaseData';

export interface ForumViewProps {
  channelId: string;
  serverId: string;
  channelName: string;
  canModerate?: boolean;
  onOpenPost?: (messageId: string) => void;
}

interface ForumTagRow {
  id: string;
  server_id: string;
  channel_id: string;
  name: string;
  color_hex: string;
  emoji: string | null;
  moderated: boolean;
  created_at: string;
}

interface ForumPostRow {
  id: string;
  server_id: string;
  channel_id: string;
  author_id: string | null;
  starter_message_id: string | null;
  thread_id: string | null;
  title: string;
  body: string;
  tag_ids: string[];
  is_pinned: boolean;
  is_locked: boolean;
  is_archived: boolean;
  reply_count: number;
  last_activity_at: string;
  created_at: string;
  updated_at: string;
}

interface AuthorSummary {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
}

type SortMode = 'recent' | 'newest';

const TAG_COLORS = [
  '#4F7DF3',
  '#23A559',
  '#E5A030',
  '#D97742',
  '#DA373C',
  '#8B9FD8',
  '#64748B',
];

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatRelative(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 'just now';
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function ForumView({
  channelId,
  serverId,
  channelName,
  canModerate = false,
  onOpenPost,
}: ForumViewProps) {
  const [posts, setPosts] = useState<ForumPostRow[]>([]);
  const [tags, setTags] = useState<ForumTagRow[]>([]);
  const [authors, setAuthors] = useState<Record<string, AuthorSummary>>({});
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [showArchived, setShowArchived] = useState(false);

  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [newPostOpen, setNewPostOpen] = useState(false);
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ForumPostRow | null>(null);
  const [deleteTagTarget, setDeleteTagTarget] = useState<ForumTagRow | null>(null);

  // New Post form state
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postTagIds, setPostTagIds] = useState<string[]>([]);
  const [postSubmitting, setPostSubmitting] = useState(false);
  const [postFormError, setPostFormError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  // Edit Post state (inside detail panel)
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editTagIds, setEditTagIds] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  // Tag manager form state
  const [newTagName, setNewTagName] = useState('');
  const [newTagEmoji, setNewTagEmoji] = useState('');
  const [newTagColor, setNewTagColor] = useState(TAG_COLORS[0]);
  const [newTagModerated, setNewTagModerated] = useState(false);
  const [tagBusy, setTagBusy] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);

  const loadData = useCallback(async (isRetry = false) => {
    const sb = getSupabase();
    if (!sb) {
      setError('Supabase is not configured. Sign in to load forum posts.');
      setLoading(false);
      return;
    }
    if (!isUuid(channelId) || !isUuid(serverId)) {
      setError('This forum channel is not synced to a live server yet.');
      setLoading(false);
      return;
    }

    if (isRetry) setRetrying(true);
    else setLoading(true);
    setError(null);

    try {
      const uid = await getActiveAuthUserId();
      setCurrentUserId(uid);

      const [tagsRes, postsRes] = await Promise.all([
        sb
          .from('forum_tags')
          .select('id,server_id,channel_id,name,color_hex,emoji,moderated,created_at')
          .eq('channel_id', channelId)
          .order('created_at', { ascending: true }),
        sb
          .from('forum_posts')
          .select(
            'id,server_id,channel_id,author_id,starter_message_id,thread_id,title,body,tag_ids,is_pinned,is_locked,is_archived,reply_count,last_activity_at,created_at,updated_at',
          )
          .eq('channel_id', channelId)
          .order('is_pinned', { ascending: false })
          .order('last_activity_at', { ascending: false }),
      ]);

      if (tagsRes.error) throw new Error(tagsRes.error.message);
      if (postsRes.error) throw new Error(postsRes.error.message);

      const loadedTags = (tagsRes.data ?? []) as ForumTagRow[];
      const loadedPosts = ((postsRes.data ?? []) as ForumPostRow[]).map((p) => ({
        ...p,
        tag_ids: Array.isArray(p.tag_ids) ? p.tag_ids : [],
      }));

      setTags(loadedTags);
      setPosts(loadedPosts);

      const authorIds = Array.from(
        new Set(loadedPosts.map((p) => p.author_id).filter((id): id is string => Boolean(id))),
      );
      if (authorIds.length > 0) {
        const { data: profs } = await sb
          .from('profiles')
          .select('id,username,display_name,avatar_url')
          .in('id', authorIds);
        const map: Record<string, AuthorSummary> = {};
        for (const p of (profs ?? []) as AuthorSummary[]) {
          map[p.id] = p;
        }
        setAuthors(map);
      } else {
        setAuthors({});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load forum channel.');
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [channelId, serverId]);

  useEffect(() => {
    setSelectedTagId(null);
    setSelectedPostId(null);
    setEditingPostId(null);
    setSearchQuery('');
    setActionError(null);
    void loadData(false);
  }, [loadData]);

  // Live Realtime updates for forum_posts & forum_tags
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !isUuid(channelId)) return;

    const ch = sb
      .channel(`forum:${channelId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'forum_posts', filter: `channel_id=eq.${channelId}` },
        () => {
          void loadData(true);
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'forum_tags', filter: `channel_id=eq.${channelId}` },
        () => {
          void loadData(true);
        },
      )
      .subscribe();

    return () => {
      void sb.removeChannel(ch);
    };
  }, [channelId, loadData]);

  const tagMap = useMemo(() => {
    const map = new Map<string, ForumTagRow>();
    for (const t of tags) map.set(t.id, t);
    return map;
  }, [tags]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = posts.filter((p) => {
      if (!showArchived && p.is_archived) return false;
      if (selectedTagId && !p.tag_ids.includes(selectedTagId)) return false;
      if (q) {
        const hay = `${p.title}\n${p.body}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
      const aTs = new Date(sortMode === 'newest' ? a.created_at : a.last_activity_at).getTime();
      const bTs = new Date(sortMode === 'newest' ? b.created_at : b.last_activity_at).getTime();
      return bTs - aTs;
    });
    return list;
  }, [posts, searchQuery, selectedTagId, showArchived, sortMode]);

  const selectedPost = useMemo(
    () => posts.find((p) => p.id === selectedPostId) ?? null,
    [posts, selectedPostId],
  );

  const togglePostTagSelection = (id: string, list: string[], setter: (next: string[]) => void) => {
    if (list.includes(id)) setter(list.filter((x) => x !== id));
    else setter([...list, id]);
  };

  const handleCreatePost = async () => {
    if (submittingRef.current) return;
    const trimmedTitle = postTitle.trim();
    const trimmedBody = postBody.trim();
    if (!trimmedTitle) {
      setPostFormError('Please enter a post title.');
      return;
    }
    if (trimmedTitle.length > 120) {
      setPostFormError('Title must be 120 characters or fewer.');
      return;
    }
    if (trimmedBody.length > 4000) {
      setPostFormError('Body must be 4,000 characters or fewer.');
      return;
    }

    const sb = getSupabase();
    const uid = await getActiveAuthUserId();
    if (!sb || !uid) {
      setPostFormError('You must be signed in to create a post.');
      return;
    }

    submittingRef.current = true;
    setPostSubmitting(true);
    setPostFormError(null);
    let starterMessageId: string | null = null;

    try {
      // Create a starter message so onOpenPost(starter_message_id) opens a live discussion thread
      const starterContent = (trimmedBody ? `**${trimmedTitle}**\n\n${trimmedBody}` : `**${trimmedTitle}**`).slice(0, 4000);
      const { data: msgData } = await sb
        .from('messages')
        .insert({
          channel_id: channelId,
          author_id: uid,
          content: starterContent,
        })
        .select('id')
        .single();
      if (msgData?.id) starterMessageId = msgData.id as string;

      const allowedTagIds = postTagIds.filter((tid) => {
        const tag = tagMap.get(tid);
        if (!tag) return false;
        if (tag.moderated && !canModerate) return false;
        return true;
      });

      const { data: created, error: insErr } = await sb
        .from('forum_posts')
        .insert({
          server_id: serverId,
          channel_id: channelId,
          author_id: uid,
          starter_message_id: starterMessageId,
          title: trimmedTitle,
          body: trimmedBody,
          tag_ids: allowedTagIds,
        })
        .select(
          'id,server_id,channel_id,author_id,starter_message_id,thread_id,title,body,tag_ids,is_pinned,is_locked,is_archived,reply_count,last_activity_at,created_at,updated_at',
        )
        .single();

      if (insErr || !created) {
        if (starterMessageId) {
          await sb.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', starterMessageId);
        }
        throw new Error(insErr?.message || 'Could not publish forum post.');
      }

      const row = created as ForumPostRow;
      setPosts((prev) => [{ ...row, tag_ids: row.tag_ids ?? [] }, ...prev]);
      setSelectedPostId(row.id);
      setPostTitle('');
      setPostBody('');
      setPostTagIds([]);
      setNewPostOpen(false);
    } catch (err) {
      setPostFormError(err instanceof Error ? err.message : 'Failed to create post.');
    } finally {
      submittingRef.current = false;
      setPostSubmitting(false);
    }
  };

  const handleToggleFlag = async (
    post: ForumPostRow,
    field: 'is_pinned' | 'is_locked' | 'is_archived',
  ) => {
    const sb = getSupabase();
    if (!sb) return;
    setActionError(null);
    const nextVal = !post[field];
    setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, [field]: nextVal } : p)));

    const { error: updErr } = await sb
      .from('forum_posts')
      .update({ [field]: nextVal })
      .eq('id', post.id);

    if (updErr) {
      setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, [field]: post[field] } : p)));
      setActionError(updErr.message);
    }
  };

  const startEditingPost = (post: ForumPostRow) => {
    setEditingPostId(post.id);
    setEditTitle(post.title);
    setEditBody(post.body);
    setEditTagIds(post.tag_ids);
    setActionError(null);
  };

  const handleSaveEdit = async (post: ForumPostRow) => {
    const sb = getSupabase();
    if (!sb) return;
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      setActionError('Post title cannot be empty.');
      return;
    }
    setSavingEdit(true);
    setActionError(null);
    try {
      const { error: updErr } = await sb
        .from('forum_posts')
        .update({
          title: trimmedTitle.slice(0, 120),
          body: editBody.trim().slice(0, 4000),
          tag_ids: editTagIds,
        })
        .eq('id', post.id);
      if (updErr) throw new Error(updErr.message);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? { ...p, title: trimmedTitle.slice(0, 120), body: editBody.trim().slice(0, 4000), tag_ids: editTagIds }
            : p,
        ),
      );
      setEditingPostId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update post.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeletePost = async () => {
    if (!deleteTarget) return;
    const sb = getSupabase();
    if (!sb) return;
    setActionError(null);
    const { error: delErr } = await sb.from('forum_posts').delete().eq('id', deleteTarget.id);
    if (delErr) {
      setActionError(delErr.message);
      return;
    }
    setPosts((prev) => prev.filter((p) => p.id !== deleteTarget.id));
    if (selectedPostId === deleteTarget.id) setSelectedPostId(null);
    setDeleteTarget(null);
  };

  const handleCreateTag = async () => {
    const sb = getSupabase();
    const name = newTagName.trim();
    if (!sb || !name) {
      setTagError('Enter a tag name.');
      return;
    }
    if (name.length > 32) {
      setTagError('Tag name must be 32 characters or fewer.');
      return;
    }
    setTagBusy(true);
    setTagError(null);
    try {
      const { data, error: insErr } = await sb
        .from('forum_tags')
        .insert({
          server_id: serverId,
          channel_id: channelId,
          name,
          color_hex: newTagColor,
          emoji: newTagEmoji.trim().slice(0, 16) || null,
          moderated: newTagModerated,
        })
        .select('id,server_id,channel_id,name,color_hex,emoji,moderated,created_at')
        .single();
      if (insErr || !data) throw new Error(insErr?.message || 'Could not create tag.');
      setTags((prev) => [...prev, data as ForumTagRow]);
      setNewTagName('');
      setNewTagEmoji('');
      setNewTagModerated(false);
    } catch (err) {
      setTagError(err instanceof Error ? err.message : 'Failed to create tag.');
    } finally {
      setTagBusy(false);
    }
  };

  const handleDeleteTag = async () => {
    if (!deleteTagTarget) return;
    const sb = getSupabase();
    if (!sb) return;
    const { error: delErr } = await sb.from('forum_tags').delete().eq('id', deleteTagTarget.id);
    if (delErr) {
      setTagError(delErr.message);
      return;
    }
    setTags((prev) => prev.filter((t) => t.id !== deleteTagTarget.id));
    if (selectedTagId === deleteTagTarget.id) setSelectedTagId(null);
    setDeleteTagTarget(null);
  };

  const inputStyle = {
    backgroundColor: 'var(--surface-1)',
    border: '1px solid var(--border-default)',
    color: 'var(--text-primary)',
  };

  const canEditSelected = (post: ForumPostRow) =>
    canModerate || (Boolean(currentUserId) && post.author_id === currentUserId && !post.is_locked);
  const canDeleteSelected = (post: ForumPostRow) =>
    canModerate || (Boolean(currentUserId) && post.author_id === currentUserId);

  return (
    <div
      className="flex-1 flex flex-col h-full min-w-0 min-h-0"
      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-primary)' }}
    >
      {/* Top Toolbar */}
      <header
        className="px-4 py-3 shrink-0 space-y-2.5"
        style={{ backgroundColor: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <MessageSquare size={16} strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold truncate leading-tight flex items-center gap-1.5">
                <Hash size={13} style={{ color: 'var(--text-muted)' }} />
                <span>{channelName}</span>
              </h2>
              <p className="text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                {posts.filter((p) => !p.is_archived).length} active posts
                {posts.some((p) => p.is_archived) ? ` · ${posts.filter((p) => p.is_archived).length} archived` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canModerate && (
              <button
                type="button"
                onClick={() => {
                  setTagError(null);
                  setTagModalOpen(true);
                }}
                className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-3)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              >
                <Tag size={13} strokeWidth={1.75} />
                <span>Tags</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPostFormError(null);
                setNewPostOpen(true);
              }}
              className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Plus size={14} strokeWidth={2} />
              <span>New Post</span>
            </button>
          </div>
        </div>

        {/* Search & Sort Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search
              size={14}
              strokeWidth={1.75}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search posts in #${channelName}...`}
              aria-label="Search forum posts"
              className="w-full h-8 pl-8 pr-3 rounded-[8px] text-[12.5px] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
              style={{
                backgroundColor: 'var(--surface-0)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div
            className="inline-flex items-center rounded-[8px] p-0.5 shrink-0"
            style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-subtle)' }}
            role="group"
            aria-label="Sort posts"
          >
            {(['recent', 'newest'] as SortMode[]).map((mode) => {
              const active = sortMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setSortMode(mode)}
                  className="lc-press h-7 px-2.5 rounded-[6px] text-[12px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--surface-4)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {mode === 'recent' ? 'Recent' : 'Newest'}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowArchived((prev) => !prev)}
            className="lc-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] text-[12px] font-medium cursor-pointer shrink-0"
            style={{
              backgroundColor: showArchived ? 'var(--accent-soft)' : 'var(--surface-0)',
              border: `1px solid ${showArchived ? 'var(--accent)' : 'var(--border-subtle)'}`,
              color: showArchived ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            <Archive size={13} strokeWidth={1.75} />
            <span>{showArchived ? 'Showing Archived' : 'Archived'}</span>
          </button>
        </div>

        {/* Tag Filter Chips */}
        {tags.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto lc-scroll pb-0.5">
            <button
              type="button"
              onClick={() => setSelectedTagId(null)}
              className="lc-press h-6 px-2.5 rounded-full text-[11.5px] font-medium shrink-0 cursor-pointer"
              style={{
                backgroundColor: selectedTagId === null ? 'var(--accent)' : 'var(--surface-3)',
                color: selectedTagId === null ? 'var(--accent-ink)' : 'var(--text-secondary)',
                border: `1px solid ${selectedTagId === null ? 'transparent' : 'var(--border-subtle)'}`,
              }}
            >
              All
            </button>
            {tags.map((t) => {
              const active = selectedTagId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTagId(active ? null : t.id)}
                  className="lc-press inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[11.5px] font-medium shrink-0 cursor-pointer"
                  style={{
                    backgroundColor: active ? `${t.color_hex}2E` : 'var(--surface-3)',
                    color: 'var(--text-primary)',
                    border: `1px solid ${active ? t.color_hex : 'var(--border-subtle)'}`,
                  }}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: t.color_hex }}
                    aria-hidden="true"
                  />
                  {t.emoji && <span>{t.emoji}</span>}
                  <span>{t.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Main Content Split: Post List + Optional Detail Drawer */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 overflow-y-auto lc-scroll p-4 space-y-2.5 min-w-0">
          {actionError && (
            <ErrorRetryCard
              title="Action failed"
              message={actionError}
              onRetry={() => setActionError(null)}
              retryLabel="Dismiss"
            />
          )}

          {loading ? (
            <div className="space-y-2.5">
              <SkeletonRow />
              <SkeletonRow />
              <SkeletonRow />
            </div>
          ) : error ? (
            <ErrorRetryCard
              title="Could not load forum"
              message={error}
              retrying={retrying}
              onRetry={() => void loadData(true)}
            />
          ) : filteredPosts.length === 0 ? (
            <EmptyState
              icon={<MessageSquare size={20} strokeWidth={1.75} />}
              title={posts.length === 0 ? 'No forum posts yet' : 'No matching posts'}
              description={
                posts.length === 0
                  ? `Start the first discussion in #${channelName} with a clear title, details, and tags.`
                  : 'Try clearing your search query or switching tag filters.'
              }
              action={
                posts.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setNewPostOpen(true)}
                    className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[12.5px] font-semibold cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    <Plus size={14} />
                    <span>Create first post</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedTagId(null);
                      setShowArchived(true);
                    }}
                    className="lc-press h-8 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface-3)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Reset filters
                  </button>
                )
              }
            />
          ) : (
            filteredPosts.map((post) => {
              const author = post.author_id ? authors[post.author_id] : undefined;
              const authorName = author?.display_name || author?.username || 'Member';
              const active = selectedPostId === post.id;
              return (
                <article
                  key={post.id}
                  onClick={() => {
                    setSelectedPostId(post.id);
                    setEditingPostId(null);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedPostId(post.id);
                      setEditingPostId(null);
                    }
                  }}
                  className="lc-press rounded-[12px] p-3.5 cursor-pointer space-y-2 focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                  style={{
                    backgroundColor: active ? 'var(--surface-3)' : 'var(--surface-1)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                    opacity: post.is_archived ? 0.72 : 1,
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {post.is_pinned && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-semibold"
                            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                          >
                            <Pin size={10} strokeWidth={2} />
                            Pinned
                          </span>
                        )}
                        {post.is_locked && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-semibold"
                            style={{ backgroundColor: 'var(--accent-warm-soft)', color: 'var(--accent-warm)' }}
                          >
                            <Lock size={10} strokeWidth={2} />
                            Locked
                          </span>
                        )}
                        {post.is_archived && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-semibold"
                            style={{ backgroundColor: 'var(--surface-4)', color: 'var(--text-secondary)' }}
                          >
                            <Archive size={10} strokeWidth={2} />
                            Archived
                          </span>
                        )}
                        <h3 className="text-[14px] font-semibold leading-snug truncate">
                          {post.title}
                        </h3>
                      </div>
                      {post.body && (
                        <p
                          className="text-[12.5px] leading-relaxed line-clamp-2"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {post.body}
                        </p>
                      )}
                    </div>

                    <div
                      className="inline-flex items-center gap-1 text-[11.5px] shrink-0 tabular-nums px-2 py-1 rounded-[7px]"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                    >
                      <MessageSquare size={12} strokeWidth={1.75} />
                      <span>{post.reply_count}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar
                        initials={initialsOf(authorName)}
                        imageUrl={author?.avatar_url}
                        color="#4F7DF3"
                        size={20}
                      />
                      <span className="text-[11.5px] font-medium truncate" style={{ color: 'var(--text-secondary)' }}>
                        {authorName}
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {formatRelative(sortMode === 'newest' ? post.created_at : post.last_activity_at)}
                      </span>
                    </div>

                    {post.tag_ids.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap">
                        {post.tag_ids.map((tid) => {
                          const t = tagMap.get(tid);
                          if (!t) return null;
                          return (
                            <span
                              key={tid}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium"
                              style={{
                                backgroundColor: `${t.color_hex}22`,
                                color: 'var(--text-primary)',
                                border: `1px solid ${t.color_hex}66`,
                              }}
                            >
                              {t.emoji && <span>{t.emoji}</span>}
                              <span>{t.name}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Selected Post Detail Drawer */}
        {selectedPost && (
          <aside
            className="w-full max-w-[380px] shrink-0 flex flex-col min-h-0"
            style={{ backgroundColor: 'var(--surface-1)', borderLeft: '1px solid var(--border-subtle)' }}
          >
            <div
              className="h-11 px-3.5 flex items-center justify-between gap-2 shrink-0"
              style={{ borderBottom: '1px solid var(--border-subtle)' }}
            >
              <span className="text-[12.5px] font-semibold truncate">Post Details</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedPostId(null);
                  setEditingPostId(null);
                }}
                aria-label="Close post details"
                className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={14} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto lc-scroll p-4 space-y-4">
              {editingPostId === selectedPost.id ? (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={editTitle}
                    maxLength={120}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full h-9 px-3 rounded-[8px] text-[13px] font-medium"
                    style={inputStyle}
                  />
                  <textarea
                    rows={6}
                    value={editBody}
                    maxLength={4000}
                    onChange={(e) => setEditBody(e.target.value)}
                    className="w-full p-3 rounded-[8px] text-[13px] resize-y"
                    style={inputStyle}
                  />
                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {tags.map((t) => {
                        const active = editTagIds.includes(t.id);
                        const lockedTag = t.moderated && !canModerate;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            disabled={lockedTag}
                            onClick={() => togglePostTagSelection(t.id, editTagIds, setEditTagIds)}
                            className="lc-press inline-flex items-center gap-1 h-6 px-2 rounded-full text-[11px] font-medium cursor-pointer disabled:opacity-40"
                            style={{
                              backgroundColor: active ? `${t.color_hex}33` : 'var(--surface-3)',
                              border: `1px solid ${active ? t.color_hex : 'var(--border-subtle)'}`,
                              color: 'var(--text-primary)',
                            }}
                          >
                            {t.emoji && <span>{t.emoji}</span>}
                            <span>{t.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingPostId(null)}
                      className="lc-press h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer"
                      style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingEdit}
                      onClick={() => void handleSaveEdit(selectedPost)}
                      className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer disabled:opacity-60"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      {savingEdit ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                      <span>Save</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {selectedPost.is_pinned && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-semibold"
                          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          <Pin size={10} />
                          Pinned
                        </span>
                      )}
                      {selectedPost.is_locked && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-semibold"
                          style={{ backgroundColor: 'var(--accent-warm-soft)', color: 'var(--accent-warm)' }}
                        >
                          <Lock size={10} />
                          Locked
                        </span>
                      )}
                      {selectedPost.is_archived && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-semibold"
                          style={{ backgroundColor: 'var(--surface-4)', color: 'var(--text-secondary)' }}
                        >
                          <Archive size={10} />
                          Archived
                        </span>
                      )}
                    </div>

                    <h3 className="text-[16px] font-semibold leading-snug break-words">
                      {selectedPost.title}
                    </h3>

                    <div className="flex items-center gap-2">
                      {(() => {
                        const a = selectedPost.author_id ? authors[selectedPost.author_id] : undefined;
                        const name = a?.display_name || a?.username || 'Member';
                        return (
                          <>
                            <Avatar initials={initialsOf(name)} imageUrl={a?.avatar_url} color="#4F7DF3" size={24} />
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-medium truncate">{name}</div>
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                Posted {new Date(selectedPost.created_at).toLocaleString()}
                              </div>
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  {selectedPost.tag_ids.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedPost.tag_ids.map((tid) => {
                        const t = tagMap.get(tid);
                        if (!t) return null;
                        return (
                          <span
                            key={tid}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium"
                            style={{
                              backgroundColor: `${t.color_hex}22`,
                              border: `1px solid ${t.color_hex}66`,
                              color: 'var(--text-primary)',
                            }}
                          >
                            {t.emoji && <span>{t.emoji}</span>}
                            <span>{t.name}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  <div
                    className="p-3.5 rounded-[10px] text-[13.5px] leading-relaxed whitespace-pre-wrap break-words"
                    style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                  >
                    {selectedPost.body || <span style={{ color: 'var(--text-muted)' }}>No additional details.</span>}
                  </div>

                  {/* Open Thread Action */}
                  {onOpenPost && selectedPost.starter_message_id && (
                    <button
                      type="button"
                      onClick={() => onOpenPost(selectedPost.starter_message_id!)}
                      className="lc-press w-full h-9 px-3 rounded-[8px] inline-flex items-center justify-center gap-2 text-[12.5px] font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      <ExternalLink size={14} strokeWidth={1.75} />
                      <span>Open Discussion ({selectedPost.reply_count} replies)</span>
                    </button>
                  )}

                  {/* Moderation / Author Controls */}
                  {(canModerate || canEditSelected(selectedPost) || canDeleteSelected(selectedPost)) && (
                    <div
                      className="pt-3 space-y-2"
                      style={{ borderTop: '1px solid var(--border-subtle)' }}
                    >
                      <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                        Actions
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {canModerate && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleToggleFlag(selectedPost, 'is_pinned')}
                              className="lc-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: selectedPost.is_pinned ? 'var(--accent-soft)' : 'var(--surface-3)',
                                border: '1px solid var(--border-default)',
                                color: selectedPost.is_pinned ? 'var(--accent)' : 'var(--text-primary)',
                              }}
                            >
                              <Pin size={12} />
                              <span>{selectedPost.is_pinned ? 'Unpin' : 'Pin'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleToggleFlag(selectedPost, 'is_locked')}
                              className="lc-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: selectedPost.is_locked ? 'var(--accent-warm-soft)' : 'var(--surface-3)',
                                border: '1px solid var(--border-default)',
                                color: selectedPost.is_locked ? 'var(--accent-warm)' : 'var(--text-primary)',
                              }}
                            >
                              {selectedPost.is_locked ? <Unlock size={12} /> : <Lock size={12} />}
                              <span>{selectedPost.is_locked ? 'Unlock' : 'Lock'}</span>
                            </button>
                          </>
                        )}

                        {canEditSelected(selectedPost) && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleToggleFlag(selectedPost, 'is_archived')}
                              className="lc-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: 'var(--surface-3)',
                                border: '1px solid var(--border-default)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              <Archive size={12} />
                              <span>{selectedPost.is_archived ? 'Unarchive' : 'Archive'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => startEditingPost(selectedPost)}
                              className="lc-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: 'var(--surface-3)',
                                border: '1px solid var(--border-default)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              <Pencil size={12} />
                              <span>Edit</span>
                            </button>
                          </>
                        )}

                        {canDeleteSelected(selectedPost) && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(selectedPost)}
                            className="lc-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] text-[12px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'rgba(218, 55, 60, 0.12)',
                              border: '1px solid rgba(218, 55, 60, 0.30)',
                              color: 'var(--status-dnd)',
                            }}
                          >
                            <Trash2 size={12} />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* New Post Dialog */}
      <Dialog.Root open={newPostOpen} onOpenChange={(o) => { if (!postSubmitting) setNewPostOpen(o); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[70]" style={{ backgroundColor: 'rgba(0,0,0,0.62)' }} />
          <Dialog.Content
            aria-describedby={undefined}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[71] w-[94vw] max-w-[540px] rounded-[14px] overflow-hidden focus:outline-none"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-popover)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="px-5 py-3.5 flex items-center justify-between"
              style={{ backgroundColor: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}
            >
              <Dialog.Title className="text-[15px] font-semibold">
                New Forum Post · #{channelName}
              </Dialog.Title>
              <Dialog.Close asChild disabled={postSubmitting}>
                <button
                  type="button"
                  aria-label="Close new post dialog"
                  className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X size={15} />
                </button>
              </Dialog.Close>
            </div>

            <div className="p-5 space-y-3.5">
              {postFormError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-[8px] text-[12.5px]"
                  style={{
                    backgroundColor: 'rgba(218, 55, 60, 0.12)',
                    border: '1px solid rgba(218, 55, 60, 0.30)',
                    color: 'var(--status-dnd)',
                  }}
                >
                  {postFormError}
                </div>
              )}

              <label className="block space-y-1.5 text-[12px]">
                <div className="flex justify-between">
                  <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Title</span>
                  <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {postTitle.length}/120
                  </span>
                </div>
                <input
                  type="text"
                  maxLength={120}
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder="Give your discussion a clear title"
                  className="w-full h-9 px-3 rounded-[8px] text-[13px]"
                  style={inputStyle}
                />
              </label>

              <label className="block space-y-1.5 text-[12px]">
                <div className="flex justify-between">
                  <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Message</span>
                  <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {postBody.length}/4000
                  </span>
                </div>
                <textarea
                  rows={5}
                  maxLength={4000}
                  value={postBody}
                  onChange={(e) => setPostBody(e.target.value)}
                  placeholder="Share details, steps, screenshots, or questions..."
                  className="w-full p-3 rounded-[8px] text-[13px] resize-y"
                  style={inputStyle}
                />
              </label>

              {tags.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Tags
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((t) => {
                      const active = postTagIds.includes(t.id);
                      const disabledTag = t.moderated && !canModerate;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          disabled={disabledTag}
                          title={disabledTag ? 'Moderator-only tag' : undefined}
                          onClick={() => togglePostTagSelection(t.id, postTagIds, setPostTagIds)}
                          className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[12px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          style={{
                            backgroundColor: active ? `${t.color_hex}33` : 'var(--surface-3)',
                            border: `1px solid ${active ? t.color_hex : 'var(--border-subtle)'}`,
                            color: 'var(--text-primary)',
                          }}
                        >
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color_hex }} />
                          {t.emoji && <span>{t.emoji}</span>}
                          <span>{t.name}</span>
                          {t.moderated && <Lock size={10} style={{ color: 'var(--text-muted)' }} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <Dialog.Close asChild disabled={postSubmitting}>
                  <button
                    type="button"
                    className="lc-press h-9 px-3.5 rounded-[8px] text-[13px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface-3)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="button"
                  disabled={postSubmitting}
                  onClick={() => void handleCreatePost()}
                  className="lc-press h-9 px-4 rounded-[8px] inline-flex items-center gap-2 text-[13px] font-semibold cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {postSubmitting && <Loader2 size={14} className="animate-spin" />}
                  <span>Publish Post</span>
                </button>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Tag Management Dialog (Moderators) */}
      <Dialog.Root open={tagModalOpen} onOpenChange={setTagModalOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[70]" style={{ backgroundColor: 'rgba(0,0,0,0.62)' }} />
          <Dialog.Content
            aria-describedby={undefined}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[71] w-[94vw] max-w-[460px] max-h-[82vh] flex flex-col rounded-[14px] overflow-hidden focus:outline-none"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-popover)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="px-5 py-3.5 flex items-center justify-between shrink-0"
              style={{ backgroundColor: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}
            >
              <Dialog.Title className="text-[15px] font-semibold">Manage Forum Tags</Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close tags dialog"
                  className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X size={15} />
                </button>
              </Dialog.Close>
            </div>

            <div className="p-5 overflow-y-auto lc-scroll space-y-4">
              {tagError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-[8px] text-[12px]"
                  style={{
                    backgroundColor: 'rgba(218, 55, 60, 0.12)',
                    border: '1px solid rgba(218, 55, 60, 0.30)',
                    color: 'var(--status-dnd)',
                  }}
                >
                  {tagError}
                </div>
              )}

              <div
                className="p-3.5 rounded-[10px] space-y-3"
                style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
              >
                <div className="text-[12.5px] font-semibold">Create Tag</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newTagEmoji}
                    maxLength={16}
                    onChange={(e) => setNewTagEmoji(e.target.value)}
                    placeholder="🏷"
                    aria-label="Tag emoji"
                    className="w-12 h-8 px-2 rounded-[7px] text-center text-[13px]"
                    style={inputStyle}
                  />
                  <input
                    type="text"
                    value={newTagName}
                    maxLength={32}
                    onChange={(e) => setNewTagName(e.target.value)}
                    placeholder="e.g. Bug Report"
                    className="flex-1 h-8 px-2.5 rounded-[7px] text-[12.5px]"
                    style={inputStyle}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    {TAG_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setNewTagColor(hex)}
                        aria-label={`Select color ${hex}`}
                        className="w-5 h-5 rounded-full cursor-pointer"
                        style={{
                          backgroundColor: hex,
                          outline: newTagColor === hex ? '2px solid var(--text-primary)' : 'none',
                          outlineOffset: 2,
                        }}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-2 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    <span>Mod only</span>
                    <LcSwitch
                      checked={newTagModerated}
                      onCheckedChange={setNewTagModerated}
                      ariaLabel="Moderator only tag"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={tagBusy}
                  onClick={() => void handleCreateTag()}
                  className="lc-press w-full h-8 rounded-[7px] inline-flex items-center justify-center gap-1.5 text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {tagBusy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                  <span>Add Tag</span>
                </button>
              </div>

              <div className="space-y-1.5">
                {tags.length === 0 ? (
                  <p className="text-[12.5px] text-center py-4" style={{ color: 'var(--text-muted)' }}>
                    No tags created yet.
                  </p>
                ) : (
                  tags.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-[8px]"
                      style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color_hex }} />
                        {t.emoji && <span>{t.emoji}</span>}
                        <span className="text-[13px] font-medium truncate">{t.name}</span>
                        {t.moderated && (
                          <span
                            className="text-[10.5px] px-1.5 py-0.5 rounded-[4px]"
                            style={{ backgroundColor: 'var(--surface-4)', color: 'var(--text-muted)' }}
                          >
                            Mod
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setDeleteTagTarget(t)}
                        aria-label={`Delete tag ${t.name}`}
                        className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                        style={{ color: 'var(--status-dnd)' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}
        title="Delete forum post?"
        description={deleteTarget ? `Permanently remove "${deleteTarget.title}" from #${channelName}?` : ''}
        confirmLabel="Delete Post"
        destructive
        onConfirm={handleDeletePost}
      />

      <ConfirmDialog
        open={Boolean(deleteTagTarget)}
        onOpenChange={(o) => { if (!o) setDeleteTagTarget(null); }}
        title="Delete tag?"
        description={deleteTagTarget ? `Remove the "${deleteTagTarget.name}" tag from #${channelName}?` : ''}
        confirmLabel="Delete Tag"
        destructive
        onConfirm={handleDeleteTag}
      />
    </div>
  );
}
