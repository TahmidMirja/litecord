import { describe, expect, it } from 'vitest';
import { extractSafeUrls, isSafeUrl, sanitizeUrl, tokenizeMarkdown } from './markdown';

describe('sanitizeUrl / isSafeUrl', () => {
  it('accepts valid http and https URLs', () => {
    expect(sanitizeUrl('https://litecord.app/docs?v=1#top')).toBe('https://litecord.app/docs?v=1#top');
    expect(sanitizeUrl('  http://example.com  ')).toBe('http://example.com/');
    expect(isSafeUrl('https://github.com/tahmid')).toBe(true);
  });

  it('rejects javascript:, data:, vbscript:, file:, ftp:, and control-char bypasses', () => {
    expect(sanitizeUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeUrl('JAVASCRIPT:alert(document.cookie)')).toBeNull();
    expect(sanitizeUrl('java\tscript:alert(1)')).toBeNull();
    expect(sanitizeUrl('java\nscript:alert(1)')).toBeNull();
    expect(sanitizeUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBeNull();
    expect(sanitizeUrl('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeUrl('file:///C:/Windows/System32/cmd.exe')).toBeNull();
    expect(sanitizeUrl('ftp://example.com/file.zip')).toBeNull();
    expect(sanitizeUrl('//evil.example/payload')).toBeNull();
    expect(sanitizeUrl('')).toBeNull();
    expect(sanitizeUrl('not a url')).toBeNull();
    expect(isSafeUrl('javascript:void(0)')).toBe(false);
  });
});

describe('tokenizeMarkdown', () => {
  it('parses bold, italic, inline code, spoilers, mentions, roles, channels, and safe links', () => {
    const tokens = tokenizeMarkdown(
      'Hey **@Tahmid** and @Moderator, check *#general-chat* `**raw**` ||secret|| https://example.com/a.',
    );

    expect(tokens.some((t) => t.type === 'bold' && t.children.some((c) => c.type === 'mention' && c.kind === 'user' && c.target === 'Tahmid'))).toBe(true);
    expect(tokens.some((t) => t.type === 'mention' && t.kind === 'role' && t.target === 'Moderator')).toBe(true);
    expect(tokens.some((t) => t.type === 'italic' && t.children.some((c) => c.type === 'channel' && c.target === 'general-chat'))).toBe(true);
    expect(tokens.some((t) => t.type === 'code' && t.value === '**raw**')).toBe(true);
    expect(tokens.some((t) => t.type === 'spoiler' && t.value === 'secret')).toBe(true);
    expect(tokens.some((t) => t.type === 'link' && t.href === 'https://example.com/a')).toBe(true);
  });

  it('supports custom roleNames option', () => {
    const tokens = tokenizeMarkdown('Ping @builders and @raihan', { roleNames: ['Builders'] });
    expect(tokens).toEqual([
      { type: 'text', value: 'Ping ' },
      { type: 'mention', value: '@builders', target: 'builders', kind: 'role' },
      { type: 'text', value: ' and ' },
      { type: 'mention', value: '@raihan', target: 'raihan', kind: 'user' },
    ]);
  });

  it('neutralizes unsafe markdown link schemes and raw HTML strings', () => {
    const tokens = tokenizeMarkdown(
      '<img src=x onerror=alert(1)> [bad](javascript:alert(1)) [data](data:text/html,hi) [vb](vbscript:1) [ok](https://litecord.app)',
    );

    const links = tokens.filter((t) => t.type === 'link');
    expect(links).toEqual([{ type: 'link', value: 'ok', href: 'https://litecord.app/' }]);
    expect(tokens.some((t) => t.type === 'text' && t.value.includes('<img src=x onerror=alert(1)>'))).toBe(true);
    expect(tokens.some((t) => t.type === 'text' && t.value.includes('bad'))).toBe(true);
  });

  it('does not turn emails or HTML numeric entities into mentions/channels', () => {
    const tokens = tokenizeMarkdown('Email user@example.com or &#123; test');
    expect(tokens.every((t) => t.type === 'text')).toBe(true);
  });

  it('handles unmatched delimiters gracefully without dropping text', () => {
    const tokens = tokenizeMarkdown('unmatched **bold *italic `code ||spoiler');
    const joined = tokens.map((t) => t.value).join('');
    expect(joined).toBe('unmatched **bold *italic `code ||spoiler');
  });

  it('handles Bangla and English mixed text cleanly', () => {
    const tokens = tokenizeMarkdown('আজকে **রাত ৯টায়** #valorant-mum এ সবাই আসো!');
    expect(tokens.some((t) => t.type === 'bold' && t.value === 'রাত ৯টায়')).toBe(true);
    expect(tokens.some((t) => t.type === 'channel' && t.target === 'valorant-mum')).toBe(true);
  });
});

describe('extractSafeUrls', () => {
  it('returns deduplicated safe http/https URLs in order', () => {
    const input =
      'Check https://example.com/one and https://example.com/one, also [Docs](https://litecord.app/docs) and http://localhost:3000/test.';
    expect(extractSafeUrls(input)).toEqual([
      'https://example.com/one',
      'https://litecord.app/docs',
      'http://localhost:3000/test',
    ]);
  });

  it('rejects dangerous schemes and skips code spans and spoilers', () => {
    const input =
      'Bad javascript:alert(1) [x](data:text/html,hi) [y](vbscript:msg) `https://in-code.example` ||https://in-spoiler.example|| **https://in-bold.example**';
    expect(extractSafeUrls(input)).toEqual(['https://in-bold.example/']);
  });

  it('preserves balanced parentheses in Wikipedia-style URLs', () => {
    const input = '(see https://en.wikipedia.org/wiki/Opus_(audio_format)).';
    expect(extractSafeUrls(input)).toEqual(['https://en.wikipedia.org/wiki/Opus_(audio_format)']);
  });
});
