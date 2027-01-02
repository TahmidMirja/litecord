// Safe zero-XSS inline markdown tokenizer & URL sanitizer for LiteCord.
// Zero dangerouslySetInnerHTML, zero catastrophic regex backtracking, strict http/https URL allowlist.

export type MarkdownToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string; children: MarkdownToken[] }
  | { type: 'italic'; value: string; children: MarkdownToken[] }
  | { type: 'code'; value: string }
  | { type: 'spoiler'; value: string; children: MarkdownToken[] }
  | { type: 'mention'; value: string; target: string; kind: 'user' | 'role' }
  | { type: 'channel'; value: string; target: string }
  | { type: 'link'; value: string; href: string };

export interface TokenizeOptions {
  /** Role names (without leading `@`) to classify as `kind: 'role'`. Case-insensitive. */
  roleNames?: Iterable<string>;
}

const DEFAULT_ROLE_NAMES = new Set(['everyone', 'here', 'admin', 'moderator', 'mod', 'founder', 'core', 'member']);
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const MAX_NESTING_DEPTH = 4;

/**
 * Validates and normalizes a URL string, strictly allowing only `http:` and `https:`.
 * Rejects `javascript:`, `data:`, `vbscript:`, `file:`, `ftp:`, control characters, and malformed URLs.
 */
export function sanitizeUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  if (!parsed.hostname) return null;
  return parsed.toString();
}

export function isSafeUrl(raw: string): boolean {
  return sanitizeUrl(raw) !== null;
}

function isWordBoundaryBefore(text: string, index: number): boolean {
  if (index <= 0) return true;
  const prev = text.charCodeAt(index - 1);
  // Allow after anything except ASCII letters, digits, or underscore
  const isWord =
    (prev >= 48 && prev <= 57) ||
    (prev >= 65 && prev <= 90) ||
    (prev >= 97 && prev <= 122) ||
    prev === 95;
  return !isWord;
}

function isValidMentionChar(ch: number): boolean {
  return (
    (ch >= 48 && ch <= 57) ||
    (ch >= 65 && ch <= 90) ||
    (ch >= 97 && ch <= 122) ||
    ch === 95 || // _
    ch === 46 || // .
    ch === 45 // -
  );
}

function isValidChannelChar(ch: number): boolean {
  return (
    (ch >= 48 && ch <= 57) ||
    (ch >= 65 && ch <= 90) ||
    (ch >= 97 && ch <= 122) ||
    ch === 95 || // _
    ch === 45 // -
  );
}

function isAsciiLetter(ch: number): boolean {
  return (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122);
}

function trimTrailingUrlPunctuation(url: string): string {
  let end = url.length;
  while (end > 0) {
    const ch = url[end - 1];
    if (ch === '.' || ch === ',' || ch === '!' || ch === '?' || ch === ';' || ch === ':') {
      end -= 1;
      continue;
    }
    if (ch === ')') {
      const slice = url.slice(0, end);
      const opens = (slice.match(/\(/g) ?? []).length;
      const closes = (slice.match(/\)/g) ?? []).length;
      if (closes > opens) {
        end -= 1;
        continue;
      }
    }
    break;
  }
  return url.slice(0, end);
}

function buildRoleSet(roleNames?: Iterable<string>): Set<string> {
  if (!roleNames) return DEFAULT_ROLE_NAMES;
  const set = new Set<string>(DEFAULT_ROLE_NAMES);
  for (const name of roleNames) {
    const normalized = name.trim().replace(/^@/, '').toLowerCase();
    if (normalized) set.add(normalized);
  }
  return set;
}

function pushText(tokens: MarkdownToken[], value: string) {
  if (!value) return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === 'text') {
    last.value += value;
  } else {
    tokens.push({ type: 'text', value });
  }
}

