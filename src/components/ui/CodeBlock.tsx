// Zero-XSS Syntax-Highlighted Code Block with line numbers, language badge,
// word-wrap toggle, 1-click Copy, and inline diff highlighting (+ green / - red).
import { useMemo, useState } from 'react';
import { Check, Copy, WrapText } from 'lucide-react';

const KEYWORD_RE =
  /\b(const|let|var|function|return|async|await|if|else|for|while|switch|case|break|continue|import|from|export|default|type|interface|class|extends|new|try|catch|finally|throw|true|false|null|undefined|fn|pub|mut|impl|struct|enum|match|use|mod|def|lambda|None|True|False|select|where|insert|update|delete|create|table|alter|drop)\b/g;

function highlightLine(line: string, lang: string): React.ReactNode {
  if (lang === 'diff') {
    return line;
  }
  const trimmed = line.trimStart();
  if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('--')) {
    return <span style={{ color: '#6E7B8F' }}>{line}</span>;
  }
  const parts: React.ReactNode[] = [];
  let last = 0;
  KEYWORD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = KEYWORD_RE.exec(line)) !== null) {
    if (m.index > last) parts.push(line.slice(last, m.index));
    parts.push(
      <span key={key++} style={{ color: '#7CA4FF', fontWeight: 500 }}>
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return parts;
}

export function CodeBlock({ code, language }: { code: string; language?: string }) {
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(false);

  const lang = (language || 'text').toLowerCase().trim();
  const lines = useMemo(() => code.replace(/\n$/, '').split('\n'), [code]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div
      className="my-1.5 rounded-[10px] overflow-hidden max-w-full"
      style={{
        backgroundColor: '#0E1117',
        border: '1px solid var(--border-default)',
      }}
    >
      <div
        className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]"
        style={{ backgroundColor: 'rgba(255,255,255,0.04)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
      >
        <span className="mono-font uppercase tracking-wider font-semibold">{lang}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setWrap((w) => !w)}
            aria-label="Toggle word wrap"
            title={wrap ? 'Disable word wrap' : 'Enable word wrap'}
            className="inline-flex items-center gap-1 h-6 px-2 rounded-[5px] hover:bg-white/10 cursor-pointer"
            style={{ color: wrap ? 'var(--accent)' : 'var(--text-muted)' }}
          >
            <WrapText size={12} />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy code"
            className="inline-flex items-center gap-1 h-6 px-2 rounded-[5px] hover:bg-white/10 cursor-pointer"
            style={{ color: copied ? 'var(--status-online)' : 'var(--text-secondary)' }}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      <pre
        className={`mono-font text-[12.5px] leading-[1.55] p-3 overflow-x-auto lc-scroll ${wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}
        style={{ color: '#E2E6EE' }}
      >
        <code>
          {lines.map((line, i) => {
            const isDiffAdd = lang === 'diff' && line.startsWith('+') && !line.startsWith('+++');
            const isDiffDel = lang === 'diff' && line.startsWith('-') && !line.startsWith('---');
            return (
              <div
                key={i}
                className="flex gap-3 px-1 -mx-1 rounded-[3px]"
                style={{
                  backgroundColor: isDiffAdd
                    ? 'rgba(35,165,89,0.18)'
                    : isDiffDel
                      ? 'rgba(218,55,60,0.18)'
                      : undefined,
                  color: isDiffAdd ? '#7CE5A5' : isDiffDel ? '#F6A0A0' : undefined,
                }}
              >
                <span className="select-none text-right shrink-0 w-7 tabular-nums" style={{ color: '#4B5568' }}>
                  {i + 1}
                </span>
                <span className="flex-1 min-w-0">{highlightLine(line, lang)}</span>
              </div>
            );
          })}
        </code>
      </pre>
    </div>
  );
}
