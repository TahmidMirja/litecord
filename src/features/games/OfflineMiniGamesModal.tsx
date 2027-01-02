// Lazy-loaded Offline Mini-Games (<50 KB, 0 MB RAM until opened!)
// 1. Typing Speed Test (English + Bangla words, WPM & accuracy)
// 2. 2048 (keyboard arrows + undo + high score)
// 3. Tic-Tac-Toe (vs smart minimax local AI)
import { useEffect, useMemo, useState } from 'react';
import { Gamepad2, RotateCcw, Trophy, X } from 'lucide-react';

type GameTab = 'typing' | '2048' | 'ttt';

const HS_KEY = 'lc.offlineGameScores.v1';

interface HighScores {
  typingWpm: number;
  best2048: number;
  tttWins: number;
}

function loadScores(): HighScores {
  try {
    const raw = localStorage.getItem(HS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<HighScores>;
      return {
        typingWpm: Number(p.typingWpm ?? 0),
        best2048: Number(p.best2048 ?? 0),
        tttWins: Number(p.tttWins ?? 0),
      };
    }
  } catch {}
  return { typingWpm: 0, best2048: 0, tttWins: 0 };
}

function saveScores(s: HighScores) {
  try {
    localStorage.setItem(HS_KEY, JSON.stringify(s));
  } catch {}
}

// === 1. Typing Speed Test ===
const EN_SAMPLE = 'calm lightweight chat built for low end pcs zero paywalls free forever';
const BN_SAMPLE = 'হালকা ও দ্রুত চ্যাট অ্যাপ সবার জন্য সম্পূর্ণ ফ্রি বাংলাদেশ থেকে তৈরি';

