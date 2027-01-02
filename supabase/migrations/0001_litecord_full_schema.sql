-- ============================================================================
-- LITECORD v1.5.0 MASTER SCHEMA (100% FREE FOREVER · 100% NON-DESTRUCTIVE)
-- Sections: [01] Extensions & Schemas   [02] Enums & Core Tables
--           [03] Composite & FK Indexes [04] Hardened Functions & Triggers
--           [05] InitPlan RLS Policies  [06] Storage Buckets & Storage RLS
--           [07] Realtime Publications  [08] Explicit Schema/Table Grants
-- Safe on BOTH brand-new empty Supabase projects AND existing v1.4.x DBs.
-- Zero DROP TABLE · Zero TRUNCATE · Zero personal refs/emails/UUIDs.
-- ============================================================================
-- ============================================================================
-- LiteCord v1.4.0 — Complete Reproducible Supabase Schema (Self-Host / BYOB)
-- ============================================================================
-- 100% Open-Source · Zero personal user rows · Zero hardcoded UUIDs/emails/secrets
-- Includes: all tables, enums, indexes, RPC functions, triggers, RLS policies,
--           Supabase Realtime publication tables, and Storage buckets + policies.
--
-- Usage:
--   1. Create a brand-new FREE Supabase project (https://supabase.com)
--   2. Paste this ENTIRE file into SQL Editor -> Run
--      OR run scripts/setup-backend.ps1 / scripts/setup-backend.sh
--   3. Deploy supabase/functions/* and set LIVEKIT_URL, LIVEKIT_API_KEY,
--      LIVEKIT_API_SECRET via Supabase Edge Function Secrets.
-- ============================================================================
-- >>>>>>>>>>>>>>>>>>>> 0001_core_schema.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0001: Core Schema & Indexes
-- Target: Dedicated NEW free Supabase project ("litecord") in ap-south-1 (Mumbai / India)
-- 100% Free Forever: NO paywall, subscription, boost, or shop columns.

create extension if not exists pgcrypto;

-- Dedicated unexposed schema for SECURITY DEFINER helpers (never exposed via PostgREST)
create schema if not exists private;

-- 1. PROFILES
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_.]{3,24}$'),
  friend_code char(6) not null unique,
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_url text,
  banner_url text,
  banner_color text default '#134E4A',
  bio text not null default '' check (char_length(bio) <= 300),
  pronouns text not null default '' check (char_length(pronouns) <= 32),
  custom_status text not null default '' check (char_length(custom_status) <= 128),
  custom_status_emoji text,
  custom_status_expires_at timestamptz,
  preferred_status text not null default 'online'
    check (preferred_status in ('online','idle','dnd','invisible')),
  theme_id text not null default 'obsidian'
    check (theme_id in ('obsidian','midnight-slate','warm-graphite','clean-light')),
  accent_hex text check (accent_hex is null or accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists profiles_username_prefix_idx on public.profiles using btree (username text_pattern_ops);
create index if not exists profiles_friend_code_idx on public.profiles using btree (friend_code);

-- 2. FRIENDSHIPS (canonical low/high pair prevents duplicate A-B / B-A rows)
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  user_low_id uuid not null references public.profiles(id) on delete cascade,
  user_high_id uuid not null references public.profiles(id) on delete cascade,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('pending','accepted','blocked')),
  blocked_by_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friendships_ordered check (user_low_id < user_high_id),
  unique (user_low_id, user_high_id)
);
create index if not exists friendships_low_idx on public.friendships (user_low_id, status);
create index if not exists friendships_high_idx on public.friendships (user_high_id, status);
create index if not exists friendships_requester_idx on public.friendships (requester_id);

-- 3. SERVERS
create table if not exists public.servers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  name text not null check (char_length(name) between 1 and 64),
  icon_url text,
  banner_url text,
  banner_color text default '#134E4A',
  description text not null default '' check (char_length(description) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists servers_owner_idx on public.servers (owner_id);

-- 4. SERVER MEMBERS (supports FREE per-server profile overrides)
create table if not exists public.server_members (
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  nickname text check (nickname is null or char_length(nickname) <= 40),
  server_avatar_url text,
  server_bio text check (server_bio is null or char_length(server_bio) <= 200),
  timeout_until timestamptz,
  joined_at timestamptz not null default now(),
  primary key (server_id, user_id)
);
create index if not exists server_members_user_idx on public.server_members (user_id);

-- 5. ROLES (bitmask permissions — fast checks in SQL/Rust/TS)
create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  color_hex text not null default '#9BA8B4' check (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  position int not null default 0,
  is_default boolean not null default false,
  permissions bigint not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists roles_server_pos_idx on public.roles (server_id, position desc);

create table if not exists public.member_roles (
  server_id uuid not null,
  user_id uuid not null,
  role_id uuid not null references public.roles(id) on delete cascade,
  primary key (server_id, user_id, role_id),
  foreign key (server_id, user_id) references public.server_members(server_id, user_id) on delete cascade
);
create index if not exists member_roles_user_idx on public.member_roles (user_id, server_id);
create index if not exists member_roles_role_idx on public.member_roles (role_id);

-- 6. CATEGORIES
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 48),
  position int not null default 0
);
create index if not exists categories_server_idx on public.categories (server_id, position);

-- 7. CHANNELS (unified: text, voice, thread, forum, dm, group_dm)
create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  server_id uuid references public.servers(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  parent_channel_id uuid references public.channels(id) on delete cascade,
  kind text not null check (kind in ('text','voice','thread','forum','dm','group_dm')),
  name text check (name is null or char_length(name) <= 80),
  topic text not null default '' check (char_length(topic) <= 300),
  icon_url text,
  owner_id uuid references public.profiles(id) on delete set null,
  dm_key text unique,
  position int not null default 0,
  user_limit int not null default 0 check (user_limit between 0 and 99),
  is_archived boolean not null default false,
  last_message_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists channels_server_pos_idx on public.channels (server_id, position) where server_id is not null;
create index if not exists channels_parent_idx on public.channels (parent_channel_id) where parent_channel_id is not null;

-- 8. CHANNEL MEMBERS (DM & Group DM members + thread followers)
create table if not exists public.channel_members (
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create index if not exists channel_members_user_idx on public.channel_members (user_id);

-- 9. CHANNEL PERMISSION OVERRIDES
create table if not exists public.channel_permission_overrides (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  target_type text not null check (target_type in ('role','member')),
  target_id uuid not null,
  allow_bits bigint not null default 0,
  deny_bits bigint not null default 0,
  unique (channel_id, target_type, target_id)
);
create index if not exists ch_overrides_channel_idx on public.channel_permission_overrides (channel_id);

-- 10. MESSAGES (4,000 chars FREE + Postgres FTS fallback)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  reply_to_id uuid references public.messages(id) on delete set null,
  client_nonce text,
  content text not null default '' check (char_length(content) <= 4000),
  attachments jsonb not null default '[]'::jsonb,
  is_pinned boolean not null default false,
  edited_at timestamptz,
  deleted_at timestamptz,
  search_vec tsvector generated always as (to_tsvector('simple', coalesce(content, ''))) stored,
  created_at timestamptz not null default now(),
  unique (author_id, client_nonce)
);
create index if not exists messages_channel_created_idx on public.messages (channel_id, created_at desc) where deleted_at is null;
create index if not exists messages_pinned_idx on public.messages (channel_id, created_at desc) where is_pinned and deleted_at is null;
create index if not exists messages_author_idx on public.messages (author_id) where author_id is not null;
create index if not exists messages_search_gin on public.messages using gin (search_vec) where deleted_at is null;

-- 11. MESSAGE REACTIONS
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji_key text not null check (char_length(emoji_key) <= 80),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji_key)
);
create index if not exists msg_reactions_user_idx on public.message_reactions (user_id);

-- 12. READ STATES
create table if not exists public.read_states (
  user_id uuid not null references public.profiles(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  last_read_message_id uuid references public.messages(id) on delete set null,
  last_read_at timestamptz not null default now(),
  mention_count int not null default 0,
  is_muted boolean not null default false,
  primary key (user_id, channel_id)
);

-- 13. SERVER INVITES
create table if not exists public.server_invites (
  code text primary key check (code ~ '^[A-Za-z0-9]{6,12}$'),
  server_id uuid not null references public.servers(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  max_uses int check (max_uses is null or max_uses > 0),
  uses int not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists server_invites_server_idx on public.server_invites (server_id);

-- 14. SERVER BANS
create table if not exists public.server_bans (
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  banned_by uuid references public.profiles(id) on delete set null,
  reason text not null default '' check (char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  primary key (server_id, user_id)
);

-- 15. CUSTOM EMOJIS & STICKERS (cross-server FREE)
create table if not exists public.custom_emojis (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null check (name ~ '^[a-zA-Z0-9_]{2,32}$'),
  storage_path text not null,
  kind text not null default 'emoji' check (kind in ('emoji','sticker')),
  is_animated boolean not null default false,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (server_id, name)
);
create index if not exists custom_emojis_server_idx on public.custom_emojis (server_id);

-- 16. SOUNDBOARD CLIPS (lazy module, free)
create table if not exists public.soundboard_clips (
  id uuid primary key default gen_random_uuid(),
  server_id uuid references public.servers(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 32),
  storage_path text not null,
  duration_ms int not null check (duration_ms between 100 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists soundboard_owner_idx on public.soundboard_clips (owner_id);
create index if not exists soundboard_server_idx on public.soundboard_clips (server_id) where server_id is not null;

-- 17. AUDIT LOGS (append-only, server/RPC written)
create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  server_id uuid not null references public.servers(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_server_idx on public.audit_logs (server_id, created_at desc);

-- 18. VOICE SESSIONS (tracks participant-minutes vs free LiveKit Build quota)
create table if not exists public.voice_sessions (
  id uuid primary key default gen_random_uuid(),
  room_name text not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  server_id uuid references public.servers(id) on delete cascade,
  joined_at timestamptz not null default now(),
  left_at timestamptz
);
create index if not exists voice_sessions_joined_idx on public.voice_sessions (joined_at desc);
create index if not exists voice_sessions_user_idx on public.voice_sessions (user_id, left_at);

-- >>>>>>>>>>>>>>>>>>>> 0002_rls_and_storage.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0002: Bitmask Permissions, Non-Recursive Helpers, RLS, Broadcast Triggers & Storage
-- Follows Supabase RLS best practices:
--  * explicit REVOKE ALL from anon/authenticated, narrow GRANT back
--  * separate policies per operation (select/insert/update/delete)
--  * (select auth.uid()) initPlan wrapping
--  * SECURITY DEFINER helpers live in unexposed `private` schema with `set search_path = ''`

-- Permission bit constants (mirrors src/lib/permissions.ts):
--  1      = VIEW_CHANNEL
--  2      = SEND_MESSAGES
--  4      = ATTACH_FILES
--  8      = MANAGE_MESSAGES
--  16     = MENTION_EVERYONE
--  32     = CONNECT_VOICE
--  64     = SPEAK
--  128    = STREAM_VIDEO
--  256    = KICK_MEMBERS
--  512    = BAN_MEMBERS
--  1024   = TIMEOUT_MEMBERS
--  2048   = MANAGE_CHANNELS
--  4096   = MANAGE_ROLES
--  8192   = MANAGE_SERVER
--  16384  = MANAGE_EMOJIS
--  32768  = VIEW_AUDIT_LOG
--  65536  = ADMINISTRATOR

-- Auto-create friend_code + profile trigger on auth.users signup
create or replace function private.gen_friend_code()
returns char(6)
language sql
volatile
set search_path = ''
as $$
  select upper(substr(encode(extensions.gen_random_bytes(4), 'hex'), 1, 6))::char(6);
$$;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_username text;
  code char(6);
begin
  base_username := lower(regexp_replace(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)), '[^a-z0-9_.]', '', 'g'));
  if char_length(base_username) < 3 then
    base_username := 'user_' || substr(replace(new.id::text, '-', ''), 1, 6);
  end if;
  base_username := substr(base_username, 1, 20);
  if exists (select 1 from public.profiles where username = base_username) then
    base_username := base_username || substr(replace(new.id::text, '-', ''), 1, 4);
  end if;
  code := private.gen_friend_code();
  while exists (select 1 from public.profiles where friend_code = code) loop
    code := private.gen_friend_code();
  end loop;

  insert into public.profiles (id, username, friend_code, display_name)
  values (
    new.id,
    base_username,
    code,
    coalesce(nullif(substr(new.raw_user_meta_data->>'display_name', 1, 40), ''), base_username)
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Helper: updated_at stamp
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated on public.profiles;
create trigger profiles_touch_updated before update on public.profiles for each row execute function private.touch_updated_at();
drop trigger if exists friendships_touch_updated on public.friendships;
create trigger friendships_touch_updated before update on public.friendships for each row execute function private.touch_updated_at();

-- Helper: servers the calling user belongs to
create or replace function private.user_server_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select sm.server_id
  from public.server_members sm
  where sm.user_id = (select auth.uid());
$$;

-- Helper: check if two users have an active block between them
create or replace function private.is_blocked_between(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.friendships f
    where f.user_low_id = least(a, b)
      and f.user_high_id = greatest(a, b)
      and f.status = 'blocked'
  );
$$;

-- Helper: effective permission bitmask for a user in a server/channel
create or replace function private.has_perm(p_server_id uuid, p_channel_id uuid, p_bit bigint, p_user_id uuid default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(p_user_id, (select auth.uid()));
  owner uuid;
  bits bigint := 0;
  r_allow bigint := 0;
  r_deny bigint := 0;
  m_allow bigint := 0;
  m_deny bigint := 0;
  to_until timestamptz;
begin
  if uid is null or p_server_id is null then
    return false;
  end if;

  select s.owner_id into owner from public.servers s where s.id = p_server_id;
  if owner = uid then
    return true;
  end if;

  select sm.timeout_until into to_until
  from public.server_members sm
  where sm.server_id = p_server_id and sm.user_id = uid;
  if not found then
    return false;
  end if;

  -- Default @everyone role + assigned roles
  select coalesce(bit_or(r.permissions), 0) into bits
  from public.roles r
  where r.server_id = p_server_id
    and (
      r.is_default = true
      or exists (
        select 1 from public.member_roles mr
        where mr.server_id = p_server_id and mr.user_id = uid and mr.role_id = r.id
      )
    );

  -- ADMINISTRATOR (65536) bypasses overrides and timeouts
  if (bits & 65536) <> 0 then
    return true;
  end if;

  -- Timeout blocks speaking, messaging, reactions, streaming (bits 2, 4, 64, 128)
  if to_until is not null and to_until > now() and (p_bit & (2 | 4 | 64 | 128)) <> 0 then
    return false;
  end if;

  -- Channel permission overrides
  if p_channel_id is not null then
    select coalesce(bit_or(co.allow_bits), 0), coalesce(bit_or(co.deny_bits), 0)
      into r_allow, r_deny
    from public.channel_permission_overrides co
    where co.channel_id = p_channel_id
      and co.target_type = 'role'
      and co.target_id in (
        select r.id from public.roles r
        where r.server_id = p_server_id
          and (r.is_default or exists (
            select 1 from public.member_roles mr
            where mr.server_id = p_server_id and mr.user_id = uid and mr.role_id = r.id
          ))
      );

    bits := (bits & ~r_deny) | r_allow;

    select coalesce(bit_or(co.allow_bits), 0), coalesce(bit_or(co.deny_bits), 0)
      into m_allow, m_deny
    from public.channel_permission_overrides co
    where co.channel_id = p_channel_id
      and co.target_type = 'member'
      and co.target_id = uid;

    bits := (bits & ~m_deny) | m_allow;
  end if;

  return (bits & p_bit) = p_bit;
end;
$$;

-- Helper: can calling user view a channel (server text/voice/thread OR DM/group DM)
create or replace function private.can_view_channel(p_channel_id uuid, p_user_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.channels c
    where c.id = p_channel_id
      and (
        (c.server_id is null and exists (
          select 1 from public.channel_members cm
          where cm.channel_id = c.id and cm.user_id = coalesce(p_user_id, (select auth.uid()))
        ))
        or (c.server_id is not null and private.has_perm(c.server_id, c.id, 1, p_user_id))
      )
  );
$$;

create or replace function private.can_send_channel(p_channel_id uuid, p_user_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.channels c
    where c.id = p_channel_id
      and (
        (c.server_id is null and exists (
          select 1 from public.channel_members cm
          where cm.channel_id = c.id and cm.user_id = coalesce(p_user_id, (select auth.uid()))
        ) and not exists (
          select 1 from public.channel_members other
          where c.kind = 'dm'
            and other.channel_id = c.id
            and other.user_id <> coalesce(p_user_id, (select auth.uid()))
            and private.is_blocked_between(other.user_id, coalesce(p_user_id, (select auth.uid())))
        ))
        or (c.server_id is not null and private.has_perm(c.server_id, c.id, 2, p_user_id))
      )
  );
$$;

-- Revoke public execute on private helpers; allow authenticated only where needed
revoke all on schema private from public;
grant usage on schema private to authenticated;
revoke execute on all functions in schema private from public;
grant execute on function private.user_server_ids() to authenticated;
grant execute on function private.has_perm(uuid, uuid, bigint, uuid) to authenticated;
grant execute on function private.can_view_channel(uuid, uuid) to authenticated;
grant execute on function private.can_send_channel(uuid, uuid) to authenticated;
grant execute on function private.is_blocked_between(uuid, uuid) to authenticated;

-- === ENABLE RLS + STRICT GRANTS ACROSS ALL 18 TABLES ===
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles','friendships','servers','server_members','roles','member_roles',
    'categories','channels','channel_members','channel_permission_overrides',
    'messages','message_reactions','read_states','server_invites','server_bans',
    'custom_emojis','soundboard_clips','audit_logs','voice_sessions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.friendships to authenticated;
grant select, insert, update, delete on public.servers to authenticated;
grant select, insert, update, delete on public.server_members to authenticated;
grant select, insert, update, delete on public.roles to authenticated;
grant select, insert, delete on public.member_roles to authenticated;
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.channels to authenticated;
grant select, insert, delete on public.channel_members to authenticated;
grant select, insert, update, delete on public.channel_permission_overrides to authenticated;
grant select, insert, update on public.messages to authenticated;
grant select, insert, delete on public.message_reactions to authenticated;
grant select, insert, update, delete on public.read_states to authenticated;
grant select, insert, delete on public.server_invites to authenticated;
grant select, insert, delete on public.server_bans to authenticated;
grant select, insert, delete on public.custom_emojis to authenticated;
grant select, insert, delete on public.soundboard_clips to authenticated;
grant select on public.audit_logs to authenticated;
grant select, insert, update on public.voice_sessions to authenticated;

-- === POLICIES ===
-- profiles
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated" on public.profiles for select to authenticated using (true);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- friendships
drop policy if exists "friendships_select_participant" on public.friendships;
create policy "friendships_select_participant" on public.friendships for select to authenticated
  using ((select auth.uid()) in (user_low_id, user_high_id));
drop policy if exists "friendships_insert_requester" on public.friendships;
create policy "friendships_insert_requester" on public.friendships for insert to authenticated
  with check ((select auth.uid()) = requester_id and (select auth.uid()) in (user_low_id, user_high_id));
drop policy if exists "friendships_update_participant" on public.friendships;
create policy "friendships_update_participant" on public.friendships for update to authenticated
  using ((select auth.uid()) in (user_low_id, user_high_id))
  with check ((select auth.uid()) in (user_low_id, user_high_id));
drop policy if exists "friendships_delete_participant" on public.friendships;
create policy "friendships_delete_participant" on public.friendships for delete to authenticated
  using ((select auth.uid()) in (user_low_id, user_high_id));

-- servers
drop policy if exists "servers_select_member" on public.servers;
create policy "servers_select_member" on public.servers for select to authenticated
  using (owner_id = (select auth.uid()) or id in (select private.user_server_ids()));
drop policy if exists "servers_insert_owner" on public.servers;
create policy "servers_insert_owner" on public.servers for insert to authenticated
  with check (owner_id = (select auth.uid()));
drop policy if exists "servers_update_manage" on public.servers;
create policy "servers_update_manage" on public.servers for update to authenticated
  using (private.has_perm(id, null, 8192)) with check (private.has_perm(id, null, 8192));
drop policy if exists "servers_delete_owner" on public.servers;
create policy "servers_delete_owner" on public.servers for delete to authenticated
  using (owner_id = (select auth.uid()));

-- server_members
drop policy if exists "server_members_select_same_server" on public.server_members;
create policy "server_members_select_same_server" on public.server_members for select to authenticated
  using (server_id in (select private.user_server_ids()));
drop policy if exists "server_members_insert_self_or_owner" on public.server_members;
create policy "server_members_insert_self_or_owner" on public.server_members for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and not exists (select 1 from public.server_bans b where b.server_id = server_members.server_id and b.user_id = (select auth.uid()))
  );
drop policy if exists "server_members_update_self_or_mod" on public.server_members;
create policy "server_members_update_self_or_mod" on public.server_members for update to authenticated
  using (user_id = (select auth.uid()) or private.has_perm(server_id, null, 1024))
  with check (user_id = (select auth.uid()) or private.has_perm(server_id, null, 1024));
drop policy if exists "server_members_delete_self_or_kick" on public.server_members;
create policy "server_members_delete_self_or_kick" on public.server_members for delete to authenticated
  using (user_id = (select auth.uid()) or private.has_perm(server_id, null, 256));

-- roles & member_roles
drop policy if exists "roles_select_member" on public.roles;
create policy "roles_select_member" on public.roles for select to authenticated
  using (server_id in (select private.user_server_ids()));
drop policy if exists "roles_insert_manage" on public.roles;
create policy "roles_insert_manage" on public.roles for insert to authenticated
  with check (private.has_perm(server_id, null, 4096));
drop policy if exists "roles_update_manage" on public.roles;
create policy "roles_update_manage" on public.roles for update to authenticated
  using (private.has_perm(server_id, null, 4096)) with check (private.has_perm(server_id, null, 4096));
drop policy if exists "roles_delete_manage" on public.roles;
create policy "roles_delete_manage" on public.roles for delete to authenticated
  using (private.has_perm(server_id, null, 4096) and not is_default);

drop policy if exists "member_roles_select_member" on public.member_roles;
create policy "member_roles_select_member" on public.member_roles for select to authenticated
  using (server_id in (select private.user_server_ids()));
drop policy if exists "member_roles_insert_manage" on public.member_roles;
create policy "member_roles_insert_manage" on public.member_roles for insert to authenticated
  with check (private.has_perm(server_id, null, 4096));
drop policy if exists "member_roles_delete_manage" on public.member_roles;
create policy "member_roles_delete_manage" on public.member_roles for delete to authenticated
  using (private.has_perm(server_id, null, 4096));

-- categories
drop policy if exists "categories_select_member" on public.categories;
create policy "categories_select_member" on public.categories for select to authenticated
  using (server_id in (select private.user_server_ids()));
drop policy if exists "categories_insert_manage" on public.categories;
create policy "categories_insert_manage" on public.categories for insert to authenticated
  with check (private.has_perm(server_id, null, 2048));
drop policy if exists "categories_update_manage" on public.categories;
create policy "categories_update_manage" on public.categories for update to authenticated
  using (private.has_perm(server_id, null, 2048)) with check (private.has_perm(server_id, null, 2048));
drop policy if exists "categories_delete_manage" on public.categories;
create policy "categories_delete_manage" on public.categories for delete to authenticated
  using (private.has_perm(server_id, null, 2048));

-- channels
drop policy if exists "channels_select_visible" on public.channels;
create policy "channels_select_visible" on public.channels for select to authenticated
  using (private.can_view_channel(id));
drop policy if exists "channels_insert_authorized" on public.channels;
create policy "channels_insert_authorized" on public.channels for insert to authenticated
  with check (
    (server_id is null and kind in ('dm','group_dm') and owner_id = (select auth.uid()))
    or (server_id is not null and private.has_perm(server_id, null, 2048))
    or (kind = 'thread' and parent_channel_id is not null and private.can_send_channel(parent_channel_id))
  );
drop policy if exists "channels_update_authorized" on public.channels;
create policy "channels_update_authorized" on public.channels for update to authenticated
  using ((server_id is null and owner_id = (select auth.uid())) or (server_id is not null and private.has_perm(server_id, id, 2048)))
  with check ((server_id is null and owner_id = (select auth.uid())) or (server_id is not null and private.has_perm(server_id, id, 2048)));
drop policy if exists "channels_delete_authorized" on public.channels;
create policy "channels_delete_authorized" on public.channels for delete to authenticated
  using (server_id is not null and private.has_perm(server_id, id, 2048));

-- channel_members
drop policy if exists "channel_members_select_member" on public.channel_members;
create policy "channel_members_select_member" on public.channel_members for select to authenticated
  using (private.can_view_channel(channel_id));
drop policy if exists "channel_members_insert_owner_or_self" on public.channel_members;
create policy "channel_members_insert_owner_or_self" on public.channel_members for insert to authenticated
  with check (
    user_id = (select auth.uid())
    or exists (select 1 from public.channels c where c.id = channel_id and c.owner_id = (select auth.uid()))
  );
drop policy if exists "channel_members_delete_self_or_owner" on public.channel_members;
create policy "channel_members_delete_self_or_owner" on public.channel_members for delete to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.channels c where c.id = channel_id and c.owner_id = (select auth.uid()))
  );

-- channel_permission_overrides
drop policy if exists "overrides_select_member" on public.channel_permission_overrides;
create policy "overrides_select_member" on public.channel_permission_overrides for select to authenticated
  using (exists (select 1 from public.channels c where c.id = channel_id and c.server_id in (select private.user_server_ids())));
drop policy if exists "overrides_insert_manage" on public.channel_permission_overrides;
create policy "overrides_insert_manage" on public.channel_permission_overrides for insert to authenticated
  with check (exists (select 1 from public.channels c where c.id = channel_id and private.has_perm(c.server_id, null, 4096)));
drop policy if exists "overrides_update_manage" on public.channel_permission_overrides;
create policy "overrides_update_manage" on public.channel_permission_overrides for update to authenticated
  using (exists (select 1 from public.channels c where c.id = channel_id and private.has_perm(c.server_id, null, 4096)))
  with check (exists (select 1 from public.channels c where c.id = channel_id and private.has_perm(c.server_id, null, 4096)));
drop policy if exists "overrides_delete_manage" on public.channel_permission_overrides;
create policy "overrides_delete_manage" on public.channel_permission_overrides for delete to authenticated
  using (exists (select 1 from public.channels c where c.id = channel_id and private.has_perm(c.server_id, null, 4096)));

-- messages (soft-delete via update)
drop policy if exists "messages_select_visible" on public.messages;
create policy "messages_select_visible" on public.messages for select to authenticated
  using (private.can_view_channel(channel_id));
drop policy if exists "messages_insert_allowed" on public.messages;
create policy "messages_insert_allowed" on public.messages for insert to authenticated
  with check (author_id = (select auth.uid()) and private.can_send_channel(channel_id));
drop policy if exists "messages_update_author_or_mod" on public.messages;
create policy "messages_update_author_or_mod" on public.messages for update to authenticated
  using (
    author_id = (select auth.uid())
    or exists (select 1 from public.channels c where c.id = channel_id and c.server_id is not null and private.has_perm(c.server_id, c.id, 8))
  )
  with check (
    author_id = (select auth.uid())
    or exists (select 1 from public.channels c where c.id = channel_id and c.server_id is not null and private.has_perm(c.server_id, c.id, 8))
  );

-- reactions
drop policy if exists "reactions_select_visible" on public.message_reactions;
create policy "reactions_select_visible" on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and private.can_view_channel(m.channel_id)));
drop policy if exists "reactions_insert_own" on public.message_reactions;
create policy "reactions_insert_own" on public.message_reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.messages m where m.id = message_id and private.can_view_channel(m.channel_id)));
drop policy if exists "reactions_delete_own" on public.message_reactions;
create policy "reactions_delete_own" on public.message_reactions for delete to authenticated
  using (user_id = (select auth.uid()));

-- read_states
drop policy if exists "read_states_select_own" on public.read_states;
create policy "read_states_select_own" on public.read_states for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "read_states_insert_own" on public.read_states;
create policy "read_states_insert_own" on public.read_states for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "read_states_update_own" on public.read_states;
create policy "read_states_update_own" on public.read_states for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "read_states_delete_own" on public.read_states;
create policy "read_states_delete_own" on public.read_states for delete to authenticated using (user_id = (select auth.uid()));

-- server_invites
drop policy if exists "invites_select_member" on public.server_invites;
create policy "invites_select_member" on public.server_invites for select to authenticated
  using (server_id in (select private.user_server_ids()));
drop policy if exists "invites_insert_member" on public.server_invites;
create policy "invites_insert_member" on public.server_invites for insert to authenticated
  with check (created_by = (select auth.uid()) and server_id in (select private.user_server_ids()));
drop policy if exists "invites_delete_manage" on public.server_invites;
create policy "invites_delete_manage" on public.server_invites for delete to authenticated
  using (created_by = (select auth.uid()) or private.has_perm(server_id, null, 8192));

-- server_bans
drop policy if exists "bans_select_mod" on public.server_bans;
create policy "bans_select_mod" on public.server_bans for select to authenticated
  using (private.has_perm(server_id, null, 512));
drop policy if exists "bans_insert_mod" on public.server_bans;
create policy "bans_insert_mod" on public.server_bans for insert to authenticated
  with check (banned_by = (select auth.uid()) and private.has_perm(server_id, null, 512));
drop policy if exists "bans_delete_mod" on public.server_bans;
create policy "bans_delete_mod" on public.server_bans for delete to authenticated
  using (private.has_perm(server_id, null, 512));

-- custom_emojis (cross-server usable FREE!)
drop policy if exists "emojis_select_authenticated" on public.custom_emojis;
create policy "emojis_select_authenticated" on public.custom_emojis for select to authenticated using (true);
drop policy if exists "emojis_insert_manage" on public.custom_emojis;
create policy "emojis_insert_manage" on public.custom_emojis for insert to authenticated
  with check (uploaded_by = (select auth.uid()) and private.has_perm(server_id, null, 16384));
drop policy if exists "emojis_delete_manage" on public.custom_emojis;
create policy "emojis_delete_manage" on public.custom_emojis for delete to authenticated
  using (private.has_perm(server_id, null, 16384));

-- soundboard_clips
drop policy if exists "soundboard_select_member_or_own" on public.soundboard_clips;
create policy "soundboard_select_member_or_own" on public.soundboard_clips for select to authenticated
  using (owner_id = (select auth.uid()) or server_id in (select private.user_server_ids()));
drop policy if exists "soundboard_insert_own" on public.soundboard_clips;
create policy "soundboard_insert_own" on public.soundboard_clips for insert to authenticated
  with check (owner_id = (select auth.uid()) and (server_id is null or server_id in (select private.user_server_ids())));
drop policy if exists "soundboard_delete_own_or_admin" on public.soundboard_clips;
create policy "soundboard_delete_own_or_admin" on public.soundboard_clips for delete to authenticated
  using (owner_id = (select auth.uid()) or (server_id is not null and private.has_perm(server_id, null, 8192)));

-- audit_logs (read-only to mods)
drop policy if exists "audit_logs_select_mod" on public.audit_logs;
create policy "audit_logs_select_mod" on public.audit_logs for select to authenticated
  using (private.has_perm(server_id, null, 32768));

-- voice_sessions
drop policy if exists "voice_sessions_select_own_or_admin" on public.voice_sessions;
create policy "voice_sessions_select_own_or_admin" on public.voice_sessions for select to authenticated
  using (user_id = (select auth.uid()) or (server_id is not null and private.has_perm(server_id, null, 8192)));
drop policy if exists "voice_sessions_insert_own" on public.voice_sessions;
create policy "voice_sessions_insert_own" on public.voice_sessions for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "voice_sessions_update_own" on public.voice_sessions;
create policy "voice_sessions_update_own" on public.voice_sessions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- === RPCs ===
-- Lookup user by exact @username or 6-char friend_code
create or replace function public.find_user_by_handle(p_query text)
returns table (
  id uuid,
  username text,
  friend_code char(6),
  display_name text,
  avatar_url text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.friend_code, p.display_name, p.avatar_url
  from public.profiles p
  where lower(p.username) = lower(ltrim(trim(p_query), '@'))
     or upper(p.friend_code) = upper(ltrim(trim(p_query), '#'))
  limit 5;
$$;
revoke execute on function public.find_user_by_handle(text) from public;
grant execute on function public.find_user_by_handle(text) to authenticated;

-- Bootstrap a new server atomically with @everyone role + default categories/channels
create or replace function public.create_server_with_defaults(p_name text, p_description text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  s_id uuid;
  cat_text uuid;
  cat_voice uuid;
begin
  if uid is null then raise exception 'Not authenticated'; end if;

  insert into public.servers (owner_id, name, description)
  values (uid, trim(p_name), coalesce(trim(p_description), ''))
  returning id into s_id;

  insert into public.server_members (server_id, user_id) values (s_id, uid);

  -- Default @everyone role: VIEW|SEND|ATTACH|CONNECT|SPEAK|STREAM = 1+2+4+32+64+128 = 231
  insert into public.roles (server_id, name, color_hex, position, is_default, permissions)
  values (s_id, '@everyone', '#9BA8B4', 0, true, 231);

  insert into public.categories (server_id, name, position) values (s_id, 'TEXT CHANNELS', 0) returning id into cat_text;
  insert into public.categories (server_id, name, position) values (s_id, 'VOICE LOUNGES', 1) returning id into cat_voice;

  insert into public.channels (server_id, category_id, kind, name, topic, position)
  values
    (s_id, cat_text, 'text', 'general', 'Welcome to your free low-latency LiteCord server.', 0),
    (s_id, cat_voice, 'voice', 'Lobby', '', 0);

  return s_id;
end;
$$;
revoke execute on function public.create_server_with_defaults(text, text) from public;
grant execute on function public.create_server_with_defaults(text, text) to authenticated;

-- Redeem invite code atomically
create or replace function public.redeem_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  inv public.server_invites%rowtype;
begin
  if uid is null then raise exception 'Not authenticated'; end if;

  select * into inv from public.server_invites where code = trim(p_code) for update;
  if not found then raise exception 'Invite not found'; end if;
  if inv.expires_at is not null and inv.expires_at < now() then raise exception 'Invite expired'; end if;
  if inv.max_uses is not null and inv.uses >= inv.max_uses then raise exception 'Invite maxed out'; end if;
  if exists (select 1 from public.server_bans b where b.server_id = inv.server_id and b.user_id = uid) then
    raise exception 'Banned from server';
  end if;

  insert into public.server_members (server_id, user_id)
  values (inv.server_id, uid)
  on conflict do nothing;

  update public.server_invites set uses = uses + 1 where code = inv.code;
  return inv.server_id;
end;
$$;
revoke execute on function public.redeem_invite(text) from public;
grant execute on function public.redeem_invite(text) to authenticated;

-- === REALTIME BROADCAST TRIGGER (avoids single-threaded Postgres Changes bottleneck) ===
create or replace function private.broadcast_message_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_ch uuid := coalesce(new.channel_id, old.channel_id);
begin
  perform realtime.broadcast_changes(
    'ch:' || target_ch::text,
    tg_op,
    tg_op,
    tg_table_name,
    tg_table_schema,
    new,
    old
  );
  if tg_op = 'INSERT' then
    update public.channels set last_message_at = new.created_at where id = target_ch;
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists messages_broadcast_trg on public.messages;
create trigger messages_broadcast_trg
  after insert or update on public.messages
  for each row execute function private.broadcast_message_change();

-- === STORAGE BUCKETS (1 GB total free cap; 50 MB max single file!) ===
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 2097152, array['image/webp','image/png','image/gif','image/jpeg']),
  ('banners', 'banners', true, 2097152, array['image/webp','image/png','image/gif','image/jpeg']),
  ('emojis', 'emojis', true, 524288, array['image/webp','image/png','image/gif']),
  ('attachments', 'attachments', false, 52428800, null),
  ('soundboard', 'soundboard', false, 262144, array['audio/webm','audio/ogg'])
on conflict (id) do nothing;

-- Storage object policies
drop policy if exists "avatars_upload_own" on storage.objects;
create policy "avatars_upload_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "avatars_update_own" on storage.objects;
create policy "avatars_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "banners_upload_own" on storage.objects;
create policy "banners_upload_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'banners' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "attachments_select_member" on storage.objects;
create policy "attachments_select_member" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and private.can_view_channel(((storage.foldername(name))[1])::uuid));
drop policy if exists "attachments_insert_member" on storage.objects;
create policy "attachments_insert_member" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and private.can_send_channel(((storage.foldername(name))[1])::uuid));
drop policy if exists "emojis_insert_auth" on storage.objects;
create policy "emojis_insert_auth" on storage.objects for insert to authenticated
  with check (bucket_id = 'emojis' and private.has_perm(((storage.foldername(name))[1])::uuid, null, 16384));
drop policy if exists "soundboard_select_auth" on storage.objects;
create policy "soundboard_select_auth" on storage.objects for select to authenticated
  using (bucket_id = 'soundboard');
drop policy if exists "soundboard_insert_own" on storage.objects;
create policy "soundboard_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'soundboard' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- >>>>>>>>>>>>>>>>>>>> 0003_voice_access_rpc.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0003: Single source-of-truth voice permission RPC (respects channel overrides & bans)
create or replace function public.check_voice_access(p_channel_id uuid)
returns table (
  allowed boolean,
  room_name text,
  can_speak boolean,
  can_stream boolean,
  server_id uuid,
  reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  ch public.channels%rowtype;
begin
  if uid is null then
    return query select false, ''::text, false, false, null::uuid, 'Not authenticated'::text;
    return;
  end if;

  select * into ch from public.channels where id = p_channel_id;
  if not found then
    return query select false, ''::text, false, false, null::uuid, 'Channel not found'::text;
    return;
  end if;

  if ch.server_id is null then
    if not exists (
      select 1 from public.channel_members cm
      where cm.channel_id = ch.id and cm.user_id = uid
    ) then
      return query select false, ''::text, false, false, null::uuid, 'Not a DM participant'::text;
      return;
    end if;

    if ch.kind = 'dm' and exists (
      select 1 from public.channel_members other
      where other.channel_id = ch.id and other.user_id <> uid
        and private.is_blocked_between(other.user_id, uid)
    ) then
      return query select false, ''::text, false, false, null::uuid, 'User blocked'::text;
      return;
    end if;

    return query select true, ('dm_' || ch.id::text), true, true, null::uuid, ''::text;
    return;
  end if;

  -- Server voice channel
  if exists (select 1 from public.server_bans b where b.server_id = ch.server_id and b.user_id = uid) then
    return query select false, ''::text, false, false, ch.server_id, 'Banned from server'::text;
    return;
  end if;

  if not private.has_perm(ch.server_id, ch.id, 1, uid)
     or not private.has_perm(ch.server_id, ch.id, 32, uid) then
    return query select false, ''::text, false, false, ch.server_id, 'Missing CONNECT_VOICE permission'::text;
    return;
  end if;

  return query select
    true,
    ('srv_vc_' || ch.id::text),
    private.has_perm(ch.server_id, ch.id, 64, uid),
    private.has_perm(ch.server_id, ch.id, 128, uid),
    ch.server_id,
    ''::text;
end;
$$;

revoke execute on function public.check_voice_access(uuid) from public;
grant execute on function public.check_voice_access(uuid) to authenticated;

-- >>>>>>>>>>>>>>>>>>>> 0004_full_schema_upgrade.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0004: Complete v2.0 Schema Upgrade (India ap-south-1)
-- Adds: server_profiles, dm_threads, dm_members, polls, poll_options, poll_votes,
--       bookmarks, moderation_actions, reports, announcement/forum channels,
--       banner_style, avatar_frame, has_spoiler, mentions, thread_parent_id, server-emojis bucket.
-- 100% Free Forever: ZERO paywall, subscription, boost, or shop columns.

-- 1. Upgrade profiles (animated/static banner style, avatar frame ring, v2.0 theme IDs)
alter table public.profiles
  add column if not exists banner_style text not null default 'gradient-drift'
    check (banner_style in ('solid','gradient-drift','geo-wave','dot-grid','image')),
  add column if not exists avatar_frame text not null default 'none'
    check (avatar_frame in ('none','orbit-arc','soft-pulse','corner-ticks'));

alter table public.profiles drop constraint if exists profiles_theme_id_check;
alter table public.profiles alter column theme_id set default 'obsidian-graphite';
alter table public.profiles
  add constraint profiles_theme_id_check
  check (theme_id in ('obsidian-graphite','midnight-steel','warm-carbon','clean-light','obsidian','midnight-slate','warm-graphite'));

-- 2. Upgrade channels kind to support announcement & forum channels
alter table public.channels drop constraint if exists channels_kind_check;
alter table public.channels
  add constraint channels_kind_check
  check (kind in ('text','voice','thread','announcement','forum','dm','group_dm'));

-- 3. Upgrade messages (spoiler flag, mentions JSON, thread_parent_id)
alter table public.messages
  add column if not exists has_spoiler boolean not null default false,
  add column if not exists mentions jsonb not null default '[]'::jsonb,
  add column if not exists thread_parent_id uuid references public.messages(id) on delete set null;

create index if not exists messages_thread_parent_idx
  on public.messages (thread_parent_id, created_at asc)
  where thread_parent_id is not null and deleted_at is null;

-- 4. Dedicated PER-SERVER PROFILES (FREE perk)
create table if not exists public.server_profiles (
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  nickname text check (nickname is null or char_length(nickname) <= 40),
  avatar_url text,
  banner_color text check (banner_color is null or banner_color ~ '^#[0-9A-Fa-f]{6}$'),
  bio text not null default '' check (char_length(bio) <= 200),
  updated_at timestamptz not null default now(),
  primary key (server_id, user_id),
  foreign key (server_id, user_id) references public.server_members(server_id, user_id) on delete cascade
);
create index if not exists server_profiles_user_idx on public.server_profiles (user_id);

-- 5. Dedicated DM THREADS & DM MEMBERS (1-on-1 & Group DMs)
create table if not exists public.dm_threads (
  id uuid primary key default gen_random_uuid(),
  is_group boolean not null default false,
  name text check (name is null or char_length(name) <= 64),
  icon_url text,
  owner_id uuid references public.profiles(id) on delete set null,
  dm_key text unique,
  last_message_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.dm_members (
  thread_id uuid not null references public.dm_threads(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);
create index if not exists dm_members_user_idx on public.dm_members (user_id);

-- 6. POLLS, POLL_OPTIONS, POLL_VOTES (inline chat polls)
create table if not exists public.polls (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  message_id uuid references public.messages(id) on delete cascade,
  creator_id uuid references public.profiles(id) on delete set null,
  question text not null check (char_length(question) between 1 and 240),
  allow_multiple boolean not null default false,
  is_anonymous boolean not null default false,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists polls_channel_idx on public.polls (channel_id, created_at desc);

create table if not exists public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 100),
  position int not null default 0
);
create index if not exists poll_options_poll_idx on public.poll_options (poll_id, position);

create table if not exists public.poll_votes (
  poll_id uuid not null references public.polls(id) on delete cascade,
  option_id uuid not null references public.poll_options(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (poll_id, option_id, user_id)
);
create index if not exists poll_votes_user_idx on public.poll_votes (user_id, poll_id);

-- 7. BOOKMARKS (synced personal Quick Notes & saved messages)
create table if not exists public.bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid references public.messages(id) on delete set null,
  channel_id uuid references public.channels(id) on delete set null,
  note_text text not null default '' check (char_length(note_text) <= 1000),
  snippet text not null default '' check (char_length(snippet) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists bookmarks_user_idx on public.bookmarks (user_id, created_at desc);

-- 8. MODERATION ACTIONS (kick, ban, unban, timeout) & REPORTS
create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (action in ('kick','ban','unban','timeout','timeout_clear')),
  reason text not null default '' check (char_length(reason) <= 300),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mod_actions_server_idx on public.moderation_actions (server_id, created_at desc);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles(id) on delete set null,
  server_id uuid references public.servers(id) on delete cascade,
  target_user_id uuid references public.profiles(id) on delete set null,
  message_id uuid references public.messages(id) on delete set null,
  reason text not null check (char_length(reason) between 3 and 500),
  status text not null default 'open' check (status in ('open','reviewed','dismissed')),
  created_at timestamptz not null default now()
);
create index if not exists reports_server_status_idx on public.reports (server_id, status, created_at desc);

-- === NON-RECURSIVE DM HELPER ===
create or replace function private.is_dm_member(p_thread_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.dm_members dm
    where dm.thread_id = p_thread_id and dm.user_id = (select auth.uid())
  );
$$;
grant execute on function private.is_dm_member(uuid) to authenticated;

-- === STRICT GRANTS & RLS ON ALL NEW TABLES ===
do $$
declare
  t text;
begin
  foreach t in array array[
    'server_profiles','dm_threads','dm_members','polls','poll_options',
    'poll_votes','bookmarks','moderation_actions','reports'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

grant select, insert, update, delete on public.server_profiles to authenticated;
grant select, insert, update on public.dm_threads to authenticated;
grant select, insert, delete on public.dm_members to authenticated;
grant select, insert, delete on public.polls to authenticated;
grant select, insert, delete on public.poll_options to authenticated;
grant select, insert, delete on public.poll_votes to authenticated;
grant select, insert, update, delete on public.bookmarks to authenticated;
grant select, insert on public.moderation_actions to authenticated;
grant select, insert, update on public.reports to authenticated;

-- server_profiles
drop policy if exists "srv_profiles_select" on public.server_profiles;
create policy "srv_profiles_select" on public.server_profiles for select to authenticated
  using (server_id in (select private.user_server_ids()));
drop policy if exists "srv_profiles_insert_own" on public.server_profiles;
create policy "srv_profiles_insert_own" on public.server_profiles for insert to authenticated
  with check (user_id = (select auth.uid()) and server_id in (select private.user_server_ids()));
drop policy if exists "srv_profiles_update_own" on public.server_profiles;
create policy "srv_profiles_update_own" on public.server_profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "srv_profiles_delete_own" on public.server_profiles;
create policy "srv_profiles_delete_own" on public.server_profiles for delete to authenticated
  using (user_id = (select auth.uid()));

-- dm_threads & dm_members
drop policy if exists "dm_threads_select" on public.dm_threads;
create policy "dm_threads_select" on public.dm_threads for select to authenticated
  using (owner_id = (select auth.uid()) or private.is_dm_member(id));
drop policy if exists "dm_threads_insert" on public.dm_threads;
create policy "dm_threads_insert" on public.dm_threads for insert to authenticated
  with check (owner_id = (select auth.uid()));
drop policy if exists "dm_threads_update" on public.dm_threads;
create policy "dm_threads_update" on public.dm_threads for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists "dm_members_select" on public.dm_members;
create policy "dm_members_select" on public.dm_members for select to authenticated
  using (private.is_dm_member(thread_id));
drop policy if exists "dm_members_insert" on public.dm_members;
create policy "dm_members_insert" on public.dm_members for insert to authenticated
  with check (
    user_id = (select auth.uid())
    or exists (select 1 from public.dm_threads t where t.id = thread_id and t.owner_id = (select auth.uid()))
  );
drop policy if exists "dm_members_delete" on public.dm_members;
create policy "dm_members_delete" on public.dm_members for delete to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.dm_threads t where t.id = thread_id and t.owner_id = (select auth.uid()))
  );

-- polls / poll_options / poll_votes
drop policy if exists "polls_select" on public.polls;
create policy "polls_select" on public.polls for select to authenticated
  using (private.can_view_channel(channel_id));
drop policy if exists "polls_insert" on public.polls;
create policy "polls_insert" on public.polls for insert to authenticated
  with check (creator_id = (select auth.uid()) and private.can_send_channel(channel_id));
drop policy if exists "polls_delete" on public.polls;
create policy "polls_delete" on public.polls for delete to authenticated
  using (creator_id = (select auth.uid()));

drop policy if exists "poll_opts_select" on public.poll_options;
create policy "poll_opts_select" on public.poll_options for select to authenticated
  using (exists (select 1 from public.polls p where p.id = poll_id and private.can_view_channel(p.channel_id)));
drop policy if exists "poll_opts_insert" on public.poll_options;
create policy "poll_opts_insert" on public.poll_options for insert to authenticated
  with check (exists (select 1 from public.polls p where p.id = poll_id and p.creator_id = (select auth.uid())));
drop policy if exists "poll_opts_delete" on public.poll_options;
create policy "poll_opts_delete" on public.poll_options for delete to authenticated
  using (exists (select 1 from public.polls p where p.id = poll_id and p.creator_id = (select auth.uid())));

drop policy if exists "poll_votes_select" on public.poll_votes;
create policy "poll_votes_select" on public.poll_votes for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.polls p
      where p.id = poll_id and not p.is_anonymous and private.can_view_channel(p.channel_id)
    )
  );
drop policy if exists "poll_votes_insert" on public.poll_votes;
create policy "poll_votes_insert" on public.poll_votes for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.polls p
      where p.id = poll_id
        and private.can_view_channel(p.channel_id)
        and (p.expires_at is null or p.expires_at > now())
    )
  );
drop policy if exists "poll_votes_delete_own" on public.poll_votes;
create policy "poll_votes_delete_own" on public.poll_votes for delete to authenticated
  using (user_id = (select auth.uid()));

-- bookmarks (strictly personal)
drop policy if exists "bookmarks_select_own" on public.bookmarks;
create policy "bookmarks_select_own" on public.bookmarks for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "bookmarks_insert_own" on public.bookmarks;
create policy "bookmarks_insert_own" on public.bookmarks for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "bookmarks_update_own" on public.bookmarks;
create policy "bookmarks_update_own" on public.bookmarks for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "bookmarks_delete_own" on public.bookmarks;
create policy "bookmarks_delete_own" on public.bookmarks for delete to authenticated using (user_id = (select auth.uid()));

-- moderation_actions (mods/admins only)
drop policy if exists "mod_actions_select" on public.moderation_actions;
create policy "mod_actions_select" on public.moderation_actions for select to authenticated
  using (private.has_perm(server_id, null, 32768));
drop policy if exists "mod_actions_insert" on public.moderation_actions;
create policy "mod_actions_insert" on public.moderation_actions for insert to authenticated
  with check (
    actor_id = (select auth.uid())
    and (private.has_perm(server_id, null, 256) or private.has_perm(server_id, null, 512) or private.has_perm(server_id, null, 1024))
  );

-- reports
drop policy if exists "reports_select_own_or_mod" on public.reports;
create policy "reports_select_own_or_mod" on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (server_id is not null and private.has_perm(server_id, null, 32768)));
drop policy if exists "reports_insert_own" on public.reports;
create policy "reports_insert_own" on public.reports for insert to authenticated
  with check (reporter_id = (select auth.uid()));
drop policy if exists "reports_update_mod" on public.reports;
create policy "reports_update_mod" on public.reports for update to authenticated
  using (server_id is not null and private.has_perm(server_id, null, 32768))
  with check (server_id is not null and private.has_perm(server_id, null, 32768));

-- Extra requested storage bucket: server-emojis (alongside existing avatars, banners, emojis, attachments, soundboard)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('server-emojis', 'server-emojis', true, 524288, array['image/webp','image/png','image/gif'])
on conflict (id) do nothing;

drop policy if exists "server_emojis_insert_auth" on storage.objects;
create policy "server_emojis_insert_auth" on storage.objects for insert to authenticated
  with check (bucket_id = 'server-emojis' and private.has_perm(((storage.foldername(name))[1])::uuid, null, 16384));

-- >>>>>>>>>>>>>>>>>>>> 0005_v1_rbac_moderation_webhooks_templates.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0005: v1.0 RBAC Hierarchy, Moderation, Webhooks, Threads & Server Templates
-- Compatible with 0001_core_schema.sql, 0002_rls_and_storage.sql, 0003_voice_access_rpc.sql, 0004_full_schema_upgrade.sql.
-- Permission bit constants (mirrors src/lib/permissions.ts):
--  1        = VIEW_CHANNEL
--  2        = SEND_MESSAGES
--  4        = ATTACH_FILES
--  8        = MANAGE_MESSAGES
--  16       = MENTION_EVERYONE
--  32       = CONNECT_VOICE
--  64       = SPEAK
--  128      = STREAM_VIDEO
--  256      = KICK_MEMBERS
--  512      = BAN_MEMBERS
--  1024     = TIMEOUT_MEMBERS
--  2048     = MANAGE_CHANNELS
--  4096     = MANAGE_ROLES
--  8192     = MANAGE_SERVER
--  16384    = MANAGE_EMOJIS
--  32768    = VIEW_AUDIT_LOG
--  65536    = ADMINISTRATOR
--  131072   = EMBED_LINKS
--  262144   = ADD_REACTIONS
--  524288   = CREATE_INVITE
--  1048576  = MUTE_MEMBERS
--  2097152  = DEAFEN_MEMBERS
--  4194304  = MOVE_MEMBERS
--  8388608  = DISCONNECT_MEMBERS
--  16777216 = MANAGE_WEBHOOKS
--
-- Timeout suppression mask: SEND_MESSAGES | ATTACH_FILES | SPEAK | STREAM_VIDEO | ADD_REACTIONS = 262342

-- === 1. COLUMN UPGRADES ON EXISTING TABLES ===
-- Profiles: ensure pronouns and status_expires_at exist
alter table public.profiles
  add column if not exists pronouns text not null default '',
  add column if not exists status_expires_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_pronouns_check'
  ) then
    alter table public.profiles
      add constraint profiles_pronouns_check check (char_length(pronouns) <= 32);
  end if;
end $$;

-- Channels: slowmode_seconds (0 = off, up to 6 hours = 21600s)
alter table public.channels
  add column if not exists slowmode_seconds int not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.channels'::regclass
      and conname = 'channels_slowmode_seconds_check'
  ) then
    alter table public.channels
      add constraint channels_slowmode_seconds_check check (slowmode_seconds between 0 and 21600);
  end if;
end $$;

-- Roles: non-negative hierarchy position, @everyone pinned at position 0, single default role per server
update public.roles set position = 0 where position < 0 or (is_default and position <> 0);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.roles'::regclass
      and conname = 'roles_position_non_negative'
  ) then
    alter table public.roles
      add constraint roles_position_non_negative check (position >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.roles'::regclass
      and conname = 'roles_default_pos_zero'
  ) then
    alter table public.roles
      add constraint roles_default_pos_zero check (not is_default or position = 0);
  end if;
end $$;

create unique index if not exists roles_one_default_per_server_idx
  on public.roles (server_id)
  where is_default = true;

-- Backfill new baseline @everyone permissions (EMBED_LINKS | ADD_REACTIONS | CREATE_INVITE)
-- only on untouched default roles matching 0002's initial bitmask (231).
update public.roles
set permissions = permissions | 131072 | 262144 | 524288
where is_default = true and permissions = 231;

-- Server invites: revocation metadata + FK indexes
alter table public.server_invites
  add column if not exists revoked_at timestamptz,
  add column if not exists revoked_by uuid references public.profiles(id) on delete set null;

create index if not exists server_invites_created_by_idx on public.server_invites (created_by);
create index if not exists server_invites_revoked_by_idx on public.server_invites (revoked_by) where revoked_by is not null;

-- === 2. NEW & EXTENDED TABLES (IF NOT EXISTS) ===

-- Server bans (already created in 0001; guarded for clean upgrades + optional expires_at)
create table if not exists public.server_bans (
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  banned_by uuid references public.profiles(id) on delete set null,
  reason text not null default '' check (char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  primary key (server_id, user_id)
);

alter table public.server_bans
  add column if not exists expires_at timestamptz;

create index if not exists server_bans_server_idx on public.server_bans (server_id);
create index if not exists server_bans_user_idx on public.server_bans (user_id);
create index if not exists server_bans_banned_by_idx on public.server_bans (banned_by) where banned_by is not null;

-- Server templates (reusable role/category/channel blueprints; zero member/secret data)
create table if not exists public.server_templates (
  id uuid primary key default gen_random_uuid(),
  server_id uuid references public.servers(id) on delete set null,
  code text not null unique check (code ~ '^[A-Za-z0-9_-]{6,24}$'),
  name text not null check (char_length(name) between 1 and 64),
  description text not null default '' check (char_length(description) <= 300),
  created_by uuid not null references public.profiles(id) on delete cascade,
  is_public boolean not null default false,
  serialized_state jsonb not null default '{}'::jsonb,
  usage_count int not null default 0 check (usage_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists server_templates_server_idx on public.server_templates (server_id) where server_id is not null;
create index if not exists server_templates_created_by_idx on public.server_templates (created_by);

-- Webhooks (stores SHA-256 token_hash only, never plaintext webhook tokens)
create table if not exists public.webhooks (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 64),
  avatar_url text,
  token_hash text not null check (char_length(token_hash) between 32 and 128),
  created_by uuid references public.profiles(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists webhooks_server_idx on public.webhooks (server_id);
create index if not exists webhooks_channel_idx on public.webhooks (channel_id);
create index if not exists webhooks_created_by_idx on public.webhooks (created_by) where created_by is not null;

-- Member timeouts (auditable active/historical timeout records, max 28 days)
create table if not exists public.member_timeouts (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  issued_by uuid references public.profiles(id) on delete set null,
  reason text not null default '' check (char_length(reason) <= 300),
  expires_at timestamptz not null,
  cleared_at timestamptz,
  cleared_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint member_timeouts_window_check check (expires_at > created_at)
);

create index if not exists member_timeouts_server_idx on public.member_timeouts (server_id);
create index if not exists member_timeouts_user_idx on public.member_timeouts (user_id);
create index if not exists member_timeouts_issued_by_idx on public.member_timeouts (issued_by) where issued_by is not null;
create index if not exists member_timeouts_cleared_by_idx on public.member_timeouts (cleared_by) where cleared_by is not null;
create index if not exists member_timeouts_active_idx
  on public.member_timeouts (server_id, user_id, expires_at desc)
  where cleared_at is null;

-- Message threads (dedicated thread metadata linked to server channels & optional parent message)
create table if not exists public.message_threads (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  parent_message_id uuid references public.messages(id) on delete set null,
  creator_id uuid references public.profiles(id) on delete set null,
  name text not null check (char_length(name) between 1 and 100),
  is_archived boolean not null default false,
  is_locked boolean not null default false,
  auto_archive_minutes int not null default 1440 check (auto_archive_minutes in (60, 1440, 4320, 10080)),
  message_count int not null default 0 check (message_count >= 0),
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists message_threads_server_idx on public.message_threads (server_id);
create index if not exists message_threads_channel_idx on public.message_threads (channel_id);
create index if not exists message_threads_parent_msg_idx on public.message_threads (parent_message_id) where parent_message_id is not null;
create index if not exists message_threads_creator_idx on public.message_threads (creator_id) where creator_id is not null;
create index if not exists message_threads_channel_active_idx
  on public.message_threads (channel_id, is_archived, last_message_at desc);

-- updated_at triggers for new tables
drop trigger if exists server_templates_touch_updated on public.server_templates;
create trigger server_templates_touch_updated
  before update on public.server_templates
  for each row execute function private.touch_updated_at();

drop trigger if exists webhooks_touch_updated on public.webhooks;
create trigger webhooks_touch_updated
  before update on public.webhooks
  for each row execute function private.touch_updated_at();

drop trigger if exists message_threads_touch_updated on public.message_threads;
create trigger message_threads_touch_updated
  before update on public.message_threads
  for each row execute function private.touch_updated_at();

-- === 3. HARDENED SECURITY DEFINER RBAC HELPERS (private schema, search_path = '') ===

-- Internal helper: returns highest role position for a member (-1 if not a member)
-- Intentionally NOT granted to anon or authenticated to prevent role enumeration.
create or replace function private.member_highest_role_pos(p_server_id uuid, p_user_id uuid)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  max_pos int;
begin
  if p_server_id is null or p_user_id is null then
    return -1;
  end if;

  if not exists (
    select 1 from public.server_members sm
    where sm.server_id = p_server_id and sm.user_id = p_user_id
  ) then
    return -1;
  end if;

  select coalesce(max(r.position), 0) into max_pos
  from public.roles r
  where r.server_id = p_server_id
    and (
      r.is_default = true
      or exists (
        select 1 from public.member_roles mr
        where mr.server_id = p_server_id
          and mr.user_id = p_user_id
          and mr.role_id = r.id
      )
    );

  return coalesce(max_pos, 0);
end;
$$;

-- Internal helper: true if user has an active timeout on server_members OR member_timeouts
create or replace function private.is_member_timed_out(p_server_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.server_members sm
    where sm.server_id = p_server_id
      and sm.user_id = p_user_id
      and sm.timeout_until is not null
      and sm.timeout_until > now()
  ) or exists (
    select 1 from public.member_timeouts mt
    where mt.server_id = p_server_id
      and mt.user_id = p_user_id
      and mt.cleared_at is null
      and mt.expires_at > now()
  );
$$;

-- Server-level permission check enforcing owner supremacy, bans, roles, ADMINISTRATOR, and timeouts
create or replace function private.has_server_perm(
  p_server_id uuid,
  p_bit bigint,
  p_user_id uuid default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller_uid uuid := (select auth.uid());
  uid uuid := coalesce(p_user_id, caller_uid);
  srv_owner uuid;
  bits bigint := 0;
begin
  if uid is null or p_server_id is null then
    return false;
  end if;

  -- Prevent authenticated callers from probing another user's permissions
  if p_user_id is not null
     and p_user_id is distinct from caller_uid
     and coalesce(current_setting('role', true), '') = 'authenticated' then
    return false;
  end if;

  select s.owner_id into srv_owner
  from public.servers s
  where s.id = p_server_id;
  if srv_owner is null then
    return false;
  end if;

  -- Owner always has full server permissions
  if srv_owner = uid then
    return true;
  end if;

  -- Active ban revokes all server permissions immediately
  if exists (
    select 1 from public.server_bans b
    where b.server_id = p_server_id
      and b.user_id = uid
      and (b.expires_at is null or b.expires_at > now())
  ) then
    return false;
  end if;

  if not exists (
    select 1 from public.server_members sm
    where sm.server_id = p_server_id and sm.user_id = uid
  ) then
    return false;
  end if;

  select coalesce(bit_or(r.permissions), 0) into bits
  from public.roles r
  where r.server_id = p_server_id
    and (
      r.is_default = true
      or exists (
        select 1 from public.member_roles mr
        where mr.server_id = p_server_id
          and mr.user_id = uid
          and mr.role_id = r.id
      )
    );

  -- ADMINISTRATOR (65536) bypasses timeouts and grants all permissions
  if (bits & 65536::bigint) <> 0 then
    return true;
  end if;

  -- Active timeout blocks SEND_MESSAGES (2), ATTACH_FILES (4), SPEAK (64), STREAM_VIDEO (128), ADD_REACTIONS (262144)
  if private.is_member_timed_out(p_server_id, uid) and (p_bit & 262342::bigint) <> 0 then
    return false;
  end if;

  return (bits & p_bit) = p_bit;
end;
$$;

-- Upgrade channel/server permission check to also honor member_timeouts, bans, ADD_REACTIONS timeout, and no override ADMIN escalation
create or replace function private.has_perm(
  p_server_id uuid,
  p_channel_id uuid,
  p_bit bigint,
  p_user_id uuid default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller_uid uuid := (select auth.uid());
  uid uuid := coalesce(p_user_id, caller_uid);
  srv_owner uuid;
  bits bigint := 0;
  r_allow bigint := 0;
  r_deny bigint := 0;
  m_allow bigint := 0;
  m_deny bigint := 0;
begin
  if uid is null or p_server_id is null then
    return false;
  end if;

  if p_user_id is not null
     and p_user_id is distinct from caller_uid
     and coalesce(current_setting('role', true), '') = 'authenticated' then
    return false;
  end if;

  select s.owner_id into srv_owner
  from public.servers s
  where s.id = p_server_id;
  if srv_owner is null then
    return false;
  end if;

  if srv_owner = uid then
    return true;
  end if;

  if exists (
    select 1 from public.server_bans b
    where b.server_id = p_server_id
      and b.user_id = uid
      and (b.expires_at is null or b.expires_at > now())
  ) then
    return false;
  end if;

  if not exists (
    select 1 from public.server_members sm
    where sm.server_id = p_server_id and sm.user_id = uid
  ) then
    return false;
  end if;

  select coalesce(bit_or(r.permissions), 0) into bits
  from public.roles r
  where r.server_id = p_server_id
    and (
      r.is_default = true
      or exists (
        select 1 from public.member_roles mr
        where mr.server_id = p_server_id
          and mr.user_id = uid
          and mr.role_id = r.id
      )
    );

  if (bits & 65536::bigint) <> 0 then
    return true;
  end if;

  if private.is_member_timed_out(p_server_id, uid) and (p_bit & 262342::bigint) <> 0 then
    return false;
  end if;

  if p_channel_id is not null then
    select coalesce(bit_or(co.allow_bits), 0), coalesce(bit_or(co.deny_bits), 0)
      into r_allow, r_deny
    from public.channel_permission_overrides co
    where co.channel_id = p_channel_id
      and co.target_type = 'role'
      and co.target_id in (
        select r.id from public.roles r
        where r.server_id = p_server_id
          and (r.is_default = true or exists (
            select 1 from public.member_roles mr
            where mr.server_id = p_server_id and mr.user_id = uid and mr.role_id = r.id
          ))
      );

    -- Channel overrides cannot escalate to ADMINISTRATOR (65536)
    bits := (bits & ~r_deny) | (r_allow & ~65536::bigint);

    select coalesce(bit_or(co.allow_bits), 0), coalesce(bit_or(co.deny_bits), 0)
      into m_allow, m_deny
    from public.channel_permission_overrides co
    where co.channel_id = p_channel_id
      and co.target_type = 'member'
      and co.target_id = uid;

    bits := (bits & ~m_deny) | (m_allow & ~65536::bigint);
  end if;

  return (bits & p_bit) = p_bit;
end;
$$;

-- Member moderation hierarchy enforcement: owner supremacy + required permission + strict position rank
create or replace function private.can_act_on_member(
  p_server_id uuid,
  p_target_user_id uuid,
  p_required_bit bigint,
  p_actor_id uuid default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller_uid uuid := (select auth.uid());
  actor_uid uuid := coalesce(p_actor_id, caller_uid);
  srv_owner uuid;
  actor_pos int;
  target_pos int;
begin
  if actor_uid is null or p_server_id is null or p_target_user_id is null then
    return false;
  end if;

  if p_actor_id is not null
     and p_actor_id is distinct from caller_uid
     and coalesce(current_setting('role', true), '') = 'authenticated' then
    return false;
  end if;

  select s.owner_id into srv_owner
  from public.servers s
  where s.id = p_server_id;
  if srv_owner is null then
    return false;
  end if;

  -- Nobody (not even admins or the owner themselves) can kick/ban/timeout/demote the server owner
  if p_target_user_id = srv_owner then
    return false;
  end if;

  -- Server owner can act on any non-owner member in the server
  if actor_uid = srv_owner then
    return exists (
      select 1 from public.server_members sm
      where sm.server_id = p_server_id and sm.user_id = p_target_user_id
    );
  end if;

  if not private.has_server_perm(p_server_id, p_required_bit, actor_uid) then
    return false;
  end if;

  actor_pos := private.member_highest_role_pos(p_server_id, actor_uid);
  target_pos := private.member_highest_role_pos(p_server_id, p_target_user_id);

  if actor_pos < 0 or target_pos < 0 then
    return false;
  end if;

  return actor_pos > target_pos;
end;
$$;

-- Role hierarchy enforcement: owner may manage any role; non-owner needs MANAGE_ROLES and strictly higher position
create or replace function private.can_modify_role(
  p_server_id uuid,
  p_target_role_pos int
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_uid uuid := (select auth.uid());
  srv_owner uuid;
  actor_pos int;
begin
  if actor_uid is null or p_server_id is null or p_target_role_pos is null or p_target_role_pos < 0 then
    return false;
  end if;

  select s.owner_id into srv_owner
  from public.servers s
  where s.id = p_server_id;
  if srv_owner is null then
    return false;
  end if;

  if actor_uid = srv_owner then
    return true;
  end if;

  if not private.has_server_perm(p_server_id, 4096::bigint, actor_uid) then
    return false;
  end if;

  actor_pos := private.member_highest_role_pos(p_server_id, actor_uid);
  return actor_pos > p_target_role_pos;
end;
$$;

-- Prevent privilege escalation: non-owner without ADMINISTRATOR can only grant permission bits they hold
create or replace function private.can_grant_perm_bits(
  p_server_id uuid,
  p_bits bigint
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_uid uuid := (select auth.uid());
  srv_owner uuid;
  held_bits bigint := 0;
begin
  if actor_uid is null or p_server_id is null or p_bits is null or p_bits < 0 then
    return false;
  end if;

  select s.owner_id into srv_owner
  from public.servers s
  where s.id = p_server_id;
  if srv_owner is null then
    return false;
  end if;

  if actor_uid = srv_owner then
    return true;
  end if;

  select coalesce(bit_or(r.permissions), 0) into held_bits
  from public.roles r
  where r.server_id = p_server_id
    and (
      r.is_default = true
      or exists (
        select 1 from public.member_roles mr
        where mr.server_id = p_server_id
          and mr.user_id = actor_uid
          and mr.role_id = r.id
      )
    );

  if (held_bits & 65536::bigint) <> 0 then
    return true;
  end if;

  -- Every requested bit must already be held by the actor (cannot grant ADMINISTRATOR or higher bits)
  return (p_bits & ~held_bits) = 0;
end;
$$;

-- Integrity triggers (cross-server channel guard & self-timeout-clear guard)
create or replace function private.validate_channel_belongs_to_server()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.channels c
    where c.id = new.channel_id and c.server_id = new.server_id
  ) then
    raise exception 'Channel does not belong to specified server' using errcode = '23503';
  end if;

  if tg_table_name = 'message_threads' and new.parent_message_id is not null then
    if not exists (
      select 1 from public.messages m
      where m.id = new.parent_message_id and m.channel_id = new.channel_id
    ) then
      raise exception 'Parent message does not belong to specified channel' using errcode = '23503';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists webhooks_validate_channel_trg on public.webhooks;
create trigger webhooks_validate_channel_trg
  before insert or update of server_id, channel_id on public.webhooks
  for each row execute function private.validate_channel_belongs_to_server();

drop trigger if exists message_threads_validate_channel_trg on public.message_threads;
create trigger message_threads_validate_channel_trg
  before insert or update of server_id, channel_id, parent_message_id on public.message_threads
  for each row execute function private.validate_channel_belongs_to_server();

create or replace function private.protect_server_member_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.server_id is distinct from old.server_id or new.user_id is distinct from old.user_id then
    raise exception 'Cannot reassign server membership identity' using errcode = '42501';
  end if;

  if new.timeout_until is distinct from old.timeout_until
     and coalesce(current_setting('role', true), '') = 'authenticated'
     and not private.can_act_on_member(new.server_id, new.user_id, 1024::bigint) then
    raise exception 'Insufficient permission to modify member timeout' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists server_members_protect_update_trg on public.server_members;
create trigger server_members_protect_update_trg
  before update on public.server_members
  for each row execute function private.protect_server_member_update();

-- Lock down private schema & execute permissions
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
revoke execute on function private.member_highest_role_pos(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.is_member_timed_out(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.validate_channel_belongs_to_server() from public, anon, authenticated;
revoke execute on function private.protect_server_member_update() from public, anon, authenticated;
revoke execute on function private.has_server_perm(uuid, bigint, uuid) from public, anon;
revoke execute on function private.has_perm(uuid, uuid, bigint, uuid) from public, anon;
revoke execute on function private.can_act_on_member(uuid, uuid, bigint, uuid) from public, anon;
revoke execute on function private.can_modify_role(uuid, int) from public, anon;
revoke execute on function private.can_grant_perm_bits(uuid, bigint) from public, anon;
grant execute on function private.has_server_perm(uuid, bigint, uuid) to authenticated;
grant execute on function private.has_perm(uuid, uuid, bigint, uuid) to authenticated;
grant execute on function private.can_act_on_member(uuid, uuid, bigint, uuid) to authenticated;
grant execute on function private.can_modify_role(uuid, int) to authenticated;
grant execute on function private.can_grant_perm_bits(uuid, bigint) to authenticated;

-- === 4. STRICT LEAST-PRIVILEGE GRANTS & RLS ON NEW TABLES ===
do $$
declare
  t text;
begin
  foreach t in array array[
    'server_templates','webhooks','server_bans','member_timeouts','message_threads'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
end $$;

grant select, insert, update, delete on public.server_templates to authenticated;
grant select (id, server_id, channel_id, name, avatar_url, created_by, is_active, created_at, updated_at)
  on public.webhooks to authenticated;
grant insert (server_id, channel_id, name, avatar_url, token_hash, created_by, is_active)
  on public.webhooks to authenticated;
grant update (channel_id, name, avatar_url, is_active)
  on public.webhooks to authenticated;
grant delete on public.webhooks to authenticated;
grant select, insert, delete on public.server_bans to authenticated;
grant select, insert, update, delete on public.member_timeouts to authenticated;
grant select, insert, update, delete on public.message_threads to authenticated;
grant update (revoked_at, revoked_by) on public.server_invites to authenticated;

-- server_templates
drop policy if exists "server_templates_select" on public.server_templates;
drop policy if exists "server_templates_insert" on public.server_templates;
drop policy if exists "server_templates_update" on public.server_templates;
drop policy if exists "server_templates_delete" on public.server_templates;

create policy "server_templates_select" on public.server_templates
  for select to authenticated
  using (
    is_public = true
    or created_by = (select auth.uid())
    or (server_id is not null and private.has_server_perm(server_id, 8192::bigint))
  );

drop policy if exists "server_templates_insert" on public.server_templates;
create policy "server_templates_insert" on public.server_templates
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (server_id is null or private.has_server_perm(server_id, 8192::bigint))
  );

drop policy if exists "server_templates_update" on public.server_templates;
create policy "server_templates_update" on public.server_templates
  for update to authenticated
  using (
    created_by = (select auth.uid())
    or (server_id is not null and private.has_server_perm(server_id, 8192::bigint))
  )
  with check (
    (server_id is null and created_by = (select auth.uid()))
    or (server_id is not null and private.has_server_perm(server_id, 8192::bigint))
  );

drop policy if exists "server_templates_delete" on public.server_templates;
create policy "server_templates_delete" on public.server_templates
  for delete to authenticated
  using (
    created_by = (select auth.uid())
    or (server_id is not null and private.has_server_perm(server_id, 8192::bigint))
  );

-- webhooks (strictly MANAGE_WEBHOOKS = 16777216; token_hash column never selectable)
drop policy if exists "webhooks_select" on public.webhooks;
drop policy if exists "webhooks_insert" on public.webhooks;
drop policy if exists "webhooks_update" on public.webhooks;
drop policy if exists "webhooks_delete" on public.webhooks;

create policy "webhooks_select" on public.webhooks
  for select to authenticated
  using (private.has_server_perm(server_id, 16777216::bigint));

create policy "webhooks_insert" on public.webhooks
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and private.has_server_perm(server_id, 16777216::bigint)
    and exists (select 1 from public.channels c where c.id = channel_id and c.server_id = webhooks.server_id)
  );

drop policy if exists "webhooks_update" on public.webhooks;
create policy "webhooks_update" on public.webhooks
  for update to authenticated
  using (private.has_server_perm(server_id, 16777216::bigint))
  with check (
    private.has_server_perm(server_id, 16777216::bigint)
    and exists (select 1 from public.channels c where c.id = channel_id and c.server_id = webhooks.server_id)
  );

drop policy if exists "webhooks_delete" on public.webhooks;
create policy "webhooks_delete" on public.webhooks
  for delete to authenticated
  using (private.has_server_perm(server_id, 16777216::bigint));

-- server_bans (strictly enforces owner supremacy & role hierarchy)
drop policy if exists "bans_select_mod" on public.server_bans;
drop policy if exists "bans_insert_mod" on public.server_bans;
drop policy if exists "bans_delete_mod" on public.server_bans;

create policy "bans_select_mod" on public.server_bans
  for select to authenticated
  using (private.has_server_perm(server_id, 512::bigint));

create policy "bans_insert_mod" on public.server_bans
  for insert to authenticated
  with check (
    banned_by = (select auth.uid())
    and (
      private.can_act_on_member(server_id, user_id, 512::bigint)
      or (
        not exists (select 1 from public.server_members sm where sm.server_id = server_bans.server_id and sm.user_id = server_bans.user_id)
        and not exists (select 1 from public.servers s where s.id = server_bans.server_id and s.owner_id = server_bans.user_id)
        and private.has_server_perm(server_id, 512::bigint)
      )
    )
  );

drop policy if exists "bans_delete_mod" on public.server_bans;
create policy "bans_delete_mod" on public.server_bans
  for delete to authenticated
  using (private.has_server_perm(server_id, 512::bigint));

-- member_timeouts (strictly enforces owner supremacy, role hierarchy, and 28-day max window)
drop policy if exists "member_timeouts_select" on public.member_timeouts;
drop policy if exists "member_timeouts_insert" on public.member_timeouts;
drop policy if exists "member_timeouts_update" on public.member_timeouts;
drop policy if exists "member_timeouts_delete" on public.member_timeouts;

create policy "member_timeouts_select" on public.member_timeouts
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.has_server_perm(server_id, 1024::bigint)
  );

drop policy if exists "member_timeouts_insert" on public.member_timeouts;
create policy "member_timeouts_insert" on public.member_timeouts
  for insert to authenticated
  with check (
    issued_by = (select auth.uid())
    and private.can_act_on_member(server_id, user_id, 1024::bigint)
    and expires_at > now()
    and expires_at <= now() + interval '28 days'
  );

drop policy if exists "member_timeouts_update" on public.member_timeouts;
create policy "member_timeouts_update" on public.member_timeouts
  for update to authenticated
  using (private.can_act_on_member(server_id, user_id, 1024::bigint))
  with check (private.can_act_on_member(server_id, user_id, 1024::bigint));

drop policy if exists "member_timeouts_delete" on public.member_timeouts;
create policy "member_timeouts_delete" on public.member_timeouts
  for delete to authenticated
  using (private.can_act_on_member(server_id, user_id, 1024::bigint));

-- message_threads
drop policy if exists "message_threads_select" on public.message_threads;
drop policy if exists "message_threads_insert" on public.message_threads;
drop policy if exists "message_threads_update" on public.message_threads;
drop policy if exists "message_threads_delete" on public.message_threads;

create policy "message_threads_select" on public.message_threads
  for select to authenticated
  using (private.can_view_channel(channel_id));

create policy "message_threads_insert" on public.message_threads
  for insert to authenticated
  with check (
    creator_id = (select auth.uid())
    and private.can_send_channel(channel_id)
    and exists (select 1 from public.channels c where c.id = channel_id and c.server_id = message_threads.server_id)
  );

drop policy if exists "message_threads_update" on public.message_threads;
create policy "message_threads_update" on public.message_threads
  for update to authenticated
  using (
    (creator_id = (select auth.uid()) and not is_locked and private.can_send_channel(channel_id))
    or private.has_perm(server_id, channel_id, 8::bigint)
    or private.has_server_perm(server_id, 2048::bigint)
  )
  with check (
    (creator_id = (select auth.uid()) and not is_locked and private.can_send_channel(channel_id))
    or private.has_perm(server_id, channel_id, 8::bigint)
    or private.has_server_perm(server_id, 2048::bigint)
  );

drop policy if exists "message_threads_delete" on public.message_threads;
create policy "message_threads_delete" on public.message_threads
  for delete to authenticated
  using (
    private.has_perm(server_id, channel_id, 8::bigint)
    or private.has_server_perm(server_id, 2048::bigint)
  );

-- === 5. HARDEN EXISTING RBAC / MODERATION / REACTION / INVITE POLICIES ===

-- server_members: owner cannot be kicked/timed out; lower/equal role cannot act on higher/equal
drop policy if exists "server_members_update_self_or_mod" on public.server_members;
drop policy if exists "server_members_delete_self_or_kick" on public.server_members;
drop policy if exists "server_members_insert_self_or_owner" on public.server_members;

create policy "server_members_insert_self_or_owner" on public.server_members
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and not exists (
      select 1 from public.server_bans b
      where b.server_id = server_members.server_id
        and b.user_id = (select auth.uid())
        and (b.expires_at is null or b.expires_at > now())
    )
  );

drop policy if exists "server_members_update_self_or_mod" on public.server_members;
create policy "server_members_update_self_or_mod" on public.server_members
  for update to authenticated
  using (user_id = (select auth.uid()) or private.can_act_on_member(server_id, user_id, 1024::bigint))
  with check (user_id = (select auth.uid()) or private.can_act_on_member(server_id, user_id, 1024::bigint));

drop policy if exists "server_members_delete_self_or_kick" on public.server_members;
create policy "server_members_delete_self_or_kick" on public.server_members
  for delete to authenticated
  using (
    (
      user_id = (select auth.uid())
      and not exists (
        select 1 from public.servers s
        where s.id = server_members.server_id and s.owner_id = (select auth.uid())
      )
    )
    or private.can_act_on_member(server_id, user_id, 256::bigint)
  );

-- roles: enforce hierarchy position and no-escalation bit check
drop policy if exists "roles_insert_manage" on public.roles;
drop policy if exists "roles_update_manage" on public.roles;
drop policy if exists "roles_delete_manage" on public.roles;

create policy "roles_insert_manage" on public.roles
  for insert to authenticated
  with check (
    private.can_modify_role(server_id, position)
    and private.can_grant_perm_bits(server_id, permissions)
    and not is_default
  );

drop policy if exists "roles_update_manage" on public.roles;
create policy "roles_update_manage" on public.roles
  for update to authenticated
  using (private.can_modify_role(server_id, position))
  with check (
    private.can_modify_role(server_id, position)
    and private.can_grant_perm_bits(server_id, permissions)
  );

drop policy if exists "roles_delete_manage" on public.roles;
create policy "roles_delete_manage" on public.roles
  for delete to authenticated
  using (private.can_modify_role(server_id, position) and not is_default);

-- member_roles: enforce role hierarchy, cross-server role check, and owner self-role freedom
drop policy if exists "member_roles_insert_manage" on public.member_roles;
drop policy if exists "member_roles_delete_manage" on public.member_roles;

create policy "member_roles_insert_manage" on public.member_roles
  for insert to authenticated
  with check (
    exists (
      select 1 from public.roles r
      where r.id = member_roles.role_id
        and r.server_id = member_roles.server_id
        and (
          exists (
            select 1 from public.servers s
            where s.id = member_roles.server_id and s.owner_id = (select auth.uid())
          )
          or (
            private.can_modify_role(member_roles.server_id, r.position)
            and private.can_act_on_member(member_roles.server_id, member_roles.user_id, 4096::bigint)
          )
        )
    )
  );

drop policy if exists "member_roles_delete_manage" on public.member_roles;
create policy "member_roles_delete_manage" on public.member_roles
  for delete to authenticated
  using (
    exists (
      select 1 from public.roles r
      where r.id = member_roles.role_id
        and r.server_id = member_roles.server_id
        and (
          exists (
            select 1 from public.servers s
            where s.id = member_roles.server_id and s.owner_id = (select auth.uid())
          )
          or (
            private.can_modify_role(member_roles.server_id, r.position)
            and private.can_act_on_member(member_roles.server_id, member_roles.user_id, 4096::bigint)
          )
        )
    )
  );

-- message_reactions: enforce ADD_REACTIONS (262144) and timeout mute on server channels
drop policy if exists "reactions_insert_own" on public.message_reactions;
create policy "reactions_insert_own" on public.message_reactions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.messages m
      join public.channels c on c.id = m.channel_id
      where m.id = message_reactions.message_id
        and private.can_view_channel(c.id)
        and (c.server_id is null or private.has_perm(c.server_id, c.id, 262144::bigint))
    )
  );

-- server_invites: require CREATE_INVITE (524288) on insert; allow creator or MANAGE_SERVER to revoke
drop policy if exists "invites_insert_member" on public.server_invites;
drop policy if exists "invites_update_revoke" on public.server_invites;

create policy "invites_insert_member" on public.server_invites
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and private.has_server_perm(server_id, 524288::bigint)
  );

drop policy if exists "invites_update_revoke" on public.server_invites;
create policy "invites_update_revoke" on public.server_invites
  for update to authenticated
  using (created_by = (select auth.uid()) or private.has_server_perm(server_id, 8192::bigint))
  with check (
    revoked_by = (select auth.uid())
    and (created_by = (select auth.uid()) or private.has_server_perm(server_id, 8192::bigint))
  );

-- moderation_actions: enforce hierarchy per action
drop policy if exists "mod_actions_insert" on public.moderation_actions;
create policy "mod_actions_insert" on public.moderation_actions
  for insert to authenticated
  with check (
    actor_id = (select auth.uid())
    and (
      (action = 'kick' and private.can_act_on_member(server_id, target_user_id, 256::bigint))
      or (action = 'ban' and (
        private.can_act_on_member(server_id, target_user_id, 512::bigint)
        or (
          not exists (select 1 from public.server_members sm where sm.server_id = moderation_actions.server_id and sm.user_id = moderation_actions.target_user_id)
          and not exists (select 1 from public.servers s where s.id = moderation_actions.server_id and s.owner_id = moderation_actions.target_user_id)
          and private.has_server_perm(server_id, 512::bigint)
        )
      ))
      or (action = 'unban' and private.has_server_perm(server_id, 512::bigint))
      or (action in ('timeout', 'timeout_clear') and private.can_act_on_member(server_id, target_user_id, 1024::bigint))
    )
  );

-- === 6. UPGRADE RPCs FOR v1.0 PERMISSIONS, REVOCATIONS & EXPIRING BANS ===

create or replace function public.create_server_with_defaults(p_name text, p_description text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  s_id uuid;
  cat_text uuid;
  cat_voice uuid;
begin
  if uid is null then raise exception 'Not authenticated'; end if;

  insert into public.servers (owner_id, name, description)
  values (uid, trim(p_name), coalesce(trim(p_description), ''))
  returning id into s_id;

  insert into public.server_members (server_id, user_id) values (s_id, uid);

  -- Default @everyone: VIEW|SEND|ATTACH|CONNECT|SPEAK|STREAM|EMBED_LINKS|ADD_REACTIONS|CREATE_INVITE
  -- = 1+2+4+32+64+128+131072+262144+524288 = 917735
  insert into public.roles (server_id, name, color_hex, position, is_default, permissions)
  values (s_id, '@everyone', '#9BA8B4', 0, true, 917735);

  insert into public.categories (server_id, name, position) values (s_id, 'TEXT CHANNELS', 0) returning id into cat_text;
  insert into public.categories (server_id, name, position) values (s_id, 'VOICE LOUNGES', 1) returning id into cat_voice;

  insert into public.channels (server_id, category_id, kind, name, topic, position)
  values
    (s_id, cat_text, 'text', 'general', 'Welcome to your free low-latency LiteCord server.', 0),
    (s_id, cat_voice, 'voice', 'Lobby', '', 0);

  return s_id;
end;
$$;
revoke execute on function public.create_server_with_defaults(text, text) from public, anon;
grant execute on function public.create_server_with_defaults(text, text) to authenticated;

create or replace function public.redeem_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  inv public.server_invites%rowtype;
begin
  if uid is null then raise exception 'Not authenticated'; end if;

  select * into inv from public.server_invites where code = trim(p_code) for update;
  if not found then raise exception 'Invite not found'; end if;
  if inv.revoked_at is not null then raise exception 'Invite revoked'; end if;
  if inv.expires_at is not null and inv.expires_at < now() then raise exception 'Invite expired'; end if;
  if inv.max_uses is not null and inv.uses >= inv.max_uses then raise exception 'Invite maxed out'; end if;
  if exists (
    select 1 from public.server_bans b
    where b.server_id = inv.server_id
      and b.user_id = uid
      and (b.expires_at is null or b.expires_at > now())
  ) then
    raise exception 'Banned from server';
  end if;

  insert into public.server_members (server_id, user_id)
  values (inv.server_id, uid)
  on conflict do nothing;

  update public.server_invites set uses = uses + 1 where code = inv.code;
  return inv.server_id;
end;
$$;
revoke execute on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;

create or replace function public.check_voice_access(p_channel_id uuid)
returns table (
  allowed boolean,
  room_name text,
  can_speak boolean,
  can_stream boolean,
  server_id uuid,
  reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  ch public.channels%rowtype;
begin
  if uid is null then
    return query select false, ''::text, false, false, null::uuid, 'Not authenticated'::text;
    return;
  end if;

  select * into ch from public.channels where id = p_channel_id;
  if not found then
    return query select false, ''::text, false, false, null::uuid, 'Channel not found'::text;
    return;
  end if;

  if ch.server_id is null then
    if not exists (
      select 1 from public.channel_members cm
      where cm.channel_id = ch.id and cm.user_id = uid
    ) then
      return query select false, ''::text, false, false, null::uuid, 'Not a DM participant'::text;
      return;
    end if;

    if ch.kind = 'dm' and exists (
      select 1 from public.channel_members other
      where other.channel_id = ch.id and other.user_id <> uid
        and private.is_blocked_between(other.user_id, uid)
    ) then
      return query select false, ''::text, false, false, null::uuid, 'User blocked'::text;
      return;
    end if;

    return query select true, ('dm_' || ch.id::text), true, true, null::uuid, ''::text;
    return;
  end if;

  if exists (
    select 1 from public.server_bans b
    where b.server_id = ch.server_id
      and b.user_id = uid
      and (b.expires_at is null or b.expires_at > now())
  ) then
    return query select false, ''::text, false, false, ch.server_id, 'Banned from server'::text;
    return;
  end if;

  if not private.has_perm(ch.server_id, ch.id, 1::bigint, uid)
     or not private.has_perm(ch.server_id, ch.id, 32::bigint, uid) then
    return query select false, ''::text, false, false, ch.server_id, 'Missing CONNECT_VOICE permission'::text;
    return;
  end if;

  return query select
    true,
    ('srv_vc_' || ch.id::text),
    private.has_perm(ch.server_id, ch.id, 64::bigint, uid),
    private.has_perm(ch.server_id, ch.id, 128::bigint, uid),
    ch.server_id,
    ''::text;
end;
$$;
revoke execute on function public.check_voice_access(uuid) from public, anon;
grant execute on function public.check_voice_access(uuid) to authenticated;

-- >>>>>>>>>>>>>>>>>>>> 0006_v3_profile_tokens_sync.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0006: Align profile theme_id, banner_style, and avatar_frame CHECK constraints
-- with LiteCord.0 design-token IDs while keeping legacy v2 IDs valid for backward compatibility.

alter table public.profiles drop constraint if exists profiles_theme_id_check;
alter table public.profiles alter column theme_id set default 'obsidian-slate';
alter table public.profiles
  add constraint profiles_theme_id_check
  check (theme_id in (
    'obsidian-slate','warm-charcoal','midnight-graphite','soft-daylight',
    'obsidian-graphite','midnight-steel','warm-carbon','clean-light',
    'obsidian','midnight-slate','warm-graphite'
  ));

alter table public.profiles drop constraint if exists profiles_banner_style_check;
alter table public.profiles alter column banner_style set default 'aurora-mist';
alter table public.profiles
  add constraint profiles_banner_style_check
  check (banner_style in (
    'water-flow','ember-drift','aurora-mist','midnight-rain','calm-stardust','static-matte',
    'solid','gradient-drift','geo-wave','dot-grid','image'
  ));

alter table public.profiles drop constraint if exists profiles_avatar_frame_check;
alter table public.profiles alter column avatar_frame set default 'none';
alter table public.profiles
  add constraint profiles_avatar_frame_check
  check (avatar_frame in (
    'none','minimal-ring','water-shimmer','ember-glow','aurora-halo',
    'orbit-arc','soft-pulse','corner-ticks'
  ));

-- >>>>>>>>>>>>>>>>>>>> 0007_security_hardening_and_fk_indexes.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0007: Advisor Security Hardening & Missing FK Covering Indexes
-- 1. Lock down SECURITY DEFINER RPCs from anon/public (and rls_auto_enable from authenticated).
-- 2. Add covering indexes for all 20 foreign keys flagged by Supabase Advisor.

revoke execute on function public.find_user_by_handle(text) from public, anon;
grant execute on function public.find_user_by_handle(text) to authenticated;

revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- Covering indexes for foreign keys (prevents sequential scans on CASCADE deletes & joins)
create index if not exists audit_logs_actor_idx on public.audit_logs (actor_id) where actor_id is not null;
create index if not exists bookmarks_channel_idx on public.bookmarks (channel_id) where channel_id is not null;
create index if not exists bookmarks_message_idx on public.bookmarks (message_id) where message_id is not null;
create index if not exists channels_category_idx on public.channels (category_id) where category_id is not null;
create index if not exists channels_owner_idx on public.channels (owner_id) where owner_id is not null;
create index if not exists custom_emojis_uploaded_by_idx on public.custom_emojis (uploaded_by) where uploaded_by is not null;
create index if not exists dm_threads_owner_idx on public.dm_threads (owner_id) where owner_id is not null;
create index if not exists friendships_blocked_by_idx on public.friendships (blocked_by_id) where blocked_by_id is not null;
create index if not exists messages_reply_to_idx on public.messages (reply_to_id) where reply_to_id is not null;
create index if not exists mod_actions_actor_idx on public.moderation_actions (actor_id) where actor_id is not null;
create index if not exists mod_actions_target_idx on public.moderation_actions (target_user_id);
create index if not exists poll_votes_option_idx on public.poll_votes (option_id);
create index if not exists polls_creator_idx on public.polls (creator_id) where creator_id is not null;
create index if not exists polls_message_idx on public.polls (message_id) where message_id is not null;
create index if not exists read_states_channel_idx on public.read_states (channel_id);
create index if not exists read_states_last_read_msg_idx on public.read_states (last_read_message_id) where last_read_message_id is not null;
create index if not exists reports_message_idx on public.reports (message_id) where message_id is not null;
create index if not exists reports_reporter_idx on public.reports (reporter_id) where reporter_id is not null;
create index if not exists reports_target_user_idx on public.reports (target_user_id) where target_user_id is not null;
create index if not exists voice_sessions_server_idx on public.voice_sessions (server_id) where server_id is not null;

-- >>>>>>>>>>>>>>>>>>>> 0008_fix_webhook_trigger.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0008: Split webhook & message_threads validation triggers
-- Fixes PL/pgSQL record field evaluation error (42703: record "new" has no field "parent_message_id")
-- that blocked inserts into public.webhooks when shared with message_threads.

create or replace function private.validate_channel_belongs_to_server()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.channels c
    where c.id = new.channel_id and c.server_id = new.server_id
  ) then
    raise exception 'Channel does not belong to specified server' using errcode = '23503';
  end if;
  return new;
end;
$$;

create or replace function private.validate_thread_parent_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.parent_message_id is not null then
    if not exists (
      select 1 from public.messages m
      where m.id = new.parent_message_id and m.channel_id = new.channel_id
    ) then
      raise exception 'Parent message does not belong to specified channel' using errcode = '23503';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists message_threads_validate_channel_trg on public.message_threads;
create trigger message_threads_validate_channel_trg
  before insert or update of server_id, channel_id on public.message_threads
  for each row execute function private.validate_channel_belongs_to_server();

drop trigger if exists message_threads_validate_parent_trg on public.message_threads;
create trigger message_threads_validate_parent_trg
  before insert or update of channel_id, parent_message_id on public.message_threads
  for each row execute function private.validate_thread_parent_message();

revoke execute on function private.validate_channel_belongs_to_server() from public, anon, authenticated;
revoke execute on function private.validate_thread_parent_message() from public, anon, authenticated;

-- >>>>>>>>>>>>>>>>>>>> 0009_enable_realtime_publication.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0009: Enable Supabase Realtime (postgres_changes) publication
-- RLS SELECT policies are strictly enforced on every emitted event (zero cross-channel leaks).

do $$
declare
  t text;
begin
  foreach t in array array[
    'messages',
    'message_reactions',
    'message_threads',
    'poll_votes',
    'friendships',
    'dm_threads',
    'channels',
    'roles',
    'server_members',
    'moderation_actions'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- >>>>>>>>>>>>>>>>>>>> 0010_voice_mod_rpc_and_webhook_helper.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0010: Voice Moderation Permission RPC & Secure Webhook Lookup
-- Strictly least-privilege: webhook lookup is service_role-only (never exposed to anon/authenticated).

create or replace function public.check_voice_mod_permission(
  p_channel_id uuid,
  p_target_user_id uuid,
  p_action text
)
returns table (
  allowed boolean,
  room_name text,
  server_id uuid,
  reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_uid uuid := (select auth.uid());
  ch public.channels%rowtype;
  req_bit bigint;
begin
  if actor_uid is null then
    return query select false, ''::text, null::uuid, 'Not authenticated'::text;
    return;
  end if;

  if p_action = 'mute' then
    req_bit := 1048576::bigint; -- MUTE_MEMBERS
  elsif p_action = 'deafen' then
    req_bit := 2097152::bigint; -- DEAFEN_MEMBERS
  elsif p_action = 'disconnect' then
    req_bit := 8388608::bigint; -- DISCONNECT_MEMBERS
  elsif p_action = 'move' then
    req_bit := 4194304::bigint; -- MOVE_MEMBERS
  else
    return query select false, ''::text, null::uuid, 'Invalid action'::text;
    return;
  end if;

  select * into ch from public.channels where id = p_channel_id;
  if not found or ch.server_id is null then
    return query select false, ''::text, null::uuid, 'Server voice channel not found'::text;
    return;
  end if;

  if not private.can_act_on_member(ch.server_id, p_target_user_id, req_bit, actor_uid) then
    return query select false, ''::text, ch.server_id, 'Insufficient permission or hierarchy'::text;
    return;
  end if;

  return query select true, ('srv_vc_' || ch.id::text), ch.server_id, ''::text;
end;
$$;

revoke execute on function public.check_voice_mod_permission(uuid, uuid, text) from public, anon;
grant execute on function public.check_voice_mod_permission(uuid, uuid, text) to authenticated;

-- Service-role-only RPC to verify incoming webhook bearer token hash without exposing token_hash column
create or replace function private.lookup_active_webhook(
  p_webhook_id uuid,
  p_token_hash text
)
returns table (
  webhook_id uuid,
  server_id uuid,
  channel_id uuid,
  name text,
  created_by uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  select w.id, w.server_id, w.channel_id, w.name, w.created_by
  from public.webhooks w
  where w.id = p_webhook_id
    and w.token_hash = p_token_hash
    and w.is_active = true
  limit 1;
$$;

revoke execute on function private.lookup_active_webhook(uuid, text) from public, anon, authenticated;
grant execute on function private.lookup_active_webhook(uuid, text) to service_role;

-- >>>>>>>>>>>>>>>>>>>> 0011_dm_rpcs_buckets_and_role_reorder.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0011: Canonical DM/Group DM RPCs, 5 MB Avatar/Banner Buckets,
-- Atomic Role Reorder RPC, Server-Side Ban Purge RPC, and Username Availability Check.
-- Strictly scoped to LiteCord (India ap-south-1).

-- 1. Bump avatars & banners storage buckets to 5 MB (5242880 bytes)
update storage.buckets set file_size_limit = 5242880 where id in ('avatars', 'banners');

-- 2. Boolean-only username availability check (safe for signup form; leaks zero profile rows)
create or replace function public.is_username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_username is null or lower(trim(ltrim(p_username, '@'))) !~ '^[a-z0-9_.]{3,24}$' then false
    else not exists (
      select 1 from public.profiles p
      where lower(p.username) = lower(trim(ltrim(p_username, '@')))
    )
  end;
$$;
revoke execute on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

-- 3. Canonical 1-on-1 DM RPC (writes into public.channels + channel_members so messages & LiveKit work cleanly!)
create or replace function public.open_or_create_dm(p_other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  low_id uuid;
  high_id uuid;
  v_dm_key text;
  v_ch_id uuid;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  if p_other_user_id is null or p_other_user_id = uid then
    raise exception 'Invalid DM participant';
  end if;
  if not exists (select 1 from public.profiles where id = p_other_user_id) then
    raise exception 'User not found';
  end if;
  if private.is_blocked_between(uid, p_other_user_id) then
    raise exception 'Cannot message a blocked user';
  end if;

  if uid < p_other_user_id then
    low_id := uid; high_id := p_other_user_id;
  else
    low_id := p_other_user_id; high_id := uid;
  end if;
  v_dm_key := low_id::text || ':' || high_id::text;

  select id into v_ch_id from public.channels where dm_key = v_dm_key limit 1;
  if v_ch_id is not null then
    insert into public.channel_members (channel_id, user_id) values (v_ch_id, uid) on conflict do nothing;
    insert into public.channel_members (channel_id, user_id) values (v_ch_id, p_other_user_id) on conflict do nothing;
    return v_ch_id;
  end if;

  insert into public.channels (server_id, kind, name, owner_id, dm_key, position)
  values (null, 'dm', 'dm', uid, v_dm_key, 0)
  returning id into v_ch_id;

  insert into public.channel_members (channel_id, user_id) values (v_ch_id, uid), (v_ch_id, p_other_user_id)
  on conflict do nothing;

  return v_ch_id;
end;
$$;
revoke execute on function public.open_or_create_dm(uuid) from public, anon;
grant execute on function public.open_or_create_dm(uuid) to authenticated;

-- 4. Canonical Group DM RPCs (create, rename, add member, leave group)
create or replace function public.create_group_dm(p_name text, p_member_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  v_ch_id uuid;
  v_clean_name text := left(coalesce(nullif(trim(p_name), ''), 'Group Chat'), 64);
  m_id uuid;
begin
  if uid is null then raise exception 'Not authenticated'; end if;

  insert into public.channels (server_id, kind, name, owner_id, position)
  values (null, 'group_dm', v_clean_name, uid, 0)
  returning id into v_ch_id;

  insert into public.channel_members (channel_id, user_id) values (v_ch_id, uid) on conflict do nothing;

  if p_member_ids is not null then
    foreach m_id in array p_member_ids loop
      if m_id is not null and m_id <> uid and exists (select 1 from public.profiles where id = m_id)
         and not private.is_blocked_between(uid, m_id) then
        insert into public.channel_members (channel_id, user_id) values (v_ch_id, m_id) on conflict do nothing;
      end if;
    end loop;
  end if;

  return v_ch_id;
end;
$$;
revoke execute on function public.create_group_dm(text, uuid[]) from public, anon;
grant execute on function public.create_group_dm(text, uuid[]) to authenticated;

create or replace function public.leave_group_dm(p_channel_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  ch public.channels%rowtype;
  next_owner uuid;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  select * into ch from public.channels where id = p_channel_id and kind = 'group_dm';
  if not found then raise exception 'Group DM not found'; end if;

  delete from public.channel_members where channel_id = p_channel_id and user_id = uid;

  select cm.user_id into next_owner
  from public.channel_members cm
  where cm.channel_id = p_channel_id
  order by cm.joined_at asc
  limit 1;

  if next_owner is null then
    delete from public.channels where id = p_channel_id;
  elsif ch.owner_id = uid then
    update public.channels set owner_id = next_owner where id = p_channel_id;
  end if;

  return true;
end;
$$;
revoke execute on function public.leave_group_dm(uuid) from public, anon;
grant execute on function public.leave_group_dm(uuid) to authenticated;

create or replace function public.rename_group_dm(p_channel_id uuid, p_name text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  if not exists (select 1 from public.channel_members where channel_id = p_channel_id and user_id = uid) then
    raise exception 'Not a member of this group';
  end if;
  update public.channels
  set name = left(coalesce(nullif(trim(p_name), ''), 'Group Chat'), 64)
  where id = p_channel_id and kind = 'group_dm';
  return true;
end;
$$;
revoke execute on function public.rename_group_dm(uuid, text) from public, anon;
grant execute on function public.rename_group_dm(uuid, text) to authenticated;

-- 5. Atomic Role Reorder RPC (enforces Owner Supremacy & MANAGE_ROLES hierarchy)
create or replace function public.reorder_server_roles(p_server_id uuid, p_role_ids uuid[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_uid uuid := (select auth.uid());
  r_id uuid;
  r_pos int;
  r_def boolean;
  pos_counter int := 1;
begin
  if actor_uid is null then raise exception 'Not authenticated'; end if;
  if not private.has_server_perm(p_server_id, 4096::bigint, actor_uid) then
    raise exception 'Missing MANAGE_ROLES permission' using errcode = '42501';
  end if;

  foreach r_id in array p_role_ids loop
    select position, is_default into r_pos, r_def
    from public.roles
    where id = r_id and server_id = p_server_id;

    if not found or r_def then
      continue;
    end if;

    if not private.can_modify_role(p_server_id, r_pos) then
      raise exception 'Cannot reorder role at or above your highest role' using errcode = '42501';
    end if;

    update public.roles set position = pos_counter where id = r_id and server_id = p_server_id;
    pos_counter := pos_counter + 1;
  end loop;

  return true;
end;
$$;
revoke execute on function public.reorder_server_roles(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_server_roles(uuid, uuid[]) to authenticated;

-- 6. Server-side Ban Message Purge RPC (enforces BAN_MEMBERS)
create or replace function public.purge_member_messages(p_server_id uuid, p_target_user_id uuid, p_hours int)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_uid uuid := (select auth.uid());
  deleted_count int := 0;
begin
  if actor_uid is null then raise exception 'Not authenticated'; end if;
  if not private.has_server_perm(p_server_id, 512::bigint, actor_uid) then
    raise exception 'Missing BAN_MEMBERS permission' using errcode = '42501';
  end if;
  if p_hours is null or p_hours <= 0 then
    return 0;
  end if;

  update public.messages m
  set deleted_at = now()
  from public.channels c
  where m.channel_id = c.id
    and c.server_id = p_server_id
    and m.author_id = p_target_user_id
    and m.deleted_at is null
    and m.created_at >= now() - make_interval(hours => least(p_hours, 168));

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;
revoke execute on function public.purge_member_messages(uuid, uuid, int) from public, anon;
grant execute on function public.purge_member_messages(uuid, uuid, int) to authenticated;

-- 7. Ensure channel_members is in supabase_realtime for instant Group DM updates
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'channel_members'
  ) then
    alter publication supabase_realtime add table public.channel_members;
  end if;
end $$;

-- 8. Allow deleting own uploaded avatars/banners (so replacing avatars/banners stays clean)
drop policy if exists "avatars_delete_own" on storage.objects;
create policy "avatars_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = ((select auth.uid())::text));

drop policy if exists "banners_update_own" on storage.objects;
create policy "banners_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'banners' and (storage.foldername(name))[1] = ((select auth.uid())::text));

drop policy if exists "banners_delete_own" on storage.objects;
create policy "banners_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'banners' and (storage.foldername(name))[1] = ((select auth.uid())::text));

-- >>>>>>>>>>>>>>>>>>>> 0012_v1_security_fixes_and_rpcs.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0012: P0 Security Hardening Fixes, DM Privacy, Atomic Reorder & Stage Channel Support
-- Strictly scoped to LiteCord (<YOUR_PROJECT_REF>, India ap-south-1).
-- Migrations 0001-0011 remain immutable.

-- ============================================================================
-- 1. SCHEMA COLUMN & CHECK EXTENSIONS
-- ============================================================================

-- Profiles: direct message privacy policy ('everyone' | 'friends' | 'none')
alter table public.profiles
  add column if not exists dm_permissions text not null default 'everyone';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_dm_permissions_check'
  ) then
    alter table public.profiles
      add constraint profiles_dm_permissions_check
      check (dm_permissions in ('everyone','friends','none'));
  end if;
end $$;

-- Channels: extend kind CHECK to support 'stage' channels
alter table public.channels drop constraint if exists channels_kind_check;
alter table public.channels
  add constraint channels_kind_check
  check (kind in ('text','voice','thread','announcement','forum','stage','dm','group_dm'));

-- Moderation actions: extend action CHECK for warnings, message purges, XP adjustments & automod
alter table public.moderation_actions drop constraint if exists moderation_actions_action_check;
alter table public.moderation_actions
  add constraint moderation_actions_action_check
  check (action in ('kick','ban','unban','timeout','timeout_clear','warn','purge_messages','xp_adjust','automod'));

-- ============================================================================
-- 2. LOCK DOWN LINGERING PRIVATE/INTERNAL FUNCTION EXECUTE GRANTS
-- ============================================================================

-- Revoke PUBLIC/anon execute on private triggers and helpers found in live audit
revoke execute on function private.broadcast_message_change() from public, anon, authenticated;
revoke execute on function private.is_dm_member(uuid) from public, anon;
grant execute on function private.is_dm_member(uuid) to authenticated;

-- Pure safe UUID parser for storage RLS folder checks (prevents 22P02 errors on malformed paths)
create or replace function private.safe_uuid(p_text text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_text is null or p_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return p_text::uuid;
end;
$$;
revoke execute on function private.safe_uuid(text) from public, anon;
grant execute on function private.safe_uuid(text) to authenticated;

-- Internal webhook rate limiter store (unexposed private schema; service_role-only RPC)
create table if not exists private.webhook_rate_buckets (
  webhook_id uuid not null references public.webhooks(id) on delete cascade,
  window_start timestamptz not null,
  hit_count int not null default 1 check (hit_count >= 1),
  primary key (webhook_id, window_start)
);
alter table private.webhook_rate_buckets enable row level security;
revoke all on table private.webhook_rate_buckets from public, anon, authenticated;

-- Service-role-only RPCs in public schema (PostgREST never exposes private schema;
-- revoked from public/anon/authenticated so only webhook Edge Function can execute)
create or replace function public.consume_webhook_rate_limit(
  p_webhook_id uuid,
  p_limit int default 15,
  p_window_seconds int default 60
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit int := greatest(1, least(coalesce(p_limit, 15), 120));
  v_window int := greatest(10, least(coalesce(p_window_seconds, 60), 3600));
  v_bucket timestamptz;
  v_hits int;
begin
  if p_webhook_id is null then
    return false;
  end if;

  v_bucket := to_timestamp(floor(extract(epoch from now()) / v_window) * v_window);

  -- Best-effort cleanup of expired buckets for this webhook
  delete from private.webhook_rate_buckets
  where webhook_id = p_webhook_id
    and window_start < v_bucket - make_interval(secs => v_window * 2);

  insert into private.webhook_rate_buckets (webhook_id, window_start, hit_count)
  values (p_webhook_id, v_bucket, 1)
  on conflict (webhook_id, window_start)
  do update set hit_count = private.webhook_rate_buckets.hit_count + 1
  returning hit_count into v_hits;

  return v_hits <= v_limit;
end;
$$;
revoke execute on function public.consume_webhook_rate_limit(uuid, int, int) from public, anon, authenticated;
grant execute on function public.consume_webhook_rate_limit(uuid, int, int) to service_role;

-- Service-role RPC to verify webhook creator is still authorized in server (owner or non-banned member)
create or replace function public.is_webhook_creator_authorized(
  p_server_id uuid,
  p_creator_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_server_id is null or p_creator_id is null then false
    when exists (
      select 1 from public.servers s
      where s.id = p_server_id and s.owner_id = p_creator_id
    ) then true
    else exists (
      select 1 from public.server_members sm
      where sm.server_id = p_server_id and sm.user_id = p_creator_id
    ) and not exists (
      select 1 from public.server_bans b
      where b.server_id = p_server_id
        and b.user_id = p_creator_id
        and (b.expires_at is null or b.expires_at > now())
    )
  end;
$$;
revoke execute on function public.is_webhook_creator_authorized(uuid, uuid) from public, anon, authenticated;
grant execute on function public.is_webhook_creator_authorized(uuid, uuid) to service_role;

-- ============================================================================
-- 3. P0 FIX: public.purge_member_messages
-- Enforces Owner Supremacy, private.can_act_on_member (BAN_MEMBERS + hierarchy),
-- and writes audit_logs + moderation_actions entries.
-- ============================================================================

create or replace function public.purge_member_messages(
  p_server_id uuid,
  p_target_user_id uuid,
  p_hours int
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_uid uuid := (select auth.uid());
  v_owner_id uuid;
  v_hours int;
  v_is_member boolean;
  deleted_count int := 0;
begin
  if actor_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if p_server_id is null or p_target_user_id is null then
    raise exception 'Invalid server or target user' using errcode = '22023';
  end if;

  select s.owner_id into v_owner_id
  from public.servers s
  where s.id = p_server_id;

  if v_owner_id is null then
    raise exception 'Server not found' using errcode = 'P0002';
  end if;

  -- Owner Supremacy: nobody (not even admins or owner) may purge the server owner's messages via ban purge
  if p_target_user_id = v_owner_id then
    raise exception 'Cannot purge messages belonging to the server owner' using errcode = '42501';
  end if;

  select exists (
    select 1 from public.server_members sm
    where sm.server_id = p_server_id and sm.user_id = p_target_user_id
  ) into v_is_member;

  if v_is_member then
    -- Current member: strictly enforce BAN_MEMBERS (512) + actor highest role > target highest role
    if not private.can_act_on_member(p_server_id, p_target_user_id, 512::bigint, actor_uid) then
      raise exception 'Insufficient permission or role hierarchy to purge this member''s messages' using errcode = '42501';
    end if;
  else
    -- Former/already-banned non-owner member: still require BAN_MEMBERS (512)
    if not private.has_server_perm(p_server_id, 512::bigint, actor_uid) then
      raise exception 'Missing BAN_MEMBERS permission' using errcode = '42501';
    end if;
  end if;

  if p_hours is null or p_hours <= 0 then
    return 0;
  end if;

  v_hours := least(p_hours, 168);

  update public.messages m
  set deleted_at = now()
  from public.channels c
  where m.channel_id = c.id
    and c.server_id = p_server_id
    and m.author_id = p_target_user_id
    and m.deleted_at is null
    and m.created_at >= now() - make_interval(hours => v_hours);

  get diagnostics deleted_count = row_count;

  insert into public.moderation_actions (server_id, target_user_id, actor_id, action, reason)
  values (
    p_server_id,
    p_target_user_id,
    actor_uid,
    'purge_messages',
    format('Purged %s messages from past %s hours', deleted_count, v_hours)
  );

  insert into public.audit_logs (server_id, actor_id, action, target_id, metadata)
  values (
    p_server_id,
    actor_uid,
    'purge_messages',
    p_target_user_id::text,
    jsonb_build_object('hours', v_hours, 'deleted_count', deleted_count)
  );

  return deleted_count;
end;
$$;
revoke execute on function public.purge_member_messages(uuid, uuid, int) from public, anon;
grant execute on function public.purge_member_messages(uuid, uuid, int) to authenticated;

-- ============================================================================
-- 4. P0 FIX: public.reorder_server_roles
-- Rejects duplicates/nulls/foreign/default roles, verifies every modifiable
-- non-default role is accounted for, performs two-phase disjoint temporary
-- position swap (using max_pos + 1000000 + ord to satisfy existing
-- CHECK (position >= 0) constraint roles_position_non_negative AND avoid any
-- unique-constraint collisions), and enforces final-position ceiling strictly
-- below actor's highest role (unless owner).
-- ============================================================================

create or replace function public.reorder_server_roles(
  p_server_id uuid,
  p_role_ids uuid[]
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_uid uuid := (select auth.uid());
  v_owner_id uuid;
  v_is_owner boolean;
  v_actor_pos int;
  v_role_count int;
  v_distinct_count int;
  v_expected_count int;
  v_temp_offset int;
  v_bad_role_exists boolean;
begin
  if actor_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if p_server_id is null then
    raise exception 'Invalid server ID' using errcode = '22023';
  end if;

  select s.owner_id into v_owner_id
  from public.servers s
  where s.id = p_server_id;

  if v_owner_id is null then
    raise exception 'Server not found' using errcode = 'P0002';
  end if;

  v_is_owner := (actor_uid = v_owner_id);

  if not v_is_owner and not private.has_server_perm(p_server_id, 4096::bigint, actor_uid) then
    raise exception 'Missing MANAGE_ROLES permission' using errcode = '42501';
  end if;

  if p_role_ids is null or coalesce(array_length(p_role_ids, 1), 0) = 0 then
    raise exception 'p_role_ids must be a non-empty array' using errcode = '22023';
  end if;

  -- Reject NULL elements
  if exists (select 1 from unnest(p_role_ids) as t(id) where t.id is null) then
    raise exception 'p_role_ids cannot contain null values' using errcode = '22023';
  end if;

  v_role_count := array_length(p_role_ids, 1);

  -- Reject duplicate role IDs
  select count(distinct t.id) into v_distinct_count
  from unnest(p_role_ids) as t(id);

  if v_distinct_count <> v_role_count then
    raise exception 'Duplicate role IDs in p_role_ids' using errcode = '22023';
  end if;

  -- Lock server roles in deterministic order to avoid concurrent reorder races
  perform 1 from public.roles where server_id = p_server_id order by id for update;

  -- Reject unknown roles, foreign-server roles, or @everyone default role
  select exists (
    select 1
    from unnest(p_role_ids) as t(id)
    left join public.roles r
      on r.id = t.id and r.server_id = p_server_id
    where r.id is null or r.is_default = true
  ) into v_bad_role_exists;

  if v_bad_role_exists then
    raise exception 'p_role_ids contains invalid, foreign, or default roles' using errcode = '22023';
  end if;

  if not v_is_owner then
    v_actor_pos := private.member_highest_role_pos(p_server_id, actor_uid);
    if v_actor_pos <= 0 then
      raise exception 'Insufficient role hierarchy to reorder roles' using errcode = '42501';
    end if;

    -- Every provided role must sit strictly below the actor's highest role
    if exists (
      select 1
      from public.roles r
      join unnest(p_role_ids) as t(id) on t.id = r.id
      where r.server_id = p_server_id and r.position >= v_actor_pos
    ) then
      raise exception 'Cannot reorder role at or above your highest role' using errcode = '42501';
    end if;

    -- Every non-default modifiable role (< v_actor_pos) must be accounted for
    select count(*) into v_expected_count
    from public.roles r
    where r.server_id = p_server_id
      and r.is_default = false
      and r.position < v_actor_pos;

    if v_role_count <> v_expected_count then
      raise exception 'All modifiable non-default roles must be included in p_role_ids (expected %, got %)',
        v_expected_count, v_role_count using errcode = '22023';
    end if;

    -- Enforce final-position ceiling strictly below actor's highest role
    if v_role_count >= v_actor_pos then
      raise exception 'Final role position (%) must stay strictly below your highest role (%)',
        v_role_count, v_actor_pos using errcode = '42501';
    end if;
  else
    -- Owner must account for every non-default role in the server
    select count(*) into v_expected_count
    from public.roles r
    where r.server_id = p_server_id
      and r.is_default = false;

    if v_role_count <> v_expected_count then
      raise exception 'All non-default roles must be included in p_role_ids (expected %, got %)',
        v_expected_count, v_role_count using errcode = '22023';
    end if;
  end if;

  -- Phase 1: move target roles to disjoint temporary positions above current max
  -- (keeps roles_position_non_negative CHECK (position >= 0) intact while preventing unique collisions)
  select greatest(coalesce(max(r.position), 0), 0) + 1000000 into v_temp_offset
  from public.roles r
  where r.server_id = p_server_id;

  update public.roles r
  set position = v_temp_offset + src.ord
  from (
    select u.id, u.ord::int as ord
    from unnest(p_role_ids) with ordinality as u(id, ord)
  ) src
  where r.id = src.id and r.server_id = p_server_id;

  -- Phase 2: commit final contiguous bottom-to-top positions (1..N, leaving @everyone at 0)
  update public.roles r
  set position = src.ord
  from (
    select u.id, u.ord::int as ord
    from unnest(p_role_ids) with ordinality as u(id, ord)
  ) src
  where r.id = src.id and r.server_id = p_server_id;

  insert into public.audit_logs (server_id, actor_id, action, target_id, metadata)
  values (
    p_server_id,
    actor_uid,
    'roles_reorder',
    p_server_id::text,
    jsonb_build_object('role_count', v_role_count)
  );

  return true;
end;
$$;
revoke execute on function public.reorder_server_roles(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_server_roles(uuid, uuid[]) to authenticated;

-- ============================================================================
-- 5. P0 FIX: public.open_or_create_dm & public.create_group_dm
-- Enforces target dm_permissions ('everyone' | 'friends' | 'none') and mutual blocks.
-- ============================================================================

create or replace function public.open_or_create_dm(p_other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  low_id uuid;
  high_id uuid;
  v_dm_key text;
  v_ch_id uuid;
  v_target_dm_perm text;
  v_is_friend boolean;
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_other_user_id is null or p_other_user_id = uid then
    raise exception 'Invalid DM participant' using errcode = '22023';
  end if;

  select p.dm_permissions into v_target_dm_perm
  from public.profiles p
  where p.id = p_other_user_id;

  if v_target_dm_perm is null then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  if private.is_blocked_between(uid, p_other_user_id) then
    raise exception 'Cannot message a blocked user' using errcode = '42501';
  end if;

  if uid < p_other_user_id then
    low_id := uid; high_id := p_other_user_id;
  else
    low_id := p_other_user_id; high_id := uid;
  end if;
  v_dm_key := low_id::text || ':' || high_id::text;

  -- Existing unblocked DM thread can always be re-opened
  select id into v_ch_id from public.channels where dm_key = v_dm_key limit 1;
  if v_ch_id is not null then
    insert into public.channel_members (channel_id, user_id) values (v_ch_id, uid) on conflict do nothing;
    insert into public.channel_members (channel_id, user_id) values (v_ch_id, p_other_user_id) on conflict do nothing;
    return v_ch_id;
  end if;

  -- New DM creation respects recipient privacy setting
  if v_target_dm_perm = 'none' then
    raise exception 'User is not accepting direct messages' using errcode = '42501';
  end if;

  if v_target_dm_perm = 'friends' then
    select exists (
      select 1 from public.friendships f
      where f.user_low_id = low_id
        and f.user_high_id = high_id
        and f.status = 'accepted'
    ) into v_is_friend;

    if not v_is_friend then
      raise exception 'User only accepts direct messages from friends' using errcode = '42501';
    end if;
  end if;

  insert into public.channels (server_id, kind, name, owner_id, dm_key, position)
  values (null, 'dm', 'dm', uid, v_dm_key, 0)
  on conflict (dm_key) do nothing
  returning id into v_ch_id;

  if v_ch_id is null then
    select id into v_ch_id from public.channels where dm_key = v_dm_key limit 1;
  end if;

  insert into public.channel_members (channel_id, user_id)
  values (v_ch_id, uid), (v_ch_id, p_other_user_id)
  on conflict do nothing;

  return v_ch_id;
end;
$$;
revoke execute on function public.open_or_create_dm(uuid) from public, anon;
grant execute on function public.open_or_create_dm(uuid) to authenticated;

create or replace function public.create_group_dm(p_name text, p_member_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  v_ch_id uuid;
  v_clean_name text := left(coalesce(nullif(trim(p_name), ''), 'Group Chat'), 64);
  m_id uuid;
  v_target_perm text;
  v_allowed boolean;
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  insert into public.channels (server_id, kind, name, owner_id, position)
  values (null, 'group_dm', v_clean_name, uid, 0)
  returning id into v_ch_id;

  insert into public.channel_members (channel_id, user_id)
  values (v_ch_id, uid)
  on conflict do nothing;

  if p_member_ids is not null then
    foreach m_id in array p_member_ids loop
      if m_id is null or m_id = uid then
        continue;
      end if;

      select p.dm_permissions into v_target_perm
      from public.profiles p
      where p.id = m_id;

      if v_target_perm is null or v_target_perm = 'none' then
        continue;
      end if;

      if private.is_blocked_between(uid, m_id) then
        continue;
      end if;

      v_allowed := (v_target_perm = 'everyone') or exists (
        select 1 from public.friendships f
        where f.user_low_id = least(uid, m_id)
          and f.user_high_id = greatest(uid, m_id)
          and f.status = 'accepted'
      );

      if v_allowed then
        insert into public.channel_members (channel_id, user_id)
        values (v_ch_id, m_id)
        on conflict do nothing;
      end if;
    end loop;
  end if;

  return v_ch_id;
end;
$$;
revoke execute on function public.create_group_dm(text, uuid[]) from public, anon;
grant execute on function public.create_group_dm(text, uuid[]) to authenticated;

-- >>>>>>>>>>>>>>>>>>>> 0013_v1_22_entities_storage_and_realtime.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Migration 0013: 22-Entity Normalized Schema, Server-Side XP, Stage Access,
-- Atomic Category/Channel Reordering, Safe Search/Forward/Read RPCs, Storage Buckets & Realtime.
-- Strictly scoped to LiteCord (<YOUR_PROJECT_REF>, India ap-south-1).
-- NOTE: public.categories already exists from 0001_core_schema.sql and is retained canonically.

-- ============================================================================
-- 1. ATOMIC CATEGORY & CHANNEL REORDER RPCs (MANAGE_CHANNELS = 2048)
-- ============================================================================

create or replace function public.reorder_server_categories(
  p_server_id uuid,
  p_category_ids uuid[]
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_uid uuid := (select auth.uid());
  v_count int;
  v_distinct int;
  v_expected int;
  v_temp_offset int;
begin
  if actor_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_server_id is null or not private.has_server_perm(p_server_id, 2048::bigint, actor_uid) then
    raise exception 'Missing MANAGE_CHANNELS permission' using errcode = '42501';
  end if;
  if p_category_ids is null or coalesce(array_length(p_category_ids, 1), 0) = 0 then
    raise exception 'p_category_ids must be non-empty' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_category_ids) as t(id) where t.id is null) then
    raise exception 'p_category_ids cannot contain null values' using errcode = '22023';
  end if;

  v_count := array_length(p_category_ids, 1);
  select count(distinct t.id) into v_distinct from unnest(p_category_ids) as t(id);
  if v_distinct <> v_count then
    raise exception 'Duplicate category IDs in p_category_ids' using errcode = '22023';
  end if;

  perform 1 from public.categories where server_id = p_server_id order by id for update;

  if exists (
    select 1 from unnest(p_category_ids) as t(id)
    left join public.categories c on c.id = t.id and c.server_id = p_server_id
    where c.id is null
  ) then
    raise exception 'Invalid or foreign category ID' using errcode = '22023';
  end if;

  select count(*) into v_expected from public.categories where server_id = p_server_id;
  if v_count <> v_expected then
    raise exception 'All server categories must be included (expected %, got %)', v_expected, v_count using errcode = '22023';
  end if;

  select greatest(coalesce(max(position), 0), 0) + 1000000 into v_temp_offset
  from public.categories where server_id = p_server_id;

  update public.categories c
  set position = v_temp_offset + src.ord
  from (select u.id, (u.ord - 1)::int as ord from unnest(p_category_ids) with ordinality as u(id, ord)) src
  where c.id = src.id and c.server_id = p_server_id;

  update public.categories c
  set position = src.ord
  from (select u.id, (u.ord - 1)::int as ord from unnest(p_category_ids) with ordinality as u(id, ord)) src
  where c.id = src.id and c.server_id = p_server_id;

  return true;
end;
$$;
revoke execute on function public.reorder_server_categories(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_server_categories(uuid, uuid[]) to authenticated;

create or replace function public.reorder_server_channels(
  p_server_id uuid,
  p_channel_ids uuid[],
  p_category_id uuid default null,
  p_assign_category boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_uid uuid := (select auth.uid());
  v_count int;
  v_distinct int;
  v_temp_offset int;
begin
  if actor_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_server_id is null or not private.has_server_perm(p_server_id, 2048::bigint, actor_uid) then
    raise exception 'Missing MANAGE_CHANNELS permission' using errcode = '42501';
  end if;
  if p_channel_ids is null or coalesce(array_length(p_channel_ids, 1), 0) = 0 then
    raise exception 'p_channel_ids must be non-empty' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_channel_ids) as t(id) where t.id is null) then
    raise exception 'p_channel_ids cannot contain null values' using errcode = '22023';
  end if;

  if p_assign_category and p_category_id is not null then
    if not exists (
      select 1 from public.categories cat
      where cat.id = p_category_id and cat.server_id = p_server_id
    ) then
      raise exception 'Target category does not belong to server' using errcode = '23503';
    end if;
  end if;

  v_count := array_length(p_channel_ids, 1);
  select count(distinct t.id) into v_distinct from unnest(p_channel_ids) as t(id);
  if v_distinct <> v_count then
    raise exception 'Duplicate channel IDs in p_channel_ids' using errcode = '22023';
  end if;

  perform 1 from public.channels where server_id = p_server_id order by id for update;

  if exists (
    select 1 from unnest(p_channel_ids) as t(id)
    left join public.channels ch
      on ch.id = t.id
     and ch.server_id = p_server_id
     and ch.kind in ('text','voice','announcement','forum','stage')
    where ch.id is null
  ) then
    raise exception 'Invalid, foreign, or non-reorderable channel ID' using errcode = '22023';
  end if;

  select greatest(coalesce(max(position), 0), 0) + 1000000 into v_temp_offset
  from public.channels where server_id = p_server_id;

  update public.channels ch
  set position = v_temp_offset + src.ord
  from (select u.id, (u.ord - 1)::int as ord from unnest(p_channel_ids) with ordinality as u(id, ord)) src
  where ch.id = src.id and ch.server_id = p_server_id;

  update public.channels ch
  set
    position = src.ord,
    category_id = case when p_assign_category then p_category_id else ch.category_id end
  from (select u.id, (u.ord - 1)::int as ord from unnest(p_channel_ids) with ordinality as u(id, ord)) src
  where ch.id = src.id and ch.server_id = p_server_id;

  return true;
end;
$$;
revoke execute on function public.reorder_server_channels(uuid, uuid[], uuid, boolean) from public, anon;
grant execute on function public.reorder_server_channels(uuid, uuid[], uuid, boolean) to authenticated;

-- ============================================================================
-- 2. FORUM TAGS & FORUM POSTS
-- ============================================================================

create table if not exists public.forum_tags (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 32),
  color_hex text not null default '#64748B' check (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  emoji text check (emoji is null or char_length(emoji) <= 16),
  moderated boolean not null default false,
  created_at timestamptz not null default now(),
  unique (channel_id, name)
);
create index if not exists forum_tags_server_idx on public.forum_tags (server_id);
create index if not exists forum_tags_channel_idx on public.forum_tags (channel_id);

drop trigger if exists forum_tags_validate_channel_trg on public.forum_tags;
create trigger forum_tags_validate_channel_trg
  before insert or update of server_id, channel_id on public.forum_tags
  for each row execute function private.validate_channel_belongs_to_server();

create table if not exists public.forum_posts (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  starter_message_id uuid references public.messages(id) on delete set null,
  thread_id uuid references public.message_threads(id) on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 4000),
  tag_ids uuid[] not null default '{}',
  is_pinned boolean not null default false,
  is_locked boolean not null default false,
  is_archived boolean not null default false,
  reply_count int not null default 0 check (reply_count >= 0),
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists forum_posts_server_idx on public.forum_posts (server_id);
create index if not exists forum_posts_channel_idx on public.forum_posts (channel_id, is_pinned desc, last_activity_at desc);
create index if not exists forum_posts_author_idx on public.forum_posts (author_id) where author_id is not null;
create index if not exists forum_posts_starter_msg_idx on public.forum_posts (starter_message_id) where starter_message_id is not null;
create index if not exists forum_posts_thread_idx on public.forum_posts (thread_id) where thread_id is not null;

drop trigger if exists forum_posts_touch_updated on public.forum_posts;
create trigger forum_posts_touch_updated
  before update on public.forum_posts
  for each row execute function private.touch_updated_at();

create or replace function private.validate_forum_post_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_server uuid;
begin
  select c.kind, c.server_id into v_kind, v_server
  from public.channels c where c.id = new.channel_id;

  if v_server is null or v_server <> new.server_id then
    raise exception 'Channel does not belong to specified server' using errcode = '23503';
  end if;
  if v_kind <> 'forum' then
    raise exception 'Forum posts can only be created in forum channels' using errcode = '22023';
  end if;

  if tg_op = 'UPDATE' and coalesce(current_setting('role', true), '') = 'authenticated' then
    if (new.is_pinned is distinct from old.is_pinned or new.is_locked is distinct from old.is_locked)
       and not private.has_perm(new.server_id, new.channel_id, 8::bigint)
       and not private.has_server_perm(new.server_id, 2048::bigint) then
      raise exception 'Only moderators can pin or lock forum posts' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;
revoke execute on function private.validate_forum_post_integrity() from public, anon, authenticated;

drop trigger if exists forum_posts_validate_trg on public.forum_posts;
create trigger forum_posts_validate_trg
  before insert or update on public.forum_posts
  for each row execute function private.validate_forum_post_integrity();

-- ============================================================================
-- 3. STAGE SESSIONS & STAGE PARTICIPANTS
-- ============================================================================

create table if not exists public.stage_sessions (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  host_id uuid references public.profiles(id) on delete set null,
  topic text not null default '' check (char_length(topic) <= 120),
  status text not null default 'live' check (status in ('live','ended')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists stage_sessions_server_idx on public.stage_sessions (server_id);
create index if not exists stage_sessions_channel_idx on public.stage_sessions (channel_id);
create index if not exists stage_sessions_host_idx on public.stage_sessions (host_id) where host_id is not null;
create unique index if not exists stage_sessions_one_live_per_channel_idx
  on public.stage_sessions (channel_id)
  where status = 'live';

create or replace function private.validate_stage_channel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_server uuid;
begin
  select c.kind, c.server_id into v_kind, v_server
  from public.channels c where c.id = new.channel_id;
  if v_server is null or v_server <> new.server_id then
    raise exception 'Channel does not belong to specified server' using errcode = '23503';
  end if;
  if v_kind <> 'stage' then
    raise exception 'Stage sessions require a stage channel' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.validate_stage_channel() from public, anon, authenticated;

drop trigger if exists stage_sessions_validate_trg on public.stage_sessions;
create trigger stage_sessions_validate_trg
  before insert or update of server_id, channel_id on public.stage_sessions
  for each row execute function private.validate_stage_channel();

create table if not exists public.stage_participants (
  session_id uuid not null references public.stage_sessions(id) on delete cascade,
  server_id uuid not null references public.servers(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'audience' check (role in ('audience','speaker','moderator')),
  hand_raised boolean not null default false,
  hand_raised_at timestamptz,
  invited_to_speak boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (session_id, user_id)
);
create index if not exists stage_participants_server_idx on public.stage_participants (server_id);
create index if not exists stage_participants_channel_idx on public.stage_participants (channel_id);
create index if not exists stage_participants_user_idx on public.stage_participants (user_id);

create or replace function private.validate_stage_participant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sess public.stage_sessions%rowtype;
  v_is_mod boolean;
begin
  select * into v_sess from public.stage_sessions where id = new.session_id;
  if not found or v_sess.server_id <> new.server_id or v_sess.channel_id <> new.channel_id then
    raise exception 'Stage participant session mismatch' using errcode = '23503';
  end if;

  if coalesce(current_setting('role', true), '') = 'authenticated' then
    v_is_mod := private.has_perm(new.server_id, new.channel_id, 2048::bigint)
      or private.has_perm(new.server_id, new.channel_id, 1048576::bigint)
      or private.has_perm(new.server_id, new.channel_id, 4194304::bigint);

    if tg_op = 'INSERT' and new.role <> 'audience' and not v_is_mod then
      raise exception 'Only stage moderators can assign speaker or moderator roles' using errcode = '42501';
    end if;

    if tg_op = 'UPDATE' and not v_is_mod then
      if new.invited_to_speak is distinct from old.invited_to_speak then
        raise exception 'Only stage moderators can invite speakers' using errcode = '42501';
      end if;
      if new.role is distinct from old.role then
        if not (new.role = 'audience' or (new.role = 'speaker' and old.invited_to_speak = true)) then
          raise exception 'Cannot self-promote to speaker without an invite' using errcode = '42501';
        end if;
      end if;
    end if;
  end if;

  return new;
end;
$$;
revoke execute on function private.validate_stage_participant() from public, anon, authenticated;

drop trigger if exists stage_participants_validate_trg on public.stage_participants;
create trigger stage_participants_validate_trg
  before insert or update on public.stage_participants
  for each row execute function private.validate_stage_participant();

create or replace function public.manage_stage_participant(
  p_channel_id uuid,
  p_target_user_id uuid,
  p_action text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_uid uuid := (select auth.uid());
  v_ch public.channels%rowtype;
  v_sess_id uuid;
  v_is_mod boolean;
begin
  if actor_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  select * into v_ch from public.channels where id = p_channel_id and kind = 'stage';
  if not found or v_ch.server_id is null then
    raise exception 'Stage channel not found' using errcode = 'P0002';
  end if;

  if not private.has_perm(v_ch.server_id, v_ch.id, 1::bigint, actor_uid) then
    raise exception 'Missing VIEW_CHANNEL permission' using errcode = '42501';
  end if;

  select id into v_sess_id
  from public.stage_sessions
  where channel_id = v_ch.id and status = 'live'
  limit 1;

  if v_sess_id is null then
    raise exception 'No live stage session in this channel' using errcode = 'P0002';
  end if;

  v_is_mod := private.has_perm(v_ch.server_id, v_ch.id, 2048::bigint, actor_uid)
    or private.has_perm(v_ch.server_id, v_ch.id, 1048576::bigint, actor_uid)
    or private.has_perm(v_ch.server_id, v_ch.id, 4194304::bigint, actor_uid);

  if p_action in ('raise_hand','lower_hand') then
    if p_target_user_id <> actor_uid and not v_is_mod then
      raise exception 'Cannot modify another participant''s hand state' using errcode = '42501';
    end if;
    insert into public.stage_participants (session_id, server_id, channel_id, user_id, role, hand_raised, hand_raised_at)
    values (v_sess_id, v_ch.server_id, v_ch.id, p_target_user_id, 'audience', p_action = 'raise_hand', case when p_action = 'raise_hand' then now() else null end)
    on conflict (session_id, user_id) do update
      set hand_raised = (p_action = 'raise_hand'),
          hand_raised_at = case when p_action = 'raise_hand' then now() else null end;
    return true;
  elsif p_action = 'invite' then
    if not v_is_mod then
      raise exception 'Only stage moderators can invite speakers' using errcode = '42501';
    end if;
    insert into public.stage_participants (session_id, server_id, channel_id, user_id, role, invited_to_speak)
    values (v_sess_id, v_ch.server_id, v_ch.id, p_target_user_id, 'audience', true)
    on conflict (session_id, user_id) do update set invited_to_speak = true;
    return true;
  elsif p_action = 'promote' then
    if not v_is_mod then
      raise exception 'Only stage moderators can promote speakers' using errcode = '42501';
    end if;
    insert into public.stage_participants (session_id, server_id, channel_id, user_id, role, hand_raised, hand_raised_at, invited_to_speak)
    values (v_sess_id, v_ch.server_id, v_ch.id, p_target_user_id, 'speaker', false, null, false)
    on conflict (session_id, user_id) do update
      set role = 'speaker', hand_raised = false, hand_raised_at = null, invited_to_speak = false;
    return true;
  elsif p_action = 'demote' then
    if p_target_user_id <> actor_uid and not v_is_mod then
      raise exception 'Only stage moderators can demote other speakers' using errcode = '42501';
    end if;
    update public.stage_participants
    set role = 'audience', hand_raised = false, hand_raised_at = null, invited_to_speak = false
    where session_id = v_sess_id and user_id = p_target_user_id;
    return true;
  else
    raise exception 'Invalid stage action' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function public.manage_stage_participant(uuid, uuid, text) from public, anon;
grant execute on function public.manage_stage_participant(uuid, uuid, text) to authenticated;

-- Upgrade check_voice_access: stage channels are subscribe-only for audience unless promoted speaker / mod
create or replace function public.check_voice_access(p_channel_id uuid)
returns table (
  allowed boolean,
  room_name text,
  can_speak boolean,
  can_stream boolean,
  server_id uuid,
  reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  ch public.channels%rowtype;
  v_is_stage_mod boolean;
  v_is_stage_speaker boolean;
begin
  if uid is null then
    return query select false, ''::text, false, false, null::uuid, 'Not authenticated'::text;
    return;
  end if;

  select * into ch from public.channels where id = p_channel_id;
  if not found then
    return query select false, ''::text, false, false, null::uuid, 'Channel not found'::text;
    return;
  end if;

  if ch.server_id is null then
    if not exists (
      select 1 from public.channel_members cm
      where cm.channel_id = ch.id and cm.user_id = uid
    ) then
      return query select false, ''::text, false, false, null::uuid, 'Not a DM participant'::text;
      return;
    end if;

    if ch.kind = 'dm' and exists (
      select 1 from public.channel_members other
      where other.channel_id = ch.id and other.user_id <> uid
        and private.is_blocked_between(other.user_id, uid)
    ) then
      return query select false, ''::text, false, false, null::uuid, 'User blocked'::text;
      return;
    end if;

    return query select true, ('dm_' || ch.id::text), true, true, null::uuid, ''::text;
    return;
  end if;

  if exists (
    select 1 from public.server_bans b
    where b.server_id = ch.server_id
      and b.user_id = uid
      and (b.expires_at is null or b.expires_at > now())
  ) then
    return query select false, ''::text, false, false, ch.server_id, 'Banned from server'::text;
    return;
  end if;

  if not private.has_perm(ch.server_id, ch.id, 1::bigint, uid)
     or not private.has_perm(ch.server_id, ch.id, 32::bigint, uid) then
    return query select false, ''::text, false, false, ch.server_id, 'Missing CONNECT_VOICE permission'::text;
    return;
  end if;

  if ch.kind = 'stage' then
    v_is_stage_mod := private.has_perm(ch.server_id, ch.id, 2048::bigint, uid)
      or private.has_perm(ch.server_id, ch.id, 1048576::bigint, uid)
      or private.has_perm(ch.server_id, ch.id, 4194304::bigint, uid);

    select exists (
      select 1
      from public.stage_participants sp
      join public.stage_sessions ss on ss.id = sp.session_id
      where ss.channel_id = ch.id
        and ss.status = 'live'
        and sp.user_id = uid
        and sp.role in ('speaker','moderator')
    ) into v_is_stage_speaker;

    if v_is_stage_mod or (v_is_stage_speaker and private.has_perm(ch.server_id, ch.id, 64::bigint, uid)) then
      return query select
        true,
        ('srv_vc_' || ch.id::text),
        true,
        (v_is_stage_mod or private.has_perm(ch.server_id, ch.id, 128::bigint, uid)),
        ch.server_id,
        ''::text;
    else
      -- Stage audience is strictly subscribe-only
      return query select
        true,
        ('srv_vc_' || ch.id::text),
        false,
        false,
        ch.server_id,
        ''::text;
    end if;
    return;
  end if;

  return query select
    true,
    ('srv_vc_' || ch.id::text),
    private.has_perm(ch.server_id, ch.id, 64::bigint, uid),
    private.has_perm(ch.server_id, ch.id, 128::bigint, uid),
    ch.server_id,
    ''::text;
end;
$$;
revoke execute on function public.check_voice_access(uuid) from public, anon;
grant execute on function public.check_voice_access(uuid) to authenticated;

-- ============================================================================
-- 4. AUTOMOD, SERVER SAFETY SETTINGS & MEMBER WARNINGS
-- ============================================================================

create table if not exists public.automod_rules (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 64),
  rule_type text not null default 'keyword' check (rule_type in ('keyword','spam','mention_spam','invite_filter')),
  keywords text[] not null default '{}',
  spam_rate_per_10s int check (spam_rate_per_10s is null or spam_rate_per_10s between 2 and 60),
  mention_spam_limit int check (mention_spam_limit is null or mention_spam_limit between 1 and 50),
  action text not null default 'flag' check (action in ('flag','block','timeout','warn')),
  timeout_seconds int not null default 300 check (timeout_seconds between 0 and 2419200),
  exempt_channel_ids uuid[] not null default '{}',
  exempt_role_ids uuid[] not null default '{}',
  log_channel_id uuid references public.channels(id) on delete set null,
  enabled boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists automod_rules_server_idx on public.automod_rules (server_id);
create index if not exists automod_rules_log_channel_idx on public.automod_rules (log_channel_id) where log_channel_id is not null;
create index if not exists automod_rules_created_by_idx on public.automod_rules (created_by) where created_by is not null;

drop trigger if exists automod_rules_touch_updated on public.automod_rules;
create trigger automod_rules_touch_updated
  before update on public.automod_rules
  for each row execute function private.touch_updated_at();

create table if not exists public.server_safety_settings (
  server_id uuid primary key references public.servers(id) on delete cascade,
  verification_level text not null default 'low' check (verification_level in ('none','low','medium','high')),
  rules_screening_enabled boolean not null default false,
  rules_text text not null default '' check (char_length(rules_text) <= 4000),
  raid_pause_until timestamptz,
  explicit_media_filter boolean not null default false,
  default_notifications text not null default 'mentions' check (default_notifications in ('all','mentions','none')),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists server_safety_updated_by_idx on public.server_safety_settings (updated_by) where updated_by is not null;

drop trigger if exists server_safety_touch_updated on public.server_safety_settings;
create trigger server_safety_touch_updated
  before update on public.server_safety_settings
  for each row execute function private.touch_updated_at();

create table if not exists public.member_warnings (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  issuer_id uuid references public.profiles(id) on delete set null,
  reason text not null check (char_length(reason) between 1 and 500),
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists member_warnings_server_idx on public.member_warnings (server_id, created_at desc);
create index if not exists member_warnings_target_idx on public.member_warnings (target_user_id, server_id);
create index if not exists member_warnings_issuer_idx on public.member_warnings (issuer_id) where issuer_id is not null;

create or replace function private.protect_member_warning_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('role', true), '') = 'authenticated' then
    if new.server_id is distinct from old.server_id
       or new.target_user_id is distinct from old.target_user_id
       or new.issuer_id is distinct from old.issuer_id
       or new.reason is distinct from old.reason then
      if not private.can_act_on_member(old.server_id, old.target_user_id, 1024::bigint) then
        raise exception 'Only moderators can edit warning details' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function private.protect_member_warning_update() from public, anon, authenticated;

drop trigger if exists member_warnings_protect_trg on public.member_warnings;
create trigger member_warnings_protect_trg
  before update on public.member_warnings
  for each row execute function private.protect_member_warning_update();

-- ============================================================================
-- 5. XP SETTINGS, MEMBER XP (SERVER-SIDE ONLY), REWARD ROLES & NOTIFICATIONS
-- ============================================================================

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('mention','reply','dm','friend_request','friend_accept','invite','warning','level_up','event','ticket','stage','system')),
  server_id uuid references public.servers(id) on delete cascade,
  channel_id uuid references public.channels(id) on delete cascade,
  message_id uuid references public.messages(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 500),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread_idx on public.notifications (user_id, read_at) where read_at is null;
create index if not exists notifications_server_idx on public.notifications (server_id) where server_id is not null;
create index if not exists notifications_channel_idx on public.notifications (channel_id) where channel_id is not null;
create index if not exists notifications_message_idx on public.notifications (message_id) where message_id is not null;
create index if not exists notifications_actor_idx on public.notifications (actor_id) where actor_id is not null;

-- Trigger: log new member warnings into moderation_actions, audit_logs, and user notifications
create or replace function private.log_member_warning()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.moderation_actions (server_id, target_user_id, actor_id, action, reason)
  values (new.server_id, new.target_user_id, new.issuer_id, 'warn', left(new.reason, 300));

  insert into public.audit_logs (server_id, actor_id, action, target_id, metadata)
  values (
    new.server_id,
    new.issuer_id,
    'warn_member',
    new.target_user_id::text,
    jsonb_build_object('warning_id', new.id, 'reason', left(new.reason, 300))
  );

  insert into public.notifications (user_id, kind, server_id, actor_id, title, body)
  values (
    new.target_user_id,
    'warning',
    new.server_id,
    new.issuer_id,
    'You received a server warning',
    left(new.reason, 500)
  );

  return new;
end;
$$;
revoke execute on function private.log_member_warning() from public, anon, authenticated;

drop trigger if exists member_warnings_log_trg on public.member_warnings;
create trigger member_warnings_log_trg
  after insert on public.member_warnings
  for each row execute function private.log_member_warning();

create table if not exists public.xp_settings (
  server_id uuid primary key references public.servers(id) on delete cascade,
  enabled boolean not null default true,
  min_xp int not null default 15 check (min_xp between 1 and 100),
  max_xp int not null default 25 check (max_xp between 1 and 200),
  cooldown_seconds int not null default 60 check (cooldown_seconds between 5 and 3600),
  announce_channel_id uuid references public.channels(id) on delete set null,
  excluded_channel_ids uuid[] not null default '{}',
  excluded_role_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now(),
  constraint xp_settings_range_check check (max_xp >= min_xp)
);
create index if not exists xp_settings_announce_ch_idx on public.xp_settings (announce_channel_id) where announce_channel_id is not null;

drop trigger if exists xp_settings_touch_updated on public.xp_settings;
create trigger xp_settings_touch_updated
  before update on public.xp_settings
  for each row execute function private.touch_updated_at();

create table if not exists public.member_xp (
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  xp int not null default 0 check (xp >= 0),
  level int not null default 0 check (level >= 0),
  weekly_xp int not null default 0 check (weekly_xp >= 0),
  monthly_xp int not null default 0 check (monthly_xp >= 0),
  last_xp_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (server_id, user_id)
);
create index if not exists member_xp_server_rank_idx on public.member_xp (server_id, xp desc);
create index if not exists member_xp_user_idx on public.member_xp (user_id);

create table if not exists public.xp_reward_roles (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  level int not null check (level between 1 and 500),
  role_id uuid not null references public.roles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (server_id, level, role_id)
);
create index if not exists xp_reward_roles_server_idx on public.xp_reward_roles (server_id, level);
create index if not exists xp_reward_roles_role_idx on public.xp_reward_roles (role_id);

create or replace function private.validate_role_belongs_to_server()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_server uuid;
  v_is_def boolean;
begin
  select r.server_id, r.is_default into v_server, v_is_def
  from public.roles r where r.id = new.role_id;
  if v_server is null or v_server <> new.server_id then
    raise exception 'Role does not belong to specified server' using errcode = '23503';
  end if;
  if v_is_def then
    raise exception 'Cannot assign the default @everyone role here' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.validate_role_belongs_to_server() from public, anon, authenticated;

drop trigger if exists xp_reward_roles_validate_trg on public.xp_reward_roles;
create trigger xp_reward_roles_validate_trg
  before insert or update of server_id, role_id on public.xp_reward_roles
  for each row execute function private.validate_role_belongs_to_server();

create or replace function private.calc_xp_level(p_xp int)
returns int
language sql
immutable
set search_path = ''
as $$
  select floor(sqrt(greatest(coalesce(p_xp, 0), 0)::double precision / 100.0))::int;
$$;
revoke execute on function private.calc_xp_level(int) from public, anon;

-- Server-side trigger: awards XP on qualifying server messages (anti-client-forgery)
create or replace function private.award_message_xp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_server_id uuid;
  v_settings public.xp_settings%rowtype;
  v_existing public.member_xp%rowtype;
  v_gain int;
  v_new_xp int;
  v_new_weekly int;
  v_new_monthly int;
  v_old_level int := 0;
  v_new_level int;
begin
  if new.author_id is null or new.deleted_at is not null then
    return new;
  end if;

  if char_length(trim(coalesce(new.content, ''))) = 0
     and jsonb_array_length(coalesce(new.attachments, '[]'::jsonb)) = 0 then
    return new;
  end if;

  select c.server_id into v_server_id
  from public.channels c
  where c.id = new.channel_id;

  if v_server_id is null then
    return new;
  end if;

  select * into v_settings
  from public.xp_settings s
  where s.server_id = v_server_id and s.enabled = true;

  if not found then
    return new;
  end if;

  -- Skip excluded channels
  if new.channel_id = any(v_settings.excluded_channel_ids) then
    return new;
  end if;

  -- Ensure author is a current server member (skips external webhook ghosts)
  if not exists (
    select 1 from public.server_members sm
    where sm.server_id = v_server_id and sm.user_id = new.author_id
  ) then
    return new;
  end if;

  -- Skip excluded roles
  if array_length(v_settings.excluded_role_ids, 1) > 0 and exists (
    select 1 from public.member_roles mr
    where mr.server_id = v_server_id
      and mr.user_id = new.author_id
      and mr.role_id = any(v_settings.excluded_role_ids)
  ) then
    return new;
  end if;

  select * into v_existing
  from public.member_xp mx
  where mx.server_id = v_server_id and mx.user_id = new.author_id
  for update;

  if found then
    if v_existing.last_xp_at is not null
       and v_existing.last_xp_at > now() - make_interval(secs => v_settings.cooldown_seconds) then
      return new;
    end if;
    v_old_level := v_existing.level;
    v_gain := floor(random() * (v_settings.max_xp - v_settings.min_xp + 1))::int + v_settings.min_xp;
    v_new_xp := v_existing.xp + v_gain;
    v_new_weekly := case
      when v_existing.last_xp_at is null or v_existing.last_xp_at < date_trunc('week', now()) then v_gain
      else v_existing.weekly_xp + v_gain
    end;
    v_new_monthly := case
      when v_existing.last_xp_at is null or v_existing.last_xp_at < date_trunc('month', now()) then v_gain
      else v_existing.monthly_xp + v_gain
    end;
    v_new_level := private.calc_xp_level(v_new_xp);

    update public.member_xp
    set xp = v_new_xp,
        level = v_new_level,
        weekly_xp = v_new_weekly,
        monthly_xp = v_new_monthly,
        last_xp_at = now(),
        updated_at = now()
    where server_id = v_server_id and user_id = new.author_id;
  else
    v_gain := floor(random() * (v_settings.max_xp - v_settings.min_xp + 1))::int + v_settings.min_xp;
    v_new_xp := v_gain;
    v_new_level := private.calc_xp_level(v_new_xp);

    insert into public.member_xp (server_id, user_id, xp, level, weekly_xp, monthly_xp, last_xp_at, updated_at)
    values (v_server_id, new.author_id, v_new_xp, v_new_level, v_gain, v_gain, now(), now())
    on conflict (server_id, user_id) do nothing;
  end if;

  if v_new_level > v_old_level then
    -- Grant non-ADMINISTRATOR reward roles unlocked up to v_new_level
    insert into public.member_roles (server_id, user_id, role_id)
    select v_server_id, new.author_id, rr.role_id
    from public.xp_reward_roles rr
    join public.roles r on r.id = rr.role_id
    where rr.server_id = v_server_id
      and rr.level <= v_new_level
      and r.server_id = v_server_id
      and r.is_default = false
      and (r.permissions & 65536::bigint) = 0
    on conflict do nothing;

    insert into public.notifications (user_id, kind, server_id, channel_id, message_id, title, body)
    values (
      new.author_id,
      'level_up',
      v_server_id,
      new.channel_id,
      new.id,
      format('Level %s reached!', v_new_level),
      format('You reached level %s (%s total XP).', v_new_level, v_new_xp)
    );
  end if;

  return new;
end;
$$;
revoke execute on function private.award_message_xp() from public, anon, authenticated;

drop trigger if exists messages_award_xp_trg on public.messages;
create trigger messages_award_xp_trg
  after insert on public.messages
  for each row execute function private.award_message_xp();

-- Admin RPC: adjust_member_xp (MANAGE_SERVER = 8192; audited in moderation_actions + audit_logs)
create or replace function public.adjust_member_xp(
  p_server_id uuid,
  p_target_user_id uuid,
  p_delta int,
  p_reason text default ''
)
returns table (xp int, level int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_uid uuid := (select auth.uid());
  v_delta int;
  v_new_xp int;
  v_new_level int;
begin
  if actor_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if not private.has_server_perm(p_server_id, 8192::bigint, actor_uid) then
    raise exception 'Missing MANAGE_SERVER permission' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.server_members sm
    where sm.server_id = p_server_id and sm.user_id = p_target_user_id
  ) then
    raise exception 'Target user is not a member of this server' using errcode = 'P0002';
  end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 1000000 then
    raise exception 'p_delta must be non-zero within [-1000000, 1000000]' using errcode = '22023';
  end if;

  v_delta := p_delta;

  insert into public.member_xp (server_id, user_id, xp, level, weekly_xp, monthly_xp, updated_at)
  values (
    p_server_id,
    p_target_user_id,
    greatest(v_delta, 0),
    private.calc_xp_level(greatest(v_delta, 0)),
    greatest(v_delta, 0),
    greatest(v_delta, 0),
    now()
  )
  on conflict (server_id, user_id) do update
    set xp = greatest(public.member_xp.xp + v_delta, 0),
        level = private.calc_xp_level(greatest(public.member_xp.xp + v_delta, 0)),
        updated_at = now()
  returning public.member_xp.xp, public.member_xp.level into v_new_xp, v_new_level;

  insert into public.moderation_actions (server_id, target_user_id, actor_id, action, reason)
  values (
    p_server_id,
    p_target_user_id,
    actor_uid,
    'xp_adjust',
    left(format('XP %s%s: %s', case when v_delta > 0 then '+' else '' end, v_delta, coalesce(nullif(trim(p_reason), ''), 'Manual adjustment')), 300)
  );

  insert into public.audit_logs (server_id, actor_id, action, target_id, metadata)
  values (
    p_server_id,
    actor_uid,
    'xp_adjust',
    p_target_user_id::text,
    jsonb_build_object('delta', v_delta, 'new_xp', v_new_xp, 'new_level', v_new_level, 'reason', left(coalesce(p_reason, ''), 300))
  );

  return query select v_new_xp, v_new_level;
end;
$$;
revoke execute on function public.adjust_member_xp(uuid, uuid, int, text) from public, anon;
grant execute on function public.adjust_member_xp(uuid, uuid, int, text) to authenticated;

-- ============================================================================
-- 6. SCHEDULED EVENTS & EVENT RSVPs
-- ============================================================================

create table if not exists public.scheduled_events (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  channel_id uuid references public.channels(id) on delete set null,
  creator_id uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(title) between 1 and 100),
  description text not null default '' check (char_length(description) <= 2000),
  location_type text not null default 'voice' check (location_type in ('voice','stage','external')),
  external_location text check (external_location is null or char_length(external_location) <= 200),
  starts_at timestamptz not null,
  ends_at timestamptz,
  cover_url text,
  status text not null default 'scheduled' check (status in ('scheduled','live','completed','canceled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint scheduled_events_window_check check (ends_at is null or ends_at > starts_at)
);
create index if not exists scheduled_events_server_idx on public.scheduled_events (server_id, starts_at asc);
create index if not exists scheduled_events_channel_idx on public.scheduled_events (channel_id) where channel_id is not null;
create index if not exists scheduled_events_creator_idx on public.scheduled_events (creator_id) where creator_id is not null;

drop trigger if exists scheduled_events_touch_updated on public.scheduled_events;
create trigger scheduled_events_touch_updated
  before update on public.scheduled_events
  for each row execute function private.touch_updated_at();

create table if not exists public.event_rsvps (
  event_id uuid not null references public.scheduled_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'interested' check (status in ('interested','going','not_going')),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index if not exists event_rsvps_user_idx on public.event_rsvps (user_id);

-- ============================================================================
-- 7. SUPPORT TICKETS, WELCOME SETTINGS & AUTO ROLES
-- ============================================================================

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  channel_id uuid references public.channels(id) on delete set null,
  creator_id uuid references public.profiles(id) on delete set null,
  assigned_to uuid references public.profiles(id) on delete set null,
  subject text not null check (char_length(subject) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  category text not null default 'general' check (category in ('general','moderation','technical','report','feedback')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  resolution_note text not null default '' check (char_length(resolution_note) <= 1000),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_server_status_idx on public.support_tickets (server_id, status, created_at desc);
create index if not exists support_tickets_channel_idx on public.support_tickets (channel_id) where channel_id is not null;
create index if not exists support_tickets_creator_idx on public.support_tickets (creator_id) where creator_id is not null;
create index if not exists support_tickets_assigned_idx on public.support_tickets (assigned_to) where assigned_to is not null;

drop trigger if exists support_tickets_touch_updated on public.support_tickets;
create trigger support_tickets_touch_updated
  before update on public.support_tickets
  for each row execute function private.touch_updated_at();

create or replace function private.protect_support_ticket_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_staff boolean;
begin
  if coalesce(current_setting('role', true), '') = 'authenticated' then
    v_is_staff := private.has_server_perm(old.server_id, 8::bigint)
      or private.has_server_perm(old.server_id, 32768::bigint)
      or private.has_server_perm(old.server_id, 8192::bigint);

    if not v_is_staff then
      if new.assigned_to is distinct from old.assigned_to
         or new.priority is distinct from old.priority
         or new.resolution_note is distinct from old.resolution_note
         or new.server_id is distinct from old.server_id
         or new.creator_id is distinct from old.creator_id then
        raise exception 'Only server staff can assign, reprioritize, or resolve tickets' using errcode = '42501';
      end if;
      if new.status is distinct from old.status and new.status <> 'closed' then
        raise exception 'Ticket creators can only close their own ticket' using errcode = '42501';
      end if;
    end if;
  end if;

  if new.status in ('resolved','closed') and old.status not in ('resolved','closed') then
    new.closed_at := coalesce(new.closed_at, now());
  end if;
  return new;
end;
$$;
revoke execute on function private.protect_support_ticket_update() from public, anon, authenticated;

drop trigger if exists support_tickets_protect_trg on public.support_tickets;
create trigger support_tickets_protect_trg
  before update on public.support_tickets
  for each row execute function private.protect_support_ticket_update();

create table if not exists public.welcome_settings (
  server_id uuid primary key references public.servers(id) on delete cascade,
  enabled boolean not null default false,
  channel_id uuid references public.channels(id) on delete set null,
  message_template text not null default 'Welcome to {server}, {user}!' check (char_length(message_template) <= 1000),
  rules_list jsonb not null default '[]'::jsonb,
  send_dm boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists welcome_settings_channel_idx on public.welcome_settings (channel_id) where channel_id is not null;

drop trigger if exists welcome_settings_touch_updated on public.welcome_settings;
create trigger welcome_settings_touch_updated
  before update on public.welcome_settings
  for each row execute function private.touch_updated_at();

create table if not exists public.auto_roles (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete cascade,
  delay_seconds int not null default 0 check (delay_seconds between 0 and 86400),
  created_at timestamptz not null default now(),
  unique (server_id, role_id)
);
create index if not exists auto_roles_server_idx on public.auto_roles (server_id);
create index if not exists auto_roles_role_idx on public.auto_roles (role_id);

drop trigger if exists auto_roles_validate_trg on public.auto_roles;
create trigger auto_roles_validate_trg
  before insert or update of server_id, role_id on public.auto_roles
  for each row execute function private.validate_role_belongs_to_server();

-- Shared optional-channel server validation for tables with nullable channel_id
create or replace function private.validate_optional_channel_belongs_to_server()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.channel_id is not null and not exists (
    select 1 from public.channels c
    where c.id = new.channel_id and c.server_id = new.server_id
  ) then
    raise exception 'Channel does not belong to specified server' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke execute on function private.validate_optional_channel_belongs_to_server() from public, anon, authenticated;

drop trigger if exists scheduled_events_validate_ch_trg on public.scheduled_events;
create trigger scheduled_events_validate_ch_trg
  before insert or update of server_id, channel_id on public.scheduled_events
  for each row execute function private.validate_optional_channel_belongs_to_server();

drop trigger if exists support_tickets_validate_ch_trg on public.support_tickets;
create trigger support_tickets_validate_ch_trg
  before insert or update of server_id, channel_id on public.support_tickets
  for each row execute function private.validate_optional_channel_belongs_to_server();

drop trigger if exists welcome_settings_validate_ch_trg on public.welcome_settings;
create trigger welcome_settings_validate_ch_trg
  before insert or update of server_id, channel_id on public.welcome_settings
  for each row execute function private.validate_optional_channel_belongs_to_server();

-- ============================================================================
-- 8. CONNECTED ACCOUNTS, SERVER FOLDERS & VOICE ROOM PARTICIPANTS
-- ============================================================================

create table if not exists public.connected_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null check (provider in ('youtube','twitch','steam','github')),
  handle text not null check (char_length(handle) between 1 and 80),
  url text check (url is null or (char_length(url) <= 300 and url ~* '^https://')),
  visible boolean not null default true,
  created_at timestamptz not null default now(),
  unique (user_id, provider, handle)
);
create index if not exists connected_accounts_user_idx on public.connected_accounts (user_id);

create table if not exists public.server_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  color text not null default '#5E81AC' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  server_ids uuid[] not null default '{}',
  position int not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists server_folders_user_idx on public.server_folders (user_id, position);

drop trigger if exists server_folders_touch_updated on public.server_folders;
create trigger server_folders_touch_updated
  before update on public.server_folders
  for each row execute function private.touch_updated_at();

create table if not exists public.voice_room_participants (
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  server_id uuid references public.servers(id) on delete cascade,
  muted boolean not null default false,
  deafened boolean not null default false,
  streaming boolean not null default false,
  speaking boolean not null default false,
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create index if not exists voice_room_participants_user_idx on public.voice_room_participants (user_id);
create index if not exists voice_room_participants_server_idx on public.voice_room_participants (server_id) where server_id is not null;

create or replace function private.validate_voice_room_participant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_server uuid;
begin
  select c.server_id into v_server from public.channels c where c.id = new.channel_id;
  if not found then
    raise exception 'Channel not found' using errcode = '23503';
  end if;
  new.server_id := v_server;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function private.validate_voice_room_participant() from public, anon, authenticated;

drop trigger if exists voice_room_participants_validate_trg on public.voice_room_participants;
create trigger voice_room_participants_validate_trg
  before insert or update on public.voice_room_participants
  for each row execute function private.validate_voice_room_participant();

-- ============================================================================
-- 9. SAFE MESSAGE RPCs: forward_message, search_messages_safe, mark_channel_read
-- ============================================================================

create or replace function public.forward_message(
  p_source_message_id uuid,
  p_target_channel_id uuid,
  p_comment text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  v_src public.messages%rowtype;
  v_target_ch public.channels%rowtype;
  v_safe_body text;
  v_comment text := trim(coalesce(p_comment, ''));
  v_content text;
  v_new_id uuid;
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  select * into v_src
  from public.messages
  where id = p_source_message_id and deleted_at is null;

  if not found then
    raise exception 'Source message not found' using errcode = 'P0002';
  end if;

  if not private.can_view_channel(v_src.channel_id, uid) then
    raise exception 'Cannot view source message channel' using errcode = '42501';
  end if;

  select * into v_target_ch
  from public.channels
  where id = p_target_channel_id;

  if not found then
    raise exception 'Target channel not found' using errcode = 'P0002';
  end if;

  if not private.can_send_channel(v_target_ch.id, uid) then
    raise exception 'Missing SEND_MESSAGES permission in target channel' using errcode = '42501';
  end if;

  v_safe_body := coalesce(v_src.content, '');
  if v_target_ch.server_id is not null
     and not private.has_perm(v_target_ch.server_id, v_target_ch.id, 16::bigint, uid) then
    v_safe_body := regexp_replace(v_safe_body, '@(everyone|here)\y', E'@\u200b\\1', 'gi');
    v_comment := regexp_replace(v_comment, '@(everyone|here)\y', E'@\u200b\\1', 'gi');
  end if;

  v_content := left(
    case
      when char_length(v_comment) > 0 then v_comment || E'\n> ' || replace(v_safe_body, E'\n', E'\n> ')
      else E'> ' || replace(v_safe_body, E'\n', E'\n> ')
    end,
    4000
  );

  insert into public.messages (channel_id, author_id, content, attachments, has_spoiler)
  values (v_target_ch.id, uid, v_content, coalesce(v_src.attachments, '[]'::jsonb), v_src.has_spoiler)
  returning id into v_new_id;

  return v_new_id;
end;
$$;
revoke execute on function public.forward_message(uuid, uuid, text) from public, anon;
grant execute on function public.forward_message(uuid, uuid, text) to authenticated;

create or replace function public.search_messages_safe(
  p_query text,
  p_server_id uuid default null,
  p_channel_id uuid default null,
  p_author_id uuid default null,
  p_has_attachments boolean default false,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id uuid,
  channel_id uuid,
  server_id uuid,
  author_id uuid,
  content text,
  attachments jsonb,
  is_pinned boolean,
  has_spoiler boolean,
  created_at timestamptz,
  rank real
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  v_q text := trim(coalesce(p_query, ''));
  v_like text;
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 100));
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_tsq tsquery;
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if char_length(v_q) = 0 and not coalesce(p_has_attachments, false) and p_author_id is null then
    return;
  end if;

  if char_length(v_q) > 0 then
    v_tsq := plainto_tsquery('simple', v_q);
    v_like := '%' || replace(replace(replace(v_q, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%';
  end if;

  return query
  select
    m.id,
    m.channel_id,
    c.server_id,
    m.author_id,
    m.content,
    m.attachments,
    m.is_pinned,
    m.has_spoiler,
    m.created_at,
    case
      when v_tsq is not null then ts_rank(m.search_vec, v_tsq)
      else 1.0::real
    end as rank
  from public.messages m
  join public.channels c on c.id = m.channel_id
  where m.deleted_at is null
    and (p_server_id is null or c.server_id = p_server_id)
    and (p_channel_id is null or m.channel_id = p_channel_id)
    and (p_author_id is null or m.author_id = p_author_id)
    and (not coalesce(p_has_attachments, false) or jsonb_array_length(coalesce(m.attachments, '[]'::jsonb)) > 0)
    -- Strictly enforce VIEW_CHANNEL so private channels and foreign DMs NEVER leak
    and private.can_view_channel(m.channel_id, uid)
    and (
      char_length(v_q) = 0
      or (v_tsq is not null and m.search_vec @@ v_tsq)
      or m.content ilike v_like escape E'\\'
    )
  order by
    case when v_tsq is not null then ts_rank(m.search_vec, v_tsq) else 0 end desc,
    m.created_at desc
  limit v_limit
  offset v_offset;
end;
$$;
revoke execute on function public.search_messages_safe(text, uuid, uuid, uuid, boolean, int, int) from public, anon;
grant execute on function public.search_messages_safe(text, uuid, uuid, uuid, boolean, int, int) to authenticated;

create or replace function public.mark_channel_read(
  p_channel_id uuid,
  p_last_read_message_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  v_msg_id uuid := p_last_read_message_id;
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if not private.can_view_channel(p_channel_id, uid) then
    raise exception 'Cannot access channel' using errcode = '42501';
  end if;

  if v_msg_id is not null and not exists (
    select 1 from public.messages m
    where m.id = v_msg_id and m.channel_id = p_channel_id
  ) then
    raise exception 'Message does not belong to channel' using errcode = '23503';
  end if;

  if v_msg_id is null then
    select m.id into v_msg_id
    from public.messages m
    where m.channel_id = p_channel_id and m.deleted_at is null
    order by m.created_at desc
    limit 1;
  end if;

  insert into public.read_states (user_id, channel_id, last_read_message_id, last_read_at, mention_count)
  values (uid, p_channel_id, v_msg_id, now(), 0)
  on conflict (user_id, channel_id) do update
    set last_read_message_id = coalesce(excluded.last_read_message_id, public.read_states.last_read_message_id),
        last_read_at = now(),
        mention_count = 0;

  return true;
end;
$$;
revoke execute on function public.mark_channel_read(uuid, uuid) from public, anon;
grant execute on function public.mark_channel_read(uuid, uuid) to authenticated;

-- ============================================================================
-- 10. STRICT LEAST-PRIVILEGE GRANTS & RLS ON ALL NEW TABLES
-- ============================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'forum_tags','forum_posts','stage_sessions','stage_participants',
    'automod_rules','server_safety_settings','member_warnings',
    'xp_settings','member_xp','xp_reward_roles',
    'scheduled_events','event_rsvps','support_tickets',
    'welcome_settings','auto_roles','connected_accounts',
    'server_folders','notifications','voice_room_participants'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
end $$;

grant select, insert, update, delete on public.forum_tags to authenticated;
grant select, insert, update, delete on public.forum_posts to authenticated;
grant select, insert, update, delete on public.stage_sessions to authenticated;
grant select, insert, update, delete on public.stage_participants to authenticated;
grant select, insert, update, delete on public.automod_rules to authenticated;
grant select, insert, update on public.server_safety_settings to authenticated;
grant select, insert, update, delete on public.member_warnings to authenticated;
grant select, insert, update on public.xp_settings to authenticated;
-- member_xp is strictly SELECT-only for authenticated (anti-client-forgery!)
grant select on public.member_xp to authenticated;
grant select, insert, update, delete on public.xp_reward_roles to authenticated;
grant select, insert, update, delete on public.scheduled_events to authenticated;
grant select, insert, update, delete on public.event_rsvps to authenticated;
grant select, insert, update, delete on public.support_tickets to authenticated;
grant select, insert, update on public.welcome_settings to authenticated;
grant select, insert, delete on public.auto_roles to authenticated;
grant select, insert, update, delete on public.connected_accounts to authenticated;
grant select, insert, update, delete on public.server_folders to authenticated;
-- notifications cannot be forged by clients (no INSERT grant!)
grant select, update, delete on public.notifications to authenticated;
grant select, insert, update, delete on public.voice_room_participants to authenticated;

-- forum_tags
drop policy if exists "forum_tags_select" on public.forum_tags;
create policy "forum_tags_select" on public.forum_tags for select to authenticated
  using (private.can_view_channel(channel_id));
drop policy if exists "forum_tags_insert" on public.forum_tags;
create policy "forum_tags_insert" on public.forum_tags for insert to authenticated
  with check (private.has_perm(server_id, channel_id, 2048::bigint));
drop policy if exists "forum_tags_update" on public.forum_tags;
create policy "forum_tags_update" on public.forum_tags for update to authenticated
  using (private.has_perm(server_id, channel_id, 2048::bigint))
  with check (private.has_perm(server_id, channel_id, 2048::bigint));
drop policy if exists "forum_tags_delete" on public.forum_tags;
create policy "forum_tags_delete" on public.forum_tags for delete to authenticated
  using (private.has_perm(server_id, channel_id, 2048::bigint));

-- forum_posts
drop policy if exists "forum_posts_select" on public.forum_posts;
create policy "forum_posts_select" on public.forum_posts for select to authenticated
  using (private.can_view_channel(channel_id));
drop policy if exists "forum_posts_insert" on public.forum_posts;
create policy "forum_posts_insert" on public.forum_posts for insert to authenticated
  with check (author_id = (select auth.uid()) and private.can_send_channel(channel_id));
drop policy if exists "forum_posts_update" on public.forum_posts;
create policy "forum_posts_update" on public.forum_posts for update to authenticated
  using (
    (author_id = (select auth.uid()) and not is_locked and private.can_send_channel(channel_id))
    or private.has_perm(server_id, channel_id, 8::bigint)
    or private.has_server_perm(server_id, 2048::bigint)
  )
  with check (
    (author_id = (select auth.uid()) and not is_locked and private.can_send_channel(channel_id))
    or private.has_perm(server_id, channel_id, 8::bigint)
    or private.has_server_perm(server_id, 2048::bigint)
  );
drop policy if exists "forum_posts_delete" on public.forum_posts;
create policy "forum_posts_delete" on public.forum_posts for delete to authenticated
  using (
    author_id = (select auth.uid())
    or private.has_perm(server_id, channel_id, 8::bigint)
    or private.has_server_perm(server_id, 2048::bigint)
  );

-- stage_sessions
drop policy if exists "stage_sessions_select" on public.stage_sessions;
create policy "stage_sessions_select" on public.stage_sessions for select to authenticated
  using (private.can_view_channel(channel_id));
drop policy if exists "stage_sessions_insert" on public.stage_sessions;
create policy "stage_sessions_insert" on public.stage_sessions for insert to authenticated
  with check (
    host_id = (select auth.uid())
    and (
      private.has_perm(server_id, channel_id, 2048::bigint)
      or private.has_perm(server_id, channel_id, 1048576::bigint)
      or private.has_perm(server_id, channel_id, 4194304::bigint)
    )
  );
drop policy if exists "stage_sessions_update" on public.stage_sessions;
create policy "stage_sessions_update" on public.stage_sessions for update to authenticated
  using (
    private.has_perm(server_id, channel_id, 2048::bigint)
    or private.has_perm(server_id, channel_id, 1048576::bigint)
    or private.has_perm(server_id, channel_id, 4194304::bigint)
  )
  with check (
    private.has_perm(server_id, channel_id, 2048::bigint)
    or private.has_perm(server_id, channel_id, 1048576::bigint)
    or private.has_perm(server_id, channel_id, 4194304::bigint)
  );
drop policy if exists "stage_sessions_delete" on public.stage_sessions;
create policy "stage_sessions_delete" on public.stage_sessions for delete to authenticated
  using (
    private.has_perm(server_id, channel_id, 2048::bigint)
    or private.has_perm(server_id, channel_id, 1048576::bigint)
    or private.has_perm(server_id, channel_id, 4194304::bigint)
  );

-- stage_participants
drop policy if exists "stage_participants_select" on public.stage_participants;
create policy "stage_participants_select" on public.stage_participants for select to authenticated
  using (private.can_view_channel(channel_id));
drop policy if exists "stage_participants_insert" on public.stage_participants;
create policy "stage_participants_insert" on public.stage_participants for insert to authenticated
  with check (
    private.can_view_channel(channel_id)
    and (
      (user_id = (select auth.uid()) and role = 'audience')
      or private.has_perm(server_id, channel_id, 2048::bigint)
      or private.has_perm(server_id, channel_id, 1048576::bigint)
      or private.has_perm(server_id, channel_id, 4194304::bigint)
    )
  );
drop policy if exists "stage_participants_update" on public.stage_participants;
create policy "stage_participants_update" on public.stage_participants for update to authenticated
  using (
    user_id = (select auth.uid())
    or private.has_perm(server_id, channel_id, 2048::bigint)
    or private.has_perm(server_id, channel_id, 1048576::bigint)
    or private.has_perm(server_id, channel_id, 4194304::bigint)
  )
  with check (
    user_id = (select auth.uid())
    or private.has_perm(server_id, channel_id, 2048::bigint)
    or private.has_perm(server_id, channel_id, 1048576::bigint)
    or private.has_perm(server_id, channel_id, 4194304::bigint)
  );
drop policy if exists "stage_participants_delete" on public.stage_participants;
create policy "stage_participants_delete" on public.stage_participants for delete to authenticated
  using (
    user_id = (select auth.uid())
    or private.has_perm(server_id, channel_id, 2048::bigint)
    or private.has_perm(server_id, channel_id, 1048576::bigint)
    or private.has_perm(server_id, channel_id, 4194304::bigint)
  );

-- automod_rules
drop policy if exists "automod_rules_select" on public.automod_rules;
create policy "automod_rules_select" on public.automod_rules for select to authenticated
  using (
    private.has_server_perm(server_id, 8192::bigint)
    or private.has_server_perm(server_id, 32768::bigint)
    or private.has_server_perm(server_id, 8::bigint)
  );
drop policy if exists "automod_rules_insert" on public.automod_rules;
create policy "automod_rules_insert" on public.automod_rules for insert to authenticated
  with check (created_by = (select auth.uid()) and private.has_server_perm(server_id, 8192::bigint));
drop policy if exists "automod_rules_update" on public.automod_rules;
create policy "automod_rules_update" on public.automod_rules for update to authenticated
  using (private.has_server_perm(server_id, 8192::bigint))
  with check (private.has_server_perm(server_id, 8192::bigint));
drop policy if exists "automod_rules_delete" on public.automod_rules;
create policy "automod_rules_delete" on public.automod_rules for delete to authenticated
  using (private.has_server_perm(server_id, 8192::bigint));

-- server_safety_settings
drop policy if exists "server_safety_select" on public.server_safety_settings;
create policy "server_safety_select" on public.server_safety_settings for select to authenticated
  using (server_id in (select private.user_server_ids()));
drop policy if exists "server_safety_insert" on public.server_safety_settings;
create policy "server_safety_insert" on public.server_safety_settings for insert to authenticated
  with check (updated_by = (select auth.uid()) and private.has_server_perm(server_id, 8192::bigint));
drop policy if exists "server_safety_update" on public.server_safety_settings;
create policy "server_safety_update" on public.server_safety_settings for update to authenticated
  using (private.has_server_perm(server_id, 8192::bigint))
  with check (updated_by = (select auth.uid()) and private.has_server_perm(server_id, 8192::bigint));

-- member_warnings
drop policy if exists "member_warnings_select" on public.member_warnings;
create policy "member_warnings_select" on public.member_warnings for select to authenticated
  using (
    target_user_id = (select auth.uid())
    or private.has_server_perm(server_id, 1024::bigint)
    or private.has_server_perm(server_id, 32768::bigint)
  );
drop policy if exists "member_warnings_insert" on public.member_warnings;
create policy "member_warnings_insert" on public.member_warnings for insert to authenticated
  with check (
    issuer_id = (select auth.uid())
    and private.can_act_on_member(server_id, target_user_id, 1024::bigint)
  );
drop policy if exists "member_warnings_update" on public.member_warnings;
create policy "member_warnings_update" on public.member_warnings for update to authenticated
  using (
    target_user_id = (select auth.uid())
    or private.can_act_on_member(server_id, target_user_id, 1024::bigint)
  )
  with check (
    target_user_id = (select auth.uid())
    or private.can_act_on_member(server_id, target_user_id, 1024::bigint)
  );
drop policy if exists "member_warnings_delete" on public.member_warnings;
create policy "member_warnings_delete" on public.member_warnings for delete to authenticated
  using (private.can_act_on_member(server_id, target_user_id, 256::bigint));

-- xp_settings
drop policy if exists "xp_settings_select" on public.xp_settings;
create policy "xp_settings_select" on public.xp_settings for select to authenticated
  using (server_id in (select private.user_server_ids()));
drop policy if exists "xp_settings_insert" on public.xp_settings;
create policy "xp_settings_insert" on public.xp_settings for insert to authenticated
  with check (private.has_server_perm(server_id, 8192::bigint));
drop policy if exists "xp_settings_update" on public.xp_settings;
create policy "xp_settings_update" on public.xp_settings for update to authenticated
  using (private.has_server_perm(server_id, 8192::bigint))
  with check (private.has_server_perm(server_id, 8192::bigint));

-- member_xp (SELECT-only; zero client INSERT/UPDATE/DELETE!)
drop policy if exists "member_xp_select" on public.member_xp;
create policy "member_xp_select" on public.member_xp for select to authenticated
  using (server_id in (select private.user_server_ids()));

-- xp_reward_roles
drop policy if exists "xp_reward_roles_select" on public.xp_reward_roles;
create policy "xp_reward_roles_select" on public.xp_reward_roles for select to authenticated
  using (server_id in (select private.user_server_ids()));
drop policy if exists "xp_reward_roles_insert" on public.xp_reward_roles;
create policy "xp_reward_roles_insert" on public.xp_reward_roles for insert to authenticated
  with check (
    exists (
      select 1 from public.roles r
      where r.id = xp_reward_roles.role_id
        and r.server_id = xp_reward_roles.server_id
        and not r.is_default
        and private.can_modify_role(xp_reward_roles.server_id, r.position)
        and private.can_grant_perm_bits(xp_reward_roles.server_id, r.permissions)
    )
  );
drop policy if exists "xp_reward_roles_update" on public.xp_reward_roles;
create policy "xp_reward_roles_update" on public.xp_reward_roles for update to authenticated
  using (private.has_server_perm(server_id, 4096::bigint))
  with check (
    exists (
      select 1 from public.roles r
      where r.id = xp_reward_roles.role_id
        and r.server_id = xp_reward_roles.server_id
        and not r.is_default
        and private.can_modify_role(xp_reward_roles.server_id, r.position)
        and private.can_grant_perm_bits(xp_reward_roles.server_id, r.permissions)
    )
  );
drop policy if exists "xp_reward_roles_delete" on public.xp_reward_roles;
create policy "xp_reward_roles_delete" on public.xp_reward_roles for delete to authenticated
  using (private.has_server_perm(server_id, 4096::bigint));

-- scheduled_events
drop policy if exists "scheduled_events_select" on public.scheduled_events;
create policy "scheduled_events_select" on public.scheduled_events for select to authenticated
  using (
    server_id in (select private.user_server_ids())
    and (channel_id is null or private.can_view_channel(channel_id))
  );
drop policy if exists "scheduled_events_insert" on public.scheduled_events;
create policy "scheduled_events_insert" on public.scheduled_events for insert to authenticated
  with check (
    creator_id = (select auth.uid())
    and (private.has_server_perm(server_id, 8192::bigint) or private.has_server_perm(server_id, 2048::bigint))
  );
drop policy if exists "scheduled_events_update" on public.scheduled_events;
create policy "scheduled_events_update" on public.scheduled_events for update to authenticated
  using (
    creator_id = (select auth.uid())
    or private.has_server_perm(server_id, 8192::bigint)
    or private.has_server_perm(server_id, 2048::bigint)
  )
  with check (
    creator_id = (select auth.uid())
    or private.has_server_perm(server_id, 8192::bigint)
    or private.has_server_perm(server_id, 2048::bigint)
  );
drop policy if exists "scheduled_events_delete" on public.scheduled_events;
create policy "scheduled_events_delete" on public.scheduled_events for delete to authenticated
  using (
    creator_id = (select auth.uid())
    or private.has_server_perm(server_id, 8192::bigint)
    or private.has_server_perm(server_id, 2048::bigint)
  );

-- event_rsvps
drop policy if exists "event_rsvps_select" on public.event_rsvps;
create policy "event_rsvps_select" on public.event_rsvps for select to authenticated
  using (
    exists (
      select 1 from public.scheduled_events e
      where e.id = event_rsvps.event_id
        and e.server_id in (select private.user_server_ids())
        and (e.channel_id is null or private.can_view_channel(e.channel_id))
    )
  );
drop policy if exists "event_rsvps_insert" on public.event_rsvps;
create policy "event_rsvps_insert" on public.event_rsvps for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.scheduled_events e
      where e.id = event_rsvps.event_id
        and e.server_id in (select private.user_server_ids())
        and (e.channel_id is null or private.can_view_channel(e.channel_id))
    )
  );
drop policy if exists "event_rsvps_update" on public.event_rsvps;
create policy "event_rsvps_update" on public.event_rsvps for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists "event_rsvps_delete" on public.event_rsvps;
create policy "event_rsvps_delete" on public.event_rsvps for delete to authenticated
  using (user_id = (select auth.uid()));

-- support_tickets
drop policy if exists "support_tickets_select" on public.support_tickets;
create policy "support_tickets_select" on public.support_tickets for select to authenticated
  using (
    creator_id = (select auth.uid())
    or private.has_server_perm(server_id, 8::bigint)
    or private.has_server_perm(server_id, 32768::bigint)
    or private.has_server_perm(server_id, 8192::bigint)
  );
drop policy if exists "support_tickets_insert" on public.support_tickets;
create policy "support_tickets_insert" on public.support_tickets for insert to authenticated
  with check (
    creator_id = (select auth.uid())
    and server_id in (select private.user_server_ids())
  );
drop policy if exists "support_tickets_update" on public.support_tickets;
create policy "support_tickets_update" on public.support_tickets for update to authenticated
  using (
    creator_id = (select auth.uid())
    or private.has_server_perm(server_id, 8::bigint)
    or private.has_server_perm(server_id, 32768::bigint)
    or private.has_server_perm(server_id, 8192::bigint)
  )
  with check (
    creator_id = (select auth.uid())
    or private.has_server_perm(server_id, 8::bigint)
    or private.has_server_perm(server_id, 32768::bigint)
    or private.has_server_perm(server_id, 8192::bigint)
  );
drop policy if exists "support_tickets_delete" on public.support_tickets;
create policy "support_tickets_delete" on public.support_tickets for delete to authenticated
  using (private.has_server_perm(server_id, 8192::bigint));

-- welcome_settings
drop policy if exists "welcome_settings_select" on public.welcome_settings;
create policy "welcome_settings_select" on public.welcome_settings for select to authenticated
  using (server_id in (select private.user_server_ids()));
drop policy if exists "welcome_settings_insert" on public.welcome_settings;
create policy "welcome_settings_insert" on public.welcome_settings for insert to authenticated
  with check (private.has_server_perm(server_id, 8192::bigint));
drop policy if exists "welcome_settings_update" on public.welcome_settings;
create policy "welcome_settings_update" on public.welcome_settings for update to authenticated
  using (private.has_server_perm(server_id, 8192::bigint))
  with check (private.has_server_perm(server_id, 8192::bigint));

-- auto_roles
drop policy if exists "auto_roles_select" on public.auto_roles;
create policy "auto_roles_select" on public.auto_roles for select to authenticated
  using (server_id in (select private.user_server_ids()));
drop policy if exists "auto_roles_insert" on public.auto_roles;
create policy "auto_roles_insert" on public.auto_roles for insert to authenticated
  with check (
    exists (
      select 1 from public.roles r
      where r.id = auto_roles.role_id
        and r.server_id = auto_roles.server_id
        and not r.is_default
        and private.can_modify_role(auto_roles.server_id, r.position)
        and private.can_grant_perm_bits(auto_roles.server_id, r.permissions)
    )
  );
drop policy if exists "auto_roles_delete" on public.auto_roles;
create policy "auto_roles_delete" on public.auto_roles for delete to authenticated
  using (private.has_server_perm(server_id, 4096::bigint));

-- connected_accounts
drop policy if exists "connected_accounts_select" on public.connected_accounts;
create policy "connected_accounts_select" on public.connected_accounts for select to authenticated
  using (user_id = (select auth.uid()) or visible = true);
drop policy if exists "connected_accounts_insert" on public.connected_accounts;
create policy "connected_accounts_insert" on public.connected_accounts for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "connected_accounts_update" on public.connected_accounts;
create policy "connected_accounts_update" on public.connected_accounts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "connected_accounts_delete" on public.connected_accounts;
create policy "connected_accounts_delete" on public.connected_accounts for delete to authenticated
  using (user_id = (select auth.uid()));

-- server_folders (strictly personal)
drop policy if exists "server_folders_select" on public.server_folders;
create policy "server_folders_select" on public.server_folders for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "server_folders_insert" on public.server_folders;
create policy "server_folders_insert" on public.server_folders for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "server_folders_update" on public.server_folders;
create policy "server_folders_update" on public.server_folders for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "server_folders_delete" on public.server_folders;
create policy "server_folders_delete" on public.server_folders for delete to authenticated
  using (user_id = (select auth.uid()));

-- notifications (strictly isolated to recipient; no client INSERT)
drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "notifications_delete_own" on public.notifications;
create policy "notifications_delete_own" on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()));

-- voice_room_participants
drop policy if exists "voice_room_participants_select" on public.voice_room_participants;
create policy "voice_room_participants_select" on public.voice_room_participants for select to authenticated
  using (private.can_view_channel(channel_id));
drop policy if exists "voice_room_participants_insert" on public.voice_room_participants;
create policy "voice_room_participants_insert" on public.voice_room_participants for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.can_view_channel(channel_id)
    and (server_id is null or private.has_perm(server_id, channel_id, 32::bigint))
  );
drop policy if exists "voice_room_participants_update" on public.voice_room_participants;
create policy "voice_room_participants_update" on public.voice_room_participants for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists "voice_room_participants_delete" on public.voice_room_participants;
create policy "voice_room_participants_delete" on public.voice_room_participants for delete to authenticated
  using (
    user_id = (select auth.uid())
    or (server_id is not null and private.can_act_on_member(server_id, user_id, 8388608::bigint))
  );

-- ============================================================================
-- 11. STORAGE BUCKETS: voice-messages (private, 10 MB) & custom-assets (public, 2 MB)
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('voice-messages', 'voice-messages', false, 10485760, array['audio/webm','audio/ogg','audio/mpeg','audio/wav']),
  ('custom-assets', 'custom-assets', true, 2097152, array['image/webp','image/png','image/gif','audio/webm'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- voice-messages path convention: {channel_id}/{user_id}/{filename}
drop policy if exists "voice_messages_select_member" on storage.objects;
drop policy if exists "voice_messages_insert_member" on storage.objects;
drop policy if exists "voice_messages_delete_own" on storage.objects;

create policy "voice_messages_select_member" on storage.objects for select to authenticated
  using (
    bucket_id = 'voice-messages'
    and private.can_view_channel(private.safe_uuid((storage.foldername(name))[1]))
  );
create policy "voice_messages_insert_member" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'voice-messages'
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and private.can_send_channel(private.safe_uuid((storage.foldername(name))[1]))
  );
drop policy if exists "voice_messages_delete_own" on storage.objects;
create policy "voice_messages_delete_own" on storage.objects for delete to authenticated
  using (
    bucket_id = 'voice-messages'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

-- custom-assets path convention: {server_id}/{filename} (public read via bucket URL)
drop policy if exists "custom_assets_insert_manage" on storage.objects;
drop policy if exists "custom_assets_update_manage" on storage.objects;
drop policy if exists "custom_assets_delete_manage" on storage.objects;

create policy "custom_assets_insert_manage" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'custom-assets'
    and (
      private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 16384::bigint)
      or private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 8192::bigint)
    )
  );
drop policy if exists "custom_assets_update_manage" on storage.objects;
create policy "custom_assets_update_manage" on storage.objects for update to authenticated
  using (
    bucket_id = 'custom-assets'
    and (
      private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 16384::bigint)
      or private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 8192::bigint)
    )
  );
drop policy if exists "custom_assets_delete_manage" on storage.objects;
create policy "custom_assets_delete_manage" on storage.objects for delete to authenticated
  using (
    bucket_id = 'custom-assets'
    and (
      private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 16384::bigint)
      or private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 8192::bigint)
    )
  );

-- ============================================================================
-- 12. ENABLE SUPABASE REALTIME PUBLICATION ON LIVE TABLES
-- ============================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'notifications',
    'forum_posts',
    'stage_sessions',
    'stage_participants',
    'member_xp',
    'member_warnings',
    'scheduled_events',
    'support_tickets',
    'automod_rules',
    'voice_room_participants'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- >>>>>>>>>>>>>>>>>>>> 0014_fix_channels_insert_returning_rls.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord.0 Migration 0014: Fix P0 INSERT ... RETURNING RLS bug on channels & dm_members
-- Root cause caught by SA-22: STABLE SECURITY DEFINER private.can_view_channel(id) queried
-- public.channels against the pre-INSERT snapshot during PostgREST INSERT ... RETURNING,
-- blocking even the Server Owner from creating channels via createChannelRemote().

drop policy if exists "channels_select_visible" on public.channels;
create policy "channels_select_visible" on public.channels
  for select to authenticated
  using (
    (
      server_id is not null
      and private.has_perm(server_id, id, 1::bigint)
    )
    or (
      server_id is null
      and kind in ('dm', 'group_dm')
      and (
        owner_id = (select auth.uid())
        or exists (
          select 1 from public.channel_members cm
          where cm.channel_id = channels.id
            and cm.user_id = (select auth.uid())
        )
      )
    )
    or (
      kind = 'thread'
      and parent_channel_id is not null
      and private.can_view_channel(parent_channel_id)
    )
  );

drop policy if exists "dm_members_select" on public.dm_members;
create policy "dm_members_select" on public.dm_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_dm_member(thread_id)
    or exists (
      select 1 from public.dm_threads t
      where t.id = dm_members.thread_id
        and t.owner_id = (select auth.uid())
    )
  );

-- >>>>>>>>>>>>>>>>>>>> 0015_v104_buckets_realtime_and_announcement_rls.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord.0.4 Migration 0015:
-- 1. Storage buckets: server-icons, server-banners, group-icons (strict image MIME, NO SVG/HTML!)
-- 2. Complete SELECT/INSERT/UPDATE/DELETE storage.objects RLS + block XSS MIME in attachments
-- 3. Announcement channel broadcast-only enforcement in private.can_send_channel()
-- 4. Add member_roles, servers, profiles, server_profiles, channel_permission_overrides to supabase_realtime
-- 5. Server Discover columns (is_public, category) + AFK/System channel metadata + safe join_public_server RPC

-- 1. Server discovery & settings metadata columns
alter table public.servers
  add column if not exists is_public boolean not null default false,
  add column if not exists category text not null default 'Community',
  add column if not exists afk_channel_id uuid references public.channels(id) on delete set null,
  add column if not exists afk_timeout_seconds integer not null default 300,
  add column if not exists system_channel_id uuid references public.channels(id) on delete set null;

create index if not exists idx_servers_public_category on public.servers (is_public, category) where is_public = true;

-- 2. Create missing Storage buckets with strict non-SVG image MIME whitelists
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('server-icons', 'server-icons', true, 5242880, array['image/webp','image/png','image/jpeg','image/gif']),
  ('server-banners', 'server-banners', true, 5242880, array['image/webp','image/png','image/jpeg','image/gif']),
  ('group-icons', 'group-icons', true, 2097152, array['image/webp','image/png','image/jpeg','image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Harden attachments bucket against SVG/HTML/JS XSS uploads via explicit safe policy check
drop policy if exists "attachments_insert_member" on storage.objects;
create policy "attachments_insert_member" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and lower(coalesce(storage.extension(name), '')) not in ('svg', 'svgz', 'html', 'htm', 'xhtml', 'js', 'mjs', 'cjs', 'php', 'exe', 'bat', 'cmd', 'ps1', 'vbs', 'scr')
    and private.can_send_channel(private.safe_uuid((storage.foldername(name))[1]))
  );

-- Explicit SELECT policies on public buckets so upsert checks never hit RLS errors
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='avatars_select_public') then
    create policy "avatars_select_public" on storage.objects for select using (bucket_id = 'avatars');
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='banners_select_public') then
    create policy "banners_select_public" on storage.objects for select using (bucket_id = 'banners');
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='custom_assets_select_public') then
    create policy "custom_assets_select_public" on storage.objects for select using (bucket_id = 'custom-assets');
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='server_icons_select_public') then
    create policy "server_icons_select_public" on storage.objects for select using (bucket_id = 'server-icons');
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='server_banners_select_public') then
    create policy "server_banners_select_public" on storage.objects for select using (bucket_id = 'server-banners');
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='group_icons_select_public') then
    create policy "group_icons_select_public" on storage.objects for select using (bucket_id = 'group-icons');
  end if;
end $$;

-- server-icons & server-banners policies: {server_id}/{filename}, requires MANAGE_SERVER (8192) or Owner
drop policy if exists "server_icons_insert_manage" on storage.objects;
drop policy if exists "server_icons_update_manage" on storage.objects;
drop policy if exists "server_icons_delete_manage" on storage.objects;
create policy "server_icons_insert_manage" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'server-icons'
    and private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 8192::bigint)
  );
create policy "server_icons_update_manage" on storage.objects for update to authenticated
  using (
    bucket_id = 'server-icons'
    and private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 8192::bigint)
  )
  with check (
    bucket_id = 'server-icons'
    and private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 8192::bigint)
  );
drop policy if exists "server_icons_delete_manage" on storage.objects;
create policy "server_icons_delete_manage" on storage.objects for delete to authenticated
  using (
    bucket_id = 'server-icons'
    and private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 8192::bigint)
  );

drop policy if exists "server_banners_insert_manage" on storage.objects;
drop policy if exists "server_banners_update_manage" on storage.objects;
drop policy if exists "server_banners_delete_manage" on storage.objects;
create policy "server_banners_insert_manage" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'server-banners'
    and private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 8192::bigint)
  );
create policy "server_banners_update_manage" on storage.objects for update to authenticated
  using (
    bucket_id = 'server-banners'
    and private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 8192::bigint)
  )
  with check (
    bucket_id = 'server-banners'
    and private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 8192::bigint)
  );
drop policy if exists "server_banners_delete_manage" on storage.objects;
create policy "server_banners_delete_manage" on storage.objects for delete to authenticated
  using (
    bucket_id = 'server-banners'
    and private.has_server_perm(private.safe_uuid((storage.foldername(name))[1]), 8192::bigint)
  );

-- group-icons policies: {channel_id}/{filename}, requires membership in group_dm
drop policy if exists "group_icons_insert_member" on storage.objects;
drop policy if exists "group_icons_update_member" on storage.objects;
drop policy if exists "group_icons_delete_member" on storage.objects;
create policy "group_icons_insert_member" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'group-icons'
    and exists (
      select 1 from public.channel_members cm
      join public.channels c on c.id = cm.channel_id
      where cm.channel_id = private.safe_uuid((storage.foldername(name))[1])
        and cm.user_id = (select auth.uid())
        and c.kind = 'group_dm'
    )
  );
drop policy if exists "group_icons_update_member" on storage.objects;
create policy "group_icons_update_member" on storage.objects for update to authenticated
  using (
    bucket_id = 'group-icons'
    and exists (
      select 1 from public.channel_members cm
      join public.channels c on c.id = cm.channel_id
      where cm.channel_id = private.safe_uuid((storage.foldername(name))[1])
        and cm.user_id = (select auth.uid())
        and c.kind = 'group_dm'
    )
  )
  with check (
    bucket_id = 'group-icons'
    and exists (
      select 1 from public.channel_members cm
      join public.channels c on c.id = cm.channel_id
      where cm.channel_id = private.safe_uuid((storage.foldername(name))[1])
        and cm.user_id = (select auth.uid())
        and c.kind = 'group_dm'
    )
  );
drop policy if exists "group_icons_delete_member" on storage.objects;
create policy "group_icons_delete_member" on storage.objects for delete to authenticated
  using (
    bucket_id = 'group-icons'
    and exists (
      select 1 from public.channel_members cm
      join public.channels c on c.id = cm.channel_id
      where cm.channel_id = private.safe_uuid((storage.foldername(name))[1])
        and cm.user_id = (select auth.uid())
        and c.kind = 'group_dm'
    )
  );

-- Allow group_dm members to update group icon_url cleanly (name still via rename_group_dm)
drop policy if exists "channels_update_authorized" on public.channels;
create policy "channels_update_authorized" on public.channels
  for update to authenticated
  using (
    (server_id is null and kind = 'group_dm' and exists (
      select 1 from public.channel_members cm where cm.channel_id = channels.id and cm.user_id = (select auth.uid())
    ))
    or (server_id is null and owner_id = (select auth.uid()))
    or (server_id is not null and private.has_perm(server_id, id, 2048::bigint))
  )
  with check (
    (server_id is null and kind = 'group_dm' and exists (
      select 1 from public.channel_members cm where cm.channel_id = channels.id and cm.user_id = (select auth.uid())
    ))
    or (server_id is null and owner_id = (select auth.uid()))
    or (server_id is not null and private.has_perm(server_id, id, 2048::bigint))
  );

-- 3. Enforce Announcement channel broadcast-only posting inside Postgres RLS
create or replace function private.can_send_channel(p_channel_id uuid, p_user_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.channels c
    where c.id = p_channel_id
      and (
        (c.server_id is null and exists (
          select 1 from public.channel_members cm
          where cm.channel_id = c.id and cm.user_id = coalesce(p_user_id, (select auth.uid()))
        ) and not exists (
          select 1 from public.channel_members other
          where c.kind = 'dm'
            and other.channel_id = c.id
            and other.user_id <> coalesce(p_user_id, (select auth.uid()))
            and private.is_blocked_between(other.user_id, coalesce(p_user_id, (select auth.uid())))
        ))
        or (
          c.server_id is not null
          and case
            when c.kind = 'announcement' then (
              private.has_perm(c.server_id, c.id, 8::bigint, p_user_id)
              or private.has_perm(c.server_id, c.id, 2048::bigint, p_user_id)
            )
            else private.has_perm(c.server_id, c.id, 2::bigint, p_user_id)
          end
        )
      )
  );
$$;

-- 4. Enable Realtime for member_roles, servers, profiles, server_profiles, channel_permission_overrides
do $$
declare
  tbl text;
begin
  foreach tbl in array array['member_roles', 'servers', 'profiles', 'server_profiles', 'channel_permission_overrides']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception when duplicate_object then
      null;
    end;
  end loop;
end $$;

-- 5. Safe Discover public servers RPC & join RPC (never exposes private servers or lets banned users join)
create or replace function public.discover_public_servers(
  p_query text default '',
  p_category text default ''
)
returns table (
  id uuid,
  name text,
  description text,
  icon_url text,
  banner_url text,
  banner_color text,
  category text,
  member_count bigint,
  already_member boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.id,
    s.name,
    coalesce(s.description, '') as description,
    s.icon_url,
    s.banner_url,
    coalesce(s.banner_color, '#1E2028') as banner_color,
    coalesce(s.category, 'Community') as category,
    (select count(*) from public.server_members sm where sm.server_id = s.id) as member_count,
    exists (
      select 1 from public.server_members sm
      where sm.server_id = s.id and sm.user_id = (select auth.uid())
    ) as already_member
  from public.servers s
  where s.is_public = true
    and (coalesce(trim(p_category), '') = '' or lower(s.category) = lower(trim(p_category)))
    and (
      coalesce(trim(p_query), '') = ''
      or s.name ilike '%' || trim(p_query) || '%'
      or coalesce(s.description, '') ilike '%' || trim(p_query) || '%'
    )
  order by member_count desc, s.created_at desc
  limit 40;
$$;
revoke execute on function public.discover_public_servers(text, text) from public, anon;
grant execute on function public.discover_public_servers(text, text) to authenticated;

create or replace function public.join_public_server(p_server_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  def_role uuid;
begin
  if uid is null then
    raise exception 'Authentication required';
  end if;
  if not exists (select 1 from public.servers s where s.id = p_server_id and s.is_public = true) then
    raise exception 'Server is not publicly discoverable';
  end if;
  if exists (
    select 1 from public.server_bans b
    where b.server_id = p_server_id
      and b.user_id = uid
      and (b.expires_at is null or b.expires_at > now())
  ) then
    raise exception 'You are banned from this server';
  end if;

  insert into public.server_members (server_id, user_id)
  values (p_server_id, uid)
  on conflict (server_id, user_id) do nothing;

  select r.id into def_role
  from public.roles r
  where r.server_id = p_server_id and r.is_default = true
  limit 1;
  if def_role is not null then
    insert into public.member_roles (server_id, user_id, role_id)
    values (p_server_id, uid, def_role)
    on conflict do nothing;
  end if;

  return p_server_id;
end;
$$;
revoke execute on function public.join_public_server(uuid) from public, anon;
grant execute on function public.join_public_server(uuid) to authenticated;

-- >>>>>>>>>>>>>>>>>>>> 0016_security_questions_reset.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord.0.14 — Security Questions for In-App Forgotten Password Reset
-- Answers are bcrypt-hashed via pgcrypto (crypt + gen_salt('bf')) — NEVER stored in plaintext!
-- RLS denies direct table access; strictly accessed via SECURITY DEFINER RPCs.

create extension if not exists pgcrypto;

create table if not exists public.user_security_questions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  question text not null check (char_length(question) between 6 and 160),
  answer_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.user_security_questions enable row level security;

-- Lock down direct reads/writes from anon and authenticated clients
revoke all on public.user_security_questions from anon, authenticated;

-- 1. Authenticated user sets/updates their own security question & answer
create or replace function public.set_security_question(
  p_question text,
  p_answer text
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_q text := trim(coalesce(p_question, ''));
  v_a text := lower(trim(coalesce(p_answer, '')));
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if char_length(v_q) < 6 or char_length(v_q) > 160 then
    raise exception 'Question must be between 6 and 160 characters';
  end if;
  if char_length(v_a) < 2 or char_length(v_a) > 120 then
    raise exception 'Answer must be between 2 and 120 characters';
  end if;

  insert into public.user_security_questions (user_id, question, answer_hash, failed_attempts, locked_until, updated_at)
  values (v_uid, v_q, crypt(v_a, gen_salt('bf', 10)), 0, null, now())
  on conflict (user_id) do update
    set question = excluded.question,
        answer_hash = excluded.answer_hash,
        failed_attempts = 0,
        locked_until = null,
        updated_at = now();

  return true;
end;
$$;

grant execute on function public.set_security_question(text, text) to authenticated;

-- 2. Lookup question text ONLY by email (never exposes answer or hash)
create or replace function public.get_security_question_by_email(
  p_email text
)
returns text
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_question text;
begin
  if v_email = '' then
    return null;
  end if;
  select sq.question into v_question
  from auth.users u
  join public.user_security_questions sq on sq.user_id = u.id
  where lower(u.email) = v_email
  limit 1;
  return v_question;
end;
$$;

grant execute on function public.get_security_question_by_email(text) to anon, authenticated;

-- 3. Verify hashed answer & reset password atomically with lockout rate-limit (5 fails -> 15 min lock)
create or replace function public.reset_password_with_security_answer(
  p_email text,
  p_answer text,
  p_new_password text
)
returns boolean
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_ans text := lower(trim(coalesce(p_answer, '')));
  v_pw text := coalesce(p_new_password, '');
  v_uid uuid;
  v_row public.user_security_questions%rowtype;
begin
  if char_length(v_pw) < 8 then
    raise exception 'New password must be at least 8 characters';
  end if;

  select u.id into v_uid
  from auth.users u
  where lower(u.email) = v_email
  limit 1;

  if v_uid is null then
    raise exception 'No account matches that email or security answer';
  end if;

  select * into v_row
  from public.user_security_questions
  where user_id = v_uid
  for update;

  if not found then
    raise exception 'No security question is configured for this account';
  end if;

  if v_row.locked_until is not null and v_row.locked_until > now() then
    raise exception 'Too many incorrect attempts. Please try again in 15 minutes.';
  end if;

  if crypt(v_ans, v_row.answer_hash) <> v_row.answer_hash then
    update public.user_security_questions
    set failed_attempts = failed_attempts + 1,
        locked_until = case when failed_attempts + 1 >= 5 then now() + interval '15 minutes' else null end
    where user_id = v_uid;
    raise exception 'Incorrect security answer';
  end if;

  -- Answer matched: update password hash & clear lockout counter
  update auth.users
  set encrypted_password = crypt(v_pw, gen_salt('bf')),
      updated_at = now()
  where id = v_uid;

  update public.user_security_questions
  set failed_attempts = 0,
      locked_until = null,
      updated_at = now()
  where user_id = v_uid;

  return true;
end;
$$;

grant execute on function public.reset_password_with_security_answer(text, text, text) to anon, authenticated;

-- >>>>>>>>>>>>>>>>>>>> 0017_signature_features.sql <<<<<<<<<<<<<<<<<<<<
-- 0017_signature_features.sql
-- LiteCord (<YOUR_PROJECT_REF>) — Signature Features Schema:
--   1. public.scheduled_messages (per-user scheduled channel/DM messages)
--   2. public.server_automations (no-code trigger -> action server rules)
--   3. public.dm_e2ee_keys (optional client-side ECDH P-256 public keys for E2EE DMs)

-- 1. SCHEDULED MESSAGES
create table if not exists public.scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 4000),
  scheduled_for timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'canceled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists scheduled_messages_author_due_idx
  on public.scheduled_messages (author_id, status, scheduled_for);

alter table public.scheduled_messages enable row level security;

drop policy if exists "scheduled_select_own" on public.scheduled_messages;
create policy "scheduled_select_own" on public.scheduled_messages
  for select to authenticated
  using (author_id = (select auth.uid()));

drop policy if exists "scheduled_insert_own" on public.scheduled_messages;
create policy "scheduled_insert_own" on public.scheduled_messages
  for insert to authenticated
  with check (author_id = (select auth.uid()));

drop policy if exists "scheduled_update_own" on public.scheduled_messages;
create policy "scheduled_update_own" on public.scheduled_messages
  for update to authenticated
  using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()));

drop policy if exists "scheduled_delete_own" on public.scheduled_messages;
create policy "scheduled_delete_own" on public.scheduled_messages
  for delete to authenticated
  using (author_id = (select auth.uid()));

grant select, insert, update, delete on public.scheduled_messages to authenticated;

-- 2. NO-CODE SERVER AUTOMATIONS
create table if not exists public.server_automations (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 64),
  trigger_type text not null check (trigger_type in ('member_join', 'keyword_match', 'webhook_event')),
  action_type text not null check (action_type in ('welcome_message', 'auto_role', 'warn_delete', 'post_embed')),
  config jsonb not null default '{}'::jsonb,
  enabled boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists server_automations_server_idx
  on public.server_automations (server_id, enabled);

alter table public.server_automations enable row level security;

-- MANAGE_SERVER = 8192
drop policy if exists "automations_select_member" on public.server_automations;
create policy "automations_select_member" on public.server_automations
  for select to authenticated
  using (server_id in (select private.user_server_ids()));

drop policy if exists "automations_insert_manage" on public.server_automations;
create policy "automations_insert_manage" on public.server_automations
  for insert to authenticated
  with check (private.has_perm(server_id, null, 8192));

drop policy if exists "automations_update_manage" on public.server_automations;
create policy "automations_update_manage" on public.server_automations
  for update to authenticated
  using (private.has_perm(server_id, null, 8192))
  with check (private.has_perm(server_id, null, 8192));

drop policy if exists "automations_delete_manage" on public.server_automations;
create policy "automations_delete_manage" on public.server_automations
  for delete to authenticated
  using (private.has_perm(server_id, null, 8192));

grant select, insert, update, delete on public.server_automations to authenticated;

-- 3. OPTIONAL E2EE PRIVATE DM PUBLIC KEYS (ECDH P-256 JWK, private key NEVER leaves client)
create table if not exists public.dm_e2ee_keys (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  public_key_jwk jsonb not null,
  fingerprint text not null check (char_length(fingerprint) between 8 and 128),
  updated_at timestamptz not null default now()
);

alter table public.dm_e2ee_keys enable row level security;

drop policy if exists "e2ee_keys_select_auth" on public.dm_e2ee_keys;
create policy "e2ee_keys_select_auth" on public.dm_e2ee_keys
  for select to authenticated
  using (true);

drop policy if exists "e2ee_keys_upsert_own" on public.dm_e2ee_keys;
create policy "e2ee_keys_upsert_own" on public.dm_e2ee_keys
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "e2ee_keys_update_own" on public.dm_e2ee_keys;
create policy "e2ee_keys_update_own" on public.dm_e2ee_keys
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update on public.dm_e2ee_keys to authenticated;

-- >>>>>>>>>>>>>>>>>>>> 0018_soundboard_mp3_1min.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord.0.24 — Enable MP3 / WAV / M4A / AAC / FLAC / WebM / OGG soundboard clips up to 1 minute (5 MB)

update storage.buckets
set
  file_size_limit = 5242880,
  allowed_mime_types = array[
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/x-wav',
    'audio/wave',
    'audio/mp4',
    'audio/x-m4a',
    'audio/aac',
    'audio/webm',
    'audio/ogg',
    'audio/flac'
  ]
where id = 'soundboard';

update storage.buckets
set
  file_size_limit = 5242880,
  allowed_mime_types = array[
    'image/webp',
    'image/png',
    'image/gif',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/x-wav',
    'audio/wave',
    'audio/mp4',
    'audio/x-m4a',
    'audio/aac',
    'audio/webm',
    'audio/ogg',
    'audio/flac'
  ]
where id = 'custom-assets';

alter table public.soundboard_clips
  drop constraint if exists soundboard_clips_duration_ms_check;

alter table public.soundboard_clips
  add constraint soundboard_clips_duration_ms_check
  check (duration_ms >= 100 and duration_ms <= 60000);

-- >>>>>>>>>>>>>>>>>>>> 0019_phase2_whiteboard_and_suite.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Phase 2 Expansion + Pro Collaborative Whiteboard Studio
-- Strictly targets LiteCord (<YOUR_PROJECT_REF>)
-- Strict owner/member RLS on all new tables + magic-byte/MIME bucket limits

-- 1. Collaborative Whiteboards (multi-board/page per channel or DM)
create table if not exists public.whiteboards (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  server_id uuid references public.servers(id) on delete cascade,
  title text not null default 'Untitled Board' check (char_length(title) between 1 and 80),
  scene_json jsonb not null default '{"objects":[],"background":"dot"}'::jsonb,
  readonly_mode boolean not null default false,
  created_by uuid not null references auth.users(id) on delete cascade,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists whiteboards_channel_idx on public.whiteboards(channel_id, updated_at desc);
alter table public.whiteboards enable row level security;

drop policy if exists "whiteboards_select_member" on public.whiteboards;
create policy "whiteboards_select_member" on public.whiteboards
  for select to authenticated
  using (
    created_by = (select auth.uid())
    or (server_id is not null and server_id in (select private.user_server_ids()))
    or exists (
      select 1 from public.channel_members cm
      where cm.channel_id = whiteboards.channel_id and cm.user_id = (select auth.uid())
    )
  );

drop policy if exists "whiteboards_insert_member" on public.whiteboards;
create policy "whiteboards_insert_member" on public.whiteboards
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      (server_id is not null and server_id in (select private.user_server_ids()))
      or exists (
        select 1 from public.channel_members cm
        where cm.channel_id = whiteboards.channel_id and cm.user_id = (select auth.uid())
      )
    )
  );

drop policy if exists "whiteboards_update_member" on public.whiteboards;
create policy "whiteboards_update_member" on public.whiteboards
  for update to authenticated
  using (
    created_by = (select auth.uid())
    or (
      not readonly_mode
      and (
        (server_id is not null and server_id in (select private.user_server_ids()))
        or exists (
          select 1 from public.channel_members cm
          where cm.channel_id = whiteboards.channel_id and cm.user_id = (select auth.uid())
        )
      )
    )
    or (server_id is not null and private.has_perm(server_id, null, 8192))
  )
  with check (
    created_by = (select auth.uid())
    or (server_id is not null and server_id in (select private.user_server_ids()))
    or exists (
      select 1 from public.channel_members cm
      where cm.channel_id = whiteboards.channel_id and cm.user_id = (select auth.uid())
    )
  );

drop policy if exists "whiteboards_delete_owner_or_mod" on public.whiteboards;
create policy "whiteboards_delete_owner_or_mod" on public.whiteboards
  for delete to authenticated
  using (
    created_by = (select auth.uid())
    or (server_id is not null and private.has_perm(server_id, null, 8192))
  );

-- 2. Saved Messages Vault (strictly private per user!)
create table if not exists public.saved_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  channel_id uuid references public.channels(id) on delete set null,
  message_id uuid references public.messages(id) on delete set null,
  author_name text not null default 'Member' check (char_length(author_name) <= 80),
  item_type text not null default 'message' check (item_type in ('message','code','link','file','image')),
  content text not null default '' check (char_length(content) <= 4000),
  url text check (url is null or char_length(url) <= 2000),
  tags text[] not null default '{}'::text[],
  created_at timestamptz not null default now()
);

create index if not exists saved_messages_user_idx on public.saved_messages(user_id, created_at desc);
alter table public.saved_messages enable row level security;

drop policy if exists "saved_messages_owner_all" on public.saved_messages;
create policy "saved_messages_owner_all" on public.saved_messages
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 3. Guest Invite Links (strictly scoped temporary browser join invites)
create table if not exists public.guest_invites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (char_length(code) between 6 and 24),
  server_id uuid not null references public.servers(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  scope text not null default 'read_voice' check (scope in ('read_only','read_voice')),
  max_uses integer check (max_uses is null or (max_uses >= 1 and max_uses <= 500)),
  uses integer not null default 0 check (uses >= 0),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists guest_invites_server_idx on public.guest_invites(server_id, created_at desc);
alter table public.guest_invites enable row level security;

drop policy if exists "guest_invites_select_member" on public.guest_invites;
create policy "guest_invites_select_member" on public.guest_invites
  for select to authenticated
  using (
    created_by = (select auth.uid())
    or server_id in (select private.user_server_ids())
  );

drop policy if exists "guest_invites_insert_perm" on public.guest_invites;
create policy "guest_invites_insert_perm" on public.guest_invites
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and server_id in (select private.user_server_ids())
    and (
      private.has_perm(server_id, null, 524288)
      or private.has_perm(server_id, null, 8192)
    )
  );

drop policy if exists "guest_invites_update_revoke" on public.guest_invites;
create policy "guest_invites_update_revoke" on public.guest_invites
  for update to authenticated
  using (
    created_by = (select auth.uid())
    or private.has_perm(server_id, null, 8192)
  )
  with check (
    created_by = (select auth.uid())
    or private.has_perm(server_id, null, 8192)
  );

drop policy if exists "guest_invites_delete_owner_or_admin" on public.guest_invites;
create policy "guest_invites_delete_owner_or_admin" on public.guest_invites
  for delete to authenticated
  using (
    created_by = (select auth.uid())
    or private.has_perm(server_id, null, 8192)
  );

-- 4. Focus / Pomodoro Study Room Sessions (per voice channel)
create table if not exists public.pomodoro_sessions (
  channel_id uuid primary key references public.channels(id) on delete cascade,
  phase text not null default 'focus' check (phase in ('focus','break')),
  duration_seconds integer not null default 1500 check (duration_seconds between 60 and 7200),
  break_seconds integer not null default 300 check (break_seconds between 60 and 3600),
  running boolean not null default false,
  ends_at timestamptz,
  remaining_seconds integer not null default 1500 check (remaining_seconds between 0 and 7200),
  started_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.pomodoro_sessions enable row level security;

drop policy if exists "pomodoro_select_auth" on public.pomodoro_sessions;
create policy "pomodoro_select_auth" on public.pomodoro_sessions
  for select to authenticated
  using (
    exists (
      select 1 from public.channels c
      where c.id = pomodoro_sessions.channel_id
        and (
          (c.server_id is not null and c.server_id in (select private.user_server_ids()))
          or exists (
            select 1 from public.channel_members cm
            where cm.channel_id = c.id and cm.user_id = (select auth.uid())
          )
        )
    )
  );

drop policy if exists "pomodoro_upsert_member" on public.pomodoro_sessions;
create policy "pomodoro_upsert_member" on public.pomodoro_sessions
  for all to authenticated
  using (
    exists (
      select 1 from public.channels c
      where c.id = pomodoro_sessions.channel_id
        and (
          (c.server_id is not null and c.server_id in (select private.user_server_ids()))
          or exists (
            select 1 from public.channel_members cm
            where cm.channel_id = c.id and cm.user_id = (select auth.uid())
          )
        )
    )
  )
  with check (
    exists (
      select 1 from public.channels c
      where c.id = pomodoro_sessions.channel_id
        and (
          (c.server_id is not null and c.server_id in (select private.user_server_ids()))
          or exists (
            select 1 from public.channel_members cm
            where cm.channel_id = c.id and cm.user_id = (select auth.uid())
          )
        )
    )
  );

-- 5. Per-Contact Privacy Prefs (strictly owner-only!)
create table if not exists public.contact_privacy_prefs (
  user_id uuid not null references auth.users(id) on delete cascade,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  allow_calls boolean not null default true,
  muted boolean not null default false,
  ignored boolean not null default false,
  vip boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, target_user_id)
);

alter table public.contact_privacy_prefs enable row level security;

drop policy if exists "contact_privacy_owner_all" on public.contact_privacy_prefs;
create policy "contact_privacy_owner_all" on public.contact_privacy_prefs
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 6. Custom Notification Sounds metadata (strictly owner-only!)
create table if not exists public.custom_sounds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  slot text not null check (slot in ('mention','message','ringtone','vc_join','vc_leave')),
  storage_path text not null check (char_length(storage_path) <= 400),
  filename text not null check (char_length(filename) <= 120),
  mime_type text not null check (mime_type in ('audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/ogg','audio/webm')),
  size_bytes integer not null check (size_bytes between 1 and 2097152),
  created_at timestamptz not null default now(),
  unique (user_id, slot)
);

alter table public.custom_sounds enable row level security;

drop policy if exists "custom_sounds_owner_all" on public.custom_sounds;
create policy "custom_sounds_owner_all" on public.custom_sounds
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 7. Temporary / Self-Destructing Messages columns + cleanup RPC
alter table public.channels
  add column if not exists ephemeral_ttl_seconds integer not null default 0
  check (ephemeral_ttl_seconds in (0, 300, 3600, 86400, 604800));

alter table public.messages
  add column if not exists expires_at timestamptz;

create index if not exists messages_expires_at_idx on public.messages(expires_at)
  where expires_at is not null and deleted_at is null;

create or replace function public.purge_expired_ephemeral_messages()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.messages
     set deleted_at = now(), content = '', attachments = '[]'::jsonb
   where expires_at is not null
     and deleted_at is null
     and expires_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function public.purge_expired_ephemeral_messages() to authenticated;

-- 8. Private `custom-sounds` storage bucket (<= 2 MB, strict audio MIME types)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'custom-sounds',
  'custom-sounds',
  false,
  2097152,
  array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/ogg','audio/webm']
)
on conflict (id) do update
  set file_size_limit = 2097152,
      allowed_mime_types = array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/ogg','audio/webm'];

drop policy if exists "custom_sounds_storage_own_select" on storage.objects;
create policy "custom_sounds_storage_own_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'custom-sounds' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "custom_sounds_storage_own_insert" on storage.objects;
create policy "custom_sounds_storage_own_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'custom-sounds' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "custom_sounds_storage_own_delete" on storage.objects;
create policy "custom_sounds_storage_own_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'custom-sounds' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- >>>>>>>>>>>>>>>>>>>> 0020_revoke_anon_purge_ephemeral.sql <<<<<<<<<<<<<<<<<<<<
-- Tighten execute grant on purge_expired_ephemeral_messages so unauthenticated anon cannot call it.
REVOKE EXECUTE ON FUNCTION public.purge_expired_ephemeral_messages() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purge_expired_ephemeral_messages() TO authenticated, service_role;

-- >>>>>>>>>>>>>>>>>>>> 0021_phase3_unique_features.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord Phase 3 Unique Features (v1.2.0)
-- STRICT: Apply ONLY to LiteCord (<YOUR_PROJECT_REF>)

-- 1. Extend channels.kind to allow 'wiki'
ALTER TABLE public.channels DROP CONSTRAINT IF EXISTS channels_kind_check;
ALTER TABLE public.channels ADD CONSTRAINT channels_kind_check
  CHECK (kind = ANY (ARRAY['text'::text, 'voice'::text, 'thread'::text, 'announcement'::text, 'forum'::text, 'stage'::text, 'dm'::text, 'group_dm'::text, 'wiki'::text]));

-- 2. LFG (Looking For Group) Team Lobbies
CREATE TABLE IF NOT EXISTS public.lfg_lobbies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  voice_channel_id uuid REFERENCES public.channels(id) ON DELETE SET NULL,
  creator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  game text NOT NULL CHECK (char_length(game) BETWEEN 1 AND 80),
  mode_rank text NOT NULL DEFAULT '' CHECK (char_length(mode_rank) <= 60),
  region text NOT NULL DEFAULT 'AP-South' CHECK (char_length(region) <= 40),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 280),
  slots_total integer NOT NULL DEFAULT 5 CHECK (slots_total BETWEEN 2 AND 32),
  member_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  status text NOT NULL DEFAULT 'open' CHECK (status = ANY (ARRAY['open'::text, 'full'::text, 'closed'::text, 'expired'::text])),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '4 hours'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lfg_lobbies_channel ON public.lfg_lobbies(channel_id, status, created_at DESC);
ALTER TABLE public.lfg_lobbies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lfg_lobbies_select ON public.lfg_lobbies;
CREATE POLICY lfg_lobbies_select ON public.lfg_lobbies
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.server_members sm WHERE sm.server_id = lfg_lobbies.server_id AND sm.user_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS lfg_lobbies_insert ON public.lfg_lobbies;
CREATE POLICY lfg_lobbies_insert ON public.lfg_lobbies
  FOR INSERT TO authenticated
  WITH CHECK (
    creator_id = (select auth.uid())
    AND EXISTS (SELECT 1 FROM public.server_members sm WHERE sm.server_id = lfg_lobbies.server_id AND sm.user_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS lfg_lobbies_update ON public.lfg_lobbies;
CREATE POLICY lfg_lobbies_update ON public.lfg_lobbies
  FOR UPDATE TO authenticated
  USING (
    creator_id = (select auth.uid())
    OR EXISTS (SELECT 1 FROM public.servers s WHERE s.id = lfg_lobbies.server_id AND s.owner_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS lfg_lobbies_delete ON public.lfg_lobbies;
CREATE POLICY lfg_lobbies_delete ON public.lfg_lobbies
  FOR DELETE TO authenticated
  USING (
    creator_id = (select auth.uid())
    OR EXISTS (SELECT 1 FROM public.servers s WHERE s.id = lfg_lobbies.server_id AND s.owner_id = (select auth.uid()))
  );

-- Atomic concurrency-safe Join / Leave Squad RPCs
CREATE OR REPLACE FUNCTION public.join_lfg_lobby(p_lobby_id uuid)
RETURNS public.lfg_lobbies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.lfg_lobbies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO v_row FROM public.lfg_lobbies WHERE id = p_lobby_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lobby not found'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.server_members WHERE server_id = v_row.server_id AND user_id = v_uid) THEN
    RAISE EXCEPTION 'Not a member of this server';
  END IF;
  IF v_row.expires_at < now() THEN
    UPDATE public.lfg_lobbies SET status = 'expired', updated_at = now() WHERE id = p_lobby_id RETURNING * INTO v_row;
    RETURN v_row;
  END IF;
  IF v_row.status IN ('closed', 'expired') THEN RETURN v_row; END IF;
  IF v_uid = ANY(v_row.member_ids) THEN RETURN v_row; END IF;
  IF coalesce(array_length(v_row.member_ids, 1), 0) >= v_row.slots_total THEN
    UPDATE public.lfg_lobbies SET status = 'full', updated_at = now() WHERE id = p_lobby_id RETURNING * INTO v_row;
    RETURN v_row;
  END IF;
  UPDATE public.lfg_lobbies
  SET member_ids = array_append(member_ids, v_uid),
      status = CASE WHEN coalesce(array_length(member_ids, 1), 0) + 1 >= slots_total THEN 'full' ELSE 'open' END,
      updated_at = now()
  WHERE id = p_lobby_id
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_lfg_lobby(p_lobby_id uuid)
RETURNS public.lfg_lobbies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.lfg_lobbies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO v_row FROM public.lfg_lobbies WHERE id = p_lobby_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lobby not found'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.server_members WHERE server_id = v_row.server_id AND user_id = v_uid) THEN
    RAISE EXCEPTION 'Not a member of this server';
  END IF;
  UPDATE public.lfg_lobbies
  SET member_ids = array_remove(member_ids, v_uid),
      status = CASE WHEN status = 'closed' OR expires_at < now() THEN status ELSE 'open' END,
      updated_at = now()
  WHERE id = p_lobby_id
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.join_lfg_lobby(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_lfg_lobby(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.leave_lfg_lobby(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_lfg_lobby(uuid) TO authenticated;

-- 3. Wiki / Markdown Notes Pages
CREATE TABLE IF NOT EXISTS public.wiki_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.wiki_pages(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  content_md text NOT NULL DEFAULT '' CHECK (char_length(content_md) <= 60000),
  author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_edited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wiki_pages_channel ON public.wiki_pages(channel_id, position, created_at);
ALTER TABLE public.wiki_pages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wiki_pages_select ON public.wiki_pages;
CREATE POLICY wiki_pages_select ON public.wiki_pages
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.server_members sm WHERE sm.server_id = wiki_pages.server_id AND sm.user_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS wiki_pages_write ON public.wiki_pages;
CREATE POLICY wiki_pages_write ON public.wiki_pages
  FOR ALL TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.servers s WHERE s.id = wiki_pages.server_id AND s.owner_id = (select auth.uid()))
    OR author_id = (select auth.uid())
    OR EXISTS (SELECT 1 FROM public.server_members sm WHERE sm.server_id = wiki_pages.server_id AND sm.user_id = (select auth.uid()))
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.server_members sm WHERE sm.server_id = wiki_pages.server_id AND sm.user_id = (select auth.uid()))
  );

-- 4. Event Attendance & Auto Check-In Role
ALTER TABLE public.scheduled_events
  ADD COLUMN IF NOT EXISTS auto_checkin_role_id uuid REFERENCES public.roles(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.event_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.scheduled_events(id) ON DELETE CASCADE,
  server_id uuid NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rsvp_status text NOT NULL DEFAULT 'interested' CHECK (rsvp_status = ANY (ARRAY['interested'::text, 'going'::text, 'not_going'::text, 'checked_in'::text])),
  joined_at timestamptz,
  left_at timestamptz,
  total_seconds integer NOT NULL DEFAULT 0 CHECK (total_seconds >= 0),
  role_assigned boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(event_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_event_attendance_event ON public.event_attendance(event_id);
ALTER TABLE public.event_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS event_attendance_select ON public.event_attendance;
CREATE POLICY event_attendance_select ON public.event_attendance
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.server_members sm WHERE sm.server_id = event_attendance.server_id AND sm.user_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS event_attendance_upsert_self ON public.event_attendance;
CREATE POLICY event_attendance_upsert_self ON public.event_attendance
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (select auth.uid())
    AND EXISTS (SELECT 1 FROM public.server_members sm WHERE sm.server_id = event_attendance.server_id AND sm.user_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS event_attendance_update_self_or_owner ON public.event_attendance;
CREATE POLICY event_attendance_update_self_or_owner ON public.event_attendance
  FOR UPDATE TO authenticated
  USING (
    user_id = (select auth.uid())
    OR EXISTS (SELECT 1 FROM public.servers s WHERE s.id = event_attendance.server_id AND s.owner_id = (select auth.uid()))
  );

-- 5. Server Backups (owner/admin only)
CREATE TABLE IF NOT EXISTS public.server_backups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Blueprint Snapshot' CHECK (char_length(label) BETWEEN 1 AND 80),
  blueprint jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_server_backups_server ON public.server_backups(server_id, created_at DESC);
ALTER TABLE public.server_backups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS server_backups_owner_all ON public.server_backups;
CREATE POLICY server_backups_owner_all ON public.server_backups
  FOR ALL TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.servers s WHERE s.id = server_backups.server_id AND s.owner_id = (select auth.uid()))
  )
  WITH CHECK (
    created_by = (select auth.uid())
    AND EXISTS (SELECT 1 FROM public.servers s WHERE s.id = server_backups.server_id AND s.owner_id = (select auth.uid()))
  );

-- 6. Realtime publication (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'lfg_lobbies'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.lfg_lobbies;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'wiki_pages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.wiki_pages;
  END IF;
END $$;

-- >>>>>>>>>>>>>>>>>>>> 0022_v13_cosmetics.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord.3.0 — Pro Animated Cosmetics & Style Studio
-- STRICT: Apply ONLY to LiteCord (<YOUR_PROJECT_REF>)

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_decoration_id text,
  ADD COLUMN IF NOT EXISTS nameplate_id text,
  ADD COLUMN IF NOT EXISTS profile_effect_id text,
  ADD COLUMN IF NOT EXISTS profile_frame_id text,
  ADD COLUMN IF NOT EXISTS favorite_cosmetics text[] NOT NULL DEFAULT ARRAY[]::text[];

ALTER TABLE public.server_profiles
  ADD COLUMN IF NOT EXISTS avatar_decoration_id text,
  ADD COLUMN IF NOT EXISTS nameplate_id text,
  ADD COLUMN IF NOT EXISTS profile_effect_id text,
  ADD COLUMN IF NOT EXISTS profile_frame_id text;

-- Safe ID format constraints (prevent arbitrary SVG/CSS/XSS injection stored in DB)
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_cosmetic_ids_safe;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_cosmetic_ids_safe CHECK (
  (avatar_decoration_id IS NULL OR avatar_decoration_id ~ '^[a-z0-9-]{2,64}$') AND
  (nameplate_id IS NULL OR nameplate_id ~ '^[a-z0-9-]{2,64}$') AND
  (profile_effect_id IS NULL OR profile_effect_id ~ '^[a-z0-9-]{2,64}$') AND
  (profile_frame_id IS NULL OR profile_frame_id ~ '^[a-z0-9-]{2,64}$') AND
  coalesce(array_length(favorite_cosmetics, 1), 0) <= 200
);

ALTER TABLE public.server_profiles DROP CONSTRAINT IF EXISTS server_profiles_cosmetic_ids_safe;
ALTER TABLE public.server_profiles ADD CONSTRAINT server_profiles_cosmetic_ids_safe CHECK (
  (avatar_decoration_id IS NULL OR avatar_decoration_id ~ '^[a-z0-9-]{2,64}$') AND
  (nameplate_id IS NULL OR nameplate_id ~ '^[a-z0-9-]{2,64}$') AND
  (profile_effect_id IS NULL OR profile_effect_id ~ '^[a-z0-9-]{2,64}$') AND
  (profile_frame_id IS NULL OR profile_frame_id ~ '^[a-z0-9-]{2,64}$')
);

-- >>>>>>>>>>>>>>>>>>>> 0023_cosmetic_gifts.sql <<<<<<<<<<<<<<<<<<<<
-- LiteCord.3.1 — Free Cosmetic Gifts (Friend -> Inbox -> 1-click Equip or Skip)
-- STRICT: Apply ONLY to LiteCord (<YOUR_PROJECT_REF>)

CREATE TABLE IF NOT EXISTS public.cosmetic_gifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cosmetic_id text NOT NULL CHECK (cosmetic_id ~ '^[a-z0-9-]{2,64}$'),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 180),
  status text NOT NULL DEFAULT 'pending' CHECK (status = ANY (ARRAY['pending'::text, 'claimed'::text, 'skipped'::text])),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cosmetic_gifts_recipient ON public.cosmetic_gifts(recipient_id, status, created_at DESC);
ALTER TABLE public.cosmetic_gifts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cosmetic_gifts_select ON public.cosmetic_gifts;
CREATE POLICY cosmetic_gifts_select ON public.cosmetic_gifts
  FOR SELECT TO authenticated
  USING (sender_id = (select auth.uid()) OR recipient_id = (select auth.uid()));

DROP POLICY IF EXISTS cosmetic_gifts_insert ON public.cosmetic_gifts;
CREATE POLICY cosmetic_gifts_insert ON public.cosmetic_gifts
  FOR INSERT TO authenticated
  WITH CHECK (sender_id = (select auth.uid()) AND recipient_id <> (select auth.uid()));

DROP POLICY IF EXISTS cosmetic_gifts_update ON public.cosmetic_gifts;
CREATE POLICY cosmetic_gifts_update ON public.cosmetic_gifts
  FOR UPDATE TO authenticated
  USING (recipient_id = (select auth.uid()))
  WITH CHECK (recipient_id = (select auth.uid()));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'cosmetic_gifts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.cosmetic_gifts;
  END IF;
END $$;

-- >>>>>>>>>>>>>>>>>>>> 0024_recovery_storage_rls.sql <<<<<<<<<<<<<<<<<<<<
-- Recovery migration 0024: fix group_icons RLS (c.name -> objects.name),
-- harden attachments_select_member with safe_uuid(), and add audio/mp4/aac/mp3
-- codecs to voice-messages bucket so MediaRecorder fallbacks never fail upload.

UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac'
]
WHERE id = 'voice-messages';

DROP POLICY IF EXISTS "attachments_select_member" ON storage.objects;
CREATE POLICY "attachments_select_member"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'attachments'
  AND private.can_view_channel(private.safe_uuid((storage.foldername(name))[1]))
);

DROP POLICY IF EXISTS "group_icons_insert_member" ON storage.objects;
CREATE POLICY "group_icons_insert_member"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'group-icons'
  AND EXISTS (
    SELECT 1
    FROM public.channel_members cm
    JOIN public.channels c ON c.id = cm.channel_id
    WHERE cm.channel_id = private.safe_uuid((storage.foldername(objects.name))[1])
      AND cm.user_id = (SELECT auth.uid())
      AND c.kind = 'group_dm'
  )
);

DROP POLICY IF EXISTS "group_icons_update_member" ON storage.objects;
CREATE POLICY "group_icons_update_member"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'group-icons'
  AND EXISTS (
    SELECT 1
    FROM public.channel_members cm
    JOIN public.channels c ON c.id = cm.channel_id
    WHERE cm.channel_id = private.safe_uuid((storage.foldername(objects.name))[1])
      AND cm.user_id = (SELECT auth.uid())
      AND c.kind = 'group_dm'
  )
)
WITH CHECK (
  bucket_id = 'group-icons'
  AND EXISTS (
    SELECT 1
    FROM public.channel_members cm
    JOIN public.channels c ON c.id = cm.channel_id
    WHERE cm.channel_id = private.safe_uuid((storage.foldername(objects.name))[1])
      AND cm.user_id = (SELECT auth.uid())
      AND c.kind = 'group_dm'
  )
);

DROP POLICY IF EXISTS "group_icons_delete_member" ON storage.objects;
CREATE POLICY "group_icons_delete_member"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'group-icons'
  AND EXISTS (
    SELECT 1
    FROM public.channel_members cm
    JOIN public.channels c ON c.id = cm.channel_id
    WHERE cm.channel_id = private.safe_uuid((storage.foldername(objects.name))[1])
      AND cm.user_id = (SELECT auth.uid())
      AND c.kind = 'group_dm'
  )
);

-- >>>>>>>>>>>>>>>>>>>> 0025_soundboard_bucket_and_delete_policy.sql <<<<<<<<<<<<<<<<<<<<
-- Ensure `soundboard` bucket matches SoundboardDrawer.tsx (5 MB / 60s MP3, WAV, M4A, AAC, FLAC, WebM, OGG)
-- and allow owners to delete their own uploaded soundboard clips from storage.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'soundboard',
  'soundboard',
  false,
  5242880,
  array[
    'audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/wave',
    'audio/mp4','audio/x-m4a','audio/aac','audio/flac','audio/x-flac',
    'audio/webm','audio/ogg'
  ]
)
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "soundboard_delete_own" on storage.objects;
create policy "soundboard_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'soundboard' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- >>>>>>>>>>>>>>>>>>>> 0026_redeem_invite_polish.sql <<<<<<<<<<<<<<<<<<<<
-- Case-insensitive invite redemption & avoid consuming an invite use when caller is already a member.
create or replace function public.redeem_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  inv public.server_invites%rowtype;
  v_inserted integer := 0;
begin
  if uid is null then raise exception 'Not authenticated'; end if;

  select * into inv
  from public.server_invites
  where lower(code) = lower(trim(p_code))
  for update;

  if not found then raise exception 'Invite not found'; end if;
  if inv.revoked_at is not null then raise exception 'Invite revoked'; end if;
  if inv.expires_at is not null and inv.expires_at < now() then raise exception 'Invite expired'; end if;
  if exists (
    select 1 from public.server_bans b
    where b.server_id = inv.server_id
      and b.user_id = uid
      and (b.expires_at is null or b.expires_at > now())
  ) then
    raise exception 'Banned from server';
  end if;

  if not exists (
    select 1 from public.server_members m
    where m.server_id = inv.server_id and m.user_id = uid
  ) and inv.max_uses is not null and inv.uses >= inv.max_uses then
    raise exception 'Invite maxed out';
  end if;

  insert into public.server_members (server_id, user_id)
  values (inv.server_id, uid)
  on conflict do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted > 0 then
    update public.server_invites set uses = uses + 1 where code = inv.code;
  end if;
  return inv.server_id;
end;
$$;
revoke execute on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;

-- ============================================================================
-- LITECORD v1.5.0 PLATINUM GOLD MASTER UPGRADE
-- [01] Extensions & Schemas · [02] Badges, Roles & Early Tester Columns
-- [03] Covering FK & Hot-Path Indexes (zero duplicates)
-- [04] Hardened Functions (SET search_path = '') & Auto-Badge Triggers
-- [05] Consolidated InitPlan-Optimized RLS Policies (1 per table/action)
-- [06] Soundboard 5 MB Bucket Sync · [07] Realtime · [08] Explicit Grants
-- ============================================================================

-- [01] Ensure private schema & secure grants
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- [02] Non-destructive column upgrades for Early Tester & Role metadata
ALTER TABLE public.servers
  ADD COLUMN IF NOT EXISTS auto_early_tester_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS auto_early_tester_limit integer NOT NULL DEFAULT 10;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'servers_auto_early_tester_limit_check'
  ) THEN
    ALTER TABLE public.servers
      ADD CONSTRAINT servers_auto_early_tester_limit_check
      CHECK (auto_early_tester_limit >= 0 AND auto_early_tester_limit <= 10000);
  END IF;
END $$;

ALTER TABLE public.roles
  ADD COLUMN IF NOT EXISTS icon_name text,
  ADD COLUMN IF NOT EXISTS is_hoisted boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.badges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid REFERENCES public.servers(id) ON DELETE CASCADE,
  slug text NOT NULL,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 32),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 160),
  icon_name text NOT NULL DEFAULT 'award',
  color_hex text NOT NULL DEFAULT '#3B82F6',
  gradient_to text,
  is_builtin boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.member_badges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  badge_id uuid NOT NULL REFERENCES public.badges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  server_id uuid REFERENCES public.servers(id) ON DELETE CASCADE,
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now()
);

-- Seed 12 curated clean-room built-in SVG badges (idempotent)
INSERT INTO public.badges (server_id, slug, name, description, icon_name, color_hex, gradient_to, is_builtin)
VALUES
  (NULL, 'developer', 'Developer', 'Instance or server creator building on LiteCord.', 'code-2', '#3B82F6', '#6366F1', true),
  (NULL, 'early-tester', 'Early Tester', 'Joined among the first wave of testers on this server.', 'flask-conical', '#10B981', '#06B6D4', true),
  (NULL, 'founder', 'Founder', 'Founding member who helped establish this community.', 'crown', '#F59E0B', '#EF4444', true),
  (NULL, 'moderator', 'Moderator', 'Trusted guardian keeping chats safe and friendly.', 'shield-check', '#0EA5E9', '#3B82F6', true),
  (NULL, 'squad-captain', 'Squad Captain', 'Leads voice lobbies, raids, and team sessions.', 'swords', '#EF4444', '#F97316', true),
  (NULL, 'vip', 'VIP', 'Recognized standout member of the community.', 'sparkles', '#A855F7', '#EC4899', true),
  (NULL, 'bug-hunter', 'Bug Hunter', 'Spotted and reported bugs to keep LiteCord rock-solid.', 'bug', '#22C55E', '#10B981', true),
  (NULL, 'streamer', 'Streamer', 'Regularly shares live gameplay and screen streams.', 'radio', '#EC4899', '#8B5CF6', true),
  (NULL, 'og-member', 'OG Member', 'Been around since the very beginning.', 'flame', '#F97316', '#EAB308', true),
  (NULL, 'creator', 'Creator', 'Contributes art, templates, sounds, or guides.', 'palette', '#14B8A6', '#3B82F6', true),
  (NULL, 'night-owl', 'Night Owl', 'Always active during late-night voice hangouts.', 'moon-star', '#6366F1', '#8B5CF6', true),
  (NULL, 'supporter', 'Supporter', 'Champions free, open-source community communication.', 'heart', '#F43F5E', '#EC4899', true)
ON CONFLICT DO NOTHING;

-- [03] Drop duplicate index & add all covering FK / hot-path indexes
DROP INDEX IF EXISTS public.profiles_friend_code_idx;

CREATE INDEX IF NOT EXISTS contact_privacy_prefs_target_user_idx ON public.contact_privacy_prefs (target_user_id);
CREATE INDEX IF NOT EXISTS cosmetic_gifts_sender_idx ON public.cosmetic_gifts (sender_id);
CREATE INDEX IF NOT EXISTS event_attendance_server_idx ON public.event_attendance (server_id);
CREATE INDEX IF NOT EXISTS event_attendance_user_idx ON public.event_attendance (user_id);
CREATE INDEX IF NOT EXISTS guest_invites_channel_idx ON public.guest_invites (channel_id) WHERE channel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS guest_invites_created_by_idx ON public.guest_invites (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS lfg_lobbies_creator_idx ON public.lfg_lobbies (creator_id);
CREATE INDEX IF NOT EXISTS lfg_lobbies_server_idx ON public.lfg_lobbies (server_id);
CREATE INDEX IF NOT EXISTS lfg_lobbies_voice_channel_idx ON public.lfg_lobbies (voice_channel_id) WHERE voice_channel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS pomodoro_sessions_started_by_idx ON public.pomodoro_sessions (started_by) WHERE started_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS saved_messages_channel_idx ON public.saved_messages (channel_id) WHERE channel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS saved_messages_message_idx ON public.saved_messages (message_id) WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS scheduled_events_auto_checkin_role_idx ON public.scheduled_events (auto_checkin_role_id) WHERE auto_checkin_role_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS scheduled_messages_channel_idx ON public.scheduled_messages (channel_id);
CREATE INDEX IF NOT EXISTS server_automations_created_by_idx ON public.server_automations (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS server_backups_created_by_idx ON public.server_backups (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS servers_afk_channel_idx ON public.servers (afk_channel_id) WHERE afk_channel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS servers_system_channel_idx ON public.servers (system_channel_id) WHERE system_channel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS whiteboards_created_by_idx ON public.whiteboards (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS whiteboards_server_idx ON public.whiteboards (server_id) WHERE server_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS whiteboards_updated_by_idx ON public.whiteboards (updated_by) WHERE updated_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS wiki_pages_author_idx ON public.wiki_pages (author_id) WHERE author_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS wiki_pages_last_edited_by_idx ON public.wiki_pages (last_edited_by) WHERE last_edited_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS wiki_pages_parent_idx ON public.wiki_pages (parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS wiki_pages_server_idx ON public.wiki_pages (server_id);
CREATE INDEX IF NOT EXISTS server_invites_code_lower_idx ON public.server_invites (lower(code));

CREATE UNIQUE INDEX IF NOT EXISTS badges_scope_slug_uidx
  ON public.badges (coalesce(server_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(slug));
CREATE INDEX IF NOT EXISTS badges_server_idx ON public.badges (server_id);
CREATE INDEX IF NOT EXISTS badges_created_by_idx ON public.badges (created_by) WHERE created_by IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS member_badges_unique_uidx
  ON public.member_badges (badge_id, user_id, coalesce(server_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS member_badges_user_server_idx ON public.member_badges (user_id, server_id);
CREATE INDEX IF NOT EXISTS member_badges_badge_idx ON public.member_badges (badge_id);
CREATE INDEX IF NOT EXISTS member_badges_server_idx ON public.member_badges (server_id) WHERE server_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS member_badges_granted_by_idx ON public.member_badges (granted_by) WHERE granted_by IS NOT NULL;

-- [04] Hardened SECURITY DEFINER Triggers & Least-Privilege RPC Grants
DO $$
BEGIN
  IF to_regprocedure('public.set_security_question(text,text)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.set_security_question(text, text) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.set_security_question(text, text) TO authenticated;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION private.grant_developer_badge_on_server_create()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_badge_id uuid;
BEGIN
  SELECT b.id INTO v_badge_id
  FROM public.badges b
  WHERE b.server_id IS NULL AND lower(b.slug) = 'developer'
  LIMIT 1;
  IF v_badge_id IS NOT NULL AND NEW.owner_id IS NOT NULL THEN
    INSERT INTO public.member_badges (badge_id, user_id, server_id, granted_by)
    VALUES (v_badge_id, NEW.owner_id, NEW.id, NEW.owner_id)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.grant_early_tester_badge_on_join()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_enabled boolean;
  v_limit integer;
  v_count integer;
  v_badge_id uuid;
BEGIN
  SELECT s.auto_early_tester_enabled, s.auto_early_tester_limit
    INTO v_enabled, v_limit
  FROM public.servers s
  WHERE s.id = NEW.server_id;
  IF COALESCE(v_enabled, false) AND COALESCE(v_limit, 0) > 0 THEN
    SELECT count(*) INTO v_count
    FROM public.server_members sm
    WHERE sm.server_id = NEW.server_id;
    IF v_count <= v_limit THEN
      SELECT b.id INTO v_badge_id
      FROM public.badges b
      WHERE b.server_id IS NULL AND lower(b.slug) = 'early-tester'
      LIMIT 1;
      IF v_badge_id IS NOT NULL THEN
        INSERT INTO public.member_badges (badge_id, user_id, server_id, granted_by)
        VALUES (v_badge_id, NEW.user_id, NEW.server_id, NULL)
        ON CONFLICT DO NOTHING;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_servers_grant_developer_badge ON public.servers;
CREATE TRIGGER trg_servers_grant_developer_badge
  AFTER INSERT ON public.servers
  FOR EACH ROW
  EXECUTE FUNCTION private.grant_developer_badge_on_server_create();

DROP TRIGGER IF EXISTS trg_server_members_grant_early_tester_badge ON public.server_members;
CREATE TRIGGER trg_server_members_grant_early_tester_badge
  AFTER INSERT ON public.server_members
  FOR EACH ROW
  EXECUTE FUNCTION private.grant_early_tester_badge_on_join();

-- [05] Explicit Deny-All Internal Policies & Consolidated InitPlan RLS
DO $$
BEGIN
  IF to_regclass('private.webhook_rate_buckets') IS NOT NULL THEN
    ALTER TABLE private.webhook_rate_buckets ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS webhook_rate_buckets_deny_client ON private.webhook_rate_buckets;
    CREATE POLICY webhook_rate_buckets_deny_client ON private.webhook_rate_buckets
      FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;
  IF to_regclass('public.user_security_questions') IS NOT NULL THEN
    ALTER TABLE public.user_security_questions ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS user_security_questions_deny_client ON public.user_security_questions;
    CREATE POLICY user_security_questions_deny_client ON public.user_security_questions
      FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;
END $$;

DROP POLICY IF EXISTS pomodoro_select_auth ON public.pomodoro_sessions;
DROP POLICY IF EXISTS pomodoro_upsert_member ON public.pomodoro_sessions;
DROP POLICY IF EXISTS pomodoro_insert_member ON public.pomodoro_sessions;
DROP POLICY IF EXISTS pomodoro_update_member ON public.pomodoro_sessions;
DROP POLICY IF EXISTS pomodoro_delete_member ON public.pomodoro_sessions;
CREATE POLICY pomodoro_select_auth ON public.pomodoro_sessions
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.channels c WHERE c.id = pomodoro_sessions.channel_id AND ((c.server_id IS NOT NULL AND c.server_id IN (SELECT private.user_server_ids())) OR EXISTS (SELECT 1 FROM public.channel_members cm WHERE cm.channel_id = c.id AND cm.user_id = (select auth.uid())))));
CREATE POLICY pomodoro_insert_member ON public.pomodoro_sessions
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.channels c WHERE c.id = pomodoro_sessions.channel_id AND ((c.server_id IS NOT NULL AND c.server_id IN (SELECT private.user_server_ids())) OR EXISTS (SELECT 1 FROM public.channel_members cm WHERE cm.channel_id = c.id AND cm.user_id = (select auth.uid())))));
CREATE POLICY pomodoro_update_member ON public.pomodoro_sessions
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.channels c WHERE c.id = pomodoro_sessions.channel_id AND ((c.server_id IS NOT NULL AND c.server_id IN (SELECT private.user_server_ids())) OR EXISTS (SELECT 1 FROM public.channel_members cm WHERE cm.channel_id = c.id AND cm.user_id = (select auth.uid())))))
  WITH CHECK (EXISTS (SELECT 1 FROM public.channels c WHERE c.id = pomodoro_sessions.channel_id AND ((c.server_id IS NOT NULL AND c.server_id IN (SELECT private.user_server_ids())) OR EXISTS (SELECT 1 FROM public.channel_members cm WHERE cm.channel_id = c.id AND cm.user_id = (select auth.uid())))));
CREATE POLICY pomodoro_delete_member ON public.pomodoro_sessions
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.channels c WHERE c.id = pomodoro_sessions.channel_id AND ((c.server_id IS NOT NULL AND c.server_id IN (SELECT private.user_server_ids())) OR EXISTS (SELECT 1 FROM public.channel_members cm WHERE cm.channel_id = c.id AND cm.user_id = (select auth.uid())))));

DROP POLICY IF EXISTS wiki_pages_select ON public.wiki_pages;
DROP POLICY IF EXISTS wiki_pages_write ON public.wiki_pages;
DROP POLICY IF EXISTS wiki_pages_insert ON public.wiki_pages;
DROP POLICY IF EXISTS wiki_pages_update ON public.wiki_pages;
DROP POLICY IF EXISTS wiki_pages_delete ON public.wiki_pages;
CREATE POLICY wiki_pages_select ON public.wiki_pages
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.server_members sm WHERE sm.server_id = wiki_pages.server_id AND sm.user_id = (select auth.uid())));
CREATE POLICY wiki_pages_insert ON public.wiki_pages
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.server_members sm WHERE sm.server_id = wiki_pages.server_id AND sm.user_id = (select auth.uid())));
CREATE POLICY wiki_pages_update ON public.wiki_pages
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.servers s WHERE s.id = wiki_pages.server_id AND s.owner_id = (select auth.uid())) OR author_id = (select auth.uid()) OR EXISTS (SELECT 1 FROM public.server_members sm WHERE sm.server_id = wiki_pages.server_id AND sm.user_id = (select auth.uid())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.server_members sm WHERE sm.server_id = wiki_pages.server_id AND sm.user_id = (select auth.uid())));
CREATE POLICY wiki_pages_delete ON public.wiki_pages
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.servers s WHERE s.id = wiki_pages.server_id AND s.owner_id = (select auth.uid())) OR author_id = (select auth.uid()) OR private.has_perm(server_id, NULL::uuid, 8192::bigint));

ALTER TABLE public.badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_badges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS badges_select_auth ON public.badges;
DROP POLICY IF EXISTS badges_insert_admin ON public.badges;
DROP POLICY IF EXISTS badges_update_admin ON public.badges;
DROP POLICY IF EXISTS badges_delete_admin ON public.badges;
CREATE POLICY badges_select_auth ON public.badges
  FOR SELECT TO authenticated
  USING (is_builtin = true OR server_id IS NULL OR server_id IN (SELECT private.user_server_ids()));
CREATE POLICY badges_insert_admin ON public.badges
  FOR INSERT TO authenticated
  WITH CHECK (is_builtin = false AND server_id IS NOT NULL AND (EXISTS (SELECT 1 FROM public.servers s WHERE s.id = badges.server_id AND s.owner_id = (select auth.uid())) OR private.has_perm(server_id, NULL::uuid, 8192::bigint)));
CREATE POLICY badges_update_admin ON public.badges
  FOR UPDATE TO authenticated
  USING (is_builtin = false AND server_id IS NOT NULL AND (EXISTS (SELECT 1 FROM public.servers s WHERE s.id = badges.server_id AND s.owner_id = (select auth.uid())) OR private.has_perm(server_id, NULL::uuid, 8192::bigint)))
  WITH CHECK (is_builtin = false AND server_id IS NOT NULL AND (EXISTS (SELECT 1 FROM public.servers s WHERE s.id = badges.server_id AND s.owner_id = (select auth.uid())) OR private.has_perm(server_id, NULL::uuid, 8192::bigint)));
CREATE POLICY badges_delete_admin ON public.badges
  FOR DELETE TO authenticated
  USING (is_builtin = false AND server_id IS NOT NULL AND (EXISTS (SELECT 1 FROM public.servers s WHERE s.id = badges.server_id AND s.owner_id = (select auth.uid())) OR private.has_perm(server_id, NULL::uuid, 8192::bigint)));

DROP POLICY IF EXISTS member_badges_select_auth ON public.member_badges;
DROP POLICY IF EXISTS member_badges_insert_admin ON public.member_badges;
DROP POLICY IF EXISTS member_badges_delete_admin ON public.member_badges;
CREATE POLICY member_badges_select_auth ON public.member_badges
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR server_id IS NULL OR server_id IN (SELECT private.user_server_ids()));
CREATE POLICY member_badges_insert_admin ON public.member_badges
  FOR INSERT TO authenticated
  WITH CHECK (server_id IS NOT NULL AND (EXISTS (SELECT 1 FROM public.servers s WHERE s.id = member_badges.server_id AND s.owner_id = (select auth.uid())) OR private.has_perm(server_id, NULL::uuid, 8192::bigint)));
CREATE POLICY member_badges_delete_admin ON public.member_badges
  FOR DELETE TO authenticated
  USING (server_id IS NOT NULL AND (EXISTS (SELECT 1 FROM public.servers s WHERE s.id = member_badges.server_id AND s.owner_id = (select auth.uid())) OR private.has_perm(server_id, NULL::uuid, 8192::bigint)));

-- [06] Storage Bucket Policy Guarantee (soundboard 5 MB MP3/WAV/M4A/AAC/FLAC/WebM/OGG)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'soundboard', 'soundboard', true, 5242880,
  ARRAY['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/mp4','audio/x-m4a','audio/aac','audio/flac','audio/webm','audio/ogg']
)
ON CONFLICT (id) DO UPDATE SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- [07] Realtime Publications
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'badges') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.badges;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'member_badges') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.member_badges;
    END IF;
  END IF;
END $$;

-- [08] Explicit Schema & Table Grants (prevents 42501 on fresh self-hosted projects)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.badges TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.member_badges TO authenticated;
