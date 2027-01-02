// SAFE Recursive-Descent Math Parser + Offline Unit & Cached Currency Converter
// STRICT SECURITY CONTRACT: ZERO eval(), ZERO new Function(), bounded recursion depth!

export interface CalcResult {
  kind: 'math' | 'unit' | 'currency';
  expression: string;
  formatted: string;
  detail: string;
}

const MAX_DEPTH = 24;
const MAX_INPUT_LEN = 120;

// Cached reference rates (USD base) — clearly labeled with cached timestamp
export const CACHED_RATES_UPDATED = 'Dec 2026 (cached)';
const CURRENCY_PER_USD: Record<string, number> = {
  USD: 1,
  BDT: 121.5,
  EUR: 0.92,
  INR: 85.2,
  GBP: 0.79,
};

type Token =
  | { t: 'num'; v: number }
  | { t: 'op'; v: '+' | '-' | '*' | '/' | '%' | '^' }
  | { t: 'lp' }
  | { t: 'rp' };

function tokenize(expr: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ t: 'lp' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ t: 'rp' });
      i++;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%' || ch === '^') {
      tokens.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let start = i;
      let dots = 0;
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        if (expr[i] === '.') dots++;
        if (dots > 1) return null;
        i++;
      }
      const num = Number(expr.slice(start, i));
      if (!Number.isFinite(num)) return null;
      tokens.push({ t: 'num', v: num });
      continue;
    }
    return null;
  }
  return tokens.length > 0 ? tokens : null;
}