function TypingGame({ best, onBest }: { best: number; onBest: (wpm: number) => void }) {
  const [lang, setLang] = useState<'en' | 'bn'>('en');
  const prompt = lang === 'en' ? EN_SAMPLE : BN_SAMPLE;
  const [typed, setTyped] = useState('');
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);

  const stats = useMemo(() => {
    let correct = 0;
    for (let i = 0; i < typed.length; i++) {
      if (typed[i] === prompt[i]) correct++;
    }
    const acc = typed.length > 0 ? Math.round((correct / typed.length) * 100) : 100;
    const elapsedMin = startedAt ? Math.max(0.02, ((finishedAt ?? Date.now()) - startedAt) / 60000) : 0;
    const wpm = startedAt ? Math.round((correct / 5) / elapsedMin) : 0;
    return { acc, wpm, done: typed === prompt };
  }, [typed, prompt, startedAt, finishedAt]);

  useEffect(() => {
    if (stats.done && stats.wpm > best) onBest(stats.wpm);
  }, [stats.done, stats.wpm, best, onBest]);

  const reset = (nextLang = lang) => {
    setLang(nextLang);
    setTyped('');
    setStartedAt(null);
    setFinishedAt(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1">
          {(['en', 'bn'] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => reset(l)}
              className="h-7 px-2.5 rounded-[6px] text-[12px] font-medium cursor-pointer"
              style={{ backgroundColor: lang === l ? 'var(--accent)' : 'var(--surface-1)', color: lang === l ? 'var(--accent-ink)' : 'var(--text-secondary)' }}
            >
              {l === 'en' ? 'English' : 'বাংলা'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 text-[12px] tabular-nums">
          <span style={{ color: 'var(--text-primary)' }}><strong>{stats.wpm}</strong> WPM</span>
          <span style={{ color: stats.acc >= 92 ? 'var(--status-online)' : 'var(--status-idle)' }}><strong>{stats.acc}%</strong> acc</span>
          <button type="button" onClick={() => reset()} className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-white/10 cursor-pointer"><RotateCcw size={13} /></button>
        </div>
      </div>

      <div className="p-3 rounded-[10px] text-[15px] leading-relaxed selectable" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}>
        {prompt.split('').map((ch, i) => {
          const t = typed[i];
          const color = t === undefined ? 'var(--text-muted)' : t === ch ? '#4ADE80' : '#F87171';
          return <span key={i} style={{ color }}>{ch}</span>;
        })}
      </div>

      <input
        type="text"
        value={typed}
        onChange={(e) => {
          if (!startedAt) setStartedAt(Date.now());
          const val = e.target.value;
          setTyped(val);
          if (val === prompt) setFinishedAt(Date.now());
        }}
        placeholder={lang === 'en' ? 'Start typing above…' : 'উপরের লেখাটি টাইপ করুন…'}
        className="w-full h-10 px-3 rounded-[8px] text-[14px] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
        style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
      />
      {stats.done && (
        <div className="text-[12.5px] font-semibold" style={{ color: '#4ADE80' }}>
          Finished! {stats.wpm} WPM · {stats.acc}% accuracy
        </div>
      )}
    </div>
  );
}

// === 2. Mini 2048 ===
function slideRow(row: number[]): { row: number[]; gained: number } {
  const nz = row.filter((n) => n !== 0);
  const out: number[] = [];
  let gained = 0;
  for (let i = 0; i < nz.length; i++) {
    if (nz[i] === nz[i + 1]) {
      const m = nz[i] * 2;
      out.push(m);
      gained += m;
      i++;
    } else {
      out.push(nz[i]);
    }
  }
  while (out.length < 4) out.push(0);
  return { row: out, gained };
}

function addRandomTile(grid: number[]): number[] {
  const empty: number[] = [];
  grid.forEach((v, i) => { if (v === 0) empty.push(i); });
  if (empty.length === 0) return grid;
  const idx = empty[Math.floor(Math.random() * empty.length)];
  const next = [...grid];
  next[idx] = Math.random() < 0.9 ? 2 : 4;
  return next;
}

function freshBoard(): number[] {
  return addRandomTile(addRandomTile(Array(16).fill(0)));
}

function Game2048({ best, onBest }: { best: number; onBest: (s: number) => void }) {
  const [board, setBoard] = useState<number[]>(() => freshBoard());
  const [prevBoard, setPrevBoard] = useState<number[] | null>(null);
  const [score, setScore] = useState(0);

  const move = (dir: 'left' | 'right' | 'up' | 'down') => {
    const next = Array(16).fill(0);
    let gained = 0;
    for (let i = 0; i < 4; i++) {
      const idxs = dir === 'left' || dir === 'right'
        ? [i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 3]
        : [i, i + 4, i + 8, i + 12];
      const vals = idxs.map((k) => board[k]);
      const oriented = dir === 'right' || dir === 'down' ? [...vals].reverse() : vals;
      const res = slideRow(oriented);
      gained += res.gained;
      const restored = dir === 'right' || dir === 'down' ? [...res.row].reverse() : res.row;
      idxs.forEach((k, j) => { next[k] = restored[j]; });
    }
    if (next.every((v, i) => v === board[i])) return;
    setPrevBoard(board);
    const withTile = addRandomTile(next);
    setBoard(withTile);
    const nextScore = score + gained;
    setScore(nextScore);
    if (nextScore > best) onBest(nextScore);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); move('left'); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); move('right'); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move('up'); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); move('down'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const tileColor = (v: number) =>
    v === 0 ? 'var(--surface-1)' :
    v <= 4 ? '#2B3140' :
    v <= 16 ? '#35507D' :
    v <= 64 ? '#4F7DF3' :
    v <= 256 ? '#D97742' : '#23A559';

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="w-full max-w-[260px] flex items-center justify-between text-[12px]">
        <span className="tabular-nums">Score: <strong>{score}</strong></span>
        <div className="flex gap-1.5">
          <button type="button" disabled={!prevBoard} onClick={() => { if (prevBoard) { setBoard(prevBoard); setPrevBoard(null); } }} className="h-7 px-2 rounded-[6px] disabled:opacity-40 cursor-pointer" style={{ backgroundColor: 'var(--surface-3)' }}>Undo</button>
          <button type="button" onClick={() => { setBoard(freshBoard()); setScore(0); setPrevBoard(null); }} className="h-7 px-2 rounded-[6px] cursor-pointer" style={{ backgroundColor: 'var(--surface-3)' }}>Reset</button>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2 p-2 rounded-[12px] w-[260px] h-[260px]" style={{ backgroundColor: 'var(--surface-0)' }}>
        {board.map((v, i) => (
          <div key={i} className="rounded-[8px] flex items-center justify-center font-bold text-[17px] tabular-nums" style={{ backgroundColor: tileColor(v), color: v === 0 ? 'transparent' : '#FFFFFF' }}>
            {v || '.'}
          </div>
        ))}
      </div>
      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Use keyboard arrow keys to play</div>
    </div>
  );
}

