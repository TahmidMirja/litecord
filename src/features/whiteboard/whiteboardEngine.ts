// Pure Clean-Room Whiteboard Engine for LiteCord Pro Collaborative Whiteboard Studio.
// Zero React/DOM dependencies: geometry, magnetic anchor snapping, alignment guides,
// Undo/Redo stack, starter templates, strict XSS-safe JSON/SVG export & sanitization.

export type WbTool =
  | 'select'
  | 'hand'
  | 'pen'
  | 'marker'
  | 'eraser'
  | 'laser'
  | 'text'
  | 'sticky'
  | 'frame'
  | 'rect'
  | 'rounded'
  | 'ellipse'
  | 'diamond'
  | 'triangle'
  | 'hexagon'
  | 'parallelogram'
  | 'cylinder'
  | 'callout'
  | 'star'
  | 'line'
  | 'arrow';

export type WbBorderStyle = 'solid' | 'dashed' | 'dotted';
export type WbArrowRouting = 'straight' | 'curved' | 'elbow';
export type WbEndpoint = 'none' | 'open' | 'filled' | 'dot' | 'diamond';
export type WbAnchorSide = 'top' | 'right' | 'bottom' | 'left';
export type WbBackground = 'blank' | 'dot' | 'grid' | 'ruled';
export type WbFontFamily = 'inter' | 'bengali' | 'mono' | 'sketch';
export type WbTextAlign = 'left' | 'center' | 'right';

export interface WbPoint {
  x: number;
  y: number;
}

export interface WbAnchorRef {
  objectId: string;
  side: WbAnchorSide;
}

export interface WbObject {
  id: string;
  type:
    | 'pen'
    | 'marker'
    | 'text'
    | 'sticky'
    | 'sticker'
    | 'frame'
    | 'rect'
    | 'rounded'
    | 'ellipse'
    | 'diamond'
    | 'triangle'
    | 'hexagon'
    | 'parallelogram'
    | 'cylinder'
    | 'callout'
    | 'star'
    | 'line'
    | 'arrow'
    | 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  points?: WbPoint[];
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  borderStyle: WbBorderStyle;
  opacity: number;
  cornerRadius?: number;
  shadow?: boolean;
  text?: string;
  fontFamily?: WbFontFamily;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  textAlign?: WbTextAlign;
  textColor?: string;
  authorName?: string;
  showAuthor?: boolean;
  routing?: WbArrowRouting;
  startEndpoint?: WbEndpoint;
  endEndpoint?: WbEndpoint;
  startAnchor?: WbAnchorRef | null;
  endAnchor?: WbAnchorRef | null;
  groupId?: string | null;
  locked?: boolean;
  flipX?: boolean;
  flipY?: boolean;
  imageDataUrl?: string;
  stickerGlyph?: string;
  zIndex: number;
}

export interface WbScene {
  objects: WbObject[];
  background: WbBackground;
}

export interface WbStickerDef {
  id: string;
  label: string;
  glyph: string;
  color: string;
}

export const STICKY_COLORS = [
  { id: 'yellow', label: 'Sunny', fill: '#FEF08A', text: '#1F2328' },
  { id: 'blue', label: 'Sky', fill: '#BFDBFE', text: '#172554' },
  { id: 'green', label: 'Mint', fill: '#BBF7D0', text: '#14532D' },
  { id: 'pink', label: 'Blush', fill: '#FBCFE8', text: '#500724' },
  { id: 'purple', label: 'Iris', fill: '#DDD6FE', text: '#2E1065' },
  { id: 'slate', label: 'Slate', fill: '#262B36', text: '#F3F4F6' },
] as const;

