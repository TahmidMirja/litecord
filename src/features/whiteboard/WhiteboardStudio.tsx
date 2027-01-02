// LiteCord Pro Collaborative Whiteboard Studio (Clean-Room HTML5 <canvas>, Lazy-Loaded)
// 0 KB idle RAM when closed · Viewport culling · rAF batching · Bangla + English typography
// Realtime cursors & delta sync via Supabase Broadcast · Strict XSS-safe SVG/JSON export/import

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpToLine,
  Bold,
  Circle,
  Copy,
  Diamond,
  Download,
  Eraser,
  FlipHorizontal,
  FlipVertical,
  Frame,
  Grid3X3,
  Group,
  Hand,
  Hexagon,
  Image as ImageIcon,
  Italic,
  Layers,
  Lock,
  Minus,
  MousePointer2,
  Move,
  Palette,
  PenTool,
  Plus,
  Pointer,
  Redo2,
  Save,
  Send,
  Shapes,
  Sparkles,
  Square,
  Star,
  StickyNote,
  Strikethrough,
  Trash2,
  Triangle,
  Type,
  Underline,
  Undo2,
  Ungroup,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/ui/primitives';
import { uploadAttachment } from '../../lib/supabase';
import { insertRemoteMessage, isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import {
  buildTemplate,
  computeAlignGuides,
  createId,
  exportSceneToSafeSvg,
  findNearestAnchor,
  getObjectBounds,
  getShapeAnchors,
  hitTestObject,
  isAnchorableShape,
  sanitizeSceneJson,
  STICKY_COLORS,
  syncAttachedArrows,
  WB_FONT_CSS,
  WB_STICKERS,
  WbHistory,
  type WbAnchorRef,
  type WbArrowRouting,
  type WbBackground,
  type WbBorderStyle,
  type WbEndpoint,
  type WbFontFamily,
  type WbGuideLine,
  type WbObject,
  type WbPoint,
  type WbTemplateId,
  type WbTextAlign,
  type WbTool,
} from './whiteboardEngine';
import {
  createWhiteboard,
  listWhiteboards,
  saveWhiteboardScene,
  WhiteboardRealtimeClient,
  type WbBoardRow,
  type WbCursor,
} from './whiteboardSync';

const PALETTE = [
  '#F3F4F6', '#9CA3AF', '#1F2328', '#4F7DF3', '#60A5FA',
  '#23A559', '#F0B232', '#F97316', '#DA373C', '#EC4899', '#8B5CF6',
];

const SHAPE_TOOLS: ReadonlyArray<{ id: WbTool; label: string; icon: typeof Square }> = [
  { id: 'rect', label: 'Rectangle', icon: Square },
  { id: 'rounded', label: 'Rounded Box', icon: Square },
  { id: 'ellipse', label: 'Ellipse', icon: Circle },
  { id: 'diamond', label: 'Decision', icon: Diamond },
  { id: 'triangle', label: 'Triangle', icon: Triangle },
  { id: 'hexagon', label: 'Hexagon', icon: Hexagon },
  { id: 'parallelogram', label: 'I/O', icon: Move },
  { id: 'cylinder', label: 'Database', icon: Layers },
  { id: 'callout', label: 'Callout', icon: StickyNote },
  { id: 'star', label: 'Star', icon: Star },
  { id: 'frame', label: 'Frame', icon: Frame },
  { id: 'line', label: 'Line', icon: Minus },
];

interface LaserDot {
  x: number;
  y: number;
  color: string;
  at: number;
}

export interface WhiteboardStudioProps {
  channelId: string;
  channelName: string;
  serverId?: string | null;
  onClose: () => void;
}

export default function WhiteboardStudio({
  channelId,
  channelName,
  serverId = null,
  onClose,
}: WhiteboardStudioProps) {
  const authUserId = useAppStore((s) => s.authUserId) ?? 'local';
  const remoteProfile = useAppStore((s) => s.remoteProfile);
  const addToast = useAppStore((s) => s.addToast);
  const selfName = remoteProfile?.display_name || remoteProfile?.username || 'You';

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const historyRef = useRef(new WbHistory(60));
  const rtRef = useRef(new WhiteboardRealtimeClient());
  const laserRef = useRef<LaserDot[]>([]);
  const rafRef = useRef<number | null>(null);
  const clipboardRef = useRef<WbObject[]>([]);
  const spaceDownRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);

  const [boards, setBoards] = useState<WbBoardRow[]>([]);
  const [activeBoardId, setActiveBoardId] = useState<string | null>(null);
  const [boardTitle, setBoardTitle] = useState(`${channelName} Board`);
  const [readonlyMode, setReadonlyMode] = useState(false);

  const [objects, setObjects] = useState<WbObject[]>([]);
  const [background, setBackground] = useState<WbBackground>('dot');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tool, setTool] = useState<WbTool>('select');

  // Active style defaults
  const [strokeColor, setStrokeColor] = useState('#60A5FA');
  const [fillColor, setFillColor] = useState('rgba(79,125,243,0.18)');
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [borderStyle, setBorderStyle] = useState<WbBorderStyle>('solid');
  const [opacity, setOpacity] = useState(1);
  const [arrowRouting, setArrowRouting] = useState<WbArrowRouting>('straight');
  const [endEndpoint, setEndEndpoint] = useState<WbEndpoint>('filled');
  const [startEndpoint, setStartEndpoint] = useState<WbEndpoint>('none');
  const [stickyIdx, setStickyIdx] = useState(0);
  const [fontFamily, setFontFamily] = useState<WbFontFamily>('inter');
  const [fontSize, setFontSize] = useState(16);
  const [partialErase, setPartialErase] = useState(false);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [showMinimap, setShowMinimap] = useState(true);
  const [showShapeMenu, setShowShapeMenu] = useState(false);
  const [showStickerMenu, setShowStickerMenu] = useState(false);
  const [showTemplateMenu, setShowTemplateMenu] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendingSnapshot, setSendingSnapshot] = useState(false);

  // Camera
  const [cam, setCam] = useState({ x: 0, y: 0, zoom: 1 });
  const [cursors, setCursors] = useState<Record<string, WbCursor>>({});
  const [guides, setGuides] = useState<WbGuideLine[]>([]);
  const [snapPreview, setSnapPreview] = useState<WbPoint | null>(null);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);

  // Inline double-click editor
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingTextVal, setEditingTextVal] = useState('');

  // Interaction state
  const dragRef = useRef<{
    mode: 'none' | 'pan' | 'move' | 'draw' | 'shape' | 'arrow' | 'marquee' | 'resize' | 'rotate';
    startScreen: WbPoint;
    startWorld: WbPoint;
    startCam: { x: number; y: number };
    activeId: string | null;
    handle: string | null;
    origObjects: Map<string, WbObject>;
    startAnchor: WbAnchorRef | null;
  }>({
    mode: 'none',
    startScreen: { x: 0, y: 0 },
    startWorld: { x: 0, y: 0 },
    startCam: { x: 0, y: 0 },
    activeId: null,
    handle: null,
    origObjects: new Map(),
    startAnchor: null,
  });

  const objectsRef = useRef(objects);
  objectsRef.current = objects;
  const camRef = useRef(cam);
  camRef.current = cam;

  const isLockedForMe = readonlyMode; // Host can toggle back off anytime via toolbar

  const screenToWorld = useCallback((sx: number, sy: number): WbPoint => {
    const c = camRef.current;
    return { x: (sx - c.x) / c.zoom, y: (sy - c.y) / c.zoom };
  }, []);

  const worldToScreen = useCallback((wx: number, wy: number): WbPoint => {
    const c = camRef.current;
    return { x: wx * c.zoom + c.x, y: wy * c.zoom + c.y };
  }, []);

  const localKey = `lc.wb.offline.${channelId}`;

  const persistDebounced = useCallback(
    (nextObjs: WbObject[], nextBg: WbBackground) => {
      // Always save a lightweight local offline backup immediately (zero data loss offline!)
      try {
        localStorage.setItem(
          localKey,
          JSON.stringify({ objects: nextObjs, background: nextBg, updatedAt: Date.now() }),
        );
      } catch {}
      if (!activeBoardId || !isUuid(activeBoardId) || !navigator.onLine) return;
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void saveWhiteboardScene(activeBoardId, { objects: nextObjs, background: nextBg }, authUserId);
      }, 900);
    },
    [activeBoardId, authUserId, localKey],
  );

  const commitObjects = useCallback(
    (next: WbObject[], pushHist = true, broadcast = true) => {
      const synced = syncAttachedArrows(next);
      objectsRef.current = synced;
      if (pushHist) historyRef.current.push(objectsRef.current);
      setObjects(synced);
      if (broadcast && navigator.onLine) rtRef.current.sendScene(synced, authUserId);
      persistDebounced(synced, background);
    },
    [authUserId, background, persistDebounced],
  );

  // Load or initialize boards (with full offline localStorage fallback + timestamp check!)
  useEffect(() => {
    let cancelled = false;
    const loadLocal = (): { objects: WbObject[]; background: WbBackground; updatedAt?: number } | null => {
      try {
        const raw = localStorage.getItem(localKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { objects?: unknown; background?: unknown; updatedAt?: number };
        const clean = sanitizeSceneJson(parsed);
        return { ...clean, updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0 };
      } catch {
        return null;
      }
    };
    const init = async () => {
      const local = loadLocal();
      if (!isUuid(channelId) || !isUuid(authUserId) || !navigator.onLine) {
        if (local && local.objects.length > 0) {
          objectsRef.current = local.objects;
          setObjects(local.objects);
          setBackground(local.background);
        } else {
          const tpl = buildTemplate('mindmap');
          objectsRef.current = tpl.objects;
          setObjects(tpl.objects);
          setBackground(tpl.background);
        }
        window.setTimeout(() => fitToScreen(), 60);
        return;
      }
      const existing = await listWhiteboards(channelId);
      if (cancelled) return;
      if (existing.length > 0) {
        setBoards(existing);
        setActiveBoardId(existing[0].id);
        setBoardTitle(existing[0].title);
        setReadonlyMode(existing[0].readonly_mode);
        const remoteTs = Date.parse(existing[0].updated_at || '') || 0;
        if (local && (local.updatedAt ?? 0) > remoteTs + 1500 && local.objects.length > 0) {
          objectsRef.current = local.objects;
          setObjects(local.objects);
          setBackground(local.background);
          void saveWhiteboardScene(existing[0].id, { objects: local.objects, background: local.background }, authUserId);
        } else {
          objectsRef.current = existing[0].scene_json.objects;
          setObjects(existing[0].scene_json.objects);
          setBackground(existing[0].scene_json.background);
        }
      } else {
        const created = await createWhiteboard(
          channelId,
          serverId,
          `${channelName} Board`,
          authUserId,
          local ? { objects: local.objects, background: local.background } : { objects: [], background: 'dot' },
        );
        if (cancelled || !created) {
          if (local) {
            objectsRef.current = local.objects;
            setObjects(local.objects);
            setBackground(local.background);
          }
          return;
        }
        setBoards([created]);
        setActiveBoardId(created.id);
        setBoardTitle(created.title);
      }
      window.setTimeout(() => fitToScreen(), 60);
    };
    void init();
    return () => {
      cancelled = true;
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, [channelId, serverId, channelName, authUserId]);

  // Connect Realtime broadcast for active board
  useEffect(() => {
    const rtKey = activeBoardId || `local-${channelId}`;
    rtRef.current.connect(rtKey, {
      onCursor: (c) => {
        if (c.userId === authUserId) return;
        setCursors((prev) => ({ ...prev, [c.userId]: c }));
      },
      onScene: (incoming, senderId) => {
        if (senderId === authUserId) return;
        setObjects(incoming);
      },
      onLaser: (x, y, color, senderId) => {
        if (senderId === authUserId) return;
        laserRef.current.push({ x, y, color, at: performance.now() });
        scheduleDraw();
      },
      onReadOnly: (val) => setReadonlyMode(val),
    });
    const sweep = window.setInterval(() => {
      const now = Date.now();
      setCursors((prev) => {
        const next: Record<string, WbCursor> = {};
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (now - v.at < 8000) next[k] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 3000);
    return () => {
      window.clearInterval(sweep);
      rtRef.current.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBoardId, channelId, authUserId]);

  // Canvas drawing engine (viewport culling + rAF batching + crisp DPR)
  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = containerRef.current;
    if (!canvas || !wrap) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = wrap.clientWidth;
    const height = wrap.clientHeight;
    if (width <= 0 || height <= 0) return;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Base fill
    ctx.fillStyle = '#0F1218';
    ctx.fillRect(0, 0, width, height);

    const { x: cx, y: cy, zoom } = camRef.current;

    // Background pattern
    const step = 28 * zoom;
    if (background !== 'blank' && step >= 8) {
      const offX = ((cx % step) + step) % step;
      const offY = ((cy % step) + step) % step;
      ctx.save();
      if (background === 'dot') {
        ctx.fillStyle = 'rgba(148,163,184,0.22)';
        for (let x = offX; x < width; x += step) {
          for (let y = offY; y < height; y += step) {
            ctx.beginPath();
            ctx.arc(x, y, Math.max(1, 1.3 * Math.min(zoom, 1.4)), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (background === 'grid') {
        ctx.strokeStyle = 'rgba(148,163,184,0.10)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = offX; x < width; x += step) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
        }
        for (let y = offY; y < height; y += step) {
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
        }
        ctx.stroke();
      } else if (background === 'ruled') {
        ctx.strokeStyle = 'rgba(148,163,184,0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let y = offY; y < height; y += step) {
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(zoom, zoom);

    // Viewport world bounds for culling
    const viewMinX = -cx / zoom - 80;
    const viewMinY = -cy / zoom - 80;
    const viewMaxX = (width - cx) / zoom + 80;
    const viewMaxY = (height - cy) / zoom + 80;

    const sorted = [...objectsRef.current].sort((a, b) => a.zIndex - b.zIndex);

    for (const o of sorted) {
      const b = getObjectBounds(o);
      if (b.maxX < viewMinX || b.minX > viewMaxX || b.maxY < viewMinY || b.minY > viewMaxY) continue;

      ctx.save();
      ctx.globalAlpha = Math.max(0.05, Math.min(1, o.opacity));
      if (o.shadow) {
        ctx.shadowColor = 'rgba(0,0,0,0.42)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 4;
      }

      if (o.rotation || o.flipX || o.flipY) {
        const mx = o.x + o.w / 2;
        const my = o.y + o.h / 2;
        ctx.translate(mx, my);
        if (o.rotation) ctx.rotate((o.rotation * Math.PI) / 180);
        if (o.flipX || o.flipY) ctx.scale(o.flipX ? -1 : 1, o.flipY ? -1 : 1);
        ctx.translate(-mx, -my);
      }

      ctx.strokeStyle = o.strokeColor;
      ctx.fillStyle = o.fillColor;
      ctx.lineWidth = o.strokeWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (o.borderStyle === 'dashed') ctx.setLineDash([8, 6]);
      else if (o.borderStyle === 'dotted') ctx.setLineDash([2, 5]);
      else ctx.setLineDash([]);

      if ((o.type === 'pen' || o.type === 'marker') && o.points && o.points.length > 0) {
        if (o.type === 'marker') ctx.globalCompositeOperation = 'screen';
        const pts = o.points;
        if (pts.length === 1) {
          ctx.fillStyle = o.strokeColor;
          ctx.beginPath();
          ctx.arc(pts[0].x, pts[0].y, Math.max(1.5, o.strokeWidth / 2), 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length - 1; i++) {
            const midX = (pts[i].x + pts[i + 1].x) / 2;
            const midY = (pts[i].y + pts[i + 1].y) / 2;
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
          }
          ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
          ctx.stroke();
        }
      } else if (o.type === 'image' && o.imageDataUrl) {
        let img = imageCacheRef.current.get(o.imageDataUrl);
        if (!img) {
          img = new Image();
          img.src = o.imageDataUrl;
          img.onload = () => scheduleDraw();
          imageCacheRef.current.set(o.imageDataUrl, img);
        }
        if (img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, o.x, o.y, o.w, o.h);
        }
      } else if (o.type === 'line' || o.type === 'arrow') {
        const x1 = o.x;
        const y1 = o.y;
        const x2 = o.x + o.w;
        const y2 = o.y + o.h;
        let endAngle = Math.atan2(y2 - y1, x2 - x1);
        let startAngle = Math.atan2(y1 - y2, x1 - x2);
        let labelX = (x1 + x2) / 2;
        let labelY = (y1 + y2) / 2;

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        if (o.routing === 'curved') {
          const cpx = (x1 + x2) / 2;
          const cpy = y1;
          ctx.quadraticCurveTo(cpx, cpy, x2, y2);
          endAngle = Math.atan2(y2 - cpy, x2 - cpx);
          startAngle = Math.atan2(cpy - y1, cpx - x1);
          labelX = (x1 + 2 * cpx + x2) / 4;
          labelY = (y1 + 2 * cpy + y2) / 4;
        } else if (o.routing === 'elbow') {
          const midX = (x1 + x2) / 2;
          ctx.lineTo(midX, y1);
          ctx.lineTo(midX, y2);
          ctx.lineTo(x2, y2);
          endAngle = Math.atan2(0, x2 - midX || 1);
          startAngle = Math.atan2(0, x1 - midX || -1);
          labelX = midX;
          labelY = (y1 + y2) / 2;
        } else {
          ctx.lineTo(x2, y2);
        }
        ctx.stroke();

        ctx.setLineDash([]);
        const drawHead = (px: number, py: number, ang: number, kind?: WbEndpoint) => {
          if (!kind || kind === 'none') return;
          const sz = Math.max(8, o.strokeWidth * 4);
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(ang);
          ctx.fillStyle = o.strokeColor;
          if (kind === 'open') {
            ctx.beginPath();
            ctx.moveTo(-sz, -sz * 0.55);
            ctx.lineTo(0, 0);
            ctx.lineTo(-sz, sz * 0.55);
            ctx.stroke();
          } else if (kind === 'filled') {
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(-sz, -sz * 0.55);
            ctx.lineTo(-sz, sz * 0.55);
            ctx.closePath();
            ctx.fill();
          } else if (kind === 'dot') {
            ctx.beginPath();
            ctx.arc(0, 0, sz * 0.35, 0, Math.PI * 2);
            ctx.fill();
          } else if (kind === 'diamond') {
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(-sz * 0.55, -sz * 0.42);
            ctx.lineTo(-sz * 1.1, 0);
            ctx.lineTo(-sz * 0.55, sz * 0.42);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        };
        if (o.type === 'arrow') {
          drawHead(x2, y2, endAngle, o.endEndpoint ?? 'filled');
          drawHead(x1, y1, startAngle, o.startEndpoint ?? 'none');
        }
        if (o.text) {
          ctx.shadowBlur = 0;
          ctx.font = `600 12px ${WB_FONT_CSS[o.fontFamily ?? 'inter']}`;
          const tw = ctx.measureText(o.text).width + 12;
          ctx.fillStyle = '#0F1218';
          ctx.fillRect(labelX - tw / 2, labelY - 10, tw, 20);
          ctx.fillStyle = o.textColor || o.strokeColor;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(o.text, labelX, labelY);
        }
      } else if (o.type === 'sticker') {
        ctx.shadowBlur = 0;
        ctx.font = `${Math.round(Math.min(o.w, o.h) * 0.8)}px ${WB_FONT_CSS.inter}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = o.textColor || '#FFFFFF';
        ctx.fillText(o.stickerGlyph || '⭐', o.x + o.w / 2, o.y + o.h / 2);
      } else if (o.type === 'text') {
        drawWrappedText(ctx, o, false);
      } else {
        drawShapePath(ctx, o);
        if (o.fillColor && o.fillColor !== 'transparent') ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
        if (o.type === 'frame' && o.text) {
          ctx.font = `700 11px ${WB_FONT_CSS.inter}`;
          ctx.fillStyle = o.strokeColor;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(o.text.toUpperCase(), o.x + 6, o.y - 4);
        } else if (o.text) {
          drawWrappedText(ctx, o, o.type === 'sticky');
        }
        if (o.type === 'sticky' && o.showAuthor && o.authorName) {
          ctx.save();
          ctx.setLineDash([]);
          ctx.shadowBlur = 0;
          ctx.font = `600 10px ${WB_FONT_CSS.inter}`;
          ctx.fillStyle = o.textColor || '#1F2328';
          ctx.globalAlpha = 0.65;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.fillText(`— ${o.authorName}`, o.x + o.w - 10, o.y + o.h - 10);
          ctx.restore();
        }
      }

      ctx.restore();
    }

    // Smart alignment guides
    if (guides.length > 0) {
      ctx.save();
      ctx.strokeStyle = '#F43F5E';
      ctx.lineWidth = 1 / zoom;
      ctx.setLineDash([4 / zoom, 4 / zoom]);
      for (const g of guides) {
        ctx.beginPath();
        if (g.axis === 'x') {
          ctx.moveTo(g.pos, viewMinY);
          ctx.lineTo(g.pos, viewMaxY);
        } else {
          ctx.moveTo(viewMinX, g.pos);
          ctx.lineTo(viewMaxX, g.pos);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Magnetic arrow anchor preview dot
    if (snapPreview) {
      ctx.save();
      ctx.fillStyle = '#23A559';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2 / zoom;
      ctx.beginPath();
      ctx.arc(snapPreview.x, snapPreview.y, 7 / zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Selection boxes + 8-point resize handles
    for (const id of selectedIds) {
      const o = objectsRef.current.find((item) => item.id === id);
      if (!o) continue;
      const b = getObjectBounds(o);
      ctx.save();
      ctx.strokeStyle = o.locked ? '#F59E0B' : '#4F7DF3';
      ctx.lineWidth = 1.5 / zoom;
      ctx.setLineDash([4 / zoom, 3 / zoom]);
      ctx.strokeRect(b.minX - 3, b.minY - 3, b.maxX - b.minX + 6, b.maxY - b.minY + 6);
      ctx.setLineDash([]);
      if (!o.locked && selectedIds.length === 1 && isAnchorableShape(o)) {
        const hs = 7 / zoom;
        const pts: WbPoint[] = [
          { x: b.minX - 3, y: b.minY - 3 },
          { x: (b.minX + b.maxX) / 2, y: b.minY - 3 },
          { x: b.maxX + 3, y: b.minY - 3 },
          { x: b.maxX + 3, y: (b.minY + b.maxY) / 2 },
          { x: b.maxX + 3, y: b.maxY + 3 },
          { x: (b.minX + b.maxX) / 2, y: b.maxY + 3 },
          { x: b.minX - 3, y: b.maxY + 3 },
          { x: b.minX - 3, y: (b.minY + b.maxY) / 2 },
        ];
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#4F7DF3';
        for (const p of pts) {
          ctx.fillRect(p.x - hs / 2, p.y - hs / 2, hs, hs);
          ctx.strokeRect(p.x - hs / 2, p.y - hs / 2, hs, hs);
        }
        // Subtle magnetic anchor hints while arrow tool active
        if (tool === 'arrow') {
          const anchors = getShapeAnchors(o);
          ctx.fillStyle = 'rgba(35,165,89,0.75)';
          for (const a of Object.values(anchors)) {
            ctx.beginPath();
            ctx.arc(a.x, a.y, 4 / zoom, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();
    }

    // Marquee selection box
    if (marquee) {
      ctx.save();
      ctx.fillStyle = 'rgba(79,125,243,0.12)';
      ctx.strokeStyle = '#4F7DF3';
      ctx.lineWidth = 1.2 / zoom;
      ctx.fillRect(marquee.x1, marquee.y1, marquee.x2 - marquee.x1, marquee.y2 - marquee.y1);
      ctx.strokeRect(marquee.x1, marquee.y1, marquee.x2 - marquee.x1, marquee.y2 - marquee.y1);
      ctx.restore();
    }

    // Laser fading glowing trail
    const now = performance.now();
    laserRef.current = laserRef.current.filter((d) => now - d.at < 750);
    if (laserRef.current.length > 0) {
      for (const dot of laserRef.current) {
        const life = 1 - (now - dot.at) / 750;
        ctx.save();
        ctx.globalAlpha = life;
        ctx.fillStyle = dot.color;
        ctx.shadowColor = dot.color;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, (3 + 4 * life) / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      scheduleDraw();
    }

    // Live collaborator named cursors
    for (const cur of Object.values(cursors)) {
      ctx.save();
      ctx.translate(cur.x, cur.y);
      ctx.fillStyle = cur.color;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 16 / zoom);
      ctx.lineTo(5 / zoom, 12 / zoom);
      ctx.lineTo(12 / zoom, 12 / zoom);
      ctx.closePath();
      ctx.fill();
      ctx.font = `600 ${11 / zoom}px ${WB_FONT_CSS.inter}`;
      const tw = ctx.measureText(cur.name).width + 10 / zoom;
      ctx.fillRect(10 / zoom, 14 / zoom, tw, 18 / zoom);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(cur.name, 15 / zoom, 23 / zoom);
      ctx.restore();
    }

    ctx.restore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [background, cursors, guides, marquee, selectedIds, snapPreview, tool]);

  const scheduleDraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      drawFrame();
    });
  }, [drawFrame]);

  useEffect(() => {
    scheduleDraw();
  }, [objects, cam, background, selectedIds, cursors, guides, snapPreview, marquee, scheduleDraw]);

  useEffect(() => {
    const wrap = containerRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => scheduleDraw());
    ro.observe(wrap);
    return () => {
      ro.disconnect();
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, [scheduleDraw]);

  // Keyboard shortcuts (Ctrl+Z, Ctrl+Shift+Z, Ctrl+D, Delete, V/H/P/M/E/L/T/S, Space pan)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingTextId) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        spaceDownRef.current = true;
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          const next = historyRef.current.redo(objectsRef.current);
          if (next) commitObjects(next, false);
        } else {
          const prev = historyRef.current.undo(objectsRef.current);
          if (prev) commitObjects(prev, false);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        const next = historyRef.current.redo(objectsRef.current);
        if (next) commitObjects(next, false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const clones = objectsRef.current
          .filter((o) => selectedIds.includes(o.id))
          .map((o) => ({ ...o, id: createId(), x: o.x + 22, y: o.y + 22, zIndex: Date.now() }));
        if (clones.length > 0) {
          commitObjects([...objectsRef.current, ...clones]);
          setSelectedIds(clones.map((c) => c.id));
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        clipboardRef.current = objectsRef.current.filter((o) => selectedIds.includes(o.id));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && clipboardRef.current.length > 0) {
        const pasted = clipboardRef.current.map((o) => ({ ...o, id: createId(), x: o.x + 26, y: o.y + 26, zIndex: Date.now() }));
        commitObjects([...objectsRef.current, ...pasted]);
        setSelectedIds(pasted.map((c) => c.id));
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0 && !isLockedForMe) {
          commitObjects(objectsRef.current.filter((o) => !selectedIds.includes(o.id) || o.locked));
          setSelectedIds([]);
        }
        return;
      }
      if (e.key === 'Escape') {
        setShowShapeMenu(false);
        setShowStickerMenu(false);
        setShowTemplateMenu(false);
        setShowExportMenu(false);
        setSelectedIds([]);
        return;
      }
      const k = e.key.toLowerCase();
      if (k === 'v') setTool('select');
      else if (k === 'h') setTool('hand');
      else if (k === 'p') setTool('pen');
      else if (k === 'm') setTool('marker');
      else if (k === 'e') setTool('eraser');
      else if (k === 'l') setTool('laser');
      else if (k === 't') setTool('text');
      else if (k === 's') setTool('sticky');
      else if (k === 'a') setTool('arrow');
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDownRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [commitObjects, editingTextId, isLockedForMe, selectedIds]);

  // Paste image from clipboard directly onto canvas
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (editingTextId || isLockedForMe) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) void addImageFileToCanvas(file);
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingTextId, isLockedForMe]);

  const addImageFileToCanvas = async (file: File) => {
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      addToast('Only PNG, JPG, and WebP images are allowed on the whiteboard.');
      return;
    }
    if (file.size > 2_500_000) {
      addToast('Image must be 2.5 MB or smaller for smooth collaboration.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl.startsWith('data:image/')) return;
      const wrap = containerRef.current;
      const center = screenToWorld((wrap?.clientWidth ?? 800) / 2, (wrap?.clientHeight ?? 500) / 2);
      const imgObj: WbObject = {
        id: createId('img'),
        type: 'image',
        x: center.x - 140,
        y: center.y - 100,
        w: 280,
        h: 200,
        strokeColor: 'transparent',
        fillColor: 'transparent',
        strokeWidth: 1,
        borderStyle: 'solid',
        opacity: 1,
        imageDataUrl: dataUrl,
        zIndex: objectsRef.current.length + 1,
      };
      commitObjects([...objectsRef.current, imgObj]);
      setSelectedIds([imgObj.id]);
    };
    reader.readAsDataURL(file);
  };

  // Pointer interactions (direct objectsRef mutation + pointer capture = zero stale-ref 1px dot bug!)
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = screenToWorld(sx, sy);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    setShowShapeMenu(false);
    setShowStickerMenu(false);
    setShowTemplateMenu(false);
    setShowExportMenu(false);

    if (tool === 'hand' || spaceDownRef.current || e.button === 1) {
      dragRef.current = { ...dragRef.current, mode: 'pan', startScreen: { x: sx, y: sy }, startCam: { x: camRef.current.x, y: camRef.current.y } };
      return;
    }
    if (tool === 'laser') {
      laserRef.current.push({ x: world.x, y: world.y, color: '#F43F5E', at: performance.now() });
      rtRef.current.sendLaser(world.x, world.y, '#F43F5E', authUserId);
      scheduleDraw();
      return;
    }
    if (isLockedForMe) {
      addToast('Board is in Read-Only presentation mode.');
      return;
    }

    if (tool === 'eraser') {
      if (partialErase) {
        // Erase nearby segments inside pen strokes
        const next: WbObject[] = [];
        for (const o of objectsRef.current) {
          if ((o.type === 'pen' || o.type === 'marker') && o.points) {
            const kept = o.points.filter((p) => Math.hypot(p.x - world.x, p.y - world.y) > 18);
            if (kept.length >= 2) next.push({ ...o, points: kept });
          } else if (!hitTestObject(world, o)) {
            next.push(o);
          }
        }
        commitObjects(next);
      } else {
        const hit = [...objectsRef.current].sort((a, b) => b.zIndex - a.zIndex).find((o) => !o.locked && hitTestObject(world, o));
        if (hit) commitObjects(objectsRef.current.filter((o) => o.id !== hit.id));
      }
      return;
    }

    if (tool === 'select') {
      // Check resize handle on single selected shape first
      if (selectedIds.length === 1) {
        const sel = objectsRef.current.find((o) => o.id === selectedIds[0]);
        if (sel && !sel.locked && isAnchorableShape(sel)) {
          const b = getObjectBounds(sel);
          const handles: Array<{ id: string; pt: WbPoint }> = [
            { id: 'nw', pt: { x: b.minX - 3, y: b.minY - 3 } },
            { id: 'ne', pt: { x: b.maxX + 3, y: b.minY - 3 } },
            { id: 'sw', pt: { x: b.minX - 3, y: b.maxY + 3 } },
            { id: 'se', pt: { x: b.maxX + 3, y: b.maxY + 3 } },
          ];
          const hitH = handles.find((h) => Math.hypot(h.pt.x - world.x, h.pt.y - world.y) <= 10 / camRef.current.zoom);
          if (hitH) {
            historyRef.current.push(objectsRef.current);
            dragRef.current = {
              mode: 'resize',
              startScreen: { x: sx, y: sy },
              startWorld: world,
              startCam: { x: camRef.current.x, y: camRef.current.y },
              activeId: sel.id,
              handle: hitH.id,
              origObjects: new Map([[sel.id, { ...sel }]]),
              startAnchor: null,
            };
            return;
          }
        }
      }

      const hit = [...objectsRef.current].sort((a, b) => b.zIndex - a.zIndex).find((o) => hitTestObject(world, o));
      if (hit) {
        const nextSel = e.shiftKey
          ? selectedIds.includes(hit.id)
            ? selectedIds.filter((id) => id !== hit.id)
            : [...selectedIds, hit.id]
          : selectedIds.includes(hit.id)
            ? selectedIds
            : hit.groupId
              ? objectsRef.current.filter((o) => o.groupId === hit.groupId).map((o) => o.id)
              : [hit.id];
        setSelectedIds(nextSel);
        if (!hit.locked) {
          historyRef.current.push(objectsRef.current);
          const map = new Map<string, WbObject>();
          for (const id of nextSel) {
            const obj = objectsRef.current.find((x) => x.id === id);
            if (obj) map.set(id, { ...obj, points: obj.points ? obj.points.map((p) => ({ ...p })) : undefined });
          }
          dragRef.current = {
            mode: 'move',
            startScreen: { x: sx, y: sy },
            startWorld: world,
            startCam: { x: camRef.current.x, y: camRef.current.y },
            activeId: hit.id,
            handle: null,
            origObjects: map,
            startAnchor: null,
          };
        }
      } else {
        setSelectedIds([]);
        setMarquee({ x1: world.x, y1: world.y, x2: world.x, y2: world.y });
        dragRef.current = { ...dragRef.current, mode: 'marquee', startWorld: world };
      }
      return;
    }

    if (tool === 'text') {
      const obj: WbObject = {
        id: createId('txt'),
        type: 'text',
        x: world.x,
        y: world.y,
        w: 180,
        h: 40,
        strokeColor: 'transparent',
        fillColor: 'transparent',
        strokeWidth: 1,
        borderStyle: 'solid',
        opacity: 1,
        text: 'Double-click to edit',
        textColor: strokeColor,
        fontFamily,
        fontSize,
        textAlign: 'left',
        zIndex: objectsRef.current.length + 1,
      };
      commitObjects([...objectsRef.current, obj]);
      setSelectedIds([obj.id]);
      setEditingTextId(obj.id);
      setEditingTextVal('');
      setTool('select');
      return;
    }

    if (tool === 'sticky') {
      const sc = STICKY_COLORS[stickyIdx % STICKY_COLORS.length];
      const obj: WbObject = {
        id: createId('stk'),
        type: 'sticky',
        x: world.x - 90,
        y: world.y - 60,
        w: 180,
        h: 120,
        strokeColor: sc.fill,
        fillColor: sc.fill,
        strokeWidth: 1,
        borderStyle: 'solid',
        opacity: 1,
        cornerRadius: 8,
        shadow: true,
        text: '',
        textColor: sc.text,
        fontFamily,
        fontSize: 14,
        authorName: selfName,
        showAuthor: true,
        textAlign: 'left',
        zIndex: objectsRef.current.length + 1,
      };
      commitObjects([...objectsRef.current, obj]);
      setSelectedIds([obj.id]);
      setEditingTextId(obj.id);
      setEditingTextVal('');
      setTool('select');
      return;
    }

    if (tool === 'pen' || tool === 'marker') {
      historyRef.current.push(objectsRef.current);
      const id = createId(tool);
      const obj: WbObject = {
        id,
        type: tool,
        x: world.x,
        y: world.y,
        w: 0,
        h: 0,
        points: [world],
        strokeColor: tool === 'marker' ? '#FACC15' : strokeColor,
        fillColor: 'transparent',
        strokeWidth: tool === 'marker' ? Math.max(12, strokeWidth * 3) : strokeWidth,
        borderStyle: 'solid',
        opacity: tool === 'marker' ? 0.42 : opacity,
        zIndex: objectsRef.current.length + 1,
      };
      objectsRef.current = [...objectsRef.current, obj];
      dragRef.current = { ...dragRef.current, mode: 'draw', activeId: id, startWorld: world };
      scheduleDraw();
      return;
    }

    if (tool === 'arrow' || tool === 'line') {
      historyRef.current.push(objectsRef.current);
      const snap = findNearestAnchor(world, objectsRef.current, undefined, 24);
      const startPt = snap ? snap.point : world;
      const id = createId(tool);
      const obj: WbObject = {
        id,
        type: tool,
        x: startPt.x,
        y: startPt.y,
        w: 0,
        h: 0,
        strokeColor,
        fillColor: 'transparent',
        strokeWidth,
        borderStyle,
        opacity,
        routing: arrowRouting,
        startEndpoint,
        endEndpoint: tool === 'arrow' ? endEndpoint : 'none',
        startAnchor: snap ? snap.ref : null,
        endAnchor: null,
        zIndex: objectsRef.current.length + 1,
      };
      objectsRef.current = [...objectsRef.current, obj];
      dragRef.current = { ...dragRef.current, mode: 'arrow', activeId: id, startWorld: startPt, startAnchor: snap ? snap.ref : null };
      scheduleDraw();
      return;
    }

    // All shapes + frames
    historyRef.current.push(objectsRef.current);
    const id = createId(tool);
    const obj: WbObject = {
      id,
      type: tool as WbObject['type'],
      x: world.x,
      y: world.y,
      w: 2,
      h: 2,
      strokeColor,
      fillColor: tool === 'frame' ? 'rgba(255,255,255,0.03)' : fillColor,
      strokeWidth,
      borderStyle: tool === 'frame' ? 'dashed' : borderStyle,
      opacity,
      cornerRadius: tool === 'rounded' ? 12 : 4,
      text: tool === 'frame' ? 'Section' : undefined,
      fontFamily,
      fontSize: 15,
      textColor: '#F3F4F6',
      textAlign: 'center',
      zIndex: tool === 'frame' ? 0 : objectsRef.current.length + 1,
    };
    objectsRef.current = [...objectsRef.current, obj];
    dragRef.current = { ...dragRef.current, mode: 'shape', activeId: id, startWorld: world };
    scheduleDraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = screenToWorld(sx, sy);

    rtRef.current.sendCursor(authUserId, selfName, '#4F7DF3', world.x, world.y);

    if (tool === 'laser' && e.buttons === 1) {
      laserRef.current.push({ x: world.x, y: world.y, color: '#F43F5E', at: performance.now() });
      rtRef.current.sendLaser(world.x, world.y, '#F43F5E', authUserId);
      scheduleDraw();
      return;
    }

    const d = dragRef.current;
    if (d.mode === 'pan') {
      const nextCam = { ...camRef.current, x: d.startCam.x + (sx - d.startScreen.x), y: d.startCam.y + (sy - d.startScreen.y) };
      camRef.current = nextCam;
      setCam(nextCam);
      scheduleDraw();
      return;
    }
    if (d.mode === 'draw' && d.activeId) {
      objectsRef.current = objectsRef.current.map((o) =>
        o.id === d.activeId ? { ...o, points: [...(o.points ?? []), world] } : o,
      );
      scheduleDraw();
      return;
    }
    if (d.mode === 'shape' && d.activeId) {
      const gx = snapToGrid ? Math.round(world.x / 14) * 14 : world.x;
      const gy = snapToGrid ? Math.round(world.y / 14) * 14 : world.y;
      objectsRef.current = objectsRef.current.map((o) =>
        o.id === d.activeId
          ? {
              ...o,
              x: Math.min(d.startWorld.x, gx),
              y: Math.min(d.startWorld.y, gy),
              w: Math.max(8, Math.abs(gx - d.startWorld.x)),
              h: Math.max(8, Math.abs(gy - d.startWorld.y)),
            }
          : o,
      );
      scheduleDraw();
      return;
    }
    if (d.mode === 'arrow' && d.activeId) {
      const snap = findNearestAnchor(world, objectsRef.current, d.activeId, 24);
      setSnapPreview(snap ? snap.point : null);
      const endPt = snap ? snap.point : world;
      objectsRef.current = objectsRef.current.map((o) =>
        o.id === d.activeId
          ? { ...o, w: endPt.x - o.x, h: endPt.y - o.y, endAnchor: snap ? snap.ref : null }
          : o,
      );
      scheduleDraw();
      return;
    }
    if (d.mode === 'move') {
      let dx = world.x - d.startWorld.x;
      let dy = world.y - d.startWorld.y;
      if (snapToGrid) {
        dx = Math.round(dx / 7) * 7;
        dy = Math.round(dy / 7) * 7;
      }
      const primary = d.activeId ? d.origObjects.get(d.activeId) : undefined;
      if (primary) {
        const res = computeAlignGuides({ ...primary, x: primary.x + dx, y: primary.y + dy }, objectsRef.current.filter((o) => !d.origObjects.has(o.id)), 6);
        dx += res.dx;
        dy += res.dy;
        setGuides(res.guides);
      }
      objectsRef.current = syncAttachedArrows(
        objectsRef.current.map((o) => {
          const orig = d.origObjects.get(o.id);
          if (!orig) return o;
          if (orig.points) {
            return { ...o, x: orig.x + dx, y: orig.y + dy, points: orig.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
          }
          return { ...o, x: orig.x + dx, y: orig.y + dy };
        }),
      );
      scheduleDraw();
      return;
    }
    if (d.mode === 'resize' && d.activeId && d.handle) {
      const orig = d.origObjects.get(d.activeId);
      if (!orig) return;
      let nx = orig.x;
      let ny = orig.y;
      let nw = orig.w;
      let nh = orig.h;
      const dx = world.x - d.startWorld.x;
      const dy = world.y - d.startWorld.y;
      if (d.handle.includes('e')) nw = Math.max(24, orig.w + dx);
      if (d.handle.includes('s')) nh = Math.max(24, orig.h + dy);
      if (d.handle.includes('w')) {
        nx = orig.x + dx;
        nw = Math.max(24, orig.w - dx);
      }
      if (d.handle.includes('n')) {
        ny = orig.y + dy;
        nh = Math.max(24, orig.h - dy);
      }
      if (e.shiftKey && orig.w > 0 && orig.h > 0) {
        const ratio = orig.w / orig.h;
        nh = Math.max(24, nw / ratio);
      }
      objectsRef.current = syncAttachedArrows(objectsRef.current.map((o) => (o.id === d.activeId ? { ...o, x: nx, y: ny, w: nw, h: nh } : o)));
      scheduleDraw();
      return;
    }
    if (d.mode === 'marquee') {
      setMarquee({ x1: d.startWorld.x, y1: d.startWorld.y, x2: world.x, y2: world.y });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    const d = dragRef.current;
    if (d.mode === 'marquee' && marquee) {
      const bx1 = Math.min(marquee.x1, marquee.x2);
      const bx2 = Math.max(marquee.x1, marquee.x2);
      const by1 = Math.min(marquee.y1, marquee.y2);
      const by2 = Math.max(marquee.y1, marquee.y2);
      const hits = objectsRef.current
        .filter((o) => {
          const b = getObjectBounds(o);
          return b.minX >= bx1 && b.maxX <= bx2 && b.minY >= by1 && b.maxY <= by2;
        })
        .map((o) => o.id);
      setSelectedIds(hits);
      setMarquee(null);
    } else if (d.mode === 'shape' && d.activeId) {
      // Friendly click-to-place default size if user tapped instead of dragging
      objectsRef.current = objectsRef.current.map((o) =>
        o.id === d.activeId && o.w <= 12 && o.h <= 12
          ? { ...o, x: o.x - 70, y: o.y - 45, w: 140, h: 90 }
          : o,
      );
      setObjects(objectsRef.current);
      setSelectedIds([d.activeId]);
      rtRef.current.sendScene(objectsRef.current, authUserId);
      persistDebounced(objectsRef.current, background);
    } else if (d.mode === 'draw' || d.mode === 'arrow' || d.mode === 'move' || d.mode === 'resize') {
      setObjects(objectsRef.current);
      rtRef.current.sendScene(objectsRef.current, authUserId);
      persistDebounced(objectsRef.current, background);
    }
    dragRef.current.mode = 'none';
    dragRef.current.activeId = null;
    setGuides([]);
    setSnapPreview(null);
    scheduleDraw();
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isLockedForMe) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const hit = [...objectsRef.current].sort((a, b) => b.zIndex - a.zIndex).find((o) => hitTestObject(world, o));
    if (hit && hit.type !== 'pen' && hit.type !== 'marker' && hit.type !== 'sticker' && hit.type !== 'image') {
      setSelectedIds([hit.id]);
      setEditingTextId(hit.id);
      setEditingTextVal(hit.text ?? '');
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      setCam((c) => {
        const nextZoom = Math.min(4, Math.max(0.1, c.zoom * factor));
        const wx = (mx - c.x) / c.zoom;
        const wy = (my - c.y) / c.zoom;
        return { x: mx - wx * nextZoom, y: my - wy * nextZoom, zoom: nextZoom };
      });
    }
  };

  const fitToScreen = () => {
    const wrap = containerRef.current;
    if (!wrap || objectsRef.current.length === 0) {
      setCam({ x: 0, y: 0, zoom: 1 });
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const o of objectsRef.current) {
      const b = getObjectBounds(o);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    const bw = Math.max(100, maxX - minX + 120);
    const bh = Math.max(100, maxY - minY + 120);
    const zoom = Math.min(1.5, Math.max(0.2, Math.min(wrap.clientWidth / bw, wrap.clientHeight / bh)));
    setCam({
      x: (wrap.clientWidth - (minX + maxX) * zoom) / 2,
      y: (wrap.clientHeight - (minY + maxY) * zoom) / 2,
      zoom,
    });
  };

  const applyToSelected = (patch: Partial<WbObject>) => {
    if (selectedIds.length === 0) return;
    commitObjects(objectsRef.current.map((o) => (selectedIds.includes(o.id) ? { ...o, ...patch } : o)));
  };

  const handleExportPng = async (scale: 1 | 2): Promise<Blob | null> => {
    const src = canvasRef.current;
    if (!src) return null;
    const off = document.createElement('canvas');
    off.width = src.width * (scale === 2 ? 1.5 : 1);
    off.height = src.height * (scale === 2 ? 1.5 : 1);
    const ctx = off.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, off.width, off.height);
    return new Promise((resolve) => off.toBlob((b) => resolve(b), 'image/png'));
  };

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleSendSnapshotToChat = async () => {
    if (sendingSnapshot || !isUuid(channelId) || !isUuid(authUserId)) {
      addToast('Open a live channel to send snapshots.');
      return;
    }
    setSendingSnapshot(true);
    try {
      const blob = await handleExportPng(1);
      if (!blob) throw new Error('Could not render whiteboard image.');
      const filename = `whiteboard-${Date.now()}.png`;
      const path = await uploadAttachment(channelId, blob, filename, 'image/png');
      const saved = await insertRemoteMessage(channelId, `Whiteboard snapshot: **${boardTitle}**`, {
        attachments: [{ path, name: filename, mime: 'image/png' }],
      });
      if (saved) {
        useAppStore.getState().appendRemoteMessage(saved);
        addToast('Snapshot sent to chat!');
      } else {
        addToast('Could not send snapshot to chat.');
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Snapshot failed.');
    } finally {
      setSendingSnapshot(false);
    }
  };

  const selectedObjs = useMemo(() => objects.filter((o) => selectedIds.includes(o.id)), [objects, selectedIds]);
  const primarySel = selectedObjs.length === 1 ? selectedObjs[0] : null;
  const editingObj = editingTextId ? objects.find((o) => o.id === editingTextId) : null;
  const editingScreen = editingObj ? worldToScreen(editingObj.x, editingObj.y) : null;

  return (
    <div
      className="fixed inset-0 z-[88] flex flex-col select-none pt-[28px]"
      style={{ backgroundColor: '#0F1218', color: 'var(--text-primary)' }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (file) void addImageFileToCanvas(file);
      }}
    >
      {/* Top Studio Bar */}
      <header
        className="h-12 px-3 flex items-center justify-between gap-2 shrink-0"
        style={{ backgroundColor: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-[7px] flex items-center justify-center shrink-0" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
            <PenTool size={15} />
          </div>
          <input
            type="text"
            value={boardTitle}
            onChange={(e) => setBoardTitle(e.target.value)}
            onBlur={() => {
              if (activeBoardId) void saveWhiteboardScene(activeBoardId, { objects, background }, authUserId, { title: boardTitle });
            }}
            className="h-7 px-2 rounded-[6px] text-[13px] font-semibold bg-transparent hover:bg-[var(--surface-2)] focus:bg-[var(--surface-0)] focus:outline-none max-w-[180px]"
            style={{ color: 'var(--text-primary)' }}
          />

          {boards.length > 0 && (
            <select
              value={activeBoardId ?? ''}
              onChange={(e) => {
                const b = boards.find((x) => x.id === e.target.value);
                if (!b) return;
                setActiveBoardId(b.id);
                setBoardTitle(b.title);
                setReadonlyMode(b.readonly_mode);
                setObjects(b.scene_json.objects);
                setBackground(b.scene_json.background);
                historyRef.current.clear();
              }}
              className="h-7 px-2 rounded-[6px] text-[11.5px] max-w-[130px]"
              style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              {boards.map((b) => (
                <option key={b.id} value={b.id}>{b.title}</option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => {
              void (async () => {
                if (!isUuid(channelId) || !isUuid(authUserId)) return;
                const created = await createWhiteboard(channelId, serverId, `Board ${boards.length + 1}`, authUserId);
                if (created) {
                  setBoards((p) => [created, ...p]);
                  setActiveBoardId(created.id);
                  setBoardTitle(created.title);
                  setObjects([]);
                  historyRef.current.clear();
                  addToast('Created new board page!');
                }
              })();
            }}
            title="New board page"
            className="lc-press h-7 w-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-3)] cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Plus size={14} />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowTemplateMenu((v) => !v)}
              className="lc-press inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] text-[12px] font-medium hover:bg-[var(--surface-3)] cursor-pointer"
              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
            >
              <Sparkles size={12} />
              <span>Templates</span>
            </button>
            {showTemplateMenu && (
              <div
                className="absolute left-0 top-9 w-48 p-1.5 rounded-[10px] z-30 space-y-0.5"
                style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
              >
                {([
                  ['blank', 'Blank Canvas'],
                  ['flowchart', 'System Flowchart'],
                  ['mindmap', 'Mind Map (BN/EN)'],
                  ['kanban', 'Sprint Kanban'],
                  ['wireframe', 'UI Wireframe'],
                  ['gaming', 'Gaming Map Callout'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      const tpl = buildTemplate(id as WbTemplateId);
                      commitObjects(tpl.objects);
                      setBackground(tpl.background);
                      setShowTemplateMenu(false);
                      window.setTimeout(fitToScreen, 40);
                    }}
                    className="w-full text-left px-2.5 h-8 rounded-[6px] text-[12.5px] hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = !readonlyMode;
              setReadonlyMode(next);
              rtRef.current.sendReadOnly(next);
              if (activeBoardId) void saveWhiteboardScene(activeBoardId, { objects, background }, authUserId, { readonly_mode: next });
            }}
            title="Toggle Read-Only Presentation Mode"
            className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
            style={{
              backgroundColor: readonlyMode ? 'rgba(240,178,50,0.16)' : 'var(--surface-2)',
              color: readonlyMode ? '#F0B232' : 'var(--text-secondary)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            {readonlyMode ? <Lock size={12} /> : <Unlock size={12} />}
            <span className="hidden md:inline">{readonlyMode ? 'Read-Only' : 'Editing'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => {
              if (!activeBoardId) { addToast('Saved locally in session.'); return; }
              setSaving(true);
              void saveWhiteboardScene(activeBoardId, { objects, background }, authUserId, { title: boardTitle })
                .then((ok) => addToast(ok ? 'Board saved!' : 'Save failed.'))
                .finally(() => setSaving(false));
            }}
            className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
          >
            <Save size={12} />
            <span className="hidden sm:inline">Save</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowExportMenu((v) => !v)}
              className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
            >
              <Download size={12} />
              <span className="hidden sm:inline">Export</span>
            </button>
            {showExportMenu && (
              <div
                className="absolute right-0 top-9 w-48 p-1.5 rounded-[10px] z-30 space-y-0.5"
                style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
              >
                <button type="button" onClick={() => { void handleExportPng(1).then((b) => b && downloadBlob(b, `${boardTitle}.png`)); setShowExportMenu(false); }} className="w-full text-left px-2.5 h-8 rounded-[6px] text-[12.5px] hover:bg-[var(--surface-4)] cursor-pointer">Export PNG (1x)</button>
                <button type="button" onClick={() => { void handleExportPng(2).then((b) => b && downloadBlob(b, `${boardTitle}@2x.png`)); setShowExportMenu(false); }} className="w-full text-left px-2.5 h-8 rounded-[6px] text-[12.5px] hover:bg-[var(--surface-4)] cursor-pointer">Export PNG (2x HD)</button>
                <button type="button" onClick={() => { downloadBlob(new Blob([exportSceneToSafeSvg({ objects, background })], { type: 'image/svg+xml' }), `${boardTitle}.svg`); setShowExportMenu(false); }} className="w-full text-left px-2.5 h-8 rounded-[6px] text-[12.5px] hover:bg-[var(--surface-4)] cursor-pointer">Export Safe SVG</button>
                <button type="button" onClick={() => { downloadBlob(new Blob([JSON.stringify({ objects, background }, null, 2)], { type: 'application/json' }), `${boardTitle}.json`); setShowExportMenu(false); }} className="w-full text-left px-2.5 h-8 rounded-[6px] text-[12.5px] hover:bg-[var(--surface-4)] cursor-pointer">Export JSON</button>
                <label className="flex items-center gap-2 w-full text-left px-2.5 h-8 rounded-[6px] text-[12.5px] hover:bg-[var(--surface-4)] cursor-pointer">
                  <Upload size={12} />
                  <span>Import JSON</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      void f.text().then((txt) => {
                        try {
                          const parsed = sanitizeSceneJson(JSON.parse(txt));
                          commitObjects(parsed.objects);
                          setBackground(parsed.background);
                          addToast('Imported sanitized whiteboard JSON!');
                        } catch {
                          addToast('Invalid JSON whiteboard file.');
                        }
                      });
                      setShowExportMenu(false);
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={sendingSnapshot}
            onClick={() => void handleSendSnapshotToChat()}
            className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Send size={12} />
            <span className="hidden md:inline">Send to Chat</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close whiteboard"
            className="lc-press w-8 h-8 rounded-[7px] flex items-center justify-center hover:bg-[var(--surface-3)] cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X size={17} />
          </button>
        </div>
      </header>

      {/* Main Canvas Area */}
      <div ref={containerRef} className="relative flex-1 min-h-0 overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          onWheel={handleWheel}
          className="w-full h-full block touch-none"
          style={{
            cursor:
              tool === 'hand' || spaceDownRef.current
                ? 'grab'
                : tool === 'select'
                  ? 'default'
                  : tool === 'laser'
                    ? 'crosshair'
                    : 'crosshair',
          }}
        />

        {/* Inline Double-Click Text / Label Editor */}
        {editingObj && editingScreen && (
          <textarea
            autoFocus
            value={editingTextVal}
            onChange={(e) => setEditingTextVal(e.target.value)}
            onBlur={() => {
              commitObjects(objectsRef.current.map((o) => (o.id === editingObj.id ? { ...o, text: editingTextVal } : o)));
              setEditingTextId(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditingTextId(null);
              else if (e.key === 'Enter' && !e.shiftKey && editingObj.type !== 'sticky') {
                e.preventDefault();
                commitObjects(objectsRef.current.map((o) => (o.id === editingObj.id ? { ...o, text: editingTextVal } : o)));
                setEditingTextId(null);
              }
            }}
            placeholder="Type text… (Bangla & English supported)"
            className="fixed z-30 p-2 rounded-[6px] text-[14px] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            style={{
              left: Math.max(12, Math.min(window.innerWidth - 220, editingScreen.x + (containerRef.current?.getBoundingClientRect().left ?? 0))),
              top: Math.max(56, Math.min(window.innerHeight - 100, editingScreen.y + (containerRef.current?.getBoundingClientRect().top ?? 0))),
              minWidth: Math.max(160, editingObj.w * cam.zoom),
              minHeight: Math.max(40, editingObj.type === 'sticky' ? editingObj.h * cam.zoom : 40),
              backgroundColor: editingObj.type === 'sticky' ? editingObj.fillColor : 'var(--surface-1)',
              color: editingObj.textColor || '#F3F4F6',
              fontFamily: WB_FONT_CSS[editingObj.fontFamily ?? 'inter'],
            }}
          />
        )}

        {/* Left Floating Tool Dock */}
        <div
          className="absolute left-3 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-1 p-1.5 rounded-[12px]"
          style={{ backgroundColor: 'rgba(22,25,33,0.92)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
        >
          {([
            { id: 'select', label: 'Select (V)', icon: MousePointer2 },
            { id: 'hand', label: 'Pan (H / Space)', icon: Hand },
            { id: 'pen', label: 'Pen (P)', icon: PenTool },
            { id: 'marker', label: 'Highlighter (M)', icon: Palette },
            { id: 'eraser', label: 'Eraser (E)', icon: Eraser },
            { id: 'laser', label: 'Laser Pointer (L)', icon: Pointer },
            { id: 'arrow', label: 'Smart Arrow (A)', icon: ArrowRight },
            { id: 'text', label: 'Text (T)', icon: Type },
            { id: 'sticky', label: 'Sticky Note (S)', icon: StickyNote },
          ] as const).map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => setTool(item.id)}
                className="lc-press w-9 h-9 rounded-[8px] flex items-center justify-center cursor-pointer transition-colors hover:bg-[var(--surface-3)]"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--accent-ink)' : 'var(--text-secondary)',
                }}
              >
                <Icon size={16} strokeWidth={1.85} />
              </button>
            );
          })}

          <div className="my-0.5 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

          {/* Shapes Flyout */}
          <div className="relative">
            <button
              type="button"
              title="Shapes & Flowcharts"
              aria-label="Shapes & Flowcharts"
              onClick={() => { setShowShapeMenu((v) => !v); setShowStickerMenu(false); }}
              className="lc-press w-9 h-9 rounded-[8px] flex items-center justify-center cursor-pointer hover:bg-[var(--surface-3)]"
              style={{
                backgroundColor: SHAPE_TOOLS.some((s) => s.id === tool) ? 'var(--accent)' : 'transparent',
                color: SHAPE_TOOLS.some((s) => s.id === tool) ? 'var(--accent-ink)' : 'var(--text-secondary)',
              }}
            >
              <Shapes size={16} />
            </button>
            {showShapeMenu && (
              <div
                className="absolute left-11 top-0 w-[184px] p-2 rounded-[10px] grid grid-cols-3 gap-1 z-30"
                style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
              >
                {SHAPE_TOOLS.map((s) => {
                  const SIcon = s.icon;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      title={s.label}
                      onClick={() => { setTool(s.id); setShowShapeMenu(false); }}
                      className="h-11 rounded-[7px] flex flex-col items-center justify-center gap-0.5 hover:bg-[var(--surface-4)] cursor-pointer text-[9.5px]"
                      style={{ color: tool === s.id ? 'var(--accent)' : 'var(--text-secondary)' }}
                    >
                      <SIcon size={15} />
                      <span className="truncate w-full text-center px-0.5">{s.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Stickers & Stamps */}
          <div className="relative">
            <button
              type="button"
              title="Stickers & Stamps"
              aria-label="Stickers & Stamps"
              onClick={() => { setShowStickerMenu((v) => !v); setShowShapeMenu(false); }}
              className="lc-press w-9 h-9 rounded-[8px] flex items-center justify-center cursor-pointer hover:bg-[var(--surface-3)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Star size={16} />
            </button>
            {showStickerMenu && (
              <div
                className="absolute left-11 top-0 w-[196px] p-2 rounded-[10px] grid grid-cols-4 gap-1 z-30"
                style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
              >
                {WB_STICKERS.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    title={st.label}
                    onClick={() => {
                      const wrap = containerRef.current;
                      const c = screenToWorld((wrap?.clientWidth ?? 800) / 2, (wrap?.clientHeight ?? 500) / 2);
                      const obj: WbObject = {
                        id: createId('stkr'),
                        type: 'sticker',
                        x: c.x - 28,
                        y: c.y - 28,
                        w: 56,
                        h: 56,
                        strokeColor: st.color,
                        fillColor: 'transparent',
                        strokeWidth: 1,
                        borderStyle: 'solid',
                        opacity: 1,
                        stickerGlyph: st.glyph,
                        textColor: st.color,
                        zIndex: objectsRef.current.length + 1,
                      };
                      commitObjects([...objectsRef.current, obj]);
                      setShowStickerMenu(false);
                    }}
                    className="h-10 rounded-[7px] flex items-center justify-center text-[18px] hover:bg-[var(--surface-4)] cursor-pointer"
                  >
                    {st.glyph}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Image Upload */}
          <label
            title="Drop or upload PNG/JPG/WebP image"
            className="lc-press w-9 h-9 rounded-[8px] flex items-center justify-center cursor-pointer hover:bg-[var(--surface-3)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ImageIcon size={16} />
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void addImageFileToCanvas(f);
              }}
            />
          </label>
        </div>

        {/* Right Floating Compact Inspector (Color / Stroke / Typography / Arrow / Z-Order) */}
        <div
          className="absolute right-3 top-3 z-20 w-[212px] p-2.5 rounded-[12px] space-y-2.5 max-h-[calc(100%-96px)] overflow-y-auto lc-scroll hidden md:block"
          style={{ backgroundColor: 'rgba(22,25,33,0.92)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
        >
          {/* Stroke Color */}
          <div className="space-y-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Color</span>
            <div className="flex flex-wrap gap-1.5">
              {PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => {
                    setStrokeColor(hex);
                    if (selectedObjs.length > 0) applyToSelected({ strokeColor: hex, textColor: hex });
                  }}
                  className="w-5 h-5 rounded-full cursor-pointer"
                  style={{
                    backgroundColor: hex,
                    outline: (primarySel?.strokeColor ?? strokeColor) === hex ? '2px solid #FFFFFF' : 'none',
                    outlineOffset: 1,
                  }}
                />
              ))}
            </div>
          </div>

          {/* Sticky color picker when sticky selected or active */}
          {(tool === 'sticky' || primarySel?.type === 'sticky') && (
            <div className="space-y-1">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Sticky Color</span>
              <div className="flex flex-wrap gap-1.5">
                {STICKY_COLORS.map((sc, i) => (
                  <button
                    key={sc.id}
                    type="button"
                    title={sc.label}
                    onClick={() => {
                      setStickyIdx(i);
                      if (primarySel?.type === 'sticky') applyToSelected({ fillColor: sc.fill, strokeColor: sc.fill, textColor: sc.text });
                    }}
                    className="w-6 h-6 rounded-[6px] cursor-pointer"
                    style={{ backgroundColor: sc.fill, border: '1px solid rgba(0,0,0,0.2)' }}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Fill swatch */}
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span style={{ color: 'var(--text-muted)' }}>Fill</span>
            <div className="flex items-center gap-1">
              {['transparent', 'rgba(79,125,243,0.18)', '#1E2433', '#143326', '#3D1E22'].map((c) => (
                <button
                  key={c}
                  type="button"
                  title={c === 'transparent' ? 'No fill' : c}
                  onClick={() => {
                    setFillColor(c);
                    applyToSelected({ fillColor: c });
                  }}
                  className="w-5 h-5 rounded-[5px] cursor-pointer"
                  style={{
                    backgroundColor: c === 'transparent' ? '#0F1218' : c,
                    border: '1px solid var(--border-strong)',
                  }}
                />
              ))}
            </div>
          </div>

          {/* Stroke Width & Opacity */}
          <label className="block space-y-1 text-[11px]">
            <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
              <span>Thickness</span>
              <span className="tabular-nums">{primarySel?.strokeWidth ?? strokeWidth}px</span>
            </div>
            <input
              type="range"
              min={1}
              max={24}
              value={primarySel?.strokeWidth ?? strokeWidth}
              onChange={(e) => {
                const v = Number(e.target.value);
                setStrokeWidth(v);
                applyToSelected({ strokeWidth: v });
              }}
              className="w-full accent-[var(--accent)]"
            />
          </label>

          <label className="block space-y-1 text-[11px]">
            <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
              <span>Opacity</span>
              <span className="tabular-nums">{Math.round((primarySel?.opacity ?? opacity) * 100)}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              value={Math.round((primarySel?.opacity ?? opacity) * 100)}
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                setOpacity(v);
                applyToSelected({ opacity: v });
              }}
              className="w-full accent-[var(--accent)]"
            />
          </label>

          {/* Border Style */}
          <div className="grid grid-cols-3 gap-1">
            {(['solid', 'dashed', 'dotted'] as const).map((bs) => (
              <button
                key={bs}
                type="button"
                onClick={() => { setBorderStyle(bs); applyToSelected({ borderStyle: bs }); }}
                className="h-6 rounded-[5px] text-[10.5px] capitalize cursor-pointer"
                style={{
                  backgroundColor: (primarySel?.borderStyle ?? borderStyle) === bs ? 'var(--accent)' : 'var(--surface-2)',
                  color: (primarySel?.borderStyle ?? borderStyle) === bs ? 'var(--accent-ink)' : 'var(--text-secondary)',
                }}
              >
                {bs}
              </button>
            ))}
          </div>

          {/* Eraser partial toggle */}
          {tool === 'eraser' && (
            <button
              type="button"
              onClick={() => setPartialErase((v) => !v)}
              className="w-full h-7 rounded-[6px] text-[11px] font-medium cursor-pointer"
              style={{
                backgroundColor: partialErase ? 'var(--accent-soft)' : 'var(--surface-2)',
                color: partialErase ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              Mode: {partialErase ? 'Partial Erase' : 'Stroke Erase'}
            </button>
          )}

          {/* Arrow controls */}
          {(tool === 'arrow' || primarySel?.type === 'arrow') && (
            <div className="space-y-1.5 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
              <span className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Arrow Routing</span>
              <div className="grid grid-cols-3 gap-1">
                {(['straight', 'curved', 'elbow'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => { setArrowRouting(r); applyToSelected({ routing: r }); }}
                    className="h-6 rounded-[5px] text-[10px] capitalize cursor-pointer"
                    style={{
                      backgroundColor: (primarySel?.routing ?? arrowRouting) === r ? 'var(--accent)' : 'var(--surface-2)',
                      color: (primarySel?.routing ?? arrowRouting) === r ? 'var(--accent-ink)' : 'var(--text-secondary)',
                    }}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1 text-[10.5px]">
                <select
                  value={primarySel?.startEndpoint ?? startEndpoint}
                  onChange={(e) => { const v = e.target.value as WbEndpoint; setStartEndpoint(v); applyToSelected({ startEndpoint: v }); }}
                  className="h-6 rounded-[5px] px-1"
                  style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                >
                  <option value="none">Start: None</option>
                  <option value="open">Start: Open</option>
                  <option value="filled">Start: Arrow</option>
                  <option value="dot">Start: Dot</option>
                  <option value="diamond">Start: Diamond</option>
                </select>
                <select
                  value={primarySel?.endEndpoint ?? endEndpoint}
                  onChange={(e) => { const v = e.target.value as WbEndpoint; setEndEndpoint(v); applyToSelected({ endEndpoint: v }); }}
                  className="h-6 rounded-[5px] px-1"
                  style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                >
                  <option value="none">End: None</option>
                  <option value="open">End: Open</option>
                  <option value="filled">End: Arrow</option>
                  <option value="dot">End: Dot</option>
                  <option value="diamond">End: Diamond</option>
                </select>
              </div>
            </div>
          )}

          {/* Typography (Inter, Bangla, Mono, Sketch) */}
          <div className="space-y-1.5 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <span className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Text &amp; Font</span>
            <div className="flex gap-1">
              <select
                value={primarySel?.fontFamily ?? fontFamily}
                onChange={(e) => { const v = e.target.value as WbFontFamily; setFontFamily(v); applyToSelected({ fontFamily: v }); }}
                className="flex-1 h-7 px-1.5 rounded-[5px] text-[11px]"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-primary)' }}
              >
                <option value="inter">Inter</option>
                <option value="bengali">Noto Sans Bengali</option>
                <option value="mono">Monospace</option>
                <option value="sketch">Sketch / Hand</option>
              </select>
              <input
                type="number"
                min={10}
                max={96}
                value={primarySel?.fontSize ?? fontSize}
                onChange={(e) => { const v = Math.max(10, Math.min(96, Number(e.target.value) || 16)); setFontSize(v); applyToSelected({ fontSize: v }); }}
                className="w-12 h-7 px-1 rounded-[5px] text-[11px] tabular-nums text-center"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-primary)' }}
              />
            </div>
            <div className="flex items-center gap-0.5">
              {([
                { k: 'bold', icon: Bold, active: Boolean(primarySel?.bold) },
                { k: 'italic', icon: Italic, active: Boolean(primarySel?.italic) },
                { k: 'underline', icon: Underline, active: Boolean(primarySel?.underline) },
                { k: 'strikethrough', icon: Strikethrough, active: Boolean(primarySel?.strikethrough) },
              ] as const).map((b) => {
                const BIcon = b.icon;
                return (
                  <button
                    key={b.k}
                    type="button"
                    onClick={() => applyToSelected({ [b.k]: !b.active })}
                    className="flex-1 h-6 rounded-[5px] flex items-center justify-center cursor-pointer"
                    style={{ backgroundColor: b.active ? 'var(--accent)' : 'var(--surface-2)', color: b.active ? 'var(--accent-ink)' : 'var(--text-secondary)' }}
                  >
                    <BIcon size={12} />
                  </button>
                );
              })}
              {([
                { a: 'left' as WbTextAlign, icon: AlignLeft },
                { a: 'center' as WbTextAlign, icon: AlignCenter },
                { a: 'right' as WbTextAlign, icon: AlignRight },
              ]).map((al) => {
                const AIcon = al.icon;
                const active = (primarySel?.textAlign ?? 'center') === al.a;
                return (
                  <button
                    key={al.a}
                    type="button"
                    onClick={() => applyToSelected({ textAlign: al.a })}
                    className="flex-1 h-6 rounded-[5px] flex items-center justify-center cursor-pointer"
                    style={{ backgroundColor: active ? 'var(--accent)' : 'var(--surface-2)', color: active ? 'var(--accent-ink)' : 'var(--text-secondary)' }}
                  >
                    <AIcon size={12} />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selection Actions */}
          {selectedObjs.length > 0 && (
            <div className="space-y-1.5 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
              <span className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Arrange ({selectedObjs.length})</span>
              <div className="grid grid-cols-4 gap-1">
                <button type="button" title="Bring to front" onClick={() => { const mx = Math.max(0, ...objectsRef.current.map((x) => x.zIndex)); applyToSelected({ zIndex: mx + 1 }); }} className="h-7 rounded-[5px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)' }}><ArrowUpToLine size={12} /></button>
                <button type="button" title="Send to back" onClick={() => { const mn = Math.min(0, ...objectsRef.current.map((x) => x.zIndex)); applyToSelected({ zIndex: mn - 1 }); }} className="h-7 rounded-[5px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)' }}><ArrowDownToLine size={12} /></button>
                <button type="button" title="Flip horizontal" onClick={() => applyToSelected({ flipX: !primarySel?.flipX })} className="h-7 rounded-[5px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)' }}><FlipHorizontal size={12} /></button>
                <button type="button" title="Flip vertical" onClick={() => applyToSelected({ flipY: !primarySel?.flipY })} className="h-7 rounded-[5px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)' }}><FlipVertical size={12} /></button>
                <button type="button" title="Duplicate (Ctrl+D)" onClick={() => { const clones = selectedObjs.map((o) => ({ ...o, id: createId(), x: o.x + 20, y: o.y + 20, zIndex: Date.now() })); commitObjects([...objectsRef.current, ...clones]); setSelectedIds(clones.map((c) => c.id)); }} className="h-7 rounded-[5px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)' }}><Copy size={12} /></button>
                <button type="button" title={primarySel?.locked ? 'Unlock' : 'Lock'} onClick={() => applyToSelected({ locked: !primarySel?.locked })} className="h-7 rounded-[5px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)' }}>{primarySel?.locked ? <Unlock size={12} /> : <Lock size={12} />}</button>
                <button type="button" title="Group" onClick={() => { if (selectedObjs.length > 1) applyToSelected({ groupId: createId('grp') }); }} className="h-7 rounded-[5px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)' }}><Group size={12} /></button>
                <button type="button" title="Ungroup" onClick={() => applyToSelected({ groupId: null })} className="h-7 rounded-[5px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer" style={{ backgroundColor: 'var(--surface-2)' }}><Ungroup size={12} /></button>
              </div>
              <button
                type="button"
                onClick={() => { commitObjects(objectsRef.current.filter((o) => !selectedIds.includes(o.id) || o.locked)); setSelectedIds([]); }}
                className="w-full h-7 rounded-[6px] inline-flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer"
                style={{ backgroundColor: 'rgba(218,55,60,0.16)', color: 'var(--status-dnd)' }}
              >
                <Trash2 size={12} />
                <span>Delete Selected</span>
              </button>
            </div>
          )}

          {/* Background Switcher */}
          <div className="space-y-1 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <span className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Canvas Grid</span>
            <div className="grid grid-cols-4 gap-1">
              {(['blank', 'dot', 'grid', 'ruled'] as const).map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => { setBackground(bg); persistDebounced(objectsRef.current, bg); }}
                  className="h-6 rounded-[5px] text-[10px] capitalize cursor-pointer"
                  style={{
                    backgroundColor: background === bg ? 'var(--accent)' : 'var(--surface-2)',
                    color: background === bg ? 'var(--accent-ink)' : 'var(--text-secondary)',
                  }}
                >
                  {bg}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSnapToGrid((v) => !v)}
              className="w-full h-6 rounded-[5px] inline-flex items-center justify-center gap-1 text-[10.5px] cursor-pointer"
              style={{ backgroundColor: snapToGrid ? 'var(--accent-soft)' : 'var(--surface-2)', color: snapToGrid ? 'var(--accent)' : 'var(--text-muted)' }}
            >
              <Grid3X3 size={11} />
              <span>Snap to Grid: {snapToGrid ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>

        {/* Bottom Floating Controls (Undo/Redo, Zoom, Fit, Clear) */}
        <div
          className="absolute bottom-3 left-3 z-20 flex items-center gap-1 px-2 py-1 rounded-[10px]"
          style={{ backgroundColor: 'rgba(22,25,33,0.92)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
        >
          <button type="button" title="Undo (Ctrl+Z)" onClick={() => { const p = historyRef.current.undo(objectsRef.current); if (p) commitObjects(p, false); }} className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-3)] cursor-pointer"><Undo2 size={14} /></button>
          <button type="button" title="Redo (Ctrl+Y)" onClick={() => { const n = historyRef.current.redo(objectsRef.current); if (n) commitObjects(n, false); }} className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-3)] cursor-pointer"><Redo2 size={14} /></button>
          <span className="h-4 w-px mx-0.5" style={{ backgroundColor: 'var(--border-subtle)' }} />
          <button type="button" onClick={() => setCam((c) => ({ ...c, zoom: Math.max(0.1, c.zoom * 0.85) }))} className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-3)] cursor-pointer"><Minus size={13} /></button>
          <button type="button" title="Reset 100%" onClick={() => setCam({ x: 0, y: 0, zoom: 1 })} className="h-7 px-2 rounded-[6px] text-[11.5px] tabular-nums hover:bg-[var(--surface-3)] cursor-pointer">{Math.round(cam.zoom * 100)}%</button>
          <button type="button" onClick={() => setCam((c) => ({ ...c, zoom: Math.min(4, c.zoom * 1.15) }))} className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-3)] cursor-pointer"><Plus size={13} /></button>
          <button type="button" title="Fit to screen" onClick={fitToScreen} className="h-7 px-2 rounded-[6px] text-[11px] hover:bg-[var(--surface-3)] cursor-pointer">Fit</button>
          <span className="h-4 w-px mx-0.5" style={{ backgroundColor: 'var(--border-subtle)' }} />
          <button type="button" onClick={() => setShowMinimap((v) => !v)} className="h-7 px-2 rounded-[6px] text-[11px] hover:bg-[var(--surface-3)] cursor-pointer" style={{ color: showMinimap ? 'var(--accent)' : 'var(--text-muted)' }}>Map</button>
          <button type="button" title="Clear board" onClick={() => setClearConfirmOpen(true)} className="h-7 px-2 rounded-[6px] text-[11px] hover:bg-[rgba(218,55,60,0.16)] cursor-pointer" style={{ color: 'var(--status-dnd)' }}>Clear</button>
        </div>

        {/* Optional Lightweight Minimap */}
        {showMinimap && objects.length > 0 && (
          <div
            className="hidden sm:block absolute bottom-3 right-3 z-20 w-[148px] h-[92px] rounded-[9px] overflow-hidden p-1.5 cursor-pointer"
            title="Click to recenter"
            onClick={fitToScreen}
            style={{ backgroundColor: 'rgba(15,18,24,0.88)', border: '1px solid var(--border-strong)' }}
          >
            <svg viewBox="-200 -100 1200 700" className="w-full h-full">
              {objects.slice(0, 180).map((o) => (
                <rect
                  key={o.id}
                  x={o.x}
                  y={o.y}
                  width={Math.max(12, Math.abs(o.w))}
                  height={Math.max(10, Math.abs(o.h))}
                  fill={o.fillColor === 'transparent' ? 'none' : o.fillColor}
                  stroke={o.strokeColor === 'transparent' ? '#4F7DF3' : o.strokeColor}
                  strokeWidth={6}
                />
              ))}
            </svg>
          </div>
        )}
      </div>

      {/* Clear Board Confirm (Cancel LEFT / Clear RIGHT) */}
      <ConfirmDialog
        open={clearConfirmOpen}
        onOpenChange={setClearConfirmOpen}
        title="Clear whiteboard?"
        description="This removes every object on this board for all collaborators."
        cancelLabel="Cancel"
        confirmLabel="Clear Board"
        destructive
        onConfirm={() => {
          commitObjects([]);
          setSelectedIds([]);
          addToast('Whiteboard cleared.');
        }}
      />
    </div>
  );
}

function drawShapePath(ctx: CanvasRenderingContext2D, o: WbObject) {
  const { x, y, w, h } = o;
  ctx.beginPath();
  if (o.type === 'ellipse') {
    ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
  } else if (o.type === 'rounded' || o.type === 'sticky') {
    const r = Math.min(o.cornerRadius ?? 10, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.roundRect(x, y, w, h, r);
  } else if (o.type === 'diamond') {
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w / 2, y + h);
    ctx.lineTo(x, y + h / 2);
    ctx.closePath();
  } else if (o.type === 'triangle') {
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  } else if (o.type === 'hexagon') {
    const dx = w * 0.22;
    ctx.moveTo(x + dx, y);
    ctx.lineTo(x + w - dx, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w - dx, y + h);
    ctx.lineTo(x + dx, y + h);
    ctx.lineTo(x, y + h / 2);
    ctx.closePath();
  } else if (o.type === 'parallelogram') {
    const off = w * 0.16;
    ctx.moveTo(x + off, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w - off, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  } else if (o.type === 'cylinder') {
    const ry = Math.min(16, Math.abs(h) * 0.22);
    ctx.ellipse(x + w / 2, y + ry, Math.abs(w / 2), ry, 0, 0, Math.PI * 2);
    ctx.moveTo(x, y + ry);
    ctx.lineTo(x, y + h - ry);
    ctx.ellipse(x + w / 2, y + h - ry, Math.abs(w / 2), ry, 0, Math.PI, 0, true);
    ctx.lineTo(x + w, y + ry);
  } else if (o.type === 'callout') {
    const tail = Math.min(16, Math.abs(h) * 0.22);
    const bh = h - tail;
    ctx.roundRect(x, y, w, bh, 10);
    ctx.moveTo(x + 24, y + bh);
    ctx.lineTo(x + 18, y + h);
    ctx.lineTo(x + 42, y + bh);
  } else if (o.type === 'star') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rOuter = Math.min(Math.abs(w), Math.abs(h)) / 2;
    const rInner = rOuter * 0.45;
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? rOuter : rInner;
      const ang = (Math.PI / 5) * i - Math.PI / 2;
      const px = cx + Math.cos(ang) * r;
      const py = cy + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else {
    ctx.rect(x, y, w, h);
  }
}

function drawWrappedText(ctx: CanvasRenderingContext2D, o: WbObject, topLeft: boolean) {
  const txt = o.text ?? '';
  if (!txt) return;
  const fs = o.fontSize ?? 15;
  const weight = o.bold ? '700' : '500';
  const style = o.italic ? 'italic' : 'normal';
  ctx.font = `${style} ${weight} ${fs}px ${WB_FONT_CSS[o.fontFamily ?? 'inter']}`;
  ctx.fillStyle = o.textColor || '#F3F4F6';
  ctx.textBaseline = 'middle';
  const align = o.textAlign ?? (topLeft ? 'left' : 'center');
  ctx.textAlign = align;

  const pad = 12;
  const maxW = Math.max(40, Math.abs(o.w) - pad * 2);
  const lines: string[] = [];
  for (const rawLine of txt.split('\n')) {
    const words = rawLine.split(' ');
    let cur = '';
    for (const word of words) {
      const test = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(test).width > maxW && cur) {
        lines.push(cur);
        cur = word;
      } else {
        cur = test;
      }
    }
    lines.push(cur);
  }

  const lh = fs * 1.32;
  const totalH = lines.length * lh;
  const startY = topLeft ? o.y + pad + fs * 0.6 : o.y + o.h / 2 - totalH / 2 + lh / 2;
  const tx = align === 'left' ? o.x + pad : align === 'right' ? o.x + o.w - pad : o.x + o.w / 2;

  lines.forEach((line, idx) => {
    const ly = startY + idx * lh;
    ctx.fillText(line, tx, ly);
    if (o.underline || o.strikethrough) {
      const mw = ctx.measureText(line).width;
      const sx = align === 'left' ? tx : align === 'right' ? tx - mw : tx - mw / 2;
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = Math.max(1, fs / 14);
      ctx.beginPath();
      if (o.underline) {
        ctx.moveTo(sx, ly + fs * 0.48);
        ctx.lineTo(sx + mw, ly + fs * 0.48);
      }
      if (o.strikethrough) {
        ctx.moveTo(sx, ly);
        ctx.lineTo(sx + mw, ly);
      }
      ctx.stroke();
    }
  });
}
