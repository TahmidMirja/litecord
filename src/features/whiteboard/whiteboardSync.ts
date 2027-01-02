// Throttled Supabase Realtime Broadcast + Persistence for LiteCord Whiteboard Studio.
// ~30Hz cursor broadcast, coalesced delta sync, auto-save to public.whiteboards with strict RLS.
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import { sanitizeSceneJson, type WbObject, type WbScene } from './whiteboardEngine';

export interface WbBoardRow {
  id: string;
  channel_id: string;
  server_id: string | null;
  title: string;
  scene_json: WbScene;
  readonly_mode: boolean;
  created_by: string;
  updated_at: string;
}

export interface WbCursor {
  userId: string;
  name: string;
  color: string;
  x: number;
  y: number;
  at: number;
}

export async function listWhiteboards(channelId: string): Promise<WbBoardRow[]> {
  const sb = getSupabase();
  if (!sb || !isUuid(channelId)) return [];
  const { data, error } = await sb
    .from('whiteboards')
    .select('id,channel_id,server_id,title,scene_json,readonly_mode,created_by,updated_at')
    .eq('channel_id', channelId)
    .order('updated_at', { ascending: false })
    .limit(20);
  if (error || !data) return [];
  return data.map((row) => ({
    ...(row as Omit<WbBoardRow, 'scene_json'>),
    scene_json: sanitizeSceneJson(row.scene_json),
  }));
}

export async function createWhiteboard(
  channelId: string,
  serverId: string | null,
  title: string,
  userId: string,
  initialScene: WbScene = { objects: [], background: 'dot' },
): Promise<WbBoardRow | null> {
  const sb = getSupabase();
  if (!sb || !isUuid(channelId) || !isUuid(userId)) return null;
  const { data, error } = await sb
    .from('whiteboards')
    .insert({
      channel_id: channelId,
      server_id: serverId && isUuid(serverId) ? serverId : null,
      title: title.trim().slice(0, 80) || 'Untitled Board',
      scene_json: initialScene,
      created_by: userId,
      updated_by: userId,
    })
    .select('id,channel_id,server_id,title,scene_json,readonly_mode,created_by,updated_at')
    .single();
  if (error || !data) return null;
  return {
    ...(data as Omit<WbBoardRow, 'scene_json'>),
    scene_json: sanitizeSceneJson(data.scene_json),
  };
}

export async function saveWhiteboardScene(
  boardId: string,
  scene: WbScene,
  userId: string,
  patch?: { title?: string; readonly_mode?: boolean },
): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isUuid(boardId)) return false;
  const { error } = await sb
    .from('whiteboards')
    .update({
      scene_json: scene,
      updated_by: isUuid(userId) ? userId : null,
      updated_at: new Date().toISOString(),
      ...(patch?.title !== undefined ? { title: patch.title.trim().slice(0, 80) || 'Untitled Board' } : {}),
      ...(patch?.readonly_mode !== undefined ? { readonly_mode: patch.readonly_mode } : {}),
    })
    .eq('id', boardId);
  return !error;
}

export class WhiteboardRealtimeClient {
  private ch: RealtimeChannel | null = null;
  private lastCursorAt = 0;

  connect(
    boardId: string,
    handlers: {
      onCursor: (c: WbCursor) => void;
      onScene: (objects: WbObject[], senderId: string) => void;
      onLaser: (x: number, y: number, color: string, senderId: string) => void;
      onReadOnly: (readonly: boolean) => void;
    },
  ) {
    this.disconnect();
    const sb = getSupabase();
    if (!sb || !boardId) return;
    const ch = sb.channel(`wb:${boardId}`, {
      config: { broadcast: { self: false } },
    });
    ch.on('broadcast', { event: 'cursor' }, ({ payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const p = payload as Partial<WbCursor>;
      if (typeof p.userId !== 'string' || typeof p.x !== 'number' || typeof p.y !== 'number') return;
      handlers.onCursor({
        userId: p.userId,
        name: typeof p.name === 'string' ? p.name.slice(0, 32) : 'Peer',
        color: typeof p.color === 'string' ? p.color : '#4F7DF3',
        x: p.x,
        y: p.y,
        at: Date.now(),
      });
    })
      .on('broadcast', { event: 'scene' }, ({ payload }) => {
        if (!payload || typeof payload !== 'object') return;
        const p = payload as { objects?: unknown; senderId?: unknown };
        if (typeof p.senderId !== 'string' || !Array.isArray(p.objects)) return;
        const clean = sanitizeSceneJson({ objects: p.objects, background: 'dot' });
        handlers.onScene(clean.objects, p.senderId);
      })
      .on('broadcast', { event: 'laser' }, ({ payload }) => {
        if (!payload || typeof payload !== 'object') return;
        const p = payload as { x?: unknown; y?: unknown; color?: unknown; senderId?: unknown };
        if (typeof p.x === 'number' && typeof p.y === 'number' && typeof p.senderId === 'string') {
          handlers.onLaser(p.x, p.y, typeof p.color === 'string' ? p.color : '#F43F5E', p.senderId);
        }
      })
      .on('broadcast', { event: 'readonly' }, ({ payload }) => {
        if (payload && typeof (payload as { value?: unknown }).value === 'boolean') {
          handlers.onReadOnly((payload as { value: boolean }).value);
        }
      })
      .subscribe();
    this.ch = ch;
  }

  sendCursor(userId: string, name: string, color: string, x: number, y: number) {
    if (!this.ch) return;
    const now = performance.now();
    if (now - this.lastCursorAt < 33) return; // ~30Hz throttle (4 GB safe!)
    this.lastCursorAt = now;
    void this.ch.send({ type: 'broadcast', event: 'cursor', payload: { userId, name, color, x, y } });
  }

  sendScene(objects: WbObject[], senderId: string) {
    if (!this.ch) return;
    void this.ch.send({ type: 'broadcast', event: 'scene', payload: { objects, senderId } });
  }

  sendLaser(x: number, y: number, color: string, senderId: string) {
    if (!this.ch) return;
    void this.ch.send({ type: 'broadcast', event: 'laser', payload: { x, y, color, senderId } });
  }

  sendReadOnly(value: boolean) {
    if (!this.ch) return;
    void this.ch.send({ type: 'broadcast', event: 'readonly', payload: { value } });
  }

  disconnect() {
    const sb = getSupabase();
    if (this.ch && sb) void sb.removeChannel(this.ch);
    this.ch = null;
  }
}
