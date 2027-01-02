// Forward message dialog backed by live forward_message RPC.
// Radix Dialog focus trap, Esc dismissal, duplicate-submit guard, zero backdrop blur.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Forward, Hash, Loader2, MessageSquare, Search, X } from 'lucide-react';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import type { ChatMessage } from '../../types/models';

export interface ForwardMessageModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceMessage: ChatMessage | null;
  sourceAuthorName?: string;
  onForwarded?: (targetChannelId: string, newMessageId: string) => void;
}

interface DestinationItem {
  id: string;
  label: string;
  group: string;
  isDm: boolean;
  isCurrent: boolean;
}

export function ForwardMessageModal({
  open,
  onOpenChange,
  sourceMessage,
  sourceAuthorName,
  onForwarded,
}: ForwardMessageModalProps) {
  const servers = useAppStore((s) => s.servers);
  const channels = useAppStore((s) => s.channels);
  const dms = useAppStore((s) => s.dms);
  const addToast = useAppStore((s) => s.addToast);

  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const destinations = useMemo<DestinationItem[]>(() => {
    const serverNameById = new Map<string, string>();
    for (const s of servers) serverNameById.set(s.id, s.name);

    const items: DestinationItem[] = [];
    for (const ch of channels) {
      if (ch.kind === 'voice') continue;
      if (!isUuid(ch.id)) continue;
      items.push({
        id: ch.id,
        label: `#${ch.name}`,
        group: serverNameById.get(ch.serverId) || 'Server Channels',
        isDm: false,
        isCurrent: sourceMessage?.channelId === ch.id,
      });
    }
    for (const dm of dms) {
      if (!isUuid(dm.id)) continue;
      items.push({
        id: dm.id,
        label: dm.name,
        group: 'Direct Messages',
        isDm: true,
        isCurrent: sourceMessage?.channelId === dm.id,
      });
    }
    return items;
  }, [channels, dms, servers, sourceMessage?.channelId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return destinations;
    return destinations.filter(
      (d) => d.label.toLowerCase().includes(q) || d.group.toLowerCase().includes(q),
    );
  }, [destinations, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setComment('');
      setErrorMsg(null);
      setSubmitting(false);
      inFlightRef.current = false;
      return;
    }
    const firstNonCurrent = destinations.find((d) => !d.isCurrent)?.id ?? destinations[0]?.id ?? '';
    setSelectedId((prev) => (destinations.some((d) => d.id === prev) ? prev : firstNonCurrent));
  }, [open, destinations]);

  const handleOpenChange = (next: boolean) => {
    if (submitting && !next) return;
    onOpenChange(next);
  };

  const handleForward = async () => {
    if (inFlightRef.current || submitting || !sourceMessage) return;
    if (!selectedId) {
      setErrorMsg('Choose a destination channel or direct message.');
      return;
    }
    if (!isUuid(sourceMessage.id) || !isUuid(selectedId)) {
      setErrorMsg('Forwarding requires a live signed-in message and channel.');
      return;
    }
    const sb = getSupabase();
    if (!sb) {
      setErrorMsg('Supabase is not configured.');
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const { data, error } = await sb.rpc('forward_message', {
        p_source_message_id: sourceMessage.id,
        p_target_channel_id: selectedId,
        p_comment: comment.trim(),
      });
      if (error || !data) {
        setErrorMsg(error?.message || 'Could not forward message. Check target channel permissions.');
        return;
      }

      const target = destinations.find((d) => d.id === selectedId);
      addToast(`Forwarded to ${target?.label ?? 'channel'}`);
      onForwarded?.(selectedId, String(data));
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to forward message.');
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const previewText = sourceMessage?.content?.trim()
    || (sourceMessage?.hasAttachment ? `Attachment: ${sourceMessage.attachmentName ?? 'File'}` : '')
    || (sourceMessage?.poll ? `Poll: ${sourceMessage.poll.question}` : '')
    || 'Message';

  return (
    <Dialog.Root open={open && Boolean(sourceMessage)} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-[85]"
          style={{ backgroundColor: 'rgba(10, 12, 16, 0.65)' }}
        />
        <Dialog.Content
          onEscapeKeyDown={(e) => {
            if (submitting) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (submitting) e.preventDefault();
          }}
          className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[86] w-[calc(100vw-32px)] max-w-[440px] max-h-[85vh] flex flex-col rounded-[12px] overflow-hidden focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-popover)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            className="flex items-center justify-between gap-3 px-4 py-3 shrink-0"
            style={{ borderBottom: '1px solid var(--border-subtle)' }}
          >
            <div className="min-w-0 flex items-center gap-2">
              <Forward size={16} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
              <Dialog.Title className="text-[15px] font-semibold truncate">
                Forward message
              </Dialog.Title>
            </div>
            <Dialog.Close asChild disabled={submitting}>
              <button
                type="button"
                aria-label="Close forward dialog"
                className="flex items-center justify-center w-7 h-7 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-45"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={15} strokeWidth={1.75} />
              </button>
            </Dialog.Close>
          </div>

          <div className="p-4 space-y-3 overflow-y-auto lc-scroll">
            <Dialog.Description className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              Choose an accessible channel or direct message to share this quote.
            </Dialog.Description>

            {/* Source preview */}
            <div
              className="px-3 py-2 rounded-[8px] space-y-0.5"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderLeft: '2px solid var(--accent)',
              }}
            >
              {sourceAuthorName && (
                <div className="text-[11.5px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {sourceAuthorName}
                </div>
              )}
              <div className="text-[12.5px] line-clamp-3 break-words" style={{ color: 'var(--text-primary)' }}>
                {previewText}
              </div>
            </div>

            {/* Destination search */}
            <div
              className="flex items-center gap-2 px-2.5 h-9 rounded-[8px]"
              style={{
                backgroundColor: 'var(--surface-0)',
                border: '1px solid var(--border-default)',
              }}
            >
              <Search size={14} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search channels or DMs…"
                aria-label="Filter destination channels"
                className="flex-1 min-w-0 bg-transparent text-[13px] focus:outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>

            {/* Destination list */}
            <div
              role="radiogroup"
              aria-label="Destination channel"
              className="max-h-48 overflow-y-auto lc-scroll rounded-[8px] p-1 space-y-0.5"
              style={{
                backgroundColor: 'var(--surface-1)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              {filtered.length === 0 ? (
                <div className="px-3 py-4 text-center text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                  No accessible channels or DMs match your search.
                </div>
              ) : (
                filtered.map((dest) => {
                  const active = dest.id === selectedId;
                  return (
                    <button
                      key={dest.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setSelectedId(dest.id);
                        setErrorMsg(null);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2.5 h-9 rounded-[6px] text-left cursor-pointer hover:bg-[var(--surface-4)]"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : undefined,
                        color: active ? 'var(--accent)' : 'var(--text-primary)',
                      }}
                    >
                      <span className="flex items-center gap-2 min-w-0 text-[13px] font-medium">
                        {dest.isDm ? (
                          <MessageSquare size={14} strokeWidth={1.75} className="shrink-0" />
                        ) : (
                          <Hash size={14} strokeWidth={1.75} className="shrink-0" />
                        )}
                        <span className="truncate">{dest.label}</span>
                        {dest.isCurrent && (
                          <span className="text-[11px] font-normal shrink-0" style={{ color: 'var(--text-muted)' }}>
                            (current)
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] truncate max-w-[130px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                        {dest.group}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {/* Optional comment */}
            <div className="space-y-1">
              <label
                htmlFor="forward-comment"
                className="block text-[12px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Optional note
              </label>
              <textarea
                id="forward-comment"
                rows={2}
                maxLength={500}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                onKeyDown={(e) => {
                  const native = e.nativeEvent as KeyboardEvent;
                  if (
                    e.key === 'Enter' &&
                    (e.ctrlKey || e.metaKey) &&
                    !native.isComposing &&
                    native.keyCode !== 229
                  ) {
                    e.preventDefault();
                    void handleForward();
                  }
                }}
                placeholder="Add a comment…"
                className="w-full px-3 py-2 rounded-[8px] text-[13px] resize-none focus:outline-none"
                style={{
                  backgroundColor: 'var(--surface-0)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="px-3 py-2 rounded-[8px] text-[12.5px]"
                style={{
                  backgroundColor: 'rgba(218, 55, 60, 0.12)',
                  border: '1px solid rgba(218, 55, 60, 0.32)',
                  color: 'var(--status-dnd)',
                }}
              >
                {errorMsg}
              </div>
            )}
          </div>

          <div
            className="flex items-center justify-end gap-2 px-4 py-3 shrink-0"
            style={{ borderTop: '1px solid var(--border-subtle)' }}
          >
            <Dialog.Close asChild disabled={submitting}>
              <button
                type="button"
                className="lc-press h-9 px-3.5 rounded-[8px] text-[13px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-45"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              >
                Cancel
              </button>
            </Dialog.Close>

            <button
              type="button"
              disabled={submitting || !selectedId}
              onClick={() => void handleForward()}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {submitting ? <Loader2 size={14} className="animate-spin" /> : <Forward size={14} strokeWidth={1.75} />}
              <span>Forward</span>
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
