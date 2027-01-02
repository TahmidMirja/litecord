import { describe, expect, it } from 'vitest';
import {
  buildTemplate,
  computeAlignGuides,
  exportSceneToSafeSvg,
  findNearestAnchor,
  WbHistory,
  sanitizeSceneJson,
  syncAttachedArrows,
  type WbObject,
} from './whiteboardEngine';

const box = (id: string, x: number, y: number, w = 100, h = 60): WbObject => ({
  id,
  type: 'rect',
  x,
  y,
  w,
  h,
  strokeColor: '#4F7DF3',
  fillColor: '#1E2433',
  strokeWidth: 2,
  borderStyle: 'solid',
  opacity: 1,
  zIndex: 1,
});

describe('whiteboardEngine', () => {
  it('snaps arrows magnetically to nearest shape anchor and keeps attached when moved', () => {
    const a = box('a', 100, 100, 120, 60);
    const b = box('b', 400, 100, 120, 60);
    const hit = findNearestAnchor({ x: 224, y: 128 }, [a, b], undefined, 20);
    expect(hit?.ref).toEqual({ objectId: 'a', side: 'right' });

    const arrow: WbObject = {
      ...box('arr', 220, 130, 180, 0),
      type: 'arrow',
      startAnchor: { objectId: 'a', side: 'right' },
      endAnchor: { objectId: 'b', side: 'left' },
    };

    const movedB = { ...b, x: 500, y: 200 };
    const synced = syncAttachedArrows([a, movedB, arrow]);
    const syncedArr = synced.find((o) => o.id === 'arr')!;
    expect(syncedArr.x).toBe(220);
    expect(syncedArr.y).toBe(130);
    expect(syncedArr.x + syncedArr.w).toBe(500);
    expect(syncedArr.y + syncedArr.h).toBe(230);
  });

  it('supports bounded Undo / Redo history', () => {
    const hist = new WbHistory(10);
    const s0: WbObject[] = [];
    const s1 = [box('1', 0, 0)];
    const s2 = [...s1, box('2', 100, 0)];
    hist.push(s0);
    hist.push(s1);
    expect(hist.canUndo()).toBe(true);
    const u1 = hist.undo(s2);
    expect(u1).toHaveLength(1);
    expect(hist.canRedo()).toBe(true);
    const r1 = hist.redo(u1!);
    expect(r1).toHaveLength(2);
  });

  it('computes smart alignment snap guides', () => {
    const a = box('a', 100, 100, 100, 60);
    const moving = box('m', 103, 250, 100, 60);
    const res = computeAlignGuides(moving, [a], 5);
    expect(res.dx).toBe(-3);
    expect(res.guides.some((g) => g.axis === 'x')).toBe(true);
  });

  it('strips XSS payloads from imported JSON and SVG export', () => {
    const clean = sanitizeSceneJson({
      background: 'invalid',
      objects: [
        {
          id: 'bad<script>',
          type: 'rect',
          x: 0,
          y: 0,
          w: 100,
          h: 60,
          strokeColor: 'url(javascript:alert(1))',
          fillColor: '#111317',
          text: '<img src=x onerror=alert(1)>Hello',
          imageDataUrl: 'javascript:alert(1)',
        },
        {
          id: 'evil',
          type: 'script',
          x: 0,
          y: 0,
          w: 10,
          h: 10,
        },
      ],
    });
    expect(clean.background).toBe('dot');
    expect(clean.objects).toHaveLength(1);
    expect(clean.objects[0].strokeColor).toBe('#93C5FD');
    expect(clean.objects[0].imageDataUrl).toBeUndefined();

    const svg = exportSceneToSafeSvg(clean);
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('<img');
    expect(svg).not.toContain('javascript:');
    expect(svg).toContain('&lt;img');
  });

  it('generates valid starter templates', () => {
    for (const tpl of ['blank', 'flowchart', 'mindmap', 'kanban', 'wireframe', 'gaming'] as const) {
      const scene = buildTemplate(tpl);
      expect(Array.isArray(scene.objects)).toBe(true);
      if (tpl !== 'blank') expect(scene.objects.length).toBeGreaterThan(2);
    }
  });
});