/** Evaluates arithmetic safely via recursive descent (zero eval/Function). */
export function safeEvaluateMath(raw: string): number | null {
  const trimmed = raw.trim().replace(/^=\s*/, '');
  if (!trimmed || trimmed.length > MAX_INPUT_LEN) return null;
  const tokens = tokenize(trimmed);
  if (!tokens) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr(depth: number): number | null {
    if (depth > MAX_DEPTH) return null;
    let left = parseTerm(depth + 1);
    if (left === null) return null;
    while (peek()?.t === 'op' && (peek() as { v: string }).v.match(/^[+-]$/)) {
      const op = (consume() as { t: 'op'; v: '+' | '-' }).v;
      const right = parseTerm(depth + 1);
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return Number.isFinite(left) ? left : null;
  }

  function parseTerm(depth: number): number | null {
    if (depth > MAX_DEPTH) return null;
    let left = parsePower(depth + 1);
    if (left === null) return null;
    while (peek()?.t === 'op' && (peek() as { v: string }).v.match(/^[*\/%]$/)) {
      const op = (consume() as { t: 'op'; v: '*' | '/' | '%' }).v;
      const right = parsePower(depth + 1);
      if (right === null) return null;
      if ((op === '/' || op === '%') && right === 0) return null;
      left = op === '*' ? left * right : op === '/' ? left / right : left % right;
    }
    return Number.isFinite(left) ? left : null;
  }

  function parsePower(depth: number): number | null {
    if (depth > MAX_DEPTH) return null;
    const base = parseUnary(depth + 1);
    if (base === null) return null;
    if (peek()?.t === 'op' && (peek() as { v: string }).v === '^') {
      consume();
      const exp = parsePower(depth + 1);
      if (exp === null || Math.abs(exp) > 100) return null;
      const val = Math.pow(base, exp);
      return Number.isFinite(val) ? val : null;
    }
    return base;
  }

  function parseUnary(depth: number): number | null {
    if (depth > MAX_DEPTH) return null;
    const tok = peek();
    if (tok?.t === 'op' && (tok.v === '+' || tok.v === '-')) {
      consume();
      const inner = parseUnary(depth + 1);
      if (inner === null) return null;
      return tok.v === '-' ? -inner : inner;
    }
    return parsePrimary(depth + 1);
  }

  function parsePrimary(depth: number): number | null {
    if (depth > MAX_DEPTH) return null;
    const tok = peek();
    if (!tok) return null;
    if (tok.t === 'num') {
      consume();
      return tok.v;
    }
    if (tok.t === 'lp') {
      consume();
      const inner = parseExpr(depth + 1);
      if (inner === null) return null;
      if (peek()?.t !== 'rp') return null;
      consume();
      return inner;
    }
    return null;
  }

  const out = parseExpr(0);
  if (out === null || pos !== tokens.length) return null;
  return Math.round(out * 1e10) / 1e10;
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return '';
  return Number.isInteger(n)
    ? n.toLocaleString('en-US')
    : n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

/** Detects live math, unit conversions, and cached offline currency conversions for Ctrl+K. */
export function evaluateQuickExpression(raw: string): CalcResult | null {
  const s = raw.trim();
  if (s.length < 2 || s.length > MAX_INPUT_LEN) return null;

  // 1. Unit / Currency conversion: e.g. "10 km to mi", "100 USD to BDT", "32 C to F", "2048 MB in GB"
  const convMatch = s.match(/^(-?\d+(?:\.\d+)?)\s*([a-zA-Z°]+)\s+(?:to|in)\s+([a-zA-Z°]+)$/i);
  if (convMatch) {
    const val = Number(convMatch[1]);
    const from = convMatch[2].toLowerCase().replace(/^°/, '');
    const to = convMatch[3].toLowerCase().replace(/^°/, '');
    if (!Number.isFinite(val)) return null;

    // Currency
    const cuFrom = from.toUpperCase();
    const cuTo = to.toUpperCase();
    if (CURRENCY_PER_USD[cuFrom] && CURRENCY_PER_USD[cuTo]) {
      const usd = val / CURRENCY_PER_USD[cuFrom];
      const out = usd * CURRENCY_PER_USD[cuTo];
      return {
        kind: 'currency',
        expression: `${fmt(val)} ${cuFrom} → ${cuTo}`,
        formatted: `${fmt(Number(out.toFixed(2)))} ${cuTo}`,
        detail: `Offline cached rate · ${CACHED_RATES_UPDATED}`,
      };
    }

    // Distance, weight, temp, data, CSS
    let out: number | null = null;
    if (from === 'km' && to === 'mi') out = val * 0.621371;
    else if (from === 'mi' && to === 'km') out = val / 0.621371;
    else if (from === 'm' && to === 'ft') out = val * 3.28084;
    else if (from === 'ft' && to === 'm') out = val / 3.28084;
    else if (from === 'kg' && to === 'lb') out = val * 2.20462;
    else if (from === 'lb' && to === 'kg') out = val / 2.20462;
    else if (from === 'c' && to === 'f') out = (val * 9) / 5 + 32;
    else if (from === 'f' && to === 'c') out = ((val - 32) * 5) / 9;
    else if (from === 'mb' && to === 'gb') out = val / 1024;
    else if (from === 'gb' && to === 'mb') out = val * 1024;
    else if (from === 'kb' && to === 'mb') out = val / 1024;
    else if (from === 'mb' && to === 'kb') out = val * 1024;
    else if (from === 'px' && to === 'rem') out = val / 16;
    else if (from === 'rem' && to === 'px') out = val * 16;
    else if (from === 'hr' && to === 'min') out = val * 60;
    else if (from === 'min' && to === 'hr') out = val / 60;

    if (out !== null) {
      return {
        kind: 'unit',
        expression: `${val} ${from} → ${to}`,
        formatted: `${fmt(Number(out.toFixed(4)))} ${to}`,
        detail: 'Offline unit conversion · Click to copy',
      };
    }
  }

  // 2. Math expression (require either leading '=' or at least one operator so plain numbers don't hijack search)
  const hasMathTrigger = s.startsWith('=') || /[+\-*/%^()]/.test(s);
  if (!hasMathTrigger) return null;
  if (!/^=?[\d\s.+\-*/%^()]+$/.test(s)) return null;
  const val = safeEvaluateMath(s);
  if (val === null) return null;
  return {
    kind: 'math',
    expression: s.replace(/^=\s*/, ''),
    formatted: fmt(val),
    detail: 'Safe offline calculator · Click to copy',
  };
}

/** Sanitizes LAN filenames strictly against path traversal and control characters. */
export function sanitizeLanFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? 'file.bin';
  const cleaned = base
    .replace(/[\x00-\x1f<>:"|?*]/g, '_')
    .replace(/\.{2,}/g, '.')
    .trim()
    .slice(0, 120);
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'download.bin';
  return cleaned;
}
