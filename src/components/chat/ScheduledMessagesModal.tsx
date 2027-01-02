// Scheduled Messages Modal (Clock button in composer)
// Backed by public.scheduled_messages (RLS author-only). Supports Edit / Send Now / Cancel.
import { useCallback, useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { CalendarClock, Loader2, Send, Trash2, X } from 'lucide-react';
import { getSupabase } from '../../lib/supabase';
import { getActiveAuthUserId, isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

interface ScheduledRow {
  id: string;
  channel_id: string;
  content: string;
  scheduled_for: string;
  status: 'pending' | 'sent' | 'canceled';
}

function toLocalDatetimeInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ScheduledMessagesModal({
  open,
  onOpenChange,
  channelId,
  initialDraft,
  onScheduled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channelId: string;
  initialDraft: string;
  onScheduled?: () => void;
}) {
  const addToast = useAppStore((s) => s.addToast);
  const sendMessage = useAppStore((s) => s.sendMessage);

  const [content, setContent] = useState(initialDraft);
  const [when, setWhen] = useState(() => toLocalDatetimeInput(Date.now() + 30 * 60_000));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<ScheduledRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setContent(initialDraft);
      setWhen(toLocalDatetimeInput(Date.now() + 30 * 60_000));
      setError(null);
    }
  }, [open, initialDraft]);

  const loadItems = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(channelId)) return;
    setLoading(true);
    try {
      const { data } = await sb
        .from('scheduled_messages')
        .select('id,channel_id,content,scheduled_for,status')
        .eq('channel_id', channelId)
        .eq('status', 'pending')
        .order('scheduled_for', { ascending: true });
      setItems((data ?? []) as ScheduledRow[]);
    } finally {
      setLoading(false);
    }
  }, [channelId]);

  useEffect(() => {
    if (open) void loadItems();
  }, [open, loadItems]);

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = content.trim();
    if (!text) {
      setError('Enter a message first.');
      return;
    }
    const targetMs = new Date(when).getTime();
    if (!Number.isFinite(targetMs) || targetMs <= Date.now() + 10_000) {
      setError('Pick a time in the future.');
      return;
    }
    const sb = getSupabase();
    const uid = await getActiveAuthUserId();
    if (!sb || !uid || !isUuid(channelId)) {
      setError('Sign in to schedule messages.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { data, error: insErr } = await sb
        .from('scheduled_messages')
        .insert({
          channel_id: channelId,
          author_id: uid,
          content: text,
          scheduled_for: new Date(targetMs).toISOString(),
          status: 'pending',
        })
        .select('id,channel_id,content,scheduled_for,status')
        .single();
      if (insErr) throw new Error(insErr.message);
      setItems((prev) => [...prev, data as ScheduledRow].sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for)));
      setContent('');
      addToast('Message scheduled!');
      onScheduled?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not schedule message.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendNow = async (row: ScheduledRow) => {
    sendMessage(row.channel_id, row.content);
    const sb = getSupabase();
    if (sb) {
      await sb.from('scheduled_messages').update({ status: 'sent', updated_at: new Date().toISOString() }).eq('id', row.id);
    }
    setItems((prev) => prev.filter((i) => i.id !== row.id));
    addToast('Sent scheduled message');
  };

  const handleCancel = async (id: string) => {
    const sb = getSupabase();
    if (sb) {
      await sb.from('scheduled_messages').delete().eq('id', id);
    }
    setItems((prev) => prev.filter((i) => i.id !== id));
    addToast('Canceled scheduled message');
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[95]" style={{ backgroundColor: 'rgba(10,12,16,0.65)' }} />
        <Dialog.Content
          aria-describedby={undefined}
          className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[96] w-[92vw] max-w-[460px] rounded-[14px] p-5 space-y-4 focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarClock size={17} style={{ color: 'var(--accent)' }} />
              <Dialog.Title className="text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Schedule Message
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={15} />
              </button>
            </Dialog.Close>
          </div>

          <form onSubmit={(e) => void handleSchedule(e)} className="space-y-3">
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={3}
              maxLength={4000}
              placeholder="Write the message to send later…"
              className="w-full p-2.5 rounded-[8px] text-[13px] resize-none"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            />
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: '+15m', ms: 15 * 60_000 },
                { label: '+1h', ms: 60 * 60_000 },
                { label: '+3h', ms: 3 * 60 * 60_000 },
                { label: 'Tomorrow', ms: 24 * 60 * 60_000 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setWhen(toLocalDatetimeInput(Date.now() + p.ms))}
                  className="lc-press h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                  style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <input
              type="datetime-local"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
              aria-label="Scheduled date and time"
              className="w-full h-9 px-3 rounded-[8px] text-[13px]"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            />
            {error && <div role="alert" className="text-[12px]" style={{ color: 'var(--status-dnd)' }}>{error}</div>}
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="h-8 px-3 rounded-[7px] text-[12.5px] cursor-pointer hover:bg-[var(--surface-4)]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Close
                </button>
              </Dialog.Close>
              <button
                type="submit"
                disabled={saving}
                className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[7px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {saving ? <Loader2 size={13} className="animate-spin" /> : <CalendarClock size={13} />}
                <span>Schedule</span>
              </button>
            </div>
          </form>

          <div className="pt-3 space-y-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
              Pending Queue ({items.length})
            </div>
            {loading ? (
              <div className="py-3 flex justify-center">
                <Loader2 size={14} className="animate-spin" style={{ color: 'var(--text-muted)' }} />
              </div>
            ) : items.length === 0 ? (
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                No scheduled messages in this channel.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[160px] overflow-y-auto lc-scroll">
                {items.map((row) => (
                  <div
                    key={row.id}
                    className="p-2.5 rounded-[8px] flex items-center justify-between gap-2"
                    style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] truncate" style={{ color: 'var(--text-primary)' }}>{row.content}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {new Date(row.scheduled_for).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleSendNow(row)}
                        title="Send now"
                        aria-label="Send now"
                        className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                      >
                        <Send size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCancel(row.id)}
                        title="Cancel"
                        aria-label="Cancel scheduled message"
                        className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                        style={{ color: 'var(--status-dnd)' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
