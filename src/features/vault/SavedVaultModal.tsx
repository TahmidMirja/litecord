// Bookmark / Saved Messages Vault (public.saved_messages with strict owner-only RLS)
// Tags, Search, Filter by Type, Delete, and 1-click Jump to Original Message.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bookmark, Code2, ExternalLink, FileText, Image as ImageIcon, Link2, Loader2, MessageSquare, Search, Trash2, X } from 'lucide-react';
import { getSupabase } from '../../lib/supabase';
import { useAppStore } from '../../stores/useAppStore';

export type VaultItemType = 'message' | 'code' | 'link' | 'file' | 'image';

export interface SavedVaultRow {
  id: string;
  user_id: string;
  channel_id: string | null;
  message_id: string | null;
  author_name: string;
  item_type: VaultItemType;
  content: string;
  url: string | null;
  tags: string[];
  created_at: string;
}

export async function saveMessageToVault(item: {
  channelId?: string | null;
  messageId?: string | null;
  authorName: string;
  content: string;
  url?: string | null;
  tags?: string[];
}): Promise<boolean> {
  const sb = getSupabase();
  const uid = useAppStore.getState().authUserId;
  if (!sb || !uid) return false;
  const itemType: VaultItemType = item.content.includes('```')
    ? 'code'
    : /https?:\/\//i.test(item.content) || item.url
      ? 'link'
      : 'message';
  const { error } = await sb.from('saved_messages').insert({
    user_id: uid,
    channel_id: item.channelId ?? null,
    message_id: item.messageId ?? null,
    author_name: item.authorName.slice(0, 80) || 'Member',
    item_type: itemType,
    content: item.content.slice(0, 4000),
    url: item.url ? item.url.slice(0, 2000) : null,
    tags: item.tags ?? [],
  });
  return !error;
}

export default function SavedVaultModal({ onClose }: { onClose: () => void }) {
  const authUserId = useAppStore((s) => s.authUserId);
  const selectChannel = useAppStore((s) => s.selectChannel);
  const setJumpMessageId = useAppStore((s) => s.setJumpMessageId);
  const addToast = useAppStore((s) => s.addToast);

  const [items, setItems] = useState<SavedVaultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | VaultItemType>('all');
  const [tagInput, setTagInput] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !authUserId) { setLoading(false); return; }
    setLoading(true);
    try {
      const { data } = await sb
        .from('saved_messages')
        .select('*')
        .eq('user_id', authUserId)
        .order('created_at', { ascending: false })
        .limit(100);
      setItems((data ?? []) as SavedVaultRow[]);
    } finally {
      setLoading(false);
    }
  }, [authUserId]);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (filterType !== 'all' && it.item_type !== filterType) return false;
      if (!q) return true;
      return (
        it.content.toLowerCase().includes(q) ||
        it.author_name.toLowerCase().includes(q) ||
        it.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [items, query, filterType]);

  const handleDelete = async (id: string) => {
    const sb = getSupabase();
    if (!sb) return;
    const { error } = await sb.from('saved_messages').delete().eq('id', id);
    if (!error) setItems((p) => p.filter((x) => x.id !== id));
  };

  const handleAddTag = async (row: SavedVaultRow) => {
    const clean = (tagInput[row.id] ?? '').trim().toLowerCase().slice(0, 24);
    if (!clean || row.tags.includes(clean)) return;
    const sb = getSupabase();
    if (!sb) return;
    const nextTags = [...row.tags, clean].slice(0, 6);
    const { error } = await sb.from('saved_messages').update({ tags: nextTags }).eq('id', row.id);
    if (!error) {
      setItems((p) => p.map((x) => (x.id === row.id ? { ...x, tags: nextTags } : x)));
      setTagInput((p) => ({ ...p, [row.id]: '' }));
    }
  };

  const typeIcon = (t: VaultItemType) => {
    if (t === 'code') return <Code2 size={14} />;
    if (t === 'link') return <Link2 size={14} />;
    if (t === 'image') return <ImageIcon size={14} />;
    if (t === 'file') return <FileText size={14} />;
    return <MessageSquare size={14} />;
  };

  return (
    <div className="fixed inset-0 z-[92] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(10,12,16,0.72)' }}>
      <div
        role="dialog"
        aria-label="Saved Messages Vault"
        className="lc-pop-in w-full max-w-[680px] max-h-[85vh] rounded-[14px] flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
      >
        <div className="px-5 py-3.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center gap-2">
            <Bookmark size={17} style={{ color: 'var(--accent)' }} />
            <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>Saved Messages Vault</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close vault" className="w-8 h-8 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"><X size={16} /></button>
        </div>

        <div className="p-4 space-y-3" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search saved messages, authors, or #tags…"
              className="w-full h-9 pl-9 pr-3 rounded-[8px] text-[13px]"
              style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'message', 'code', 'link', 'image', 'file'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterType(t)}
                className="h-7 px-3 rounded-full text-[12px] font-medium capitalize cursor-pointer"
                style={{
                  backgroundColor: filterType === t ? 'var(--accent)' : 'var(--surface-3)',
                  color: filterType === t ? 'var(--accent-ink)' : 'var(--text-secondary)',
                }}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto lc-scroll p-4 space-y-2.5">
          {loading ? (
            <div className="py-12 flex justify-center"><Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-muted)' }} /></div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              No saved items yet. Right-click any message → Save to Vault.
            </div>
          ) : (
            filtered.map((row) => (
              <div key={row.id} className="p-3.5 rounded-[10px] space-y-2" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                    <span style={{ color: 'var(--accent)' }}>{typeIcon(row.item_type)}</span>
                    <strong style={{ color: 'var(--text-primary)' }}>{row.author_name}</strong>
                    <span>· {new Date(row.created_at).toLocaleDateString()}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {row.channel_id && row.message_id && (
                      <button
                        type="button"
                        onClick={() => {
                          selectChannel(row.channel_id!);
                          setJumpMessageId(row.message_id!);
                          onClose();
                          addToast('Jumped to saved message!');
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2 rounded-[6px] text-[11px] font-medium hover:bg-[var(--surface-3)] cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                      >
                        <ExternalLink size={12} /> Jump
                      </button>
                    )}
                    <button type="button" onClick={() => void handleDelete(row.id)} className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[rgba(218,55,60,0.16)] cursor-pointer" style={{ color: 'var(--status-dnd)' }}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                <p className="text-[13px] whitespace-pre-wrap break-words" style={{ color: 'var(--text-primary)' }}>{row.content}</p>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {row.tags.map((tg) => (
                    <span key={tg} className="px-2 py-0.5 rounded-full text-[10.5px] font-medium" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>#{tg}</span>
                  ))}
                  <input
                    type="text"
                    value={tagInput[row.id] ?? ''}
                    onChange={(e) => setTagInput((p) => ({ ...p, [row.id]: e.target.value }))}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void handleAddTag(row); } }}
                    placeholder="+ tag"
                    className="h-6 w-20 px-2 rounded-full text-[11px]"
                    style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
