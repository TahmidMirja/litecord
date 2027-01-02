// LiteCord — LiveKit JWT Token Signer (Supabase Edge Function, India ap-south-1 Mumbai)
// SECURITY: LIVEKIT_API_KEY, LIVEKIT_API_SECRET, and LIVEKIT_URL live strictly in Supabase Secrets:
//   supabase secrets set LIVEKIT_URL=wss://... LIVEKIT_API_KEY=... LIVEKIT_API_SECRET=...
// Zero secrets are ever shipped in the Windows .exe or Vite bundle!
// Supports 'voice', 'stage' (audience joins subscribe-only unless promoted to speaker/mod), 'dm', and 'group_dm'.

import { createClient } from 'npm:@supabase/supabase-js@2';

const DEPLOY_REGION = Deno.env.get('LIVEKIT_REGION') || Deno.env.get('DENO_REGION') || 'auto';

const ALLOWED_ORIGINS = new Set([
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'http://localhost:1420',
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SAFE_ACCESS_REASONS = new Set([
  'Banned from server',
  'Missing CONNECT_VOICE permission',
  'Not a DM participant',
  'User blocked',
  'Channel not found',
]);

function buildCorsHeaders(origin: string | null): { allowed: boolean; headers: Record<string, string> } {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
    'Cache-Control': 'no-store',
  };

  if (origin === null) {
    return { allowed: true, headers };
  }

  if (ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    return { allowed: true, headers };
  }

  return { allowed: false, headers };
}

function b64url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signLiveKitJwt(params: {
  apiKey: string;
  apiSecret: string;
  identity: string;
  name: string;
  room: string;
  canPublish: boolean;
  canPublishSources: string[];
  ttlSeconds?: number;
}): Promise<string> {
  const enc = new TextEncoder();
  const now = Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? 600; // short-lived 10 min token

  const header = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payload = b64url(
    enc.encode(
      JSON.stringify({
        iss: params.apiKey,
        sub: params.identity,
        name: params.name,
        nbf: now - 10,
        exp: now + ttl,
        video: {
          room: params.room,
          roomJoin: true,
          canSubscribe: true,
          canPublish: params.canPublish,
          canPublishData: params.canPublish,
          canPublishSources: params.canPublish ? params.canPublishSources : [],
        },
      }),
    ),
  );

  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(params.apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${header}.${payload}`)));
  return `${header}.${payload}.${b64url(sig)}`;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  const cors = buildCorsHeaders(origin);

  if (!cors.allowed) {
    return Response.json({ error: 'Origin not allowed' }, { status: 403, headers: cors.headers });
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors.headers });
  }

  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers: cors.headers });
  }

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
      { error: `Voice service not configured. Missing Supabase Edge Function secret(s): ${missing.join(', ')}` },
      { status: 500, headers: cors.headers },
    );
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return Response.json({ error: 'Missing Authorization header' }, { status: 401, headers: cors.headers });
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userRes, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userRes?.user) {
    return Response.json({ error: 'Invalid or expired session' }, { status: 401, headers: cors.headers });
  }
  const user = userRes.user;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400, headers: cors.headers });
  }

  const rawChannelId =
    typeof body === 'object' && body !== null && 'channelId' in body
      ? (body as { channelId?: unknown }).channelId
      : undefined;
  const channelId = typeof rawChannelId === 'string' ? rawChannelId.trim() : '';

  if (!UUID_REGEX.test(channelId)) {
    return Response.json({ error: 'Valid channelId UUID required' }, { status: 400, headers: cors.headers });
  }

  // Single source of truth: respects roles, channel overrides, timeouts, bans, DM blocks,
  // and stage audience subscribe-only rules (speakers/mods get publish rights only when promoted).
  const { data: accessRows, error: accessErr } = await supabase.rpc('check_voice_access', {
    p_channel_id: channelId,
  });

  if (accessErr) {
    console.error('[livekit-token] check_voice_access RPC failed');
    return Response.json({ error: 'Unable to verify voice access' }, { status: 500, headers: cors.headers });
  }

  const access = Array.isArray(accessRows) ? accessRows[0] : accessRows;
  if (!access || access.allowed !== true || typeof access.room_name !== 'string' || access.room_name.length === 0) {
    const safeReason =
      typeof access?.reason === 'string' && SAFE_ACCESS_REASONS.has(access.reason)
        ? access.reason
        : 'Voice channel access denied';
    return Response.json({ error: safeReason }, { status: 403, headers: cors.headers });
  }

  // Look up channel kind so stage rooms return explicit role metadata
  const { data: chRow } = await supabase
    .from('channels')
    .select('kind')
    .eq('id', channelId)
    .maybeSingle();
  const channelKind = typeof chRow?.kind === 'string' ? chRow.kind : 'voice';

  const { data: profile, error: profileErr } = await supabase
    .from('profiles')
    .select('display_name, username')
    .eq('id', user.id)
    .maybeSingle();

  if (profileErr) {
    console.warn('[livekit-token] profile lookup failed; using fallback name');
  }

  const displayName = profile?.display_name || profile?.username || 'Member';
  const canSpeak = access.can_speak === true;
  const canStream = access.can_stream === true;
  const canPublishSources: string[] = [];
  if (canSpeak) {
    canPublishSources.push('microphone');
  }
  if (canStream) {
    canPublishSources.push('camera', 'screen_share', 'screen_share_audio');
  }

  const stageRole = channelKind === 'stage' ? (canSpeak ? 'speaker' : 'audience') : null;

  const token = await signLiveKitJwt({
    apiKey: lkKey,
    apiSecret: lkSecret,
    identity: user.id,
    name: displayName,
    room: access.room_name,
    canPublish: canPublishSources.length > 0,
    canPublishSources,
    ttlSeconds: 600,
  });

  try {
    const { error: sessionErr } = await supabase.from('voice_sessions').insert({
      room_name: access.room_name,
      user_id: user.id,
      server_id: typeof access.server_id === 'string' ? access.server_id : null,
    });
    if (sessionErr) {
      console.warn('[livekit-token] voice_sessions insert skipped');
    }
  } catch {
    console.warn('[livekit-token] voice_sessions insert error');
  }

  return Response.json(
    {
      token,
      wsUrl: lkUrl,
      roomName: access.room_name,
      channelKind,
      stageRole,
      canSpeak,
      canStream,
      region: DEPLOY_REGION,
    },
    { status: 200, headers: cors.headers },
  );
});