function scanInline(input: string, roleSet: Set<string>, depth: number): MarkdownToken[] {
  const tokens: MarkdownToken[] = [];
  const len = input.length;
  let i = 0;

  while (i < len) {
    const ch = input[i];

    // 1. Inline code span: `...` (content is strictly literal)
    if (ch === '`') {
      const closeIdx = input.indexOf('`', i + 1);
      if (closeIdx > i + 1) {
        tokens.push({ type: 'code', value: input.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
      pushText(tokens, ch);
      i += 1;
      continue;
    }

    // 2. Spoiler: ||...||
    if (depth < MAX_NESTING_DEPTH && ch === '|' && input[i + 1] === '|') {
      const closeIdx = input.indexOf('||', i + 2);
      if (closeIdx > i + 2) {
        const inner = input.slice(i + 2, closeIdx);
        tokens.push({
          type: 'spoiler',
          value: inner,
          children: scanInline(inner, roleSet, depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
      pushText(tokens, '||');
      i += 2;
      continue;
    }

    // 3. Bold: **...**
    if (depth < MAX_NESTING_DEPTH && ch === '*' && input[i + 1] === '*') {
      const closeIdx = input.indexOf('**', i + 2);
      if (closeIdx > i + 2) {
        const inner = input.slice(i + 2, closeIdx);
        tokens.push({
          type: 'bold',
          value: inner,
          children: scanInline(inner, roleSet, depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
      pushText(tokens, '**');
      i += 2;
      continue;
    }

    // 4. Italic: *...*
    if (depth < MAX_NESTING_DEPTH && ch === '*' && input[i + 1] !== '*') {
      let closeIdx = i + 1;
      while (closeIdx < len) {
        if (input[closeIdx] === '*') {
          // Skip bold delimiters inside italic search
          if (input[closeIdx + 1] === '*') {
            closeIdx += 2;
            continue;
          }
          break;
        }
        closeIdx += 1;
      }
      if (closeIdx < len && closeIdx > i + 1 && input[i + 1] !== ' ' && input[closeIdx - 1] !== ' ') {
        const inner = input.slice(i + 1, closeIdx);
        tokens.push({
          type: 'italic',
          value: inner,
          children: scanInline(inner, roleSet, depth + 1),
        });
        i = closeIdx + 1;
        continue;
      }
      pushText(tokens, ch);
      i += 1;
      continue;
    }

    // 5. Markdown link: [label](url) — strictly validated http/https
    if (ch === '[') {
      const midIdx = input.indexOf('](', i + 1);
      if (midIdx > i + 1) {
        const endIdx = input.indexOf(')', midIdx + 2);
        if (endIdx > midIdx + 2) {
          const label = input.slice(i + 1, midIdx);
          const rawUrl = input.slice(midIdx + 2, endIdx);
          // Reject labels spanning newlines
          if (!label.includes('\n')) {
            const safeHref = sanitizeUrl(rawUrl);
            if (safeHref) {
              tokens.push({ type: 'link', value: label, href: safeHref });
            } else {
              // Unsafe scheme (e.g. javascript:, data:, vbscript:) rendered inert as plain text
              pushText(tokens, label);
            }
            i = endIdx + 1;
            continue;
          }
        }
      }
      pushText(tokens, ch);
      i += 1;
      continue;
    }

    // 6. Bare http:// or https:// URL
    if ((ch === 'h' || ch === 'H') && isWordBoundaryBefore(input, i)) {
      const slice = input.slice(i, i + 8).toLowerCase();
      if (slice.startsWith('http://') || slice.startsWith('https://')) {
        let end = i;
        while (end < len) {
          const code = input.charCodeAt(end);
          if (code <= 32 || code === 60 || code === 62 || code === 34 || code === 39 || code === 96) {
            break;
          }
          // Stop before closing markdown delimiter `||`
          if (input[end] === '|' && input[end + 1] === '|') break;
          end += 1;
        }
        const rawCandidate = trimTrailingUrlPunctuation(input.slice(i, end));
        const safeHref = sanitizeUrl(rawCandidate);
        if (safeHref) {
          tokens.push({ type: 'link', value: rawCandidate, href: safeHref });
          i += rawCandidate.length;
          continue;
        }
        pushText(tokens, input.slice(i, end));
        i = end;
        continue;
      }
    }

    // 7. Mentions: @user or @role (avoid emails like name@domain.com)
    if (ch === '@' && isWordBoundaryBefore(input, i) && i + 1 < len && isValidMentionChar(input.charCodeAt(i + 1))) {
      let end = i + 1;
      while (end < len && isValidMentionChar(input.charCodeAt(end))) {
        end += 1;
      }
      // Trim trailing dot/dash so "@raihan." keeps the sentence period outside
      while (end > i + 1 && (input[end - 1] === '.' || input[end - 1] === '-')) {
        end -= 1;
      }
      const target = input.slice(i + 1, end);
      if (target.length > 0 && isAsciiLetter(target.charCodeAt(0))) {
        const kind = roleSet.has(target.toLowerCase()) ? 'role' : 'user';
        tokens.push({ type: 'mention', value: `@${target}`, target, kind });
        i = end;
        continue;
      }
      pushText(tokens, ch);
      i += 1;
      continue;
    }

    // 8. Channel references: #channel (must start with ASCII letter; avoid HTML entities like &#123;)
    if (
      ch === '#' &&
      isWordBoundaryBefore(input, i) &&
      (i === 0 || input[i - 1] !== '&') &&
      i + 1 < len &&
      isAsciiLetter(input.charCodeAt(i + 1))
    ) {
      let end = i + 1;
      while (end < len && isValidChannelChar(input.charCodeAt(end))) {
        end += 1;
      }
      while (end > i + 1 && input[end - 1] === '-') {
        end -= 1;
      }
      const target = input.slice(i + 1, end);
      if (target.length > 0) {
        tokens.push({ type: 'channel', value: `#${target}`, target });
        i = end;
        continue;
      }
    }

    pushText(tokens, ch);
    i += 1;
  }

  return tokens;
}

/**
 * Tokenizes a chat message into safe structured inline tokens.
 * Never produces HTML strings or unsafe link protocols.
 */
export function tokenizeMarkdown(text: string, options?: TokenizeOptions): MarkdownToken[] {
  if (!text) return [];
  const roleSet = buildRoleSet(options?.roleNames);
  return scanInline(text, roleSet, 0);
}

/**
 * Extracts unique, strictly validated `http:`/`https:` URLs from message text
 * for link preview cards. Ignores URLs inside inline code spans, spoilers,
 * and rejects dangerous schemes (`javascript:`, `data:`, `vbscript:`).
 */
export function extractSafeUrls(text: string): string[] {
  if (!text) return [];
  const urls: string[] = [];
  const seen = new Set<string>();

  const collect = (tokens: MarkdownToken[]) => {
    for (const tok of tokens) {
      if (tok.type === 'link') {
        const safe = sanitizeUrl(tok.href);
        if (safe && !seen.has(safe)) {
          seen.add(safe);
          urls.push(safe);
        }
      } else if (tok.type === 'bold' || tok.type === 'italic') {
        collect(tok.children);
      }
      // Deliberately skip `code` and `spoiler` tokens to avoid previewing literal code or leaking spoilers.
    }
  };

  collect(tokenizeMarkdown(text));
  return urls;
}
