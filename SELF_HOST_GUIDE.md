# LiteCord Self-Hosting Guide (100% Free Tier · 5 Minutes)

LiteCord uses a **Bring Your Own Backend (BYOB)** model. You own your database, your messages, your media storage, and your voice rooms — **zero third-party tracking, zero subscriptions, zero ads.**

- **Only ONE person (the Admin)** needs to follow this guide.
- Everyone else (your friends / community) just downloads `LiteCord_1.4.0_x64-setup.exe`, pastes your **1-Click Friend Invite Code**, and joins in **30 seconds**.

> **Security Rule:** LiveKit API keys & secrets **NEVER** go inside the desktop app. They live strictly inside **Supabase Edge Function Secrets** on the server.

---

## Architecture Overview

1. **Supabase (Free Tier):** Auth, Postgres database, Realtime messaging/presence, Storage buckets, and Edge Functions.
2. **LiveKit Cloud (Free Tier):** Real-time WebRTC audio, camera, and free `1080p 60fps` / `Source` screen sharing.
3. **LiteCord Desktop App (Windows 10/11):** Connects straight to your Supabase project using your public Anon Key.

---

## Step 1 — Create a Free Supabase Project

1. Go to [supabase.com](https://supabase.com) and create a free account.
2. Click **New Project**:
   - Name: e.g. `LiteCord-Squad`
   - Region: pick the closest region to your friends (e.g., **Mumbai `ap-south-1`** for South Asia)
   - Save your database password somewhere safe.
3. Once ready, open **Project Settings → API** and copy:
   - **Project URL** (`https://<YOUR_PROJECT_REF>.supabase.co`)
   - **Project Ref** (the 20-character ID in the URL)
   - **`anon` `public` Key** (NEVER copy or share the `service_role` key!)

---

## Step 2 — Run the Complete Database Schema (1 File)

### Option A — Easy Browser Setup (Zero CLI)
1. In your Supabase dashboard, open **SQL Editor → New Query**.
2. Open [`supabase/migrations/0001_litecord_full_schema.sql`](supabase/migrations/0001_litecord_full_schema.sql) from this repository, copy the entire file, and paste it into the SQL Editor.
3. Click **Run**.
   - This creates all tables, enums, indexes, RPC functions, triggers, strict Row Level Security (RLS) policies, Realtime publication tables, and Storage buckets + Storage RLS policies.
   - Contains **zero** personal rows, emails, or secrets.

### Option B — 1-Command Automated Script (Recommended)
Install the [Supabase CLI](https://supabase.com/docs/guides/cli), then run:

**Windows (PowerShell):**
```powershell
.\scripts\setup-backend.ps1
```

**macOS / Linux:**
```bash
chmod +x scripts/setup-backend.sh
./scripts/setup-backend.sh
```

The script interactively prompts for your Supabase Project Ref, public Anon Key, and LiveKit Cloud credentials, then automatically:
1. Links your project (`supabase link`)
2. Pushes the schema (`supabase db push`)
3. Stores LiveKit secrets safely inside Supabase (`supabase secrets set`)
4. Deploys all Edge Functions (`livekit-token`, `livekit-mod`, `webhook`)
5. Prints your ready-to-paste **1-Click Friend Invite Code** (`litecord-cfg:...`)!

---

## Step 3 — Create a Free LiveKit Cloud Project

1. Go to [cloud.livekit.io](https://cloud.livekit.io) and sign up (generous free tier included).
2. Create a new project (choose a region near your users).
3. Open **Settings → Keys** and copy:
   - **WebSocket URL** (`wss://your-project.livekit.cloud`)
   - **API Key**
   - **API Secret**

---

## Step 4 — Deploy Edge Functions & Set LiveKit Secrets

*(Skip this step if you already ran `scripts/setup-backend.ps1` or `.sh`!)*

```bash
supabase login
supabase link --project-ref <YOUR_PROJECT_REF>

supabase secrets set \
  LIVEKIT_URL=wss://your-project.livekit.cloud \
  LIVEKIT_API_KEY=your_api_key \
  LIVEKIT_API_SECRET=your_api_secret

supabase functions deploy livekit-token
supabase functions deploy livekit-mod
supabase functions deploy webhook
```

---

## Step 5 — Connect LiteCord & Share Your 1-Click Friend Code

1. Download and install **`LiteCord_1.4.0_x64-setup.exe`** from [Releases](https://github.com/TahmidMirja/litecord/releases/latest).
2. On first launch, the **Connect Your Own Server** wizard opens automatically.
3. Switch to the **Your Own Supabase** tab, enter:
   - **Server Display Name** (e.g., `Squad HQ`)
   - **Supabase Project URL** (`https://<YOUR_PROJECT_REF>.supabase.co`)
   - **Supabase Public Anon Key**
4. Click **Test Connection** → verify green latency badge → click **Save & Connect**.
5. Sign up and create your account!
6. Open **Settings → My Account → Copy 1-Click Friend Invite Code** (or copy it from the Login screen footer).
7. Send that single `litecord-cfg:...` string to your friends!
   - It contains **ONLY** `{ name, supabaseUrl, supabaseAnonKey }` — safe to share with invited members, **zero** LiveKit keys or admin secrets inside.

---

## Step 6 — Optional: Supabase Auth Settings

- Under **Authentication → URL Configuration**:
  - Set Site URL to `litecord://auth/callback` (or your web redirect URL).
- Under **Authentication → Providers → Email**:
  - Keep **Confirm Email** ON for public servers, or toggle it OFF for tiny private friend groups if you don't want email verification links.
- Under **Database → Replication**:
  - Confirm `messages`, `message_reactions`, `direct_messages`, `channels`, `voice_states`, and `friendships` appear under `supabase_realtime` (the SQL file configures this automatically).

---

## Local LAN Mode (Zero Internet) & Windows Firewall

LiteCord's **Local LAN Mode** lets two PCs on the same Wi-Fi or mobile hotspot chat and transfer files (up to `25 MB`, sanitized filenames, **4-digit pairing PIN + explicit Allow/Decline gate**) with **zero internet and zero Supabase backend**.

If nearby PCs don't appear automatically on Windows:
1. Open **Windows Security → Firewall & network protection → Allow an app through firewall**.
2. Make sure **LiteCord** is checked for **Private** networks.
3. Default LAN ports used only when you explicitly turn LAN Mode **ON**:
   - **UDP `47891`** (local subnet discovery beacon)
   - **TCP `47892`** (paired chat & binary file transfer)
4. Or type your friend's local IP (e.g. `192.168.1.25`) directly in the LAN modal.

---

## Troubleshooting

| Issue | Fix |
|---|---|
| `Test Connection` returns timeout / unreachable | Verify URL starts with `https://` and has no `/rest/v1` suffix. Check that your Supabase project isn't paused (free tier pauses after 7 days of zero activity). |
| `SECURITY BLOCK: service_role key` | You pasted the secret `service_role` key instead of the public `anon` key. Copy the **`anon` `public`** key from Project Settings → API. |
| Voice call fails with `Could not obtain LiveKit room token` | Make sure `livekit-token` Edge Function is deployed AND `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` are set in Supabase Edge Function Secrets. |
| Invite code rejected | Make sure the full `litecord-cfg:...` string was copied without missing trailing characters. |
| Want to switch servers | Go to **Settings → My Account → Switch / Disconnect Server** (or click `Switch Server` in the Login footer). |
| Need zero-server mode | On the first-run wizard click **Offline / Local LAN → Continue Offline / LAN Mode**. |

---

*Built by **Tahmid Mirja** · Founder of Orix Automation · Made in Bangladesh · MIT License*
