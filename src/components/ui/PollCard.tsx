import { BarChart3, Check } from 'lucide-react';
import type { PollData } from '../../types/models';

interface PollCardProps {
  poll: PollData;
  onVote: (optionId: string) => void;
}

export function PollCard({ poll, onVote }: PollCardProps) {
  const totalVotes = poll.options.reduce((sum, o) => sum + o.votes, 0);

  return (
    <div
      className="mt-2.5 p-4 rounded-[12px] max-w-md space-y-2.5"
      style={{
        backgroundColor: 'var(--surface-1)',
        border: '1px solid var(--border-subtle)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          <BarChart3 size={15} strokeWidth={1.75} style={{ color: 'var(--accent)' }} className="shrink-0" />
          <span>{poll.question}</span>
        </div>
        {poll.endsIn && (
          <span className="tabular-nums text-[11.5px] shrink-0" style={{ color: 'var(--text-muted)' }}>
            {poll.endsIn}
          </span>
        )}
      </div>

      <div className="space-y-2">
        {poll.options.map((opt) => {
          const pct = totalVotes > 0 ? Math.round((opt.votes / totalVotes) * 100) : 0;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onVote(opt.id)}
              className="lc-press relative w-full h-10 px-3 rounded-[8px] overflow-hidden flex items-center justify-between text-left cursor-pointer"
              style={{
                backgroundColor: 'var(--surface-2)',
                border: `1px solid ${opt.voted ? 'var(--accent)' : 'var(--border-subtle)'}`,
              }}
            >
              <span
                aria-hidden="true"
                className="absolute inset-0 origin-left pointer-events-none"
                style={{
                  transform: `scaleX(${pct / 100})`,
                  backgroundColor: opt.voted ? 'var(--accent-soft)' : 'var(--surface-4)',
                  transition: 'transform 200ms var(--ease-out-calm)',
                }}
              />
              <span className="relative flex items-center gap-2 text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                {opt.voted && <Check size={14} strokeWidth={2} style={{ color: 'var(--accent)' }} />}
                <span className="truncate">{opt.label}</span>
              </span>
              <span className="relative tabular-nums text-[12px] font-medium shrink-0" style={{ color: 'var(--text-secondary)' }}>
                {pct}% · {opt.votes}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between text-[11.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
        <span>{totalVotes} vote{totalVotes === 1 ? '' : 's'}</span>
        <span>{poll.allowMultiple ? 'Multiple choice' : 'Single choice'}</span>
      </div>
    </div>
  );
}
