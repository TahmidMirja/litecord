<div align="center">
  <img src="docs/media/hero-banner.svg" alt="LiteCord v1.5.0 — Calm, ultra-light, open-source voice, video & chat" width="100%" />

  <p align="center">
    <a href="https://github.com/TahmidMirja/litecord/releases/latest"><img src="https://img.shields.io/github/v/release/TahmidMirja/litecord?label=Release&color=4F7DF3&style=flat-square" alt="Latest Release" /></a>
    <img src="https://img.shields.io/badge/Installer-~5.7%20MiB-23A559?style=flat-square" alt="Installer Size" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-93B4FF?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Tauri%20v2-Rust-E5A030?style=flat-square" alt="Tauri v2 + Rust" />
    <img src="https://img.shields.io/badge/React%2019-TypeScript-61DAFB?style=flat-square" alt="React + TypeScript" />
    <img src="https://img.shields.io/badge/npm%20audit-0%20vulns-23A559?style=flat-square" alt="0 Vulnerabilities" />
    <img src="https://img.shields.io/badge/Perks-100%25%20Free%20Forever-4ADE80?style=flat-square" alt="100% Free Forever" />
  </p>

  <p align="center">
    <strong>Download for Windows 10/11:</strong>
    <a href="https://github.com/TahmidMirja/litecord/releases/latest/download/LiteCord_1.5.0_x64-setup.exe"><strong>LiteCord_1.5.0_x64-setup.exe</strong></a>
    &nbsp;·&nbsp;
    <a href="FEATURES.md"><strong>All Features (v1.5.0)</strong></a>
    &nbsp;·&nbsp;
    <a href="SELF_HOST_GUIDE.md"><strong>Visual Self-Host &amp; LAN Guide</strong></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/TahmidMirja/litecord/releases/download/v1.5.0/LiteCord-v1.4.1-Setup-Walkthrough.mp4"><strong>60s Setup Walkthrough</strong></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/TahmidMirja/litecord/releases/download/v1.5.0/LiteCord-v1.4.0-Intro.mp4"><strong>Full HD Intro Video</strong></a>
  </p>
</div>

---

## Set Up in 5 Minutes (or Offline in 10 Seconds)

<div align="center">
  <img src="docs/media/setup-walkthrough-preview.gif" alt="LiteCord v1.5.0 — 60-Second Animated Setup Walkthrough" width="760" />
  <br />
  <sub>
    <a href="https://github.com/TahmidMirja/litecord/releases/download/v1.5.0/LiteCord-v1.4.1-Setup-Walkthrough.mp4">▶ Watch Full 60s Setup Walkthrough (1080p60 MP4)</a>
    &nbsp;·&nbsp;
    <a href="SELF_HOST_GUIDE.md">Open Zero-Confusion Visual Guide (2026/2027 Supabase UI) →</a>
  </sub>
</div>

<br />

## See LiteCord in Action

<div align="center">
  <img src="docs/media/litecord-intro-preview.gif" alt="LiteCord Intro Preview Animation" width="760" />
  <br />
  <sub>
    <a href="https://github.com/TahmidMirja/litecord/releases/download/v1.5.0/LiteCord-v1.4.0-Intro.mp4">▶ Play / Download Full HD Intro Video (MP4)</a>
    &nbsp;·&nbsp; Made in Bangladesh 🇧🇩 · Zero Nitro · Zero Ads · Zero Tracking
  </sub>
</div>

---

## How LiteCord Works (Bring Your Own Backend)

LiteCord pre-built releases ship with **ZERO hardcoded personal backend credentials**. You own your server, your data, and your voice rooms — or run 100% offline over Local Wi-Fi with zero internet.

```mermaid
flowchart LR
  subgraph PC["Your Windows PC (Tauri v2 + Rust)"]
    UI["React 19 + Obsidian Glass UI<br/>(Rich Mode / Ultra-Potato 4 GB RAM)"]
    DB["Rust SQLite Cache + FTS5<br/>(Offline Outbox & Local Notes)"]
    LAN["Async Rust LAN Daemon<br/>(UDP 47891 · TCP 47892 · 4-Digit PIN)"]
  end

  subgraph SB["Your Own Free Supabase Project"]
    AUTH["Auth + 2FA (TOTP) + RLS"]
    PG["Postgres + Realtime Sync"]
    ST["Storage Buckets<br/>(Images, Voice Memos, Attachments)"]
    EF["Edge Functions<br/>(livekit-token · livekit-mod · webhook)"]
  end

  subgraph LK["Your Own Free LiveKit Cloud"]
    RTC["WebRTC Audio + Video +<br/>Free 1080p60 / Source Screen Share"]
  end

  UI <--> DB
  UI <-->|"Project URL + Publishable Key"| AUTH
  UI <--> PG
  UI <--> ST
  UI <--> EF
  EF -.->|"Server-side secrets only"| RTC
  UI <-->|"Low-latency WebRTC"| RTC
  LAN <-->|"Same Wi-Fi · Zero Internet"| OTHER["Friend's PC running LiteCord"]
```

---

