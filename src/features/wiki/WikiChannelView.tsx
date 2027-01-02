// Feature 6: Mini Built-In Markdown Notes / Wiki Channel (strict XSS-safe rendering via RichText)
import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Edit3, Eye, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { RichText } from '../../components/ui/RichText';
import { ConfirmDialog } from '../../components/ui/primitives';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

interface WikiPageRow {
  id: string;
  server_id: string;
  channel_id: string;
  title: string;
  content_md: string;
  author_id: string | null;
  last_edited_by: string | null;
  position: number;
  updated_at: string;
}

export default function WikiChannelView({
  serverId,
  channelId,
  channelName,
}: {
  serverId: string;
  channelId: string;
  channelName: string;
}) {
  const authUserId = useAppStore((s) => s.authUserId);
  const usersById = useAppStore((s) => s.usersById);
  const addToast = useAppStore((s) => s.addToast);

  const [pages, setPages] = useState<WikiPageRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'preview' | 'split' | 'edit'>('split');
  const [titleDraft, setTitleDraft] = useState('');
  const [contentDraft, setContentDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const selected = pages.find((p) => p.id === selectedId) ?? null;

  const loadPages = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(channelId)) { setLoading(false); return; }
    const { data } = await sb
      .from('wiki_pages')
      .select('*')
      .eq('channel_id', channelId)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true });
    const rows = (data ?? []) as WikiPageRow[];
    setPages(rows);
    setSelectedId((prev) => (prev && rows.some((r) => r.id === prev) ? prev : rows[0]?.id ?? null));
    setLoading(false);
  }, [channelId]);

  useEffect(() => {
    void loadPages();
    const sb = getSupabase();
    if (!sb || !isUuid(channelId)) return;
    const ch = sb
      .channel(`wiki:${channelId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wiki_pages', filter: `channel_id=eq.${channelId}` }, () => {
        void loadPages();
      })
      .subscribe();
    return () => { void sb.removeChannel(ch); };
  }, [channelId, loadPages]);

  useEffect(() => {
    setTitleDraft(selected?.title ?? '');
    setContentDraft(selected?.content_md ?? '');
  }, [selected?.id, selected?.title, selected?.content_md]);

  const handleCreatePage = async () => {
    const sb = getSupabase();
    if (!sb || !authUserId || !isUuid(serverId) || !isUuid(channelId)) return;
    const { data, error } = await sb
      .from('wiki_pages')
      .insert({
        server_id: serverId,
        channel_id: channelId,
        title: `New Note ${pages.length + 1}`,
        content_md: `# ${channelName} Guide\n\nWrite rules, docs, or Bangla/English study notes here.\n\n- Supports **bold**, *italic*, \`code\`, and lists`,
        author_id: authUserId,
        last_edited_by: authUserId,
        position: pages.length,
      })
      .select('*')
      .single();
    if (error || !data) { addToast(error?.message ?? 'Could not create page.'); return; }
    const created = data as WikiPageRow;
    setPages((prev) => [...prev, created]);
    setSelectedId(created.id);
    setMode('split');
  };

  const handleSave = async () => {
    const sb = getSupabase();
    if (!sb || !selected || !authUserId) return;
    setSaving(true);
    const { error } = await sb
      .from('wiki_pages')
      .update({
        title: titleDraft.trim().slice(0, 120) || 'Untitled Page',
        content_md: contentDraft.slice(0, 60_000),
        last_edited_by: authUserId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', selected.id);
    setSaving(false);
    if (error) { addToast(error.message); return; }
    addToast('Wiki page saved!');
    void loadPages();
  };

  const handleDelete = async () => {
    const sb = getSupabase();
    if (!sb || !selected) return;
    await sb.from('wiki_pages').delete().eq('id', selected.id);
    setDeleteOpen(false);
    addToast('Page deleted.');
    void loadPages();
  };

  const editorName = selected?.last_edited_by ? (usersById[selected.last_edited_by]?.displayName ?? 'Member') : 'Member';

  return (
    <div className="flex-1 min-h-0 flex" style={{ backgroundColor: 'var(--surface-0)', fontFamily: "'Inter', 'Noto Sans Bengali', sans-serif" }}>
      {/* Page Sidebar Tree */}
      <aside className="w-[210px] shrink-0 flex flex-col p-2.5 gap-2 overflow-y-auto" style={{ backgroundColor: 'var(--surface-1)', borderRight: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center justify-between px-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
            <BookOpen size={12} /> Wiki Pages
          </span>
          <button type="button" onClick={() => void handleCreatePage()} title="New page" aria-label="New wiki page" className="w-6 h-6 rounded-[6px] flex items-center justify-center cursor-pointer" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)' }}>
            <Plus size={13} />
          </button>
        </div>
        {loading ? (
          <div className="py-6 flex justify-center"><Loader2 size={15} className="animate-spin" style={{ color: 'var(--text-muted)' }} /></div>
        ) : pages.length === 0 ? (
          <div className="px-2 py-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>No pages yet. Click + to create one.</div>
        ) : (
          pages.map((p) => {
            const active = p.id === selectedId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedId(p.id)}
                className="w-full text-left px-2.5 py-1.5 rounded-[7px] text-[12.5px] truncate cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  fontWeight: active ? 600 : 400,
                }}
              >
                {p.title}
              </button>
            );
          })
        )}
      </aside>

      {/* Main Editor / Preview */}
      <div className="flex-1 min-w-0 flex flex-col">
        {!selected ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <BookOpen size={28} style={{ color: 'var(--text-muted)' }} />
            <div className="text-[14px] font-medium" style={{ color: 'var(--text-primary)' }}>Welcome to #{channelName} Wiki</div>
            <button type="button" onClick={() => void handleCreatePage()} className="lc-press h-8 px-4 rounded-[8px] text-[12.5px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
              Create First Page
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 flex-wrap" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                maxLength={120}
                className="flex-1 min-w-[140px] bg-transparent text-[16px] font-semibold outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              <div className="flex items-center gap-1.5">
                {(['edit', 'split', 'preview'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className="h-7 px-2 rounded-[6px] text-[11px] font-medium capitalize cursor-pointer inline-flex items-center gap-1"
                    style={{ backgroundColor: mode === m ? 'var(--accent-soft)' : 'var(--surface-2)', color: mode === m ? 'var(--accent)' : 'var(--text-secondary)' }}
                  >
                    {m === 'edit' ? <Edit3 size={11} /> : m === 'preview' ? <Eye size={11} /> : null}
                    {m}
                  </button>
                ))}
                <button type="button" onClick={() => setDeleteOpen(true)} aria-label="Delete wiki page" className="h-7 px-2 rounded-[6px] cursor-pointer" style={{ backgroundColor: 'rgba(218,55,60,0.14)', color: '#F28B8B' }}>
                  <Trash2 size={12} />
                </button>
                <button type="button" disabled={saving} onClick={() => void handleSave()} className="lc-press inline-flex items-center gap-1 h-7 px-3 rounded-[6px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
                  <Save size={12} /> Save
                </button>
              </div>
            </div>
            <div className="px-4 py-1 text-[10.5px]" style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-subtle)' }}>
              Last edited by {editorName} · {new Date(selected.updated_at).toLocaleString()}
            </div>
            <div className="flex-1 min-h-0 flex">
              {(mode === 'edit' || mode === 'split') && (
                <textarea
                  value={contentDraft}
                  onChange={(e) => setContentDraft(e.target.value)}
                  maxLength={60_000}
                  placeholder="Write Markdown notes here (Bangla & English supported)…"
                  className="flex-1 min-w-0 p-4 bg-transparent resize-none outline-none text-[13.5px] leading-relaxed mono-font"
                  style={{ color: 'var(--text-primary)', borderRight: mode === 'split' ? '1px solid var(--border-subtle)' : 'none' }}
                />
              )}
              {(mode === 'preview' || mode === 'split') && (
                <div className="flex-1 min-w-0 p-4 overflow-y-auto text-[14px] leading-relaxed space-y-2" style={{ color: 'var(--text-primary)' }}>
                  <RichText text={contentDraft || '*Empty page.*'} />
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this wiki page?"
        description="This removes the note permanently for all server members."
        confirmLabel="Delete Page"
        destructive
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
