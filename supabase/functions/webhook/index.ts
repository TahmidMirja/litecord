// LiteCord — Incoming Webhook Ingress (Supabase Edge Function, India ap-south-1)
// Authenticates strictly via SHA-256 hash of Bearer token matched against public.webhooks.token_hash.
// Enforces: CORS OPTIONS preflight for in-app Test Send, persistent per-webhook rate limit (429),
// @everyone/@here neutralization, and webhook creator authorization check (member & not banned, or owner).
// Note: verify_jwt is false because external webhook callers use the webhook's one-time secret token.

import { createClient } from 'npm:@supabase/supabase-js@2';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RATE_LIMIT_MAX = 15;
const RATE_LIMIT_WINDOW_SECONDS = 60;

async function sha256Hex(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function neutralizeMassMentions(text: string): string {
  return text.replace(/@(everyone|here)\b/gi, '@\u200b$1');
}

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': origin ?? '*',
    'Access-Control-Allow-Headers': 'authorization, content-type, x-client-info, apikey',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
  };
  return headers;
}

Deno.serve(async (req) => {
  const headers = buildCorsHeaders(req.headers.get('Origin'));

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers });
  }

  const url = new URL(req.url);
  const segments = url.pathname.split('/').filter(Boolean);
  const webhookId = segments[segments.length - 1] ?? '';

  if (!UUID_REGEX.test(webhookId)) {
    return Response.json({ error: 'Valid webhook UUID required in path' }, { status: 400, headers });
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (token.length < 16 || token.length > 128) {
    return Response.json({ error: 'Missing or invalid webhook bearer token' }, { status: 401, headers });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400, headers });
  }

  const rawContent =
    typeof body === 'object' && body !== null && 'content' in body
      ? (body as { content?: unknown }).content
      : undefined;
  const trimmed = typeof rawContent === 'string' ? rawContent.trim() : '';
  if (!trimmed || trimmed.length > 2000) {
    return Response.json({ error: 'content must be a non-empty string (<= 2000 chars)' }, { status: 400, headers });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return Response.json({ error: 'Webhook service unavailable' }, { status: 500, headers });
  }

  const admin = createClient(supabaseUrl, serviceKey);
  const tokenHash = await sha256Hex(token);

  const { data: whRows, error: whErr } = await admin
    .from('webhooks')
    .select('id,server_id,channel_id,name,created_by,is_active,token_hash')
    .eq('id', webhookId)
    .maybeSingle();

  if (
    whErr ||
    !whRows ||
    !whRows.is_active ||
    typeof whRows.token_hash !== 'string' ||
    !timingSafeEqualStr(whRows.token_hash, tokenHash)
  ) {
    return Response.json({ error: 'Invalid or inactive webhook' }, { status: 401, headers });
  }

  const authorId = whRows.created_by as string | null;
  if (!authorId) {
    return Response.json({ error: 'Webhook has no valid owner author' }, { status: 409, headers });
  }

  // Persistent per-webhook rate limiting (shared across isolates via service_role-only RPC)
  const { data: allowedRate, error: rateErr } = await admin.rpc('consume_webhook_rate_limit', {
    p_webhook_id: webhookId,
    p_limit: RATE_LIMIT_MAX,
    p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
  });

  if (rateErr) {
    console.error('[webhook] rate limit check failed');
    return Response.json({ error: 'Webhook rate limiter unavailable' }, { status: 503, headers });
  }
  if (allowedRate !== true) {
    return Response.json(
      { error: `Rate limit exceeded (${RATE_LIMIT_MAX} requests per ${RATE_LIMIT_WINDOW_SECONDS}s)` },
      { status: 429, headers: { ...headers, 'Retry-After': String(RATE_LIMIT_WINDOW_SECONDS) } },
    );
  }

  // Verify webhook creator is still authorized (server owner OR non-banned active member)
  const { data: creatorOk, error: creatorErr } = await admin.rpc('is_webhook_creator_authorized', {
    p_server_id: whRows.server_id,
    p_creator_id: authorId,
  });

  if (creatorErr || creatorOk !== true) {
    return Response.json(
      { error: 'Webhook creator is no longer authorized in this server' },
      { status: 403, headers },
    );
  }

  const safeName = neutralizeMassMentions(String(whRows.name).slice(0, 64));
  const safeContent = neutralizeMassMentions(trimmed);
  const messageText = `**[Webhook · ${safeName}]** ${safeContent}`;

  const { data: msg, error: msgErr } = await admin
    .from('messages')
    .insert({
      channel_id: whRows.channel_id,
      author_id: authorId,
      content: messageText,
    })
    .select('id,channel_id,created_at')
    .single();

  if (msgErr || !msg) {
    return Response.json({ error: 'Failed to post webhook message' }, { status: 500, headers });
  }

  return Response.json({ ok: true, messageId: msg.id, channelId: msg.channel_id }, { status: 201, headers });
});
