// Lazy-loaded Personal Markdown Scratchpad / Offline Notes (Bangla + English, instant local save, Send to Chat)
import { useEffect, useState } from 'react';
import { CheckSquare, NotebookPen, Send, Square, Trash2, X } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';

const NOTES_KEY = 'lc.offlineScratchpad.v1';

interface ScratchNote {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
}

function loadNotes(): ScratchNote[] {
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    const parsed = raw ? (JSON.parse(raw) as ScratchNote[]) : [];
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed
      : [{ id: 'welcome', title: 'Quick Notes', body: '- [ ] Try offline mode\n- [ ] Write notes in বাংলা or English!', updatedAt: Date.now() }];
  } catch {
    return [{ id: 'welcome', title: 'Quick Notes', body: '', updatedAt: Date.now() }];
  }
}

export default function ScratchpadModal({ onClose }: { onClose: () => void }) {
  const [notes, setNotes] = useState<ScratchNote[]>(() => loadNotes());
  const [activeId, setActiveId] = useState<string>(() => notes[0]?.id ?? 'welcome');
  const [preview, setPreview] = useState(false);

  const active = notes.find((n) => n.id === activeId) ?? notes[0];
  const viewMode = useAppStore((s) => s.viewMode);
  const activeChannelId = useAppStore((s) => s.activeChannelId);
  const activeDmId = useAppStore((s) => s.activeDmId);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const addToast = useAppStore((s) => s.addToast);

  useEffect(() => {
    try {
      localStorage.setItem(NOTES_KEY, JSON.stringify(notes.slice(0, 40)));
    } catch {}
  }, [notes]);

  const updateActive = (patch: Partial<ScratchNote>) => {
    setNotes((prev) => prev.map((n) => (n.id === active?.id ? { ...n, ...patch, updatedAt: Date.now() } : n)));
  };

  const handleSendToChat = () => {
    const target = viewMode === 'dms' ? activeDmId : activeChannelId;
    if (!target || !active?.body.trim()) {
      addToast('Open a channel or DM first to send this note.');
      return;
    }
    sendMessage(target, `**${active.title || 'Note'}**\n${active.body.trim()}`);
    addToast('Note sent to chat!');
    onClose();
  };

  const toggleChecklistLine = (lineIdx: number) => {
    if (!active) return;
    const lines = active.body.split('\n');
    const line = lines[lineIdx] ?? '';
    if (line.startsWith('- [ ] ')) lines[lineIdx] = '- [x] ' + line.slice(6);
    else if (line.startsWith('- [x] ')) lines[lineIdx] = '- [ ] ' + line.slice(6);
    updateActive({ body: lines.join('\n') });
  };

  return (
    <div className="fixed inset-0 z-[94] flex items-center justify-center p-4 pt-[38px]" style={{ backgroundColor: 'rgba(10,12,16,0.72)' }}>
      <div
        role="dialog"
        aria-label="Personal Offline Scratchpad"
        className="lc-pop-in w-full max-w-[740px] h-[min(520px,calc(100vh-64px))] rounded-[14px] flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
      >
        <div className="px-4 py-3 flex items-center justify-between gap-2 shrink-0" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center gap-2">
            <NotebookPen size={16} style={{ color: 'var(--accent)' }} />
            <h2 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>Offline Scratchpad</h2>
            <span className="text-[10.5px] px-2 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(35,165,89,0.16)', color: '#4ADE80' }}>Saved locally</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPreview((p) => !p)}
              className="lc-press h-7 px-2.5 rounded-[7px] text-[11.5px] font-medium cursor-pointer"
              style={{ backgroundColor: preview ? 'var(--accent-soft)' : 'var(--surface-3)', color: preview ? 'var(--accent)' : 'var(--text-secondary)' }}
            >
              {preview ? 'Edit' : 'Checklist'}
            </button>
            <button
              type="button"
              onClick={handleSendToChat}
              className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Send size={11} />
              <span>Send to Chat</span>
            </button>
            <button type="button" onClick={onClose} aria-label="Close Scratchpad" className="w-7 h-7 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer">
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 flex overflow-hidden">
          <aside className="w-[180px] shrink-0 p-2 space-y-1 overflow-y-auto lc-scroll" style={{ backgroundColor: 'var(--surface-1)', borderRight: '1px solid var(--border-subtle)' }}>
            <button
              type="button"
              onClick={() => {
                const n: ScratchNote = { id: `note_${Date.now()}`, title: 'Untitled Note', body: '', updatedAt: Date.now() };
                setNotes((p) => [n, ...p]);
                setActiveId(n.id);
              }}
              className="w-full h-8 rounded-[7px] text-[12px] font-medium cursor-pointer hover:bg-[var(--surface-3)]"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              + New Note
            </button>
            {notes.map((n) => (
              <div key={n.id} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setActiveId(n.id)}
                  className="flex-1 min-w-0 text-left px-2 py-1.5 rounded-[7px] text-[12px] truncate cursor-pointer"
                  style={{
                    backgroundColor: active?.id === n.id ? 'var(--surface-3)' : 'transparent',
                    color: active?.id === n.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {n.title || 'Untitled'}
                </button>
                {notes.length > 1 && (
                  <button
                    type="button"
                    aria-label="Delete note"
                    onClick={() => {
                      const next = notes.filter((x) => x.id !== n.id);
                      setNotes(next);
                      if (active?.id === n.id) setActiveId(next[0].id);
                    }}
                    className="w-5 h-5 rounded flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer"
                    style={{ color: 'var(--status-dnd)' }}
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
            ))}
          </aside>

          <div className="flex-1 min-w-0 flex flex-col p-3 gap-2">
            <input
              type="text"
              value={active?.title ?? ''}
              onChange={(e) => updateActive({ title: e.target.value })}
              placeholder="Note title…"
              className="h-8 px-2.5 rounded-[7px] text-[14px] font-semibold bg-transparent focus:bg-[var(--surface-1)] focus:outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
            {preview ? (
              <div className="flex-1 overflow-y-auto lc-scroll space-y-1.5 px-2.5 py-2 rounded-[8px]" style={{ backgroundColor: 'var(--surface-1)' }}>
                {(active?.body ?? '').split('\n').map((line, i) => {
                  if (line.startsWith('- [ ] ') || line.startsWith('- [x] ')) {
                    const checked = line.startsWith('- [x] ');
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => toggleChecklistLine(i)}
                        className="flex items-start gap-2 text-left text-[13px] w-full cursor-pointer"
                        style={{ color: checked ? 'var(--text-muted)' : 'var(--text-primary)', textDecoration: checked ? 'line-through' : 'none' }}
                      >
                        {checked ? <CheckSquare size={15} className="shrink-0 mt-0.5" style={{ color: 'var(--status-online)' }} /> : <Square size={15} className="shrink-0 mt-0.5" />}
                        <span>{line.slice(6)}</span>
                      </button>
                    );
                  }
                  return <p key={i} className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{line || '\u00a0'}</p>;
                })}
              </div>
            ) : (
              <textarea
                value={active?.body ?? ''}
                onChange={(e) => updateActive({ body: e.target.value })}
                placeholder="Write notes in English or বাংলা… use `- [ ] Task` for checklists!"
                className="flex-1 min-h-0 p-3 rounded-[8px] text-[13.5px] leading-relaxed resize-none focus:outline-none lc-scroll"
                style={{
                  backgroundColor: 'var(--surface-0)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-primary)',
                  fontFamily: 'var(--font-sans)',
                }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