## Visual Feature Gallery

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/media/byo-server-wizard.png" alt="First-Run BYO Server Setup Wizard" width="100%" />
      <br />
      <strong>Bring Your Own Backend &amp; 1-Click Invite Code</strong><br />
      <sub>Paste a single <code>litecord-cfg:...</code> code, connect your own Supabase, or launch Offline/LAN in 1 click.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/media/offline-lan-mode.png" alt="Offline-First Banner & Local LAN Mode" width="100%" />
      <br />
      <strong>Offline-First Engine &amp; Local LAN P2P</strong><br />
      <sub>Rust SQLite outbox auto-sends on reconnect, plus 4-digit PIN LAN chat &amp; 25 MB file drop with zero internet.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/media/whiteboard-studio.png" alt="Collaborative Whiteboard Studio" width="100%" />
      <br />
      <strong>Collaborative Whiteboard &amp; Scratchpad Notes</strong><br />
      <sub>Pen, shapes, smart arrows, sticky notes, mind maps &amp; Markdown notes — works online &amp; offline.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/media/offline-games.png" alt="Built-in Offline Mini-Games" width="100%" />
      <br />
      <strong>Built-in Offline Mini-Games &amp; Focus Timer</strong><br />
      <sub>English + বাংলা Typing Test, 2048 w/ Undo, Tic-Tac-Toe vs AI, and Pomodoro ambient sound timer.</sub>
    </td>
  </tr>
</table>

---

## What Makes LiteCord Different?

| Feature | Details |
|---|---|
| **100% Free Forever (Zero Paywalls)** | Free `1080p 60fps` & `Source` screen sharing, `122` animated cosmetics (avatar rings, nameplates, profile frames & effects), custom banners, per-server profiles, and cross-server emojis/stickers/soundboard. |
| **Bring Your Own Backend (BYOB)** | Zero personal backend baked in. Connect your own free Supabase + LiveKit Cloud in 5 minutes and share **1 invite code** with all your friends. |
| **Engineered for 4 GB RAM PCs** | Native Tauri v2 + Rust installer (`~5.7 MiB`), chunk-split Vite bundle, **Rich/Glass Mode** vs **Ultra-Potato / Game Mode** (pauses blur & animations automatically). |
| **Offline-First & Local LAN Suite** | Async Rust SQLite (`rusqlite` + FTS5), offline message outbox with inline `Edit` / `Cancel`, right-click **Keep Available Offline** media pinning, offline voice memo draft queue, and real 2-PC UDP/TCP **LAN Mode** (4-digit PIN, Accept/Decline gate, sanitized 25 MB file drop). |
| **Security & Privacy First** | Optional client-side **E2EE DMs** (ECDH P-256 + AES-GCM-256), mandatory TOTP 2FA (`aal2`), security-question recovery, App Lock PIN, Privacy Blur (`Ctrl+Shift+B`), zero `eval()`, strict CSP, `0` npm vulnerabilities, `0` gitleaks findings. |
| **Bangla + English Ready** | Full Unicode/Bengali font support (`Noto Sans Bengali`), Bangla typing test, Bangla-ready Markdown Wiki/Notes, and optional voice transcription (requires internet). |

---

## Desktop Quick Start (No Coding Needed)

### Path A — Admin Setup (5 Minutes · Free Tier)
1. Create a free [Supabase](https://supabase.com) project and a free [LiveKit Cloud](https://cloud.livekit.io) project.
2. Run [`supabase/migrations/0001_litecord_full_schema.sql`](supabase/migrations/0001_litecord_full_schema.sql) in the SQL Editor (or run `.\scripts\setup-backend.ps1` / `./scripts/setup-backend.sh`).
3. Download and install [`LiteCord_1.4.0_x64-setup.exe`](https://github.com/TahmidMirja/litecord/releases/latest).
4. On first launch, choose **Your Own Supabase** → click **Connect** in Supabase to copy your **Project URL** & **Publishable key (`sb_publishable_...`)** (or legacy `anon` key) → click **Test Connection** → **Save & Connect**.
5. Open **Settings → My Account → Copy 1-Click Friend Invite Code** and send that single code to your friends.

> Full click-by-click instructions: **[SELF_HOST_GUIDE.md](SELF_HOST_GUIDE.md)**

### Path B — Friends Joining (30 Seconds)
1. Download and install `LiteCord_1.4.0_x64-setup.exe`.
2. On first launch, paste the admin's `litecord-cfg:...` **Friend Invite Code** → click **Connect to Server**.
3. Sign up and hop straight into voice, screen share, or chat!

### Path C — Zero-Internet Local LAN Mode (10 Seconds)
1. Download and install `LiteCord_1.4.0_x64-setup.exe`.
2. Click **Offline / Local LAN → Continue Offline / LAN Mode**.
3. Turn on **Local LAN Mode** on both PCs connected to the same Wi-Fi/hotspot, enter the **4-digit pairing PIN**, click **Allow**, and chat or drop files up to `25 MB` with zero internet.

### Path D — Developers (Build from Source)
Prerequisites: **Node.js 20+**, **Rust (stable)**, **Windows WebView2**.
```bash
git clone https://github.com/TahmidMirja/litecord.git
cd litecord
npm install
cp .env.example .env   # optional for local dev (empty by default)
npm run test           # Vitest unit tests
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri dev      # launch desktop app
```

---

## Verified Quality & Security Gates (`v1.4.0`)

- **TypeScript (`tsc --noEmit`):** `0` errors
- **Unit Tests:** Vitest `15/15` files passing · Rust `cargo test` `18/18` passing
- **Security Scans:** `gitleaks git .` → **`0` leaks** · `npm audit --omit=dev` → **`0` vulnerabilities**
- **Offline Runtime:** Playwright exact-CSP (`setOffline(true)`) passing with `0` console/page/CSP errors
- **Public Build Hygiene:** Zero `.env` secrets, zero personal Supabase URL/keys, zero reference media in repo or installer

---

<div align="center">
  <sub>
    Built by <strong>Tahmid Mirja</strong> · Founder of <strong>Orix Automation</strong> · Made in Bangladesh 🇧🇩 · <a href="LICENSE">MIT License</a>
  </sub>
</div>
