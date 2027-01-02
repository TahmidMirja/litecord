// Discord-style Create a Poll Modal — clean Question (0/300), dynamic answers, duration, multi-select.
import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { BarChart3, Plus, Trash2, X } from 'lucide-react';
import type { PollData } from '../../types/models';

export interface CreatePollModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPostPoll: (poll: PollData) => void;
}

const DURATION_OPTIONS = [
  '1 hour left',
  '4 hours left',
  '8 hours left',
  '24h left',
  '3 days left',
  '1 week left',
] as const;

export function CreatePollModal({ open, onOpenChange, onPostPoll }: CreatePollModalProps) {
  const [question, setQuestion] = useState('');
  const [answers, setAnswers] = useState<string[]>(['', '']);
  const [duration, setDuration] = useState<string>('24h left');
  const [allowMultiple, setAllowMultiple] = useState(false);

  const validAnswers = answers.map((a) => a.trim()).filter(Boolean);
  const canPost = question.trim().length > 0 && validAnswers.length >= 2;

  const handleResetAndClose = () => {
    setQuestion('');
    setAnswers(['', '']);
    setDuration('24h left');
    setAllowMultiple(false);
    onOpenChange(false);
  };

  const handlePost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPost) return;
    const now = Date.now();
    onPostPoll({
      id: `poll-${now}`,
      question: question.trim(),
      allowMultiple,
      endsIn: duration,
      options: validAnswers.slice(0, 8).map((label, i) => ({
        id: `opt-${i}-${now}`,
        label,
        votes: 0,
        voted: false,
      })),
    });
    handleResetAndClose();
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => { if (!o) handleResetAndClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-[92]"
          style={{ backgroundColor: 'rgba(10, 12, 16, 0.72)' }}
        />
        <Dialog.Content
          aria-describedby={undefined}
          className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[93] w-[94vw] max-w-[480px] rounded-[16px] p-5 space-y-4 focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 size={18} style={{ color: 'var(--accent)' }} />
              <Dialog.Title className="text-[17px] font-bold" style={{ color: 'var(--text-primary)' }}>
                Create a Poll
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close poll modal"
                className="w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>

          <form onSubmit={handlePost} className="space-y-4">
            {/* Question */}
            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Question
              </span>
              <textarea
                autoFocus
                rows={2}
                maxLength={300}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="What question do you want to ask?"
                className="w-full p-3 rounded-[9px] text-[14px] resize-none focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                style={{
                  backgroundColor: 'var(--surface-0)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="text-right text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {question.length} / 300
              </div>
            </label>

            {/* Answers */}
            <div className="space-y-2">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Answers
              </span>
              <div className="space-y-2 max-h-52 overflow-y-auto lc-scroll pr-1">
                {answers.map((ans, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={80}
                      value={ans}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAnswers((prev) => prev.map((item, i) => (i === idx ? val : item)));
                      }}
                      placeholder={`Answer ${idx + 1}`}
                      className="flex-1 h-10 px-3 rounded-[8px] text-[13.5px] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                      style={{
                        backgroundColor: 'var(--surface-0)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    {answers.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setAnswers((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={`Remove answer ${idx + 1}`}
                        className="w-9 h-9 rounded-[8px] flex items-center justify-center hover:bg-[rgba(218,55,60,0.16)] cursor-pointer shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {answers.length < 8 && (
                <button
                  type="button"
                  onClick={() => setAnswers((prev) => [...prev, ''])}
                  className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12.5px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Plus size={14} />
                  <span>Add another answer</span>
                </button>
              )}
            </div>

            {/* Duration */}
            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Duration
              </span>
              <select
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                className="w-full h-10 px-3 rounded-[8px] text-[13.5px]"
                style={{
                  backgroundColor: 'var(--surface-0)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              >
                {DURATION_OPTIONS.map((d) => (
                  <option key={d} value={d}>{d.replace(' left', '')}</option>
                ))}
              </select>
            </label>

            {/* Footer */}
            <div className="flex items-center justify-between gap-3 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
              <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={allowMultiple}
                  onChange={(e) => setAllowMultiple(e.target.checked)}
                  className="accent-[var(--accent)] w-4 h-4 rounded"
                />
                <span>Allow Multiple Answers</span>
              </label>

              <button
                type="submit"
                disabled={!canPost}
                className="lc-press h-9 px-5 rounded-[8px] text-[13px] font-semibold text-white cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Post
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