export const WB_STICKERS: ReadonlyArray<WbStickerDef> = [
  { id: 'check', label: 'Check', glyph: '✅', color: '#23A559' },
  { id: 'cross', label: 'Cross', glyph: '❌', color: '#DA373C' },
  { id: 'question', label: 'Question', glyph: '❓', color: '#F0B232' },
  { id: 'star', label: 'Star', glyph: '⭐', color: '#FACC15' },
  { id: 'fire', label: 'Fire', glyph: '🔥', color: '#F97316' },
  { id: 'idea', label: 'Idea', glyph: '💡', color: '#EAB308' },
  { id: 'pin', label: 'Pin', glyph: '📌', color: '#EF4444' },
  { id: 'up', label: 'Thumbs Up', glyph: '👍', color: '#3B82F6' },
  { id: 'down', label: 'Thumbs Down', glyph: '👎', color: '#6B7280' },
  { id: 'vote-1', label: '+1 Vote', glyph: '+1', color: '#4F7DF3' },
  { id: 'target', label: 'Target', glyph: '🎯', color: '#EC4899' },
  { id: 'rocket', label: 'Launch', glyph: '🚀', color: '#8B5CF6' },
];

export const WB_FONT_CSS: Record<WbFontFamily, string> = {
  inter: 'Inter, "Segoe UI", system-ui, sans-serif',
  bengali: '"Noto Sans Bengali", "Nirmala UI", "Hind Siliguri", sans-serif',
  mono: '"JetBrains Mono", "Cascadia Code", Consolas, monospace',
  sketch: '"Segoe Print", "Comic Sans MS", "Bradley Hand", cursive',
};

export function createId(prefix = 'wb'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function isAnchorableShape(obj: WbObject): boolean {
  return (
    obj.type !== 'pen' &&
    obj.type !== 'marker' &&
    obj.type !== 'line' &&
    obj.type !== 'arrow' &&
    obj.type !== 'sticker' &&
    obj.type !== 'text'
  );
}

export function getShapeAnchors(obj: WbObject): Record<WbAnchorSide, WbPoint> {
  const cx = obj.x + obj.w / 2;
  const cy = obj.y + obj.h / 2;
  return {
    top: { x: cx, y: obj.y },
    right: { x: obj.x + obj.w, y: cy },
    bottom: { x: cx, y: obj.y + obj.h },
    left: { x: obj.x, y: cy },
  };
}

export function findNearestAnchor(
  pt: WbPoint,
  objects: WbObject[],
  excludeId?: string,
  snapRadius = 22,
): { ref: WbAnchorRef; point: WbPoint; dist: number } | null {
  let best: { ref: WbAnchorRef; point: WbPoint; dist: number } | null = null;
  for (const obj of objects) {
    if (obj.id === excludeId || !isAnchorableShape(obj)) continue;
    const anchors = getShapeAnchors(obj);
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const p = anchors[side];
      const dist = Math.hypot(p.x - pt.x, p.y - pt.y);
      if (dist <= snapRadius && (!best || dist < best.dist)) {
        best = { ref: { objectId: obj.id, side }, point: p, dist };
      }
    }
  }
  return best;
}

export function getObjectBounds(obj: WbObject): { minX: number; minY: number; maxX: number; maxY: number } {
  if ((obj.type === 'pen' || obj.type === 'marker') && obj.points && obj.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of obj.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = Math.max(4, obj.strokeWidth);
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  }
  const minX = Math.min(obj.x, obj.x + obj.w);
  const maxX = Math.max(obj.x, obj.x + obj.w);
  const minY = Math.min(obj.y, obj.y + obj.h);
  const maxY = Math.max(obj.y, obj.y + obj.h);
  return { minX, minY, maxX, maxY };
}

