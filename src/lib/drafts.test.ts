import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDraft, DRAFT_MAX_LENGTH, getDraft, listDraftChannelIds, setDraft } from './drafts';

describe('drafts persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('saves, retrieves, and isolates drafts per channel', () => {
    setDraft('ch-general', 'Hello Mumbai route');
    setDraft('ch-dev', 'SQLite FTS5 notes');

    expect(getDraft('ch-general')).toBe('Hello Mumbai route');
    expect(getDraft('ch-dev')).toBe('SQLite FTS5 notes');
    expect(getDraft('ch-missing')).toBe('');
    expect(listDraftChannelIds()).toEqual(['ch-dev', 'ch-general']);
  });

  it('auto-cleans empty and whitespace-only drafts', () => {
    setDraft('ch-general', 'WIP message');
    expect(listDraftChannelIds()).toEqual(['ch-general']);

    setDraft('ch-general', '');
    expect(getDraft('ch-general')).toBe('');
    expect(window.localStorage.getItem('lc.draft.ch-general')).toBeNull();
    expect(listDraftChannelIds()).toEqual([]);

    setDraft('ch-dev', 'Another draft');
    setDraft('ch-dev', '   \n\t  ');
    expect(getDraft('ch-dev')).toBe('');
    expect(window.localStorage.getItem('lc.draft.ch-dev')).toBeNull();
  });

  it('caps stored drafts at DRAFT_MAX_LENGTH (4000)', () => {
    const oversized = 'a'.repeat(DRAFT_MAX_LENGTH + 500);
    setDraft('ch-long', oversized);

    const saved = getDraft('ch-long');
    expect(saved.length).toBe(DRAFT_MAX_LENGTH);
    expect(saved).toBe('a'.repeat(DRAFT_MAX_LENGTH));
  });

  it('truncates pre-existing oversized localStorage entries on read', () => {
    window.localStorage.setItem('lc.draft.ch-huge', 'z'.repeat(DRAFT_MAX_LENGTH + 250));
    expect(getDraft('ch-huge').length).toBe(DRAFT_MAX_LENGTH);
  });

  it('clears individual drafts and ignores unrelated localStorage keys', () => {
    window.localStorage.setItem('lc.theme.v3', 'obsidian-slate');
    window.localStorage.setItem('lc.draft.ch-stale', '   ');
    setDraft('ch-1', 'keep');
    setDraft('ch-2', 'remove');

    clearDraft('ch-2');

    expect(getDraft('ch-2')).toBe('');
    expect(listDraftChannelIds()).toEqual(['ch-1']);
    expect(window.localStorage.getItem('lc.draft.ch-stale')).toBeNull();
    expect(window.localStorage.getItem('lc.theme.v3')).toBe('obsidian-slate');
  });

  it('ignores empty channelId safely', () => {
    setDraft('', 'nope');
    expect(getDraft('')).toBe('');
    clearDraft('');
    expect(listDraftChannelIds()).toEqual([]);
  });

  it('fails gracefully when localStorage throws', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => setDraft('ch-err', 'test')).not.toThrow();
    setItemSpy.mockRestore();
  });
});
