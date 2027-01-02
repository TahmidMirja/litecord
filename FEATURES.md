# LiteCord Features (v1.5.0)

LiteCord is a **100% Free Forever**, open-source, self-hostable desktop voice, video & chat client built for everyday PCs (4 GB RAM / integrated GPU friendly). Zero Nitro, zero ads, zero paywalls, and zero tracking.

---

## Bring Your Own Backend (BYOB) & Offline Freedom
- **1-Click Friend Invite Code (`litecord-cfg:...`):** Join a friend's self-hosted LiteCord server in seconds — carries only the Project URL and public Publishable key.
- **Passphrase-Protected Codes (`litecord-locked:...`):** Encrypt server configs locally with WebCrypto **AES-GCM-256 + PBKDF2 (100k iterations)** for private backup and sharing.
- **2026/2027 Supabase Key Support:** Works natively with both modern `sb_publishable_...` keys and legacy `anon` JWTs while strictly blocking `sb_secret_...` and `service_role` keys.
- **Smart Paused-Project Tip:** Instant, friendly restore guidance when a Free Tier Supabase project is paused after inactivity.
- **Saved Servers Quick-Switcher & Non-Destructive Back Navigation:** Switch servers or accounts without losing your active session or caches — always includes 1-click **← Back**.
- **In-App 4-Tab Self-Host Guide:** Beginner-friendly setup walkthrough built directly into LiteCord.
- **Offline Workspace & Local LAN Mode:** Chat, draw on the Whiteboard, take Markdown/Bangla Scratchpad notes, play offline mini-games, and drop files up to **25 MB** over same Wi-Fi/hotspot using a **4-digit pairing PIN** and 256-bit session token — zero internet required.

## Real-Time Chat, Media & Organization
- **Channels:** Text, Voice, Stage, Forum, and Announcement channels with slowmode, pins, threads, polls, spoilers, replies, edits, deletes, mentions, and reactions.
- **Persistent Seen / Unread Sync:** Monotonic read-state merging keeps seen channels and DMs cleared across app restarts while accurately alerting on genuinely new messages.
- **Rich Media & Safe Downloads:** Drag-and-drop/paste multi-image uploads, voice messages, lightbox viewer with zoom/pan/download/copy image, **Keep Available Offline** local cache, and safe markdown/embed rendering (zero `eval()` or unsafe HTML).
- **Direct Messages & Group DMs:** Private 1:1 and multi-member group chats with optional **E2EE AES-GCM DMs**, typing indicators, and instant search (`Ctrl+K` Quick Switcher + safe calculator).
- **Bangla ↔ English Support:** Full Unicode & Bangla IME composition safety across every composer and `<SmoothInput />`.

## Free HD Voice, Video & Screen Sharing
- **Powered by LiveKit Cloud:** Low-latency voice rooms, Stage channels, and DM/group calls.
- **100% Free 1080p60 / Source Screen Share:** All quality presets unlocked for everyone (with 480p/720p presets for low-end PCs).
- **Audio Resilience:** Automatic USB/Bluetooth **device hot-swap recovery**, Deafen/Undeafen auto-unmute invariant, Push-to-Talk, voice warmth EQ presets, optional lazy-loaded **Krisp AI noise suppression**, per-user `0–200%` volume, and **5 MB Custom Soundboard**.
- **In-Game Mini Voice Overlay:** Lightweight always-on-top overlay showing active speakers and quick mute/deafen indicators.

## Dynamic Badge Studio, Roles & Customization
- **Dynamic Badge Studio:** 12 curated clean-room SVG badges (`Developer`, `Early Tester`, `Founder`, `Moderator`, `Squad Captain`, `VIP`, `Bug Hunter`, `Streamer`, `OG Member`, `Creator`, `Night Owl`, `Supporter`) plus custom server badge creator (name, tooltip, Lucide icon, accent/gradient).
- **Smart Auto-Grants:** Server creators automatically receive `Developer`; configurable `Early Tester` auto-grant for the first *N* members (default `10`, toggle ON/OFF, freely revocable).
- **Role Hierarchy & Moderation:** Hoisted role groups, custom colors, granular 25-bit permission matrix, owner supremacy, bans, timeouts, warnings, AutoMod, invites, templates, and audit log.
- **Free Style Studio:** 122 zero-drift profile cosmetics (frames, effects, nameplates, banners) and cosmetic gifting — all 100% free forever.

## Productivity, Collaboration & Extras
- **Collaborative Whiteboard Studio:** Infinite HTML5 canvas with pen, highlighter, eraser, laser pointer, shapes, smart arrows, sticky notes, templates, PNG/SVG/JSON export, and offline auto-save.
- **Watch Together:** Synced local MP4/MP3 and media playback inside voice rooms.
- **Pomodoro Timer, Scratchpad, Saved Vault & 3 Mini-Games:** Typing Test (EN/BN), 2048, and Tic-Tac-Toe AI with local score persistence.

## Performance, Desktop Polish & Security
- **Two Performance Tiers:** **Rich / Glass Mode** (dual spring caret `<SmoothInput />` / `<SmoothTextarea />`, glass surfaces, motion) and **Ultra-Potato / Lite Mode** (zero blur, zero extra animation loops, minimal RAM on 4 GB PCs).
- **Native Windows Desktop Engine (Tauri v2 + Rust):** Single-instance lock, frameless titlebar with always-on-top `— □ ×` controls, SQLite + FTS5 local cache, system tray, global hotkeys, and signed GitHub auto-updater (`Later` / `Install Now`).
- **Security & Privacy:** TOTP 2FA, App Lock PIN, Privacy Blur (`Ctrl+Shift+B`), Phishing link warnings, Row-Level Security with InitPlan optimization, explicit least-privilege grants, zero hardcoded secrets, and 1-click **Copy Safe Diagnostics** (strips all URLs, keys, tokens, and emails).
