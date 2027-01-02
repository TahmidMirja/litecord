// LiteCord — LiveKit Server-Side Voice Moderation (Supabase Edge Function, India ap-south-1)
// Enforces Supabase Auth JWT + RBAC hierarchy (Owner Supremacy + MUTE/DEAFEN/MOVE/DISCONNECT_MEMBERS)
// before calling LiveKit Cloud Twirp RoomService API. Checks HTTP status on EVERY Twirp call.

import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED_ORIGINS = new Set([
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'http://localhost:1420',
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_ACTIONS = new Set(['mute', 'deafen', 'disconnect', 'move']);

function b64url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64EncodeJson(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

async function signAdminRoomToken(apiKey: string, apiSecret: string, room: string): Promise<string> {
  const enc = new TextEncoder();
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payload = b64url(
    enc.encode(
      JSON.stringify({
        iss: apiKey,
        nbf: now - 10,
        exp: now + 60,
        video: { roomAdmin: true, room },
      }),
    ),
  );
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${header}.${payload}`)));
  return `${header}.${payload}.${b64url(sig)}`;
}

async function callTwirp(
  httpBase: string,
  method: string,
  adminToken: string,
  payload: Record<string, unknown>,
): Promise<Response> {
  return await fetch(`${httpBase}/twirp/livekit.RoomService/${method}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify(payload),
  });
}

interface LiveKitParticipant {
  tracks?: { sid?: string; type?: string }[];
  permission?: {
    can_subscribe?: boolean;
    canSubscribe?: boolean;
    can_publish?: boolean;
    canPublish?: boolean;
    can_publish_data?: boolean;
    canPublishData?: boolean;
    can_publish_sources?: string[];
    canPublishSources?: string[];
  };
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
    'Cache-Control': 'no-store',
  };
  if (origin !== null) {
    if (!ALLOWED_ORIGINS.has(origin)) {
      return Response.json({ error: 'Origin not allowed' }, { status: 403, headers });
    }
    headers['Access-Control-Allow-Origin'] = origin;
  }

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const lkUrl = Deno.env.get('LIVEKIT_URL');
  const lkKey = Deno.env.get('LIVEKIT_API_KEY');
  const lkSecret = Deno.env.get('LIVEKIT_API_SECRET');
  if (!supabaseUrl || !supabaseAnonKey || !lkUrl || !lkKey || !lkSecret) {
    const missing = [
      !supabaseUrl ? 'SUPABASE_URL' : null,
      !supabaseAnonKey ? 'SUPABASE_ANON_KEY' : null,
      !lkUrl ? 'LIVEKIT_URL' : null,
      !lkKey ? 'LIVEKIT_API_KEY' : null,
      !lkSecret ? 'LIVEKIT_API_SECRET' : null,
    ].filter(Boolean);
    return Response.json(
      { error: `Voice moderation service not configured. Missing secret(s): ${missing.join(', ')}` },
      { status: 500, headers },
    );
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return Response.json({ error: 'Missing Authorization header' }, { status: 401, headers });
  }

  let body: {
    channelId?: unknown;
    targetUserId?: unknown;
    targetChannelId?: unknown;
    action?: unknown;
    muted?: unknown;
    deafened?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400, headers });
  }

  const channelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';
  const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '';
  const targetChannelId = typeof body.targetChannelId === 'string' ? body.targetChannelId.trim() : '';
  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const muted = action === 'deafen' ? (body.deafened !== undefined ? body.deafened !== false : body.muted !== false) : body.muted !== false;

  if (!UUID_REGEX.test(channelId) || !UUID_REGEX.test(targetUserId) || !ALLOWED_ACTIONS.has(action)) {
    return Response.json({ error: 'Invalid channelId, targetUserId, or action' }, { status: 400, headers });
  }

  if (action === 'move' && (!UUID_REGEX.test(targetChannelId) || targetChannelId === channelId)) {
    return Response.json({ error: 'Valid distinct targetChannelId UUID required for move' }, { status: 400, headers });
  }

  const sb = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userRes, error: userErr } = await sb.auth.getUser();
  if (userErr || !userRes?.user) {
    return Response.json({ error: 'Invalid or expired session' }, { status: 401, headers });
  }

  const { data: checkRows, error: checkErr } = await sb.rpc('check_voice_mod_permission', {
    p_channel_id: channelId,
    p_target_user_id: targetUserId,
    p_action: action,
  });

  if (checkErr) {
    return Response.json({ error: 'Permission check failed' }, { status: 500, headers });
  }

  const check = Array.isArray(checkRows) ? checkRows[0] : checkRows;
  if (!check?.allowed || typeof check.room_name !== 'string') {
    return Response.json({ error: check?.reason || 'Forbidden' }, { status: 403, headers });
  }

  const httpBase = lkUrl.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://').replace(/\/$/, '');
  const adminToken = await signAdminRoomToken(lkKey, lkSecret, check.room_name);

  if (action === 'disconnect') {
    const res = await callTwirp(httpBase, 'RemoveParticipant', adminToken, {
      room: check.room_name,
      identity: targetUserId,
    });
    if (!res.ok) {
      return Response.json(
        { error: 'LiveKit disconnect failed', upstreamStatus: res.status },
        { status: 502, headers },
      );
    }
    return Response.json({ ok: true, action: 'disconnect' }, { status: 200, headers });
  }

  if (action === 'move') {
    // Verify destination voice/stage channel belongs to same server and caller holds MOVE_MEMBERS there too
    const { data: destCh, error: destErr } = await sb
      .from('channels')
      .select('id,server_id,kind')
      .eq('id', targetChannelId)
      .maybeSingle();

    if (destErr || !destCh || destCh.server_id !== check.server_id || (destCh.kind !== 'voice' && destCh.kind !== 'stage')) {
      return Response.json({ error: 'Destination must be a voice or stage channel in the same server' }, { status: 400, headers });
    }

    const { data: destCheckRows, error: destCheckErr } = await sb.rpc('check_voice_mod_permission', {
      p_channel_id: targetChannelId,
      p_target_user_id: targetUserId,
      p_action: 'move',
    });
    const destCheck = Array.isArray(destCheckRows) ? destCheckRows[0] : destCheckRows;
    if (destCheckErr || !destCheck?.allowed || typeof destCheck.room_name !== 'string') {
      return Response.json({ error: destCheck?.reason || 'Forbidden on destination channel' }, { status: 403, headers });
    }

    const directive = {
      type: 'litecord:move',
      fromChannelId: channelId,
      targetChannelId,
      targetRoomName: destCheck.room_name,
      issuedAt: new Date().toISOString(),
    };

    const sendRes = await callTwirp(httpBase, 'SendData', adminToken, {
      room: check.room_name,
      data: b64EncodeJson(directive),
      kind: 'RELIABLE',
      destination_identities: [targetUserId],
      topic: 'litecord:mod',
    });
    if (!sendRes.ok) {
      return Response.json(
        { error: 'LiveKit move directive delivery failed', upstreamStatus: sendRes.status },
        { status: 502, headers },
      );
    }

    const removeRes = await callTwirp(httpBase, 'RemoveParticipant', adminToken, {
      room: check.room_name,
      identity: targetUserId,
    });
    if (!removeRes.ok) {
      return Response.json(
        { error: 'LiveKit remove from source room failed', upstreamStatus: removeRes.status },
        { status: 502, headers },
      );
    }

    return Response.json(
      { ok: true, action: 'move', targetChannelId, targetRoomName: destCheck.room_name, directive },
      { status: 200, headers },
    );
  }

  // Fetch participant state for mute / deafen
  const partRes = await callTwirp(httpBase, 'GetParticipant', adminToken, {
    room: check.room_name,
    identity: targetUserId,
  });
  if (!partRes.ok) {
    const status = partRes.status === 404 ? 404 : 502;
    return Response.json(
      { error: status === 404 ? 'Participant not in voice room' : 'LiveKit participant lookup failed', upstreamStatus: partRes.status },
      { status, headers },
    );
  }

  const part = (await partRes.json()) as LiveKitParticipant;
  const audioTracks = (part.tracks ?? []).filter((t) => t.type === 'AUDIO' && typeof t.sid === 'string');

  const muteResults = await Promise.all(
    audioTracks.map(async (t) => {
      const res = await callTwirp(httpBase, 'MutePublishedTrack', adminToken, {
        room: check.room_name,
        identity: targetUserId,
        track_sid: t.sid,
        muted,
      });
      return { sid: t.sid, ok: res.ok, status: res.status };
    }),
  );

  const failedMutes = muteResults.filter((r) => !r.ok);
  if (failedMutes.length > 0) {
    return Response.json(
      {
        error: 'LiveKit MutePublishedTrack failed',
        failedTracks: failedMutes.length,
        upstreamStatus: failedMutes[0].status,
      },
      { status: 502, headers },
    );
  }

  if (action === 'deafen') {
    const prevPerm = part.permission ?? {};
    const preservedCanPublish = prevPerm.can_publish ?? prevPerm.canPublish ?? false;
    const preservedCanPublishData = prevPerm.can_publish_data ?? prevPerm.canPublishData ?? false;
    const preservedSources = prevPerm.can_publish_sources ?? prevPerm.canPublishSources ?? [];

    const permRes = await callTwirp(httpBase, 'UpdateParticipant', adminToken, {
      room: check.room_name,
      identity: targetUserId,
      permission: {
        can_subscribe: !muted,
        can_publish: preservedCanPublish,
        can_publish_data: preservedCanPublishData,
        can_publish_sources: preservedSources,
      },
    });
    if (!permRes.ok) {
      return Response.json(
        { error: 'LiveKit deafen permission update failed', upstreamStatus: permRes.status },
        { status: 502, headers },
      );
    }

    const notifyRes = await callTwirp(httpBase, 'SendData', adminToken, {
      room: check.room_name,
      data: b64EncodeJson({ type: 'litecord:server_deafen', targetUserId, deafened: muted }),
      kind: 'RELIABLE',
      destination_identities: [targetUserId],
      topic: 'litecord:mod',
    });
    if (!notifyRes.ok) {
      return Response.json(
        { error: 'LiveKit deafen notification failed', upstreamStatus: notifyRes.status },
        { status: 502, headers },
      );
    }

    return Response.json(
      { ok: true, action: 'deafen', deafened: muted, mutedTracks: muteResults.length },
      { status: 200, headers },
    );
  }

  return Response.json(
    { ok: true, action: 'mute', muted, mutedTracks: muteResults.length },
    { status: 200, headers },
  );
});
