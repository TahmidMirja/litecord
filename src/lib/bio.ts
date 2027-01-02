// Pure helper to make profile bios clean and readable on narrow cards & popovers.
// Strips raw Discord fake-centering indentation, collapses excessive spaces/blank lines,
// while preserving intentional line breaks, emojis, symbols, and URLs.

export function normalizeBioText(raw: string | null | undefined): string {
  if (!raw) return '';
  const unified = raw.replace(/\r\n?/g, '\n');

  const lines = unified
    .split('\n')
    .map((line) =>
      line
        // Replace non-breaking / wide Unicode spaces used for fake alignment with normal space
        .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]+/g, ' ')
        // Trim leading/trailing spaces on every line so text aligns cleanly left
        .trim()
        // Collapse 2+ consecutive internal spaces down to a single readable space
        .replace(/ {2,}/g, ' '),
    );

  // Drop leading/trailing empty lines and collapse multiple blank lines to at most 1 empty line
  const out: string[] = [];
  let blankRun = 0;
  for (const line of lines) {
    if (line.length === 0) {
      blankRun += 1;
      if (blankRun <= 1 && out.length > 0) out.push('');
    } else {
      blankRun = 0;
      out.push(line);
    }
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}