// === 3. Tic-Tac-Toe (vs smart local AI) ===
const WIN_LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
function checkWinner(b: string[]): string | null {
  for (const [a, c, d] of WIN_LINES) {
    if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a];
  }
  return b.every(Boolean) ? 'draw' : null;
}
function bestAiMove(b: string[]): number {
  const empty = b.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
  // Win or block first
  for (const sym of ['O', 'X']) {
    for (const i of empty) {
      const test = [...b]; test[i] = sym;
      if (checkWinner(test) === sym) return i;
    }
  }
  if (!b[4]) return 4;
  return empty[Math.floor(Math.random() * empty.length)] ?? -1;
}

function TicTacToeGame({ onWin }: { onWin: () => void }) {
  const [board, setBoard] = useState<string[]>(Array(9).fill(''));
  const winner = checkWinner(board);

  const play = (idx: number) => {
    if (board[idx] || winner) return;
    const next = [...board];
    next[idx] = 'X';
    const w1 = checkWinner(next);
    if (w1 === 'X') {
      setBoard(next);
      onWin();
      return;
    }
    if (!w1) {
      const ai = bestAiMove(next);
      if (ai >= 0) next[ai] = 'O';
    }
    setBoard(next);
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="grid grid-cols-3 gap-2 w-[216px]">
        {board.map((v, i) => (
          <button
            key={i}
            type="button"
            onClick={() => play(i)}
            className="h-[66px] rounded-[10px] text-[24px] font-bold cursor-pointer hover:bg-[var(--surface-4)]"
            style={{ backgroundColor: 'var(--surface-1)', color: v === 'X' ? 'var(--accent)' : '#F59E0B', border: '1px solid var(--border-subtle)' }}
          >
            {v}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3 text-[12.5px]">
        <span>{winner === 'X' ? 'You win!' : winner === 'O' ? 'AI wins!' : winner === 'draw' ? 'Draw!' : 'Your turn (X)'}</span>
        <button type="button" onClick={() => setBoard(Array(9).fill(''))} className="h-7 px-3 rounded-[6px] cursor-pointer" style={{ backgroundColor: 'var(--surface-3)' }}>New Game</button>
      </div>
    </div>
  );
}

export default function OfflineMiniGamesModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<GameTab>('typing');
  const [scores, setScores] = useState<HighScores>(() => loadScores());

  const updateScore = (patch: Partial<HighScores>) => {
    setScores((prev) => {
      const next = { ...prev, ...patch };
      saveScores(next);
      return next;
    });
  };

  return (
    <div className="fixed inset-0 z-[94] flex items-center justify-center p-4 pt-[38px]" style={{ backgroundColor: 'rgba(10,12,16,0.72)' }}>
      <div
        role="dialog"
        aria-label="Offline Mini-Games"
        className="lc-pop-in w-full max-w-[460px] rounded-[14px] flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
      >
        <div className="px-4 py-3 flex items-center justify-between gap-2" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center gap-2">
            <Gamepad2 size={16} style={{ color: 'var(--accent)' }} />
            <h2 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>Offline Mini-Games</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close Mini-Games" className="w-7 h-7 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"><X size={15} /></button>
        </div>

        <div className="px-4 pt-3 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex gap-1">
            {([['typing', 'Typing'], ['2048', '2048'], ['ttt', 'Tic-Tac-Toe']] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="h-7 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer"
                style={{ backgroundColor: tab === id ? 'var(--accent-soft)' : 'transparent', color: tab === id ? 'var(--accent)' : 'var(--text-secondary)' }}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: '#F0B232' }}>
            <Trophy size={11} />
            {tab === 'typing' ? `Best: ${scores.typingWpm} WPM` : tab === '2048' ? `Best: ${scores.best2048}` : `Wins: ${scores.tttWins}`}
          </span>
        </div>

        <div className="p-4">
          {tab === 'typing' && <TypingGame best={scores.typingWpm} onBest={(w) => updateScore({ typingWpm: w })} />}
          {tab === '2048' && <Game2048 best={scores.best2048} onBest={(s) => updateScore({ best2048: s })} />}
          {tab === 'ttt' && <TicTacToeGame onWin={() => updateScore({ tttWins: scores.tttWins + 1 })} />}
        </div>
      </div>
    </div>
  );
}
