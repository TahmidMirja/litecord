# LiteCord v1.5.0 — Visual Self-Host & Local LAN Guide (2026/2027 Edition)

> **Never used Supabase or LiveKit before?** No problem! Every single click, button, and command below matches the **current 2026/2027 Supabase Dashboard** (`Connect` button, `sb_publishable_...` Publishable keys, `CONFIGURATION → API Keys`, `INTEGRATIONS → Data API`) and **LiveKit Cloud Dashboard**.

<div align="center">
  <img src="docs/media/setup-walkthrough-preview.gif" alt="LiteCord — 60-Second Setup Walkthrough Preview" width="760" />
  <br />
  <sub>
    <a href="https://github.com/TahmidMirja/litecord/releases/download/v1.5.0/LiteCord-v1.4.1-Setup-Walkthrough.mp4"><strong>▶ Watch Full 60s Setup Walkthrough Video (1080p60 MP4)</strong></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/TahmidMirja/litecord/releases/latest/download/LiteCord_1.5.0_x64-setup.exe"><strong>Download LiteCord_1.5.0_x64-setup.exe</strong></a>
  </sub>
</div>

---

## Quick Path Selector (Pick Your Situation)

| Who are you? | Time needed | Internet required? | Follow |
|---|---:|---|---|
| **Group Admin** (host your own free private LiteCord) | **~5 minutes** | Yes (once) | **[Part A](#part-a--group-admin-setup-5-minutes-100-free-tier)** |
| **Friend Joining** (got an invite code from your admin) | **~30 seconds** | Yes | **[Part B](#part-b--friends-joining-your-squad-30-seconds-zero-coding)** |
| **Same Home / Office / Wi-Fi / Hotspot** (LAN party, family, roommates) | **~10 seconds** | **NO (0 internet!)** | **[Part C](#part-c--home--office--same-router-local-lan-mode-10-seconds-zero-internet)** |
| **Solo Offline** (notes, whiteboard, mini-games) | **Instant** | **NO (0 internet!)** | **[Part D](#part-d--offline-power-tools--where-local-data-is-saved)** |

---

## Part A — Group Admin Setup (5 Minutes, 100% Free Tier)

You only do this **once**. After setup, you own a full private LiteCord instance with **unlimited servers, channels, roles, 122 free cosmetics, accounts, voice, video, and 1080p60 screen sharing**.

### Step 1 — Download & Install LiteCord
1. Open **[GitHub Releases → Latest](https://github.com/TahmidMirja/litecord/releases/latest)**.
2. Click **`LiteCord_1.5.0_x64-setup.exe`** (`~5.7 MiB`) to download.
3. Run the installer.
   - *If Windows SmartScreen pops up:* click **`More info`** → **`Run anyway`**. *(Standard for new indie open-source executables without a paid code-signing certificate.)*

### Step 2 — Create a Free Supabase Project (~60 seconds)
1. Go to **[supabase.com](https://supabase.com)** and click **`Start your project`**.
2. Click **`Continue with GitHub`** to sign in (free — no credit card required).
3. Click **`New Project`**.
4. Choose your Organization, type a **Project Name** (e.g. `my-squad-litecord`), enter a strong **Database Password** (save it somewhere safe), and pick the **nearest Region** (lowest ping!).
5. Click **`Create new project`** and wait ~60 seconds until the dashboard finishes provisioning.

### Step 3 — Run the 1-Click Database Schema
1. In the left sidebar of Supabase, click **`SQL Editor`**.
2. Click **`+ New query`**.
3. Open **[`supabase/migrations/0001_litecord_full_schema.sql`](supabase/migrations/0001_litecord_full_schema.sql)** on GitHub and click **`Copy raw file`** (top-right of the file viewer).
4. Paste everything into the Supabase SQL Editor and click **`Run`** (green button).
5. Wait a few seconds until you see **`Success. No rows returned`**. *(All 67 tables, RLS security policies, Realtime sync, and Storage buckets — including the 5 MB `soundboard` bucket — are now created! The script is 100% idempotent, so it is safe to run again if needed.)*

<p align="center">
  <img src="docs/media/guide/step1-supabase-sql.png" alt="Annotated guide: Run 0001_litecord_full_schema.sql in Supabase SQL Editor" width="100%" />
</p>

### Step 4 — Find Your Project URL & Publishable Key (2026/2027 Supabase UI)

> **Supabase retired the old `Settings → API` page.** Legacy `anon` / `service_role` JWT keys are also being retired in early 2027 in favor of **`sb_publishable_...`** and **`sb_secret_...`** keys. LiteCord natively supports **both** `sb_publishable_...` and legacy `anon` keys!

**Fastest Way (gets BOTH values in 1 place):**
1. In the **top navigation bar** (next to your project name / `main PRODUCTION`), click the **`Connect`** button.
2. Select **`App Frameworks`** (`React` / `Vite`).
3. Copy your **`Project URL`** (`https://<project-ref>.supabase.co`) and your **`Publishable key`** (`sb_publishable_...`).

**Manual Settings Way:**
- **Publishable Key:** Left sidebar → **`Project Settings`** (gear icon) → **`CONFIGURATION`** → **`API Keys`** → copy **`Publishable key` (`default`)** starting with `sb_publishable_...`. *(Older projects can also click **`View legacy API keys`** if you need a legacy `anon` JWT.)*
- **Project URL:** Left sidebar → **`Project Settings`** (gear icon) → **`INTEGRATIONS`** → **`Data API`** → copy **`Project URL`** (`https://<project-ref>.supabase.co`).

> **What is safe vs. forbidden?**
> - **SAFE for LiteCord:** `Project URL` (`https://xxx.supabase.co`) + `Publishable key` (`sb_publishable_...`) *(or legacy `anon` JWT)*
> - **NEVER paste in LiteCord:** `Secret keys` (`sb_secret_...`) or legacy `service_role` key — LiteCord automatically detects and blocks both!
> - **Supabase Edge Function Secrets ONLY:** `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`

<p align="center">
  <img src="docs/media/guide/step2-supabase-api-keys.png" alt="2026/2027 Supabase Dashboard: Connect button, CONFIGURATION -> API Keys (sb_publishable_...), INTEGRATIONS -> Data API (Project URL), and red X on sb_secret_..." width="100%" />
</p>

### Step 5 — Add Free LiveKit Cloud (Voice, Video & 1080p60 Screen Share)
1. Go to **[cloud.livekit.io](https://cloud.livekit.io)** and create a free account.
2. Click **`Create Project`** (pick a friendly name like `litecord-voice`).
3. In the left sidebar, click **`Settings`** → **`Keys`** → **`Add New Key`**.
4. Copy these 3 values (they go into **Supabase Edge Function Secrets ONLY**, never into the desktop `.exe`!):
   - **`WebSocket URL`** (`wss://your-app.livekit.cloud`)
   - **`API Key`**
   - **`API Secret`**

### Step 6 — Deploy Edge Functions (1 Command — or Dashboard Fallback)

**Option 1 — 1-Command Automated Setup (Recommended):**
Clone or download this repository, open a terminal inside the folder, and run:

- **Windows (PowerShell):**
  ```powershell
  .\scripts\setup-backend.ps1
  ```
- **macOS / Linux (Bash):**
  ```bash
  bash scripts/setup-backend.sh
  ```

The script links your Supabase project, pushes the schema, sets `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` securely, deploys all 3 Edge Functions (`livekit-token`, `livekit-mod`, and `webhook --no-verify-jwt`), and **prints your ready-to-paste 1-Click Friend Invite Code**!

**Option 2 — Manual Fallback:**
1. In Supabase Dashboard left sidebar, click **`Edge Functions`** → **`Secrets`**.
2. Add `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET`, then click **`Save`**.
3. Deploy all 3 functions via Supabase CLI:
   ```bash
   supabase functions deploy livekit-token
   supabase functions deploy livekit-mod
   supabase functions deploy webhook --no-verify-jwt
   ```

<p align="center">
  <img src="docs/media/guide/step3-livekit-secrets.png" alt="Annotated diagram: LiveKit Cloud keys go into Supabase Edge Function Secrets" width="100%" />
</p>

### Step 7 — Connect LiteCord & Create Your Admin Account
1. Launch **LiteCord**.
2. Click the **`Your Own Supabase`** tab.
3. Fill in:
   - **Server Display Name** (e.g. `Squad HQ`)
   - **Supabase Project URL** (from Step 4)
   - **Supabase Publishable Key (or Legacy Anon Key)** — paste your `sb_publishable_...` key!
4. Click **`Test Connection`** — look for the green **`Connected (XX ms)!`** confirmation. *(LiteCord sends the key via the `apikey` header so both modern `sb_publishable_...` keys and legacy `anon` JWTs work cleanly.)*
5. Click **`Save & Connect`** → **Sign Up** with your email, display name, and `@username`!

*Need a quick refresher without leaving the app? Click **`SELF_HOST_GUIDE.md`** right inside LiteCord to open the interactive **4-Tab In-App Visual Setup Guide**.*

<p align="center">
  <img src="docs/media/guide/step4-litecord-connect.png" alt="Real screenshot: LiteCord Server Setup Wizard with Supabase Publishable Key (or Legacy Anon Key)" width="100%" />
</p>

### Step 8 — Invite Your Friends in 1 Click (Plain or Password-Locked!)
1. Inside LiteCord, open **`Settings`** (gear icon bottom-left) → **`My Account`** → **`Server Connection`**.
2. Choose how to share your backend:
   - **Standard Squad Invite (`litecord-cfg:...`):** Click **`Copy 1-Click Friend Invite Code`** so friends paste once and connect instantly.
   - **Personal Encrypted Backup (`litecord-locked:...`):** Toggle **`Protect with Passphrase`**, enter a passphrase (min 4 chars), and click **`Copy Password-Locked Code`**. Encrypted with **AES-GCM-256 + PBKDF2 (100,000 iterations)** so you can safely unlock your private instance on any PC without exposing your URL or key!
3. After friends sign in, send them an **in-app server invite link** (`litecord://invite/CODE` or right-click server → **Invite People**) so they join your community channel directly.

---

## Part B — Friends Joining Your Squad (30 Seconds, Zero Coding)

1. Download and install **[`LiteCord_1.5.0_x64-setup.exe`](https://github.com/TahmidMirja/litecord/releases/latest/download/LiteCord_1.5.0_x64-setup.exe)**. *(If SmartScreen shows, click `More info` → `Run anyway`.)*
2. Leave LiteCord on the **`Friend Invite Code`** tab and paste the code your admin sent you:
   - Plain `litecord-cfg:...` codes show a green server preview instantly.
   - Password-locked `litecord-locked:...` codes **automatically reveal a Passphrase input box** — type the passphrase to unlock in memory.
3. Click **`Connect to Server`** (or **`Unlock & Connect`**) → **Sign Up** → accept your friend’s server invite code and jump right into voice, video & chat!

<p align="center">
  <img src="docs/media/guide/step5-friend-invite-code.png" alt="Real screenshot: Paste Friend Invite Code or unlock a password-locked AES-GCM-256 code" width="100%" />
</p>

---

## Part C — Home / Office / Same-Router Local LAN Mode (10 Seconds, Zero Internet)

Perfect for families, roommates, classrooms, or LAN parties on the **same Wi-Fi router or mobile hotspot** — **no Supabase account and no internet required!**

1. Open LiteCord → click the **`Offline / Local LAN`** tab → click **`Continue Offline / LAN Mode`** → click **`Local LAN Mode`**.
2. Click **`Enable LAN`** on both PCs.
3. **First time on Windows Defender Firewall:** check **`Private networks`** and click **`Allow access`**. *(Windows blocks local PC-to-PC discovery until you allow it once on your private Wi-Fi.)*
4. Wait ~2 seconds for nearby PCs to appear automatically under **`Nearby LiteCord PCs`** — **OR** if your router isolates Wi-Fi clients (AP Isolation), click **`Copy Local IP`** (e.g. `192.168.1.14:47892`) on PC 2 and paste it into **`Direct IP`** on PC 1.
5. Type the other PC’s **4-digit pairing PIN** and click **`Pair`**. The other person sees a prompt with **`Decline` (LEFT)** and **`Allow` (RIGHT)** — click **`Allow`**. A cryptographically random **256-bit per-peer session token** is automatically exchanged so both PCs can chat and send files two-way up to **25 MB**!
6. Click **`Open Saved Files Folder`** at the bottom-right anytime to view received files safely inside your app-data `lan_drops/` directory (all filenames strictly sanitized — zero path traversal!).

<p align="center">
  <img src="docs/media/guide/step6-local-lan-mode.png" alt="Real screenshot: LiteCord Local LAN Mode with Local IP, 4-digit PIN, Decline/Allow gate, and Open Saved Files Folder" width="100%" />
</p>

---

## Part D — Offline Power Tools & Where Local Data Is Saved

Everything below works smoothly with **`navigator.onLine === false`** and **no server configured**:

| Offline Tool | What works without internet | Where it persists |
|---|---|---|
| **Offline Scratchpad Notes** | Create/delete notes, English + বাংলা Markdown, interactive checklists, Send to Chat when back online | `localStorage` (`lc.offlineScratchpad.v1`) |
| **Whiteboard Studio** | Pen, shapes, sticky notes, smart arrows, mind maps, Export **PNG (1x/2x)**, **Safe SVG**, **JSON** & Import JSON | Auto-saved locally (`lc.wb.offline.*`) + synced to Supabase on reconnect |
| **Offline Message Outbox** | Queued messages show **`Queued (Offline)`** with inline **`Edit`** and **`Cancel`** buttons, auto-sent FIFO on reconnect | Async Rust SQLite (`cache.db` → `offline_outbox`) |
| **Keep Available Offline** | Right-click chat images/audio/files to pin locally (up to 15 MB each) with an **`Offline`** badge | Rust `MediaCache` directory inside app-data |
| **Offline Voice Memo Queue** | Record voice memos offline and queue them automatically; auto-uploads & posts on reconnect | Rust `MediaCache` + local draft index |
| **Offline Mini-Games** | Typing Test (EN/BN), 2048 w/ Undo, Tic-Tac-Toe vs smart AI | Persistent high scores (`lc.offlineGameScores.v1`) |
| **Online-Only Features** | Voice transcription (`SpeechRecognition`), Live Captions, cloud calls | Calm `"Requires internet"` tooltip — zero crashes or error spam |

---

## Part E — Troubleshooting Cheat Sheet

| Symptom | Exact Fix |
|---|---|
| **I can't find "Settings → API" in Supabase!** | Supabase retired that page. Click **`Connect`** in the top bar (or go to **`Project Settings → CONFIGURATION → API Keys`** for `sb_publishable_...` and **`INTEGRATIONS → Data API`** for `Project URL`). |
| **`"That is a Secret / service_role key!"` error** | You pasted an `sb_secret_...` or legacy `service_role` key. Copy the **`Publishable key` (`sb_publishable_...`)** instead! |
| **Friend doesn’t appear in Local LAN Mode** | Ensure both PCs are on the same Wi-Fi/hotspot, click **Allow access** for Private networks in Windows Firewall, or click **Copy Local IP** and use **Direct IP** connect. |
| **Voice call or 1080p60 screen share fails** | Confirm `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` are set in Supabase **Edge Functions → Secrets** and run: `supabase functions deploy livekit-token && supabase functions deploy livekit-mod && supabase functions deploy webhook --no-verify-jwt`. |
| **External webhook returns HTTP 401** | Re-deploy `webhook` with `--no-verify-jwt` (`supabase/config.toml` already sets `verify_jwt = false`). |
| **Switching between my server and a friend’s server** | Use the **Saved Servers Quick-Switch** list in **Settings → My Account → Server Connection** (or inside the Server Setup Wizard). Old sessions & SQLite cache clear automatically on switch. |
| **Test Connection times out (7s)** | Check internet connection, ensure the URL starts with `https://`, and verify your free Supabase project is not paused. |

---

## Security & Open-Source Guarantee

- **Zero personal backend baked in** (`EXE_PERSONAL_REF_COUNT=0`, `DIST_PERSONAL_LEAKS=0`).
- **Zero secrets in the desktop app** — LiveKit keys stay strictly inside Supabase Edge Function Secrets; `sb_secret_` / `service_role` keys are hard-blocked.
- **Zero paywalls forever** — MIT Licensed, built in Bangladesh 🇧🇩.