/** Keeps connected arrows dynamically attached whenever a shape moves or resizes. */
export function syncAttachedArrows(objects: WbObject[]): WbObject[] {
  const byId = new Map(objects.map((o) => [o.id, o]));
  return objects.map((obj) => {
    if (obj.type !== 'arrow' && obj.type !== 'line') return obj;
    if (!obj.startAnchor && !obj.endAnchor) return obj;
    let x1 = obj.x;
    let y1 = obj.y;
    let x2 = obj.x + obj.w;
    let y2 = obj.y + obj.h;
    if (obj.startAnchor) {
      const target = byId.get(obj.startAnchor.objectId);
      if (target) {
        const pt = getShapeAnchors(target)[obj.startAnchor.side];
        x1 = pt.x;
        y1 = pt.y;
      }
    }
    if (obj.endAnchor) {
      const target = byId.get(obj.endAnchor.objectId);
      if (target) {
        const pt = getShapeAnchors(target)[obj.endAnchor.side];
        x2 = pt.x;
        y2 = pt.y;
      }
    }
    if (x1 === obj.x && y1 === obj.y && x2 - x1 === obj.w && y2 - y1 === obj.h) return obj;
    return { ...obj, x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  });
}

export function pointInBounds(pt: WbPoint, b: { minX: number; minY: number; maxX: number; maxY: number }, pad = 6): boolean {
  return pt.x >= b.minX - pad && pt.x <= b.maxX + pad && pt.y >= b.minY - pad && pt.y <= b.maxY + pad;
}

export function distToSegment(p: WbPoint, a: WbPoint, b: WbPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function hitTestObject(pt: WbPoint, obj: WbObject): boolean {
  if ((obj.type === 'pen' || obj.type === 'marker') && obj.points && obj.points.length > 0) {
    const tol = Math.max(8, obj.strokeWidth + 4);
    for (let i = 1; i < obj.points.length; i++) {
      if (distToSegment(pt, obj.points[i - 1], obj.points[i]) <= tol) return true;
    }
    if (obj.points.length === 1) return Math.hypot(pt.x - obj.points[0].x, pt.y - obj.points[0].y) <= tol;
    return false;
  }
  if (obj.type === 'line' || obj.type === 'arrow') {
    const tol = Math.max(10, obj.strokeWidth + 5);
    return distToSegment(pt, { x: obj.x, y: obj.y }, { x: obj.x + obj.w, y: obj.y + obj.h }) <= tol;
  }
  return pointInBounds(pt, getObjectBounds(obj), 4);
}

/** Simple Undo/Redo history stack (bounded to prevent RAM creep on 4 GB PCs). */
export class WbHistory {
  private past: WbObject[][] = [];
  private future: WbObject[][] = [];
  private maxLen: number;

  constructor(maxLen = 50) {
    this.maxLen = maxLen;
  }

  push(snapshot: WbObject[]) {
    this.past.push(snapshot.map((o) => ({ ...o, points: o.points ? o.points.map((p) => ({ ...p })) : undefined })));
    if (this.past.length > this.maxLen) this.past.shift();
    this.future = [];
  }

  undo(current: WbObject[]): WbObject[] | null {
    if (this.past.length === 0) return null;
    this.future.push(current.map((o) => ({ ...o, points: o.points ? o.points.map((p) => ({ ...p })) : undefined })));
    return this.past.pop() ?? null;
  }

  redo(current: WbObject[]): WbObject[] | null {
    if (this.future.length === 0) return null;
    this.past.push(current.map((o) => ({ ...o, points: o.points ? o.points.map((p) => ({ ...p })) : undefined })));
    return this.future.pop() ?? null;
  }

  canUndo() {
    return this.past.length > 0;
  }

  canRedo() {
    return this.future.length > 0;
  }

  clear() {
    this.past = [];
    this.future = [];
  }
}

export interface WbGuideLine {
  axis: 'x' | 'y';
  pos: number;
}

export function computeAlignGuides(
  moving: WbObject,
  others: WbObject[],
  threshold = 5,
): { dx: number; dy: number; guides: WbGuideLine[] } {
  const mb = getObjectBounds(moving);
  const mx = [mb.minX, (mb.minX + mb.maxX) / 2, mb.maxX];
  const my = [mb.minY, (mb.minY + mb.maxY) / 2, mb.maxY];
  let bestDx = 0;
  let bestDy = 0;
  let bestDistX = threshold + 1;
  let bestDistY = threshold + 1;
  const guides: WbGuideLine[] = [];

  for (const o of others) {
    if (o.id === moving.id) continue;
    const b = getObjectBounds(o);
    const ox = [b.minX, (b.minX + b.maxX) / 2, b.maxX];
    const oy = [b.minY, (b.minY + b.maxY) / 2, b.maxY];
    for (const a of mx) {
      for (const c of ox) {
        const d = Math.abs(c - a);
        if (d < bestDistX) {
          bestDistX = d;
          bestDx = c - a;
        }
      }
    }
    for (const a of my) {
      for (const c of oy) {
        const d = Math.abs(c - a);
        if (d < bestDistY) {
          bestDistY = d;
          bestDy = c - a;
        }
      }
    }
  }
  if (bestDistX <= threshold) guides.push({ axis: 'x', pos: mb.minX + bestDx });
  if (bestDistY <= threshold) guides.push({ axis: 'y', pos: mb.minY + bestDy });
  return {
    dx: bestDistX <= threshold ? bestDx : 0,
    dy: bestDistY <= threshold ? bestDy : 0,
    guides,
  };
}

// Strict XSS sanitization for imported whiteboard JSON & SVG exports
const UNSAFE_DATA_URI_RE = /^(?!data:image\/(?:png|jpeg|jpg|webp);base64,)/i;

export function sanitizeHexColor(raw: unknown, fallback = '#E5E7EB'): string {
  if (typeof raw !== 'string') return fallback;
  const s = raw.trim();
  if (s === 'transparent') return 'transparent';
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(s)) return s;
  return fallback;
}

export function sanitizeSvgText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeSceneJson(raw: unknown): WbScene {
  const allowedBg: WbBackground[] = ['blank', 'dot', 'grid', 'ruled'];
  const allowedTypes = new Set<WbObject['type']>([
    'pen', 'marker', 'text', 'sticky', 'sticker', 'frame',
    'rect', 'rounded', 'ellipse', 'diamond', 'triangle', 'hexagon',
    'parallelogram', 'cylinder', 'callout', 'star', 'line', 'arrow', 'image',
  ]);
  if (!raw || typeof raw !== 'object') return { objects: [], background: 'dot' };
  const r = raw as Record<string, unknown>;
  const background: WbBackground = allowedBg.includes(r.background as WbBackground)
    ? (r.background as WbBackground)
    : 'dot';
  const arr = Array.isArray(r.objects) ? r.objects.slice(0, 600) : [];
  const objects: WbObject[] = [];
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const type = o.type as WbObject['type'];
    if (!allowedTypes.has(type)) continue;
    const num = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
    const cleanImg =
      typeof o.imageDataUrl === 'string' && !UNSAFE_DATA_URI_RE.test(o.imageDataUrl.trim())
        ? o.imageDataUrl.trim()
        : undefined;
    const cleanPoints = Array.isArray(o.points)
      ? o.points
          .slice(0, 2000)
          .filter((p): p is WbPoint => !!p && typeof p === 'object' && typeof (p as WbPoint).x === 'number' && typeof (p as WbPoint).y === 'number')
          .map((p) => ({ x: p.x, y: p.y }))
      : undefined;
    objects.push({
      id: typeof o.id === 'string' && o.id.length <= 64 ? o.id.replace(/[^a-zA-Z0-9_-]/g, '') : createId(),
      type,
      x: num(o.x, 0),
      y: num(o.y, 0),
      w: num(o.w, 120),
      h: num(o.h, 80),
      rotation: num(o.rotation, 0),
      points: cleanPoints,
      strokeColor: sanitizeHexColor(o.strokeColor, '#93C5FD'),
      fillColor: sanitizeHexColor(o.fillColor, 'transparent'),
      strokeWidth: Math.max(1, Math.min(24, num(o.strokeWidth, 2))),
      borderStyle: o.borderStyle === 'dashed' || o.borderStyle === 'dotted' ? o.borderStyle : 'solid',
      opacity: Math.max(0.05, Math.min(1, num(o.opacity, 1))),
      cornerRadius: Math.max(0, Math.min(48, num(o.cornerRadius, 10))),
      shadow: Boolean(o.shadow),
      text: typeof o.text === 'string' ? o.text.slice(0, 2000) : undefined,
      fontFamily:
        o.fontFamily === 'bengali' || o.fontFamily === 'mono' || o.fontFamily === 'sketch'
          ? o.fontFamily
          : 'inter',
      fontSize: Math.max(10, Math.min(96, num(o.fontSize, 16))),
      bold: Boolean(o.bold),
      italic: Boolean(o.italic),
      underline: Boolean(o.underline),
      strikethrough: Boolean(o.strikethrough),
      textAlign: o.textAlign === 'left' || o.textAlign === 'right' ? o.textAlign : 'center',
      textColor: sanitizeHexColor(o.textColor, '#F3F4F6'),
      authorName: typeof o.authorName === 'string' ? o.authorName.slice(0, 48) : undefined,
      showAuthor: Boolean(o.showAuthor),
      routing: o.routing === 'curved' || o.routing === 'elbow' ? o.routing : 'straight',
      startEndpoint:
        o.startEndpoint === 'open' || o.startEndpoint === 'filled' || o.startEndpoint === 'dot' || o.startEndpoint === 'diamond'
          ? o.startEndpoint
          : 'none',
      endEndpoint:
        o.endEndpoint === 'none' || o.endEndpoint === 'open' || o.endEndpoint === 'dot' || o.endEndpoint === 'diamond'
          ? o.endEndpoint
          : 'filled',
      startAnchor:
        o.startAnchor && typeof o.startAnchor === 'object'
          ? (o.startAnchor as WbAnchorRef)
          : null,
      endAnchor:
        o.endAnchor && typeof o.endAnchor === 'object'
          ? (o.endAnchor as WbAnchorRef)
          : null,
      groupId: typeof o.groupId === 'string' ? o.groupId.slice(0, 64) : null,
      locked: Boolean(o.locked),
      flipX: Boolean(o.flipX),
      flipY: Boolean(o.flipY),
      imageDataUrl: cleanImg,
      stickerGlyph: typeof o.stickerGlyph === 'string' ? o.stickerGlyph.slice(0, 12) : undefined,
      zIndex: num(o.zIndex, i),
    });
  }
  return { objects: syncAttachedArrows(objects), background };
}

/** Generates a strictly XSS-sanitized standalone SVG string (zero <script>, onload, foreignObject, or javascript:). */
export function exportSceneToSafeSvg(scene: WbScene): string {
  const sorted = [...scene.objects].sort((a, b) => a.zIndex - b.zIndex);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const o of sorted) {
    const b = getObjectBounds(o);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = 800; maxY = 500;
  }
  const pad = 40;
  const vx = Math.round(minX - pad);
  const vy = Math.round(minY - pad);
  const vw = Math.max(200, Math.round(maxX - minX + pad * 2));
  const vh = Math.max(150, Math.round(maxY - minY + pad * 2));

  const dashOf = (st: WbBorderStyle) =>
    st === 'dashed' ? 'stroke-dasharray="8 6"' : st === 'dotted' ? 'stroke-dasharray="2 5"' : '';

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}">`,
    `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#111317"/>`,
  ];

  for (const o of sorted) {
    const stroke = sanitizeHexColor(o.strokeColor, '#93C5FD');
    const fill = sanitizeHexColor(o.fillColor, 'transparent');
    const textCol = sanitizeHexColor(o.textColor, '#F3F4F6');
    const op = Math.max(0.05, Math.min(1, o.opacity)).toFixed(2);
    const sw = Math.max(1, Math.min(24, o.strokeWidth));
    const dash = dashOf(o.borderStyle);
    const safeText = o.text ? sanitizeSvgText(o.text) : '';

    if ((o.type === 'pen' || o.type === 'marker') && o.points && o.points.length > 1) {
      const d = o.points
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' ');
      parts.push(`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`);
    } else if (o.type === 'line' || o.type === 'arrow') {
      parts.push(`<line x1="${o.x.toFixed(1)}" y1="${o.y.toFixed(1)}" x2="${(o.x + o.w).toFixed(1)}" y2="${(o.y + o.h).toFixed(1)}" stroke="${stroke}" stroke-width="${sw}" ${dash} opacity="${op}"/>`);
      if (safeText) {
        parts.push(`<text x="${(o.x + o.w / 2).toFixed(1)}" y="${(o.y + o.h / 2 - 6).toFixed(1)}" fill="${textCol}" font-size="13" text-anchor="middle">${safeText}</text>`);
      }
    } else if (o.type === 'ellipse') {
      parts.push(`<ellipse cx="${(o.x + o.w / 2).toFixed(1)}" cy="${(o.y + o.h / 2).toFixed(1)}" rx="${Math.abs(o.w / 2).toFixed(1)}" ry="${Math.abs(o.h / 2).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" ${dash} opacity="${op}"/>`);
      if (safeText) parts.push(`<text x="${(o.x + o.w / 2).toFixed(1)}" y="${(o.y + o.h / 2 + 5).toFixed(1)}" fill="${textCol}" font-size="${o.fontSize ?? 15}" text-anchor="middle">${safeText}</text>`);
    } else if (o.type === 'text' || o.type === 'sticker') {
      const label = o.type === 'sticker' ? sanitizeSvgText(o.stickerGlyph || '⭐') : safeText;
      parts.push(`<text x="${(o.x + o.w / 2).toFixed(1)}" y="${(o.y + o.h / 2 + 6).toFixed(1)}" fill="${textCol}" font-size="${o.fontSize ?? (o.type === 'sticker' ? 36 : 16)}" text-anchor="middle" opacity="${op}">${label}</text>`);
    } else {
      const rx = o.type === 'rounded' || o.type === 'sticky' ? o.cornerRadius ?? 10 : 0;
      parts.push(`<rect x="${o.x.toFixed(1)}" y="${o.y.toFixed(1)}" width="${Math.abs(o.w).toFixed(1)}" height="${Math.abs(o.h).toFixed(1)}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" ${dash} opacity="${op}"/>`);
      if (safeText) parts.push(`<text x="${(o.x + o.w / 2).toFixed(1)}" y="${(o.y + o.h / 2 + 5).toFixed(1)}" fill="${textCol}" font-size="${o.fontSize ?? 14}" text-anchor="middle">${safeText}</text>`);
    }
  }
  parts.push('</svg>');
  return parts.join('\n');
}

export type WbTemplateId = 'blank' | 'flowchart' | 'mindmap' | 'kanban' | 'wireframe' | 'gaming';

export function buildTemplate(id: WbTemplateId): WbScene {
  const base = (partial: Partial<WbObject> & Pick<WbObject, 'id' | 'type' | 'x' | 'y' | 'w' | 'h'>): WbObject => ({
    strokeColor: '#4F7DF3',
    fillColor: '#1E2433',
    strokeWidth: 2,
    borderStyle: 'solid',
    opacity: 1,
    cornerRadius: 10,
    fontFamily: 'inter',
    fontSize: 15,
    textColor: '#F3F4F6',
    textAlign: 'center',
    zIndex: 1,
    ...partial,
  });

  if (id === 'flowchart') {
    const objs: WbObject[] = [
      base({ id: 'fc_1', type: 'rounded', x: 340, y: 60, w: 180, h: 64, text: 'User Request', fillColor: '#1B3A57', strokeColor: '#60A5FA', zIndex: 1 }),
      base({ id: 'fc_2', type: 'diamond', x: 330, y: 180, w: 200, h: 110, text: 'Valid Token?', fillColor: '#3B2F1B', strokeColor: '#F59E0B', zIndex: 2 }),
      base({ id: 'fc_3', type: 'cylinder', x: 140, y: 340, w: 170, h: 90, text: 'Supabase DB', fillColor: '#143326', strokeColor: '#23A559', zIndex: 3 }),
      base({ id: 'fc_4', type: 'rounded', x: 540, y: 350, w: 180, h: 68, text: '401 Unauthorized', fillColor: '#3D1E22', strokeColor: '#DA373C', zIndex: 4 }),
      base({ id: 'fc_a1', type: 'arrow', x: 430, y: 124, w: 0, h: 56, strokeColor: '#93C5FD', startAnchor: { objectId: 'fc_1', side: 'bottom' }, endAnchor: { objectId: 'fc_2', side: 'top' }, endEndpoint: 'filled', zIndex: 5 }),
      base({ id: 'fc_a2', type: 'arrow', x: 330, y: 235, w: -105, h: 105, text: 'Yes', strokeColor: '#23A559', routing: 'elbow', startAnchor: { objectId: 'fc_2', side: 'left' }, endAnchor: { objectId: 'fc_3', side: 'top' }, endEndpoint: 'filled', zIndex: 6 }),
      base({ id: 'fc_a3', type: 'arrow', x: 530, y: 235, w: 100, h: 115, text: 'No', strokeColor: '#DA373C', routing: 'elbow', startAnchor: { objectId: 'fc_2', side: 'right' }, endAnchor: { objectId: 'fc_4', side: 'top' }, endEndpoint: 'filled', zIndex: 7 }),
    ];
    return { objects: syncAttachedArrows(objs), background: 'dot' };
  }

  if (id === 'mindmap') {
    const objs: WbObject[] = [
      base({ id: 'mm_c', type: 'ellipse', x: 360, y: 220, w: 180, h: 86, text: 'Main Idea\n(মূল ধারণা)', fontFamily: 'bengali', fillColor: '#243B6B', strokeColor: '#60A5FA', zIndex: 1 }),
      base({ id: 'mm_1', type: 'sticky', x: 100, y: 80, w: 170, h: 96, text: 'Research & Goals', fillColor: '#FEF08A', strokeColor: '#EAB308', textColor: '#1F2328', zIndex: 2 }),
      base({ id: 'mm_2', type: 'sticky', x: 630, y: 80, w: 170, h: 96, text: 'Design System', fillColor: '#BFDBFE', strokeColor: '#3B82F6', textColor: '#172554', zIndex: 3 }),
      base({ id: 'mm_3', type: 'sticky', x: 100, y: 340, w: 170, h: 96, text: 'Low-RAM Tech', fillColor: '#BBF7D0', strokeColor: '#22C55E', textColor: '#14532D', zIndex: 4 }),
      base({ id: 'mm_4', type: 'sticky', x: 630, y: 340, w: 170, h: 96, text: 'Launch Plan', fillColor: '#FBCFE8', strokeColor: '#EC4899', textColor: '#500724', zIndex: 5 }),
      base({ id: 'mm_a1', type: 'arrow', x: 0, y: 0, w: 10, h: 10, routing: 'curved', strokeColor: '#EAB308', startAnchor: { objectId: 'mm_c', side: 'left' }, endAnchor: { objectId: 'mm_1', side: 'right' }, endEndpoint: 'dot', zIndex: 6 }),
      base({ id: 'mm_a2', type: 'arrow', x: 0, y: 0, w: 10, h: 10, routing: 'curved', strokeColor: '#3B82F6', startAnchor: { objectId: 'mm_c', side: 'right' }, endAnchor: { objectId: 'mm_2', side: 'left' }, endEndpoint: 'dot', zIndex: 7 }),
      base({ id: 'mm_a3', type: 'arrow', x: 0, y: 0, w: 10, h: 10, routing: 'curved', strokeColor: '#22C55E', startAnchor: { objectId: 'mm_c', side: 'left' }, endAnchor: { objectId: 'mm_3', side: 'right' }, endEndpoint: 'dot', zIndex: 8 }),
      base({ id: 'mm_a4', type: 'arrow', x: 0, y: 0, w: 10, h: 10, routing: 'curved', strokeColor: '#EC4899', startAnchor: { objectId: 'mm_c', side: 'right' }, endAnchor: { objectId: 'mm_4', side: 'left' }, endEndpoint: 'dot', zIndex: 9 }),
    ];
    return { objects: syncAttachedArrows(objs), background: 'dot' };
  }

  if (id === 'kanban') {
    const objs: WbObject[] = [
      base({ id: 'kb_f1', type: 'frame', x: 60, y: 60, w: 230, h: 380, text: 'TO DO', fillColor: 'rgba(255,255,255,0.03)', strokeColor: '#4B5563', borderStyle: 'dashed', zIndex: 0 }),
      base({ id: 'kb_f2', type: 'frame', x: 320, y: 60, w: 230, h: 380, text: 'IN PROGRESS', fillColor: 'rgba(79,125,243,0.05)', strokeColor: '#4F7DF3', borderStyle: 'dashed', zIndex: 0 }),
      base({ id: 'kb_f3', type: 'frame', x: 580, y: 60, w: 230, h: 380, text: 'DONE', fillColor: 'rgba(35,165,89,0.05)', strokeColor: '#23A559', borderStyle: 'dashed', zIndex: 0 }),
      base({ id: 'kb_s1', type: 'sticky', x: 82, y: 112, w: 186, h: 92, text: 'Voice latency tuning', fillColor: '#FEF08A', strokeColor: '#EAB308', textColor: '#1F2328', zIndex: 2 }),
      base({ id: 'kb_s2', type: 'sticky', x: 342, y: 112, w: 186, h: 92, text: 'Whiteboard Studio', fillColor: '#BFDBFE', strokeColor: '#3B82F6', textColor: '#172554', zIndex: 3 }),
      base({ id: 'kb_s3', type: 'sticky', x: 602, y: 112, w: 186, h: 92, text: '2FA TOTP Login', fillColor: '#BBF7D0', strokeColor: '#22C55E', textColor: '#14532D', zIndex: 4 }),
    ];
    return { objects: objs, background: 'grid' };
  }

  if (id === 'wireframe') {
    const objs: WbObject[] = [
      base({ id: 'wf_win', type: 'rounded', x: 100, y: 50, w: 680, h: 420, fillColor: '#161A23', strokeColor: '#4B5563', zIndex: 0 }),
      base({ id: 'wf_nav', type: 'rect', x: 100, y: 50, w: 160, h: 420, text: 'Sidebar', fillColor: '#11141B', strokeColor: '#374151', zIndex: 1 }),
      base({ id: 'wf_hdr', type: 'rect', x: 260, y: 50, w: 520, h: 56, text: 'Top Header', fillColor: '#1B202C', strokeColor: '#374151', zIndex: 2 }),
      base({ id: 'wf_card1', type: 'rounded', x: 290, y: 132, w: 215, h: 130, text: 'Card A', fillColor: '#1F2534', strokeColor: '#4F7DF3', zIndex: 3 }),
      base({ id: 'wf_card2', type: 'rounded', x: 535, y: 132, w: 215, h: 130, text: 'Card B', fillColor: '#1F2534', strokeColor: '#4F7DF3', zIndex: 4 }),
      base({ id: 'wf_cta', type: 'rounded', x: 290, y: 390, w: 160, h: 44, text: 'Primary Action', fillColor: '#4F7DF3', strokeColor: '#4F7DF3', textColor: '#FFFFFF', zIndex: 5 }),
    ];
    return { objects: objs, background: 'grid' };
  }

  if (id === 'gaming') {
    const objs: WbObject[] = [
      base({ id: 'gm_f', type: 'frame', x: 80, y: 60, w: 720, h: 400, text: 'MAP STRATEGY CALLOUTS', fillColor: 'rgba(255,255,255,0.02)', strokeColor: '#6B7280', borderStyle: 'dashed', zIndex: 0 }),
      base({ id: 'gm_a', type: 'ellipse', x: 160, y: 130, w: 120, h: 120, text: 'Site A', fillColor: 'rgba(218,55,60,0.2)', strokeColor: '#DA373C', zIndex: 1 }),
      base({ id: 'gm_b', type: 'ellipse', x: 560, y: 130, w: 120, h: 120, text: 'Site B', fillColor: 'rgba(79,125,243,0.2)', strokeColor: '#4F7DF3', zIndex: 2 }),
      base({ id: 'gm_mid', type: 'diamond', x: 360, y: 240, w: 120, h: 100, text: 'Mid Hold', fillColor: 'rgba(240,178,50,0.2)', strokeColor: '#F0B232', zIndex: 3 }),
      base({ id: 'gm_p1', type: 'arrow', x: 0, y: 0, w: 10, h: 10, text: 'Smoke Push', strokeColor: '#23A559', strokeWidth: 3, startAnchor: { objectId: 'gm_mid', side: 'left' }, endAnchor: { objectId: 'gm_a', side: 'bottom' }, endEndpoint: 'filled', zIndex: 4 }),
      base({ id: 'gm_p2', type: 'arrow', x: 0, y: 0, w: 10, h: 10, text: 'Rotate', strokeColor: '#60A5FA', borderStyle: 'dashed', strokeWidth: 3, startAnchor: { objectId: 'gm_mid', side: 'right' }, endAnchor: { objectId: 'gm_b', side: 'bottom' }, endEndpoint: 'open', zIndex: 5 }),
    ];
    return { objects: syncAttachedArrows(objs), background: 'dot' };
  }

  return { objects: [], background: 'dot' };
}
