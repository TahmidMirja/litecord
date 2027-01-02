# LiteCord — Complete Features & Architecture Master Documentation

> **Last Verified Against Codebase & Live Backend:** `2027-01-02` · **Version:** `v1.4.0`  
> **Origin:** **Made in Bangladesh** 🇧🇩 by **Tahmid Mirja** · Founder of Orix Automation  
> **Open-Source & 100% Free Forever:** ZERO paywalls, ZERO ads — **every Nitro-style perk is completely free for everyone** (`1080p 60fps` & `Source` HD Screen Share, `122` animated cosmetics, custom banners/frames/nameplates, per-server profiles, cross-server emojis/stickers/soundboard, and large uploads).  
> **Live Backend:** Supabase `LiteCord` (`<YOUR_PROJECT_REF>`, India · Mumbai `ap-south-1`) + LiveKit Cloud  
> **Security Rule:** Zero secrets, API keys, `.env` values, or Tauri private signing keys appear in this document.

### Honest Status Legend
- `[LIVE]` — Wired end-to-end to Supabase `LiteCord`, LiveKit Cloud, or native Rust/Tauri v2 & verified in code/backend
- `[LOCAL]` — Works locally via `localStorage`, Rust SQLite (`rusqlite`), WebCrypto, or client state only
- `[PARTIAL]` — Implemented in code, but relies on external API/browser speech support or needs live multi-user/hardware desktop verification
- `[PENDING]` — Not yet implemented or known future work

---

## Table of Contents
1. [Project Overview & Tech Stack](#1-project-overview--tech-stack)
2. [Complete Feature Inventory (Every Built Feature — Zero Omissions)](#2-complete-feature-inventory-every-built-feature--zero-omissions)
   - [2.1 Core Auth, Security & Account Flows](#21-core-auth-security--account-flows)
   - [2.2 Server Rail, Folders, Create/Join & Discover](#22-server-rail-folders-createjoin--discover)
   - [2.3 All Channel Types & Enforced Rules](#23-all-channel-types--enforced-rules)
   - [2.4 Full Chat, Media, Formatting & Collaboration System](#24-full-chat-media-formatting--collaboration-system)
   - [2.5 Friends, Direct Messages & Group DMs](#25-friends-direct-messages--group-dms)
   - [2.6 Real-Time Voice, Video, Screen Share & Calling](#26-real-time-voice-video-screen-share--calling)
   - [2.7 Studio SFX, Ringtones, Notifications, Status & Overlays](#27-studio-sfx-ringtones-notifications-status--overlays)
   - [2.8 Style Studio & 122 Free Animated Cosmetics (`v1.3.0`–`v1.3.2`)](#28-style-studio--122-free-animated-cosmetics-v130v132)
   - [2.9 Modals, Popouts, Context Menus & Recovery Guards](#29-modals-popouts-context-menus--recovery-guards)
   - [2.10 Complete User Settings Map (12 Tabs)](#210-complete-user-settings-map-12-tabs)
   - [2.11 Complete Server Settings Map (15 Tabs)](#211-complete-server-settings-map-15-tabs)
   - [2.12 Themes, Glass Polish & UI Design Tokens](#212-themes-glass-polish--ui-design-tokens)
   - [2.13 Complete Keyboard Shortcuts Table](#213-complete-keyboard-shortcuts-table)
   - [2.14 Phase 2 & Phase 3 Unique Power-User Features](#214-phase-2--phase-3-unique-power-user-features)
3. [Architecture & Codebase File Map](#3-architecture--codebase-file-map)
4. [Backend, Database Schema, Storage & Security Summary](#4-backend-database-schema-storage--security-summary)
5. [Potato-PC Performance & Benchmarks](#5-potato-pc-performance--benchmarks)
6. [Release History (`v1.0.8` → `v1.3.2`)](#6-release-history-v108--v132)
7. [Known Bugs, Remaining Gaps & Next Roadmap](#7-known-bugs-remaining-gaps--next-roadmap)

---

## 1. Project Overview & Tech Stack

| Field | Value |
|---|---|
| **App Name** | **LiteCord** — Calm, ultra-light, **open-source, Made in Bangladesh** native voice, video & chat (**100% Free Forever — all Nitro-style perks included free!**) |
| **Current Version** | **`1.4.0`** (`package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src/lib/updater.ts`, `src/config/brand.ts`) |
| **Creator Credit** | Tahmid Mirja · Founder of Orix Automation |
| **Repository Path** | `d:\Litecord` (Source: `github.com/TahmidMirja/litecord-app`, Releases: `github.com/TahmidMirja/litecord`) |
| **Target OS** | Windows 10/11 (x64, WebView2 runtime, frameless native desktop window) |
| **Latest Installer** | `d:\Litecord\src-tauri\target\release\bundle\nsis\LiteCord_1.3.3_x64-setup.exe` |
| **Installer Size** | **`5.57 MiB`**, NSIS `currentUser` LZMA, updater-signed (`.sig`) |
| **Region** | India · Mumbai (`ap-south-1`, label `IN-MUM`) |
| **Auto-Update Feed** | `https://github.com/tahmidmirja/litecord/releases/latest/download/latest.json` |

### Exact Installed Dependency Versions
- **Frontend:** `react` `^19.1.0`, `react-dom` `^19.1.0`, `vite` `^6.3.3`, `typescript` `^5.8.3`, `tailwindcss` `^4.1.4`, `@tailwindcss/vite` `^4.1.4`
- **State & Virtualization:** `zustand` `^5.0.3`, `@tanstack/react-virtual` `^3.13.6`, `cmdk` `^1.1.1`, `clsx` `^2.1.1`, `tailwind-merge` `^3.7.3`
- **UI & Motion:** `lucide-react` `^0.511.0`, `motion` `^15.0.3`, `@radix-ui/react-context-menu` `^2.5.2`, `react-dialog` `^1.3.7`, `react-dropdown-menu` `^2.3.2`, `react-popover` `^1.5.0`, `react-scroll-area` `^1.4.6`, `react-slider` `^1.7.2`, `react-switch` `^1.4.7`, `react-tabs` `^1.2.7`, `react-tooltip` `^1.5.2`
- **Realtime & Voice/Video:** `@supabase/supabase-js` `^2.121.0`, `livekit-client` `^2.26.3`, `@livekit/krisp-noise-filter` `^0.4.6`
- **Desktop / Rust (Tauri v2):** `@tauri-apps/api` `^2.4.0`, `@tauri-apps/cli` `^2.4.0`, `plugin-autostart` `^2.7.0`, `plugin-deep-link` `^2.6.3`, `plugin-global-shortcut` `^2.4.1`, `plugin-notification` `^2.8.1`, `plugin-opener` `^2.7.3`, `tauri` `2` (`tray-icon`, `image-png`), `tauri-plugin-single-instance` `2`, `tauri-plugin-updater` `2`, `rusqlite` `0.44` (`bundled`), `sha2` `0.10`, `serde` `1`, `serde_json` `1`, `windows-sys` `0.59`, `webview2-com` `0.39.1`, `windows-core` `0.62.2`
- **QA & Security Tools:** `vitest` `^5.1.2`, `@testing-library/react` `^16.3.3`, `@testing-library/jest-dom` `^8.0.0`, `jsdom` `^31.3.0`, `@playwright/test` `^1.66.1`, `gitleaks` (installed via WinGet)

---

## 2. Complete Feature Inventory (Every Built Feature — Zero Omissions)

### 2.1 Core Auth, Security & Account Flows
| Feature | Status | Details / Source |
|---|---|---|
| Email / Password Sign-Up & Sign-In | `[LIVE]` | Real Supabase Auth (`AuthGate.tsx`, `AuthModal.tsx`), zero fake/demo login bypass, live `@username` availability RPC (`is_username_available`), password strength meter, 13+ DOB check |
| Session Persistence & Startup Splash | `[LIVE]` | `SplashScreen.tsx` with 12s timeout + explicit Retry, `autoRefreshToken: true`, `persistSession: true`, safe logout clearing sensitive local caches |
| Mandatory 2FA (TOTP `aal2`) Challenge & Setup | `[LIVE]` | `MfaSetupCard.tsx` + `MfaChallengeScreen.tsx` enforced before entering the workspace when enrolled |
| Security Question Password Recovery | `[LIVE]` | Custom question/answer selected during registration or added later in Settings → My Account (`SecurityQuestionCard.tsx`) backed by RPCs `set_security_question`, `get_security_question_by_email`, `reset_password_with_security_answer` (`0016`) |
| Email Password Reset | `[LIVE]` | `resetPasswordEmail` in `src/lib/supabase.ts` with non-leaking feedback |
| Multiple Account Switcher | `[LOCAL]` | `src/features/auth/AccountSwitcher.tsx` — 1-click switch between saved accounts on the same PC |
| Active Sessions List & Password Change / Account Delete | `[LIVE]` | `src/features/auth/SessionsList.tsx` |
| Profile Banners, Avatars, Bios & Per-Server Profiles | `[LIVE]` | `profiles` + `server_profiles` tables, `ImageCropModal.tsx` cropper, `bio.ts` clean formatter, avatars/banners stored in Supabase Storage |
| App Lock (4–6 Digit Salted PIN) | `[LOCAL]` | `src/features/lock/AppLockOverlay.tsx` + `src/lib/appLock.ts` — inactivity auto-lock & `Ctrl+Shift+L`, PBKDF2/salted hash (never plaintext) |
| Privacy Blur Mode (`Ctrl+Shift+B`) | `[LOCAL]` | Instantly blurs sensitive names, emails, DMs, invites, and previews during streaming/recording |

### 2.2 Server Rail, Folders, Create/Join & Discover
| Feature | Status | Details / Source |
|---|---|---|
| Left Server Rail (`Dock.tsx`) | `[LIVE]` | `72px` rail, Home button w/ `BrandMark`, unread DM avatar bubbles right below Home, active call pin, mention badges, tooltip showing server name & active VC members |
| Server Drag-and-Drop Reorder | `[LIVE]` | Pointer-capture vertical reordering (`Dock.tsx`), persisted per user |
| Server Folders (Create / Rename / Color / Collapse / Move) | `[LOCAL]` | Context menu create/rename/color/remove folders (`server_folders` table exists in DB; UI synced locally) |
| Create / Join Server Modal | `[LIVE]` | `CreateJoinServerModal.tsx` — create from scratch or built-in templates (`create_server_with_defaults`), join via invite code/URL preview (`redeem_invite`) |
| Discover Public Servers Page | `[LIVE]` | `DiscoverPage.tsx` powered by `discover_public_servers` & `join_public_server` RPCs |
| Server Icon Hover Tooltip + Active VC Badge Popover | `[LIVE]` | Hovering anywhere on server icon shows VC count & participant names; clicking/hovering the VC badge opens `ServerVoiceBadgePopover` with Join/Watch Live |
| Server Welcome / Rules Gate | `[LIVE]` | `ServerWelcomeCard.tsx` + `welcome_settings` table |
| Leave Server & Delete Server | `[LIVE]` | `ConfirmDialog` protected; owner-only exact-name confirmation for Delete Server |

### 2.3 All Channel Types & Enforced Rules
| Channel Type | Status | Enforced Rules / Source |
|---|---|---|
| **Text (`#`)** | `[LIVE]` | Full virtualized chat (`MessagePane.tsx`), threads, pins, polls, attachments, slowmode, read states |
| **Voice (`🔊`)** | `[LIVE]` | LiveKit audio/video/screen-share (`VoiceStage.tsx`), side chat without joining, occupant `⋮` mod menu, invite button, duration timer |
| **Stage (`📻`)** | `[LIVE]` | `StageChannelView.tsx` + `stage_sessions` / `stage_participants` + `manage_stage_participant` RPC (speaker vs audience permissions enforced in `livekit-token`) |
| **Announcement (`📢`)** | `[LIVE]` | Fail-closed RBAC enforced via DB (`can_send_channel`) & UI — only authorized roles/mods can post |
| **Forum (`💬`)** | `[LIVE]` | `ForumView.tsx` + `forum_posts` / `forum_tags` — threaded posts with tags and starter message view |
| **Wiki / Notes (`📝`)** | `[LIVE]` | `WikiChannelView.tsx` + `wiki_pages` — Markdown split Edit/Preview (`Inter` + `Noto Sans Bengali`), page tree, permission-gated editing, sanitized rendering |

### 2.4 Full Chat, Media, Formatting & Collaboration System
| Feature | Status | Details / Source |
|---|---|---|
| Virtualized Message Stream (`MessagePane.tsx`) | `[LIVE]` | `@tanstack/react-virtual`, smart bottom-follow, scroll-anchor preservation when loading older 50-message pages, `contain: layout style` zero hover jitter |
| Message Grouping, Date Separators & Unread Divider | `[LIVE]` | Groups same-author messages within 5 min; human date labels (`Today`, `Yesterday`, full date); `New messages` red divider |
| Replies, Edits, Deletes, Forwards & Pins | `[LIVE]` | Inline reply preview + jump-to-parent, `InlineEditBox`, `ForwardMessageModal.tsx` (`forward_message` RPC), `is_pinned` toggle |
| Threads | `[LIVE]` | `ThreadDrawer.tsx` + `message_threads` table |
| Animated Polls | `[LIVE]` | `CreatePollModal.tsx`, `PollCard.tsx`, `/poll Question \| A \| B` slash command, `polls` / `poll_options` / `poll_votes` tables |
| Reactions & Emoji Picker | `[LIVE]` | Single floating hover pill (`-top-4 right-2`) w/ 4 quick emojis + searchable `ReactionQuickPicker` (48 emojis) that auto-closes on click; `message_reactions` Realtime sync |
| Built-in Stickers (18 WebPs incl. 2 Panda stickers) | `[LIVE]` | `EmojiPicker.tsx` → all 18 WebPs verified decoding (`naturalWidth > 0`) incl. `panda-mone` ("Jaan Mone Thakbo") & `panda-parlen` ("Korte Parlen?") |
| Live GIF Search + Favorites | `[LIVE]` | Live Giphy API (`VITE_GIPHY_API_KEY` verified HTTP 200, `4/4` decoded) + Tenor support, 10s `AbortController` timeout + Retry, local `★ Favorites` persistence |
| Custom Server Emojis & Stickers | `[LIVE]` | `CustomEmojisPanel.tsx` + `EmojiPicker.tsx` Custom tab (`All servers` / current server toggle, `custom_emojis` table) |
| Markdown, Code Blocks & Safe Links | `[LIVE]` | `RichText.tsx`, `CodeBlock.tsx`, `markdown.ts` — bold/italic/underline/strike/spoilers/diff/syntax highlighting, line numbers, word-wrap, 1-click Copy, `SafeLinkDialog.tsx` phishing confirm modal |
| Inline Video Embeds (YouTube / Shorts / Vimeo / FB / TikTok / IG) | `[LIVE]` | `RichText.tsx` plays YouTube & Shorts inline via `youtube-nocookie.com/embed` (`Play here` toggle) without jumping to browser unless explicit `↗` click |
| Drag-Drop / Paste Staged Attachments & Multi-Image Grid | `[LIVE]` | Staged preview before Enter/Send (never auto-sends on paste!), `prepareFileForUpload` auto-compress, `chunkedUpload.ts` progress, 2×2 grid for multiple images, `.webp`/`.png`/`.jpg`/`.gif`/`.avif`/`.bmp`/`.ico` MIME inference |
| Lightbox Viewer + Real Windows Downloads | `[LIVE]` | `LightboxModal.tsx` — 50%–400% zoom, drag-to-pan, gallery arrows, Copy Image (PNG), Open External, and **validated Rust `save_download_file`** writing directly to `%USERPROFILE%\Downloads` |
| Voice Messages (Record → Upload → Play) | `[LIVE]` | `VoiceMessageRecorder.tsx` (`audio/webm;codecs=opus` → `webm` → `ogg` → `mp4` fallback) + `VoiceMessagePlayer.tsx` (signed URL, static waveform, seek, unmuted playback) |
| Voice-to-Text Transcription (Bangla + English) | `[PARTIAL]` | Uses browser/WebView2 `SpeechRecognition` (`bn-BD` / `en-US`) on demand with `localStorage` caching; graceful fallback message if unavailable offline |
| Slowmode, Typing Indicator & Slash Commands | `[LIVE]` | Per-channel slowmode timer, Realtime typing broadcast w/ sweep timer, `/poll`, `/ping`, `/status`, `/shrug`, `/lfg` |
| Message Drafts, Reminders & Scheduled Messages | `[LIVE]` | `drafts.ts` per-channel local drafts; `reminders.ts` (`15m`, `1h`, `3h`, `Tomorrow`, custom); `ScheduledMessagesModal.tsx` (`scheduled_messages` table) |
| Saved Messages Vault | `[LIVE]` | `SavedVaultModal.tsx` + `saved_messages` / `bookmarks` tables + SQLite bookmark mirror |
| Live Message Search & Filters | `[LIVE]` | `RightDrawer.tsx` search tab (`search_messages_safe` RPC) + offline Rust SQLite FTS5 search (`db_search_messages`) |
| Live Bangla ↔ English Translate Button | `[PARTIAL]` | `src/lib/translate.ts` — inline toggle underneath message with safe fallback when offline/API unconfigured |
| Temporary / Self-Destructing Messages | `[LIVE]` | Per-channel timer + `purge_expired_ephemeral_messages` RPC (`0019`, `0020`) |
| Attachment Preview Bugfix (`v1.3.2`) | `[LIVE]` | Fixed `MessagePane.tsx` reading `attachmentsJson`, eliminated `fetchedAttIdsRef` cancel-poisoning race, added `Retry` button, hid legacy duplicate `📎 filename` line |

### 2.5 Friends, Direct Messages & Group DMs
| Feature | Status | Details / Source |
|---|---|---|
| Friends Hub (`Online`, `All`, `Pending`, `Blocked`, `Add Friend`) | `[LIVE]` | `FriendsHub.tsx` — manual handle search (`find_user_by_handle`), accept/decline/cancel/unfriend/block w/ `ConfirmDialog` for sensitive actions |
| 1-on-1 Direct Messages | `[LIVE]` | `open_or_create_dm` RPC, unread badges, DM bump-to-top, right-hand `RightDrawer.tsx` profile card wrapped in `<ProfileCardShell>` |
| Group DMs (Create / Icon Upload / Rename / Members / Leave) | `[LIVE]` | `GroupDmModal.tsx`, `GroupDmSettingsModal.tsx`, `create_group_dm`, `rename_group_dm`, `leave_group_dm` RPCs; `0024` fixed `group_icons_*` RLS (`objects.name`) |
| Optional E2EE Private DM Keys & Fingerprint | `[PARTIAL]` | `e2ee.ts` + `dm_e2ee_keys` table + Topbar Safety Fingerprint dialog (ECDH P-256 + AES-GCM-256 keypair exchange wired; full transparent message body encryption UI still evolving) |
| Per-Contact Privacy & Quiet Hours | `[LOCAL]` | `src/lib/privacy.ts` + `CustomSoundsAndQuietCard.tsx` (Allow Calls, Mute, Ignore, VIP, Quiet Hours window) |

### 2.6 Real-Time Voice, Video, Screen Share & Calling
| Feature | Status | Details / Source |
|---|---|---|
| LiveKit Cloud WebRTC Engine | `[LIVE]` | Lazy-loaded `LiveKitEngine.tsx`, `livekit-token` Edge Function, `singlePeerConnection`, `adaptiveStream`, `dynacast`, hardware H.264 + VP8 fallback, parallel AudioContext warmup |
| Active Voice Tiles & Speaking Rings | `[LIVE]` | `VoiceStage.tsx` — `<DecoratedAvatar>` inside `ParticipantTile`, green speaking rings, click-to-expand spotlight, wider default side chat (`440px`, max `640px`) |
| VC Chat Without Joining | `[LIVE]` | Dedicated chat icon on VC channel rows in `Sidebar.tsx` |
| Incoming / Outgoing DM & Group Calls | `[LIVE]` | `IncomingCallModal.tsx`, Realtime call invite/decline broadcast, top-rail active call pin & View Call popover (`Dock.tsx`), mutual-VC join card inside `ProfilePopover.tsx` (fixed-height `h-[28px]`, zero flicker) |
| Floating Pop-out Call Window | `[LIVE]` | `CallPopout.tsx` |
| Screen Share (480p / 720p30 / 1080p30 / 1080p60 / Source) | `[LIVE]` | `ScreenShareModal.tsx` — 100% Free Forever, zero hidden decoders for unwatched streams, native Win32 window/display thumbnails (`screen_preview.rs`), system audio support |
| Krisp AI Noise Filter | `[LIVE]` | `@livekit/krisp-noise-filter` WASM lifecycle (serialized attach/destroy, disables stacked browser NS when active to avoid buzzing) |
| Mic Presets & Auto Audio Ducking | `[LOCAL]` | `MicPresetsAndDuckingCard.tsx` + `micPresets.ts` (`Natural`, `Studio Warmth`, `Crisp Podcast`, `Low-Mic Boost`, `Midnight Whisper`) + live Mic Test |
| Low-Data Voice Mode (24 kbps mono Opus + DTX) | `[LIVE]` | Toggle in Voice Settings & `ConnectionQualityPopover.tsx` for weak Wi-Fi / mobile data |
| Per-User & Stream Volume (`0–200%`) + Undeafen Auto-Unmute | `[LIVE]` | Single active audio path (`<=100%` native `<audio>`, `>100%` Web Audio `GainNode` w/ compressor) preventing double-audio echo; explicit `room.startAudio()` & `muted = false` (`v1.3.2`) |
| Moderator Voice Actions & Drag-to-Move | `[LIVE]` | `ModVoiceMenu.tsx`, `livekit-mod` Edge Function, `check_voice_mod_permission` RPC, `litecord:move` / `litecord:server_deafen` |
| Soundboard (MP3 ≤ 1 min, Background Play) | `[LIVE]` | `SoundboardDrawer.tsx`, `soundboard_clips` table, `0018_soundboard_mp3_1min.sql`, unmount lets playing audio finish cleanly in background |
| Instant Voice Clip Recorder (≤ 15s) | `[LIVE]` | `VoiceClipRecorderModal.tsx` — record/trim/send to chat or save to soundboard |
| In-Game Mini Voice Overlay | `[LIVE]` | `OverlayView.tsx` + `src-tauri/src/overlay.rs` — draggable, optional click-through, compact top VC header pill (`<channel> · <count> · SS`) |
| Privacy-Safe Game Activity Detection | `[LIVE]` | `src-tauri/src/game_mode.rs` (`get_active_game`) polled every 15s in `App.tsx`, broadcasts `Playing <Game>` only for known games (never browsers/docs) |
| Auto "Game Mode" (RAM/CPU Saver) | `[LIVE]` | `is_foreground_fullscreen` in `game_mode.rs` + manual toggle in Performance Settings |
| WebView2 Media Permission Auto-Grant | `[LIVE]` | `src-tauri/src/media_perms.rs` (`PermissionRequested` grants mic/camera/notifications/autoplay strictly on LiteCord origins) |
| Physical 2-User Mic/Speaker Live Call Check | `[PARTIAL]` | Requires live desktop test with physical mic/speakers (cannot execute headlessly) |

### 2.7 Studio SFX, Ringtones, Notifications, Status & Overlays
- **17 Synthesized Web Audio SFX Events (`src/lib/sfx.ts`, 0 KB bundled audio bloat):** `[LIVE]`
  - Calls: `incoming_call_ring`, `outgoing_call_ring`
  - Voice: `vc_join`, `vc_leave`, `user_joined_vc`, `user_left_vc`, `mic_mute`, `mic_unmute`, `deafen`, `undeafen`
  - Messages: `message_ping`, `message_sent`, `mention_ping`
  - Streams & Status: `stream_start`, `stream_stop`, `stream_viewer_joined`, `idle_chime`
- **Custom Notification Sounds Upload:** `[LIVE]` `CustomSoundsAndQuietCard.tsx` + `customSounds.ts` + `custom-sounds` private bucket (≤ 2 MB, MP3/WAV/OGG/WebM)
- **Native Windows Toast Notifications & Taskbar Flash:** `[LIVE]` `send_native_notification`, `flash_taskbar`, `clear_taskbar_flash`, `native_attention_beep` in `lib.rs`
- **System Tray Minimize-to-Tray & Wake:** `[LIVE]` `src-tauri/src/tray.rs` + `window_sleep.rs` (scoped strictly to `main` window)
- **Presence & Custom Status:** `[LIVE]` `online`, `idle`, `dnd`, `invisible`, `offline` + custom status + cross-PC clock-skew fix (`v1.0.25`) + transient auto-idle fix (`v1.0.24`)
- **In-App Auto-Updater Banner:** `[LIVE]` `UpdateBanner.tsx` + `updater.ts` + `src-tauri/src/updater.rs` (signature-verified via minisign pubkey, Skip or Download & Restart)

### 2.8 Style Studio & 122 Free Animated Cosmetics (`v1.3.0`–`v1.3.2`)
- **100% Free Forever Clean-Room Cosmetics (`src/data/cosmeticsRegistry.ts`):** `[LIVE]`
  - **34** Avatar Decorations (`120% × 120%`, centered `0px` drift, status dot always unobstructed at `z-index: 3`)
  - **26** Nameplates (`224×42px` animated pills with left readability scrim; `!np` fallback fixes DM row collapse)
  - **26** Profile Effects (all 26 motifs have distinct animated SVG artwork in `CosmeticRenderers.tsx` + optional DPR-aware `CosmeticCanvasLayer.tsx`)
  - **21** Profile Frames (flush outer corners at `inset: -10px`, `z-index: 3`, `overflow: visible`)
  - **15** Matching Sets / Bundles (1-click 3pc/4pc equip)
  - **18** `potatoSafe: true` pure-CSS zero-loop styles
- **Style Studio UI (`src/features/studio/StyleStudio.tsx`):** `[LIVE]` Tabs (`Featured`, `Browse All`, `Matching Sets`, `Favorites`, `My Equipped`), Hero Carousel, Search, Right Filter Sidebar (`Item Type`, 10 Color swatches, 10 Themes, `Potato-Safe Only`), `Preview on My Profile` modal, 1-click `Equip` / `Unequip All`, Realtime sync (`0022_v13_cosmetics.sql`)
- **Free Cosmetic Gift System (`v1.3.1`):** `[LIVE]` `Gift` button on every card → friend's **Inbox** (`Topbar.tsx`) shows **Skip** (LEFT) / **Equip now** (RIGHT) with Realtime insert alerts (`0023_cosmetic_gifts.sql`)
- **Global Visibility Toggle:** `[LIVE]` `Animated cosmetics & effects` switch in Settings → Performance & Motion (`useCosmeticsStore.showCosmetics`)
- **Safe Navigation Fix (`v1.3.2`):** `[LIVE]` Clicking `Style Studio` clears `activeVoiceViewChannelId`/`activeDmId` and forces `viewMode('dms')`; navigating away auto-closes `studioOpen`; hides `RightDrawer` while open

### 2.9 Modals, Popouts, Context Menus & Recovery Guards
- **Always-On-Top Window Controls (`WindowControls.tsx`, `v1.3.2`):** `[LIVE]` Standalone `fixed top-0 right-0 z-[99999] h-[30px]` bar (`Minimize`, `Maximize/Restore`, `Close`) visible above **every** modal, Settings sheet, Server Settings, AuthGate, and SplashScreen; backed by direct Tauri v2 calls + Rust fallbacks (`minimize_window`, `toggle_maximize_window`, `close_window`)
- **Per-View & Root Error Boundaries:** `[LIVE]` `RootErrorBoundary.tsx` + `ViewErrorBoundary.tsx` around Voice Stage, Discover, Style Studio, Friends, Chat, Side Drawer, User Settings, Server Settings
- **Stuck `pointer-events: none` / `inert` Watchdog:** `[LIVE]` `MutationObserver` + 2s interval in `App.tsx` auto-unlocks `<body>` / `#root` if no visible open Radix overlay exists
- **Profile Popout (`ProfilePopover.tsx`):** `[LIVE]` Fixed-height `In Voice` card (no speaking flicker/resize), mutual-VC Join, roles, badges, bio, note, connected accounts, XP bar, Copy User ID, View Full Profile
- **Channel Settings Overlay (`ChannelSettingsOverlay.tsx`):** `[LIVE]` Discord-style full-screen channel overview, permissions, slowmode, delete; `ESC` button cleanly positioned at `top-10`
- **Quick Switcher (`Ctrl+K`), Keyboard Shortcuts (`Ctrl+/`), Inbox (`Ctrl+I` button), Onboarding (`OnboardingModal.tsx`), Global ConfirmDialog (`primitives.tsx`):** `[LIVE]` (Global Button Order: `Cancel / Skip / Decline / Reset / Remove` LEFT; `Save / Equip / Accept / Join / Confirm` RIGHT)

### 2.10 Complete User Settings Map (12 Tabs — `SettingsModal.tsx`)
1. **My Account** (`account`) — Profile banner/avatar/status, `@username` + friend code, Log Out, Availability (`online`/`idle`/`dnd`/`invisible`/`offline`), `AccountSwitcher`, `MfaSetupCard`, `SecurityQuestionCard`, `SessionsList`, `AppLockSettingsCard` `[LIVE]`
2. **Profile & Effects** (`profile`) — `ProfileEffectsSection` (banner styles, avatar frames, nameplates, bio, per-server profile) `[LIVE]`
3. **Privacy & Safety** (`privacy`) — Friend request prefs, activity visibility, sensitive media filter, Streamer Mode, Developer Mode (Copy ID), Windows startup autostart, `CustomSoundsAndQuietCard` `[LIVE]`
4. **Connections & Apps** (`connections`) — YouTube, Twitch, Steam, GitHub linked profile cards (`connected_accounts`) `[LIVE]`
5. **Appearance & Themes** (`appearance`) — 8 free themes, 6 accent presets, glass opacity slider, language, 12h/24h time format, Cozy/Compact density, font scale `[LIVE]`
6. **Performance & Motion** (`performance`) — `Rich` vs `Ultra-Potato` mode, Game Mode (manual + auto fullscreen detect), `Animated cosmetics & effects` toggle, Reduced motion override, pause ambient animations in background, minimize-to-tray, `CacheCapSelector` (`100/250/500 MB`) `[LIVE]`
7. **Activity & Status** (`activity`) — Custom status, voice activity preview, game activity visibility `[LIVE]`
8. **Voice & Video** (`voice`) — Input/output/camera pickers, LiveKit mic test, Krisp AI noise filter, echo cancellation, AGC, stereo music mode, PTT/VAD, Low-Data Voice mode, `MicPresetsAndDuckingCard`, screen share quality presets (`480p`–`source`), Windows mic/sound settings shortcuts, WebView2 permission recovery `[LIVE]`
9. **Notifications & Sounds** (`notifications`) — Desktop toast toggle, per-event SFX studio toggles/volume/preview (all 17 events), ringtone preview, `CustomSoundsAndQuietCard` `[LIVE]`
10. **Keybinds & Shortcuts** (`keybinds`) — Global hotkeys (`ptt`, `mute`, `deafen`) via `tauri-plugin-global-shortcut` + shortcut list `[LIVE]`
11. **Data Export & Diagnostics** (`diagnostics`) — Live RTT ping (`IN-MUM`), RAM/CPU telemetry, SQLite/media cache stats, Clear Local Cache, JSON export, updater status `[LIVE]`
12. **About & Developer** (`about`) — `AboutDeveloperTab.tsx`, `LiteCord.3.2`, Tahmid Mirja · Founder of Orix Automation, Check/Download/Install Update, Quit LiteCord `[LIVE]`

### 2.11 Complete Server Settings Map (15 Tabs — `ServerAdminModal.tsx`)
- **Server:** `Overview` (edit name/icon/banner/description/category/AFK + `ServerBackupPanel` JSON clone/restore), `Channels` (`ChannelManagerPanel` + DnD reorder), `Roles` (pointer-capture DnD + `reorder_server_roles` + 25-bit Permission Matrix + Owner Supremacy lock), `Emojis & Stickers` (`CustomEmojisPanel`), `Invites`, `Templates` (incl. 7-category built-in gaming template) `[LIVE]`
- **Moderation & Safety:** `Members` (search, role chips, Warn, Timeout `1m/5m/10m/1h/1d/1w`, Kick, Ban, Purge), `Bans`, `AutoMod` (`AutoModPanel`), `Reports & Warnings` (`SafetyReportsPanel`), `Audit Log` (`moderation_actions` + `audit_logs`) `[LIVE]`
- **Extensions:** `Leveling & XP` (`XpSettingsPanel` + `XpLeaderboardView`), `Automations` (`AutomationsPanel` — `server_automations`), `Bots & Integrations` (`IntegrationsPanel` — `webhooks`) `[LIVE]`
- **Danger Zone:** `Delete Server` (owner-only, exact-name confirmation) `[LIVE]`

### 2.12 Themes, Glass Polish & UI Design Tokens (`src/styles/tokens.css`)
- **8 Free Themes:** `Obsidian Slate` (`#111317` / `#1E2028` / `#4F7DF3`), `Obsidian Glass` (`#0D1016` / `#191D26` / `#5B8AF5`), `Midnight Frost` (`#0C1019` / `#171D2C` / `#6C8CFF`), `Deep Carbon` (`#0A0B0E` / `#171A21` / `#4F7DF3`), `Classic Dark` (`#1E1F22` / `#313338` / `#5865F2`), `Warm Charcoal` (`#141311` / `#221F1B` / `#D97742`), `Midnight Graphite` (`#0C0D10` / `#191B20` / `#4F7DF3`), `Soft Daylight` (`#E5E8EE` / `#FFFFFF` / `#3563D8`) `[LIVE]`
- **6 Accent Presets:** Steel Blue (`#4F7DF3`), Warm Amber (`#D97742`), Emerald Green (`#23A559`), Slate Indigo (`#6372C3`), Muted Rose (`#C25D6B`), Graphite (`#6B7280`)
- **Layout Geometry:** Rail `72px` (`--rail-w: 76px`), Sidebar `252px`–`268px`, Member List `252px`, Header `52px` (`h-12`), User Dock `56px`, Server Icon `48px`, Status Dot `10px` (`3px` notch), WindowControls `30px` tall (`z-[99999]`)
- **Density:** `Cozy` (`16px` msg, `42px` avatar, `38px` channel row) & `Compact` (`13.5px` msg, `28px` avatar, `28px` channel row)
- **Fonts:** `'Inter', 'Segoe UI Variable Text', 'Segoe UI', 'Noto Sans Bengali', 'Nirmala UI', system-ui, sans-serif` (full Bangla support) & `'JetBrains Mono', 'Cascadia Mono', Consolas, monospace`
- **Potato / Lite Mode:** Disables all animations, blurs (`backdrop-filter: none`), and snaps transitions to `<=80ms`

### 2.13 Complete Keyboard Shortcuts Table
| Shortcut | Action | Source |
|---|---|---|
| `Ctrl + K` | Open Quick Switcher | `App.tsx`, `QuickSearchModal.tsx` |
| `Alt + ↑ / ↓` | Switch channels | `App.tsx`, `KeyboardShortcutsModal.tsx` |
| `Alt + ← / →` | Navigate history Back / Forward (also mouse side buttons 3/4) | `App.tsx` |
| `Shift + Esc` | Mark all channels as read | `App.tsx` |
| `Ctrl + /` | Open Keyboard Shortcuts cheat sheet | `App.tsx`, `KeyboardShortcutsModal.tsx` |
| `Esc` | Close active dialog, popover, thread, drawer, or reply | `App.tsx` |
| `Ctrl + Shift + M` | Toggle microphone mute | `App.tsx` / global shortcut |
| `Ctrl + Shift + D` | Toggle audio deafen | `App.tsx` / global shortcut |
| `Ctrl + Shift + B` | Toggle Privacy Blur mode | `App.tsx` |
| `Ctrl + Shift + L` | Lock app with PIN (when enabled) | `App.tsx` |
| `Ctrl + Scroll` | Native WebView2 UI zoom (`0.85`–`1.35`, never CSS `zoom`) | `App.tsx` |
| `F11` | Toggle fullscreen | `App.tsx` |
| `↑` | Edit last sent message | `MessagePane.tsx` |
| `Shift + Enter` | Insert newline in message composer | `MessagePane.tsx` |

### 2.14 Phase 2 & Phase 3 Unique Power-User Features
| Feature | Status | Source |
|---|---|---|
| Pro Collaborative Whiteboard Studio (Excalidraw-grade `<canvas>`, shapes, arrows, snap, sticky notes, Bangla+English text, minimap, undo/redo, Realtime sync, PNG/SVG/JSON export, send snapshot) | `[LIVE]` | `src/features/whiteboard/*` (`whiteboards` table) |
| Watch Together (synced YouTube/media playback + queue) | `[LIVE]` | `src/features/watch/WatchTogetherModal.tsx` (`watchUrl.test.ts`) |
| Focus / Pomodoro Study Room Timer | `[LIVE]` | `src/features/focus/PomodoroTimerPopover.tsx` (`pomodoro_sessions`) |
| Zero-Friction Guest Browser Invite Links | `[LIVE]` | `src/features/invites/GuestInviteModal.tsx` (`guest_invites`) |
| Instant Replay / Last-30s Highlight Clip Buffer | `[LOCAL]` | `src/features/replay/ReplayBufferModal.tsx` (opt-in bounded rolling buffer) |
| Team Lobby / LFG Squad Cards (`/lfg`) | `[LIVE]` | `src/features/lfg/LfgModal.tsx`, `lfgLogic.ts` (`join_lfg_lobby`/`leave_lfg_lobby`) |
| Server Events + Check-In Attendance + CSV Export | `[LIVE]` | `src/features/events/EventsModal.tsx`, `csvSafe.ts` (formula-injection safe) |
| One-Click Server Backup & Clone (Sanitized JSON) | `[LIVE]` | `src/features/server-admin/ServerBackupPanel.tsx`, `serverBackup.ts` (`server_backups`) |
| Live Voice Captions (`CC` Subtitles) | `[PARTIAL]` | `src/features/captions/LiveCaptionsOverlay.tsx` (Web Speech API availability) |
| Smart "While You Were Away" Notification Digest | `[LOCAL]` | `src/features/digest/WelcomeBackDigestCard.tsx`, `digest.ts` |
| Instant Offline Local Chat History (Rust SQLite FTS5) | `[LIVE]` | `src-tauri/src/db.rs` (LRU cache, user-ID isolated) |

---

## 3. Architecture & Codebase File Map

### `src/` Key Structure
- `src/main.tsx` — Entry, `#/overlay` transparent background & route switch, `RootErrorBoundary`, context-menu guard, global error logging
- `src/App.tsx` — Auth/MFA/Splash gates, `WindowControls`, `ViewErrorBoundary` wrappers, global shortcuts, Realtime workspace events, presence/game-activity poll, auto-updater, pointer-events watchdog, telemetry & ping polling
- `src/config/` — `brand.ts` (themes, accents, presets, version), `assets.ts` (lazy WebP asset registry via `import.meta.glob`)
- `src/data/` — `cosmeticsRegistry.ts` (122 free cosmetics + allowlist validation) + `.test.ts`
- `src/stores/` — `useAppStore.ts` (workspace, channels, messages, DMs, presence, nav history, settings), `useVoiceStore.ts` (LiveKit runtime tracks, volumes, presets, low-data voice), `useCosmeticsStore.ts` (equipped cosmetics, favorites, `showCosmetics`, gifts, Realtime sync)
- `src/components/shell/` — `Dock.tsx`, `Sidebar.tsx`, `Topbar.tsx`, `RightDrawer.tsx`, `MobileBottomBar.tsx`, `WindowControls.tsx`, `ChannelSettingsOverlay.tsx`
- `src/components/chat/` — `MessagePane.tsx`, `ThreadDrawer.tsx`, `LightboxModal.tsx`, `VoiceMessagePlayer.tsx`, `VoiceMessageRecorder.tsx`, `CreatePollModal.tsx`, `ForwardMessageModal.tsx`, `ScheduledMessagesModal.tsx`
- `src/components/call/` — `VoiceStage.tsx`, `StageChannelView.tsx`, `CallPopout.tsx`, `ConnectionQualityPopover.tsx`, `IncomingCallModal.tsx`, `ModVoiceMenu.tsx`, `ScreenShareModal.tsx`
- `src/components/cosmetics/` — `ZeroDriftWrappers.tsx`, `CosmeticRenderers.tsx`, `CosmeticCanvasLayer.tsx`, `cosmetics.css`
- `src/components/friends/` — `FriendsHub.tsx`, `GroupDmModal.tsx`, `GroupDmSettingsModal.tsx`
- `src/components/ui/` — `Avatar.tsx`, `BrandMark.tsx`, `CodeBlock.tsx`, `ImageCropModal.tsx`, `KeyboardShortcutsModal.tsx`, `PollCard.tsx`, `ProfilePopover.tsx`, `RichText.tsx`, `RootErrorBoundary.tsx`, `ViewErrorBoundary.tsx`, `SafeLinkDialog.tsx`, `StatusIcon.tsx`, `UpdateBanner.tsx`, `primitives.tsx`
- `src/features/` — `about/`, `auth/`, `bots/`, `call/LiveKitEngine.tsx`, `captions/`, `digest/`, `discover/`, `emoji/`, `events/`, `focus/`, `forums/`, `invites/`, `lfg/`, `lock/`, `onboarding/`, `overlay/`, `replay/`, `search/`, `server-admin/`, `settings/`, `soundboard/`, `studio/`, `vault/`, `watch/`, `whiteboard/`, `wiki/`, `xp/`
- `src/lib/` — `supabase.ts` (18s/60s timeout wrapper), `supabaseData.ts`, `realtime.ts`, `tauri.ts` (window fallbacks + `saveDownloadFile`), `sfx.ts`, `permissions.ts`, `markdown.ts`, `bio.ts`, `drafts.ts`, `e2ee.ts`, `appLock.ts`, `privacy.ts`, `chunkedUpload.ts`, `compressImage.ts`, `csvSafe.ts`, `customSounds.ts`, `digest.ts`, `lfgLogic.ts`, `micPresets.ts`, `reminders.ts`, `serverBackup.ts`, `translate.ts`, `updater.ts`, `audioChimes.ts`, `utils.ts`

### `src-tauri/src/` Key Structure (Rust)
- `lib.rs` — App builder, plugins, commands (`minimize_window`, `toggle_maximize_window`, `close_window`, `save_download_file`, `probe_ping_ms` async off UI thread, DB/cache/hotkey/tray/notification/updater IPCs)
- `db.rs` — Bundled SQLite + FTS5 local chat/bookmark cache (user-ID isolated)
- `media_cache.rs` — Bounded media blob cache with path-traversal protection
- `media_perms.rs` — WebView2 `PermissionRequested` handler (strictly scoped to LiteCord origins) + OS mic/sound settings launchers
- `game_mode.rs` — `is_foreground_fullscreen` & privacy-safe `get_active_game`
- `overlay.rs` — Always-on-top mini voice overlay window management
- `screen_preview.rs` — Native Win32 running windows & display thumbnails
- `ping.rs` — Validated TCP handshake RTT probe
- `telemetry.rs` — Process private/working-set RAM & CPU snapshot
- `hotkeys.rs` — Global PTT/mute/deafen shortcut registration
- `tray.rs` & `window_sleep.rs` — System tray icon & low-RAM sleep/wake
- `updater.rs` — Tauri v2 signed updater status/check/download/install/restart

### `supabase/` Structure
- `migrations/` — `0001_core_schema.sql` through `0024_recovery_storage_rls.sql`
- `functions/` — `livekit-token/index.ts`, `livekit-mod/index.ts`, `webhook/index.ts`
- `tests/` — `core_rls_test.sql`, `v1_security_test.sql`

---

## 4. Backend, Database Schema, Storage & Security Summary

### Live Supabase `LiteCord` (`<YOUR_PROJECT_REF>`)
- **66 `public` tables:** `audit_logs`, `auto_roles`, `automod_rules`, `bookmarks`, `categories`, `channel_members`, `channel_permission_overrides`, `channels`, `connected_accounts`, `contact_privacy_prefs`, `cosmetic_gifts`, `custom_emojis`, `custom_sounds`, `dm_e2ee_keys`, `dm_members`, `dm_threads`, `event_attendance`, `event_rsvps`, `forum_posts`, `forum_tags`, `friendships`, `guest_invites`, `lfg_lobbies`, `member_roles`, `member_timeouts`, `member_warnings`, `member_xp`, `message_reactions`, `message_threads`, `messages`, `moderation_actions`, `notifications`, `poll_options`, `poll_votes`, `polls`, `pomodoro_sessions`, `profiles`, `read_states`, `reports`, `roles`, `saved_messages`, `scheduled_events`, `scheduled_messages`, `server_automations`, `server_backups`, `server_bans`, `server_folders`, `server_invites`, `server_members`, `server_profiles`, `server_safety_settings`, `server_templates`, `servers`, `soundboard_clips`, `stage_participants`, `stage_sessions`, `support_tickets`, `user_security_questions`, `voice_room_participants`, `voice_sessions`, `webhooks`, `welcome_settings`, `whiteboards`, `wiki_pages`, `xp_reward_roles`, `xp_settings`
- **31 Realtime publication tables (`supabase_realtime`):** `automod_rules`, `channel_members`, `channel_permission_overrides`, `channels`, `cosmetic_gifts`, `dm_threads`, `forum_posts`, `friendships`, `lfg_lobbies`, `member_roles`, `member_timeouts`, `member_warnings`, `member_xp`, `message_reactions`, `message_threads`, `messages`, `moderation_actions`, `notifications`, `poll_votes`, `profiles`, `roles`, `scheduled_events`, `server_bans`, `server_members`, `server_profiles`, `servers`, `stage_participants`, `stage_sessions`, `support_tickets`, `voice_room_participants`, `wiki_pages`
- **30 `public` RPC functions:** `adjust_member_xp`, `check_voice_access`, `check_voice_mod_permission`, `consume_webhook_rate_limit`, `create_group_dm`, `create_server_with_defaults`, `discover_public_servers`, `find_user_by_handle`, `forward_message`, `get_security_question_by_email`, `is_username_available`, `is_webhook_creator_authorized`, `join_lfg_lobby`, `join_public_server`, `leave_group_dm`, `leave_lfg_lobby`, `manage_stage_participant`, `mark_channel_read`, `open_or_create_dm`, `purge_expired_ephemeral_messages`, `purge_member_messages`, `redeem_invite`, `rename_group_dm`, `reorder_server_categories`, `reorder_server_channels`, `reorder_server_roles`, `reset_password_with_security_answer`, `rls_auto_enable`, `search_messages_safe`, `set_security_question`
- **3 Edge Functions:** `livekit-token`, `livekit-mod`, `webhook`
- **12 Storage Buckets:**

| Bucket | Public | Size Limit | Allowed MIME Count |
|---|---|---|---|
| `attachments` | No | 50 MB | All safe (blocks `.svg`/`.html`/`.js`/`.exe`/etc. via RLS + `safe_uuid`) |
| `avatars` | Yes | 5 MB | 4 (`webp`, `png`, `gif`, `jpeg`) |
| `banners` | Yes | 5 MB | 4 (`webp`, `png`, `gif`, `jpeg`) |
| `custom-assets` | Yes | 5 MB | 14 (images + audio) |
| `custom-sounds` | No | 2 MB | 6 (audio) |
| `emojis` | Yes | 512 KB | 3 (`webp`, `png`, `gif`) |
| `group-icons` | Yes | 2 MB | 4 (`0024` fixed `c.name` → `objects.name` RLS bug) |
| `server-banners` | Yes | 5 MB | 4 |
| `server-emojis` | Yes | 512 KB | 3 |
| `server-icons` | Yes | 5 MB | 4 |
| `soundboard` | No | 5 MB | 11 (audio, MP3 up to 1 min) |
| `voice-messages` | No | 10 MB | 9 (`webm`, `ogg`, `mpeg`, `mp3`, `wav`, `x-wav`, `mp4`, `x-m4a`, `aac` — updated `0024`) |

### Security Hardening Applied
- **Strict CSP (`src-tauri/tauri.conf.json`):** `script-src 'self' 'wasm-unsafe-eval' blob:` (no `'unsafe-eval'`, inline `<script>` removed from `index.html` → **`0` CSP violations** verified in Playwright under exact CSP); `img-src`/`media-src`/`connect-src` allow `asset:`, `https://asset.localhost`, Supabase, LiveKit, Giphy/Tenor, GitHub releases, and safe HTTPS embeds
- **XSS / URL / File Safety:** `sanitizeUrl()`, safe Markdown/Wiki rendering, regex-validated cosmetic IDs (`^[a-z0-9-]{2,64}$`), filename sanitization & 52 MB cap in Rust `save_download_file`, CSV formula-injection escaping (`csvSafe.ts`), `SafeLinkDialog` phishing prompt
- **Tauri Capabilities (`src-tauri/capabilities/default.json`):** Scoped least-privilege ACLs for `main` window incl. `core:window:allow-destroy`, `core:webview:allow-set-webview-zoom`, `global-shortcut`, `notification`, `autostart`, `deep-link`, `opener`, `updater`
- **Signed Auto-Updater:** Minisign public key pinned in `tauri.conf.json`; private key kept strictly outside the repo (`~/.tauri/litecord.key`)
- **Secrets Scan (`gitleaks git .`):** `0` real secrets leaked (2 false-positive localStorage constant key names: `QUIET_HOURS_KEY`, `FAV_GIFS_KEY`)

---

## 5. Potato-PC Performance & Benchmarks

### Implemented Optimizations
- `@tanstack/react-virtual` virtualized message lists & bounded LRU SQLite cache (`db.rs`)
- WebView2 launch flags disabling background networking, component updates, extensions, sync, translate, `msWebOOUI`, `OptimizationHints`, `MediaRouter`
- LiveKit `adaptiveStream` (`pauseVideoInBackground: true`), `dynacast`, `singlePeerConnection`, zero hidden decoders for unwatched Screen Shares
- Lazy code-splitting for heavy secondary modules (`WhiteboardStudio` `80.28 kB`, `LiveKitEngine` `646.35 kB`, `StyleStudio` `22.86 kB`, `IntegrationsPanel` `44.29 kB`, `ForumView` `32.87 kB`, `OnboardingModal` `29.30 kB`, `EventsModal` `22.36 kB`)
- Async non-blocking `probe_ping_ms` (`spawn_blocking`), pause timers/stats when `document.hidden`, `Ultra-Potato` & `Game Mode` disabling glass blur and CSS/canvas animations
- `cargo` release profile: `lto = true`, `opt-level = "s"`, `codegen-units = 1`, `panic = "abort"`, `strip = true`

### Verified Build, Test & QA Results (`v1.3.2`)
| Check | Result |
|---|---|
| `npx tsc --noEmit` | **`0` errors** |
| `npm test` (Vitest) | **`11/11` test files, `76/76` tests passed** (`1.80s`) |
| `cargo test` | **`14/14` unit tests passed** (`0.22s`) |
| `npm run build` | **`0` errors** (`vite` `5.84s`, `2413` modules) |
| `npx tauri build` (signed NSIS) | **`LiteCord_1.3.2_x64-setup.exe` (`5.55 MiB`) + `.sig`** |
| Playwright exact-CSP check (`msedge`) | **`10/10` passed** (`0` CSP violations, `0` console/page errors, `4/4` live Giphy GIFs decoded, `18/18` stickers decoded, `WindowControls` `z-99999` hit-test verified at `1280×720` & `1920×1080`) |
| `gitleaks git .` | **`0` real leaks** (`2` false-positive storage key names) |
| Runtime RAM / Cold Startup Benchmarks | `[PARTIAL]` — Live process RAM/CPU telemetry hooks (`telemetry.rs`) are wired; fresh signed-in `v1.3.2` desktop benchmark numbers not re-measured in this headless run |

---

## 6. Release History (`v1.0.8` → `v1.4.0`)
- **`v1.4.0`** — 100% Open-Source Self-Hostable ("Bring Your Own Backend" / BYOB) Public Release:
  * **Dynamic Runtime Server Config (`src/lib/serverConfig.ts` + Rust IPCs):** Priority order (runtime `localStorage` + Tauri `server_config.json` → optional local dev `.env`). Public releases ship with **ZERO** baked personal backend credentials. Strictly blocks `service_role` JWTs and `sb_secret_` keys.
  * **First-Run `ServerSetupWizard.tsx` & `OfflineWorkspace.tsx`:** 3 clear onboarding paths (**Join Friend 1-Click Invite Code**, **Connect Your Own Supabase**, **Use Offline / Local LAN Mode**). Fixed offline Whiteboard Studio dynamic import by statically bundling it into `OfflineWorkspace.tsx`.
  * **Admin Invite Code & Server Switcher (`ServerConnectionCard.tsx`):** Inside Settings → My Account & Login footer: **`Copy 1-Click Friend Invite Code`** (`litecord-cfg:<base64url>`) and **`Switch / Disconnect Server`**.
  * **Clean Reproducible Schema & Scripts:** `supabase/0001_litecord_full_schema.sql` (`6,982` lines, `0` personal refs/emails/rows), Edge Functions (`livekit-token`, `livekit-mod`, `webhook`), `scripts/setup-backend.ps1` / `.sh`, `LICENSE` (MIT), `SELF_HOST_GUIDE.md`, animated `README.md`, `docs/media/hero-banner.svg`, Remotion `1080p60` launch film `LiteCord-v1.4.0-Intro.mp4` + `litecord-intro-preview.gif` (`2.67 MB`), and 4 verified `1280×720` screenshots.
- **`v1.3.7`** (`01f10c8`) — 4 Screenshot UI/UX Fixes:
  * Dedicated full-width `28px` native titlebar strip (`WindowControls.tsx` + `pt-[28px]` shell in `App.tsx`, removed `pr-[114px]` from `Topbar.tsx`) so `LC · LiteCord` and `— □ ×` can **never** overlap `Inbox`, `...`, or any Topbar button.
  * Rendered selected animated avatar decoration (`<DecoratedAvatar />`) in both the bottom-left **User Dock** and **Status Menu popover** (`Sidebar.tsx`).
  * Organized self `ProfilePopover` card (`Copy User ID` / `Close` darker contrast pills over light banners, `ABOUT ME` inside its own clean rounded surface card with `z-10`).
  * `ScreenShareModal`: defaults to `Applications` tab and clicking **`Entire Screen`** launches the native WebView2 picker directly (no empty black monitor box in between).
- **`v1.3.6`** (`03b4673`) — Bundle Splitting, Strict Gitleaks, Offline Media/Outbox/Voice UI, E2EE DM Encrypt/Decrypt & Async Rust LAN Daemon:
  * **Potato-PC Bundle Splitting & Strict Gitleaks:** Function-based Vite `manualChunks` reduced main entry `index-*.js` from **`2,316.41 kB` (`608.50 kB` gzip)** down to **`1,018.23 kB` (`242.56 kB` gzip)** (**−56.0% raw / −60.1% gzip**) and `LiveKitEngine` from `646.35 kB` to **`28.93 kB`** (`vendor-livekit`, `vendor-supabase`, `vendor-motion`, `vendor-radix`, `vendor-icons`, `vendor-virtual`, `feat-settings`, and lazy `vendor-krisp` cached separately). Added tight `.gitleaks.toml` allowlisting strictly the 2 verified false-positive localStorage key-name constants (`lc.quietHours.v1`, `lc.favoriteGifs.v1`) → **`gitleaks git .`: 0 leaks**.
  * **Offline Outbox inline UI + `"Keep Available Offline"` + Voice Memo Drafts:** Inline **`Queued (Offline)`** badge with working **`Edit`** and **`Cancel`** buttons on every queued bubble (`MessagePane.tsx`, `useAppStore.ts`). Extended `src-tauri/src/media_cache.rs` with `get`/`has`/`remove` + async IPCs, added `src/lib/offlineMedia.ts`, wired right-click **`Keep Available Offline`** / **`Remove Offline Copy`** + Offline badge on chat images & files, and queued offline voice memo drafts (cancel / auto-upload on reconnect).
  * **Transparent E2EE DM Auto Encrypt/Decrypt:** Wired `src/lib/e2ee.ts` via `src/lib/dmE2eeState.ts` into `Topbar.tsx` (Enable/Disable E2EE toggle), `useAppStore.ts` (`sendMessage` AES-GCM encrypts outgoing body before Supabase insert), and `MessagePane.tsx` (transparent decrypt, in-memory cache, `Lock` E2EE badge, clean fallback). Verified with `src/lib/e2ee.test.ts`.
  * **Real 2-PC Async Rust LAN Daemon (`src-tauri/src/lan.rs`):** Pure `std::net` UDP broadcast discovery (`47891`) + TCP framed chat & sanitized file drop (`47892`), 4-digit pairing PIN, explicit Decline LEFT / Allow RIGHT gate, 25 MB cap, 0 path traversal, 0 main-thread blocking. Verified by `cargo test` loopback TCP pairing + chat + hostile-filename file drop roundtrip.
  * **Offline Speech Tooltips:** Clean `"Requires internet"` tooltip & disabled state on `VoiceMessagePlayer.tsx` (`Transcribe`) and `LiveCaptionsOverlay.tsx`.
- **`v1.3.5`** — Screenshot Fixes + Complete Offline-First Engine & Local LAN Suite:
  * **Screenshot & UX Fixes:** `WhiteboardStudio` offline backup/merge + `Templates -> Mind Map` auto-fit + sticky signature dash/shadow reset, `VoiceStage` single-row horizontal call bar (`flex-nowrap overflow-x-auto`) fixing mid-size vertical stacking, `ProfilePopover` 2-column balanced zero-scroll layout (`w-[min(680px,96vw)]` for other users, `w-[min(440px,96vw)]` self), `Topbar` hides `Server Settings` inside DM/Friends `...` menu, `WindowControls` neutral-tone non-overlapping `BrandMark · LiteCord` seal placed cleanly left of `— □ ×`, `SettingsModal` working `@username` & `#CODE` Copy buttons with clipboard fallback, `ScreenShareModal` one-click Share on Window/Display cards, floating `UiZoomHud` (`Zoom 110%`) on `Ctrl + Mouse Wheel` / `Ctrl + +/- / 0`
  * **Offline-First Engine & Local LAN Suite:** Rust async parameterized `offline_outbox` SQLite table + FIFO idempotent auto-flush queue (`offlineOutbox.ts`), calm `OfflineBanner` with quick action chips, lazy-loaded `ScratchpadModal` (Markdown, checklists, Bangla/English, Send to Chat), lazy-loaded `LanModeModal` (opt-in OFF by default, 4-digit pairing PIN, Decline LEFT / Allow RIGHT, path-traversal-proof file drop), Pomodoro ambient volume slider + native toast alerts, safe recursive-descent `safeCalc.ts` (`ZERO eval()/new Function()`) calculator + unit/cached-currency converter inside `Ctrl+K`, and lazy-loaded `OfflineMiniGamesModal` (English+Bangla Typing Test, 2048 w/ Undo, Tic-Tac-Toe vs AI)
- **`v1.3.4` (`00cf0ab`)** — 7-Point Real-Test Polish + 5 Rich-Mode Micro-Polish Upgrades:
  * **Fixes:** `WhiteboardStudio` pointer capture + direct `objectsRef.current` live mutations (zero stale-ref 1px dot bug, 60fps strokes, default click-to-place shape, `28px` window control clearance), upgraded `WatchTogetherModal` (YouTube `/shorts/`/`/live/`, Vimeo, TikTok, Facebook, Instagram, `.mp4`/`.webm`/`.mov`/`.mp3`/`.wav`/`.ogg`, synced local Upload File via Supabase Storage `attachments` + Open in Browser fallback), replaced Facebook/Instagram black iframe errors with clean Rich Media Preview Cards (`RichText.tsx`), hardened `openSafeUrl` opener fallback, widened `RightDrawer` resize (`240px–440px`, `7px` grab handle, unclipped `ABOUT ME` bio), balanced compact `ProfilePopover` (`368px`, `max-h-[min(88vh,640px)]`, scroll reset, top-right `Copy User ID` icon button with no raw UUID footer), crisp circular status dots (`StatusIcon.tsx`), `overscroll-behavior: contain` + `StyleStudio` `lc-scroll`, `toggleSelfDeafen` auto-unmute fix, and `EmojiPicker` GIF upgrade (`limit=30` + 11 popular mood pills + broken-tile hide)
  * **Rich-Mode Micro-Polish (gated behind `useRichMotion()`, 0 overhead in Ultra-Potato/Game/reduced-motion):** Dual Spring Caret `<SmoothInput>` (stiffness 500, damping 30, mass 0.5) & 2D `<SmoothTextarea>` (stiffness 520, damping 32, mass 0.45, Bangla IME & selection safe) (`SmoothCaret.tsx`), top-center embossed `<BrandMark /> · LiteCord` seal with center-out `TextRoll` & About popover (`WindowControls.tsx`), compact `@number-flow/react` `<RollingNumber>` in Pomodoro/Events/Slowmode/Friends count, pure-CSS sliding-underline animated external links (`.lc-link-anim` + 10×10 diagonal arrow) & fade-edge `<FadeScrollArea>` (`.lc-fade-scroll`), 5 morphing SVG theme toggle icons (`ThemeToggleIcons.tsx` in Settings → Appearance), and `<MorphingMiniPill>` (`44px ↔ 260px` spring pill) for minimized Pomodoro & Watch Together
- **`v1.3.3` (`64f2533`)** — Master Desktop Runtime Fix: converted `overlay_set_enabled` (Tauri v2 Windows WebView2 COM deadlock) and all SQLite/cache/download/telemetry IPCs to `async fn` + `spawn_blocking`, added `PRAGMA busy_timeout = 5000`, 3s PowerShell snapshot kill timeout, strict 8s Rust + 8.5s JS `updater_check` timeouts, explicit `cmd_win_minimize`/`cmd_win_toggle_maximize`/`cmd_win_close` at `z-[99999]` (`h-[28px]`), `GlobalModalsRoot` + `useModalStore` moving all `...` menu modals out of `<header>` (fixing `Server Settings` on Home), static `StyleStudio` import (`<150ms`), native Win32 pure-Rust `CF_DIB` `copy_image_dib_to_clipboard` + `clipboardImage.ts`, `blob.size < 500` voice message assertion, `http://asset.localhost` CSP
- **`v1.3.2` (`dac528d`)** — Emergency Recovery: `WindowControls` `z-[99999]` + Rust fallbacks + `core:window:allow-destroy`, duplicate Auth/Splash/Topbar controls removed, `ViewErrorBoundary`, `index.html` inline script moved (0 CSP violations), CSP updated, `save_download_file` Rust command, `MessagePane` `attachmentsJson`/poisoned-ref fix + `.ico` + Retry, `0024` live storage RLS fix (`group_icons` + `safe_uuid` + `voice-messages` MP4/AAC/MP3), Style Studio voice/discover navigation fix, Supabase fetch timeouts, GIF timeout/Retry, LiveKit `startAudio`/unmuted attach
- **`v1.3.1` (`500d14c`)** — DM list collapse fix, hide `RightDrawer` on Style Studio, 26 `ProfileEffect` SVG motifs, avatar decorations in VC/chat/DM, Free Cosmetic Gift System (`0023`), `Animated cosmetics & effects` toggle, inline YouTube Shorts, fixed-height `In Voice` card, always-visible VC `⋮`, reaction pill jitter fix, Game Activity + compact overlay VC pill, soundboard background play, server icon VC hover tooltip, `.webp` MIME fallback
- **`v1.3.0` (`b123f35`)** — 122 free animated cosmetics, `unslop`-polished Style Studio, zero-drift wrappers, `0022_v13_cosmetics.sql`
- **`v1.2.0` (`eb7ddec`)** — Phase 3 unique features (10 modules, `0021`) + avatar frame status z-order fix
- **`v1.1.0` (`5ee34c3`)** — Phase 2 expansion + Pro Collaborative Whiteboard Studio (12 features, `0019`–`0020`)
- **`v1.0.25` (`3f8b927`)** — Cross-PC clock-skew presence fix, Lobby flicker fix, static core modals
- **`v1.0.24` (`deae855`)** — 2FA (`aal2`), bio formatter, Auto-Idle fix, MP3 1-min soundboard (`0018`), async `probe_ping_ms`, UI freeze watchdog
- **`v1.0.23` (`f5b4f27`)** — Inline Channel Settings, VC pre-join cards, Security Question Settings card, ScreenShare instant list
- **`v1.0.22` (`8390aa5`)** — `CloseRequested` overlay scoping, Win32 overlay IPC throttle, tooltip deadlock fix
- **`v1.0.21` (`55d9bbf`)** — Static modals, Win32 screen previews, undeafen auto-unmute
- **`v1.0.20` (`310a66a`)** — 11 signature features (`0017`)
- **`v1.0.14`–`v1.0.19`** — Official LC branding, Krisp CSP fix, single-path audio, Lightbox pan/zoom, YouTube/FB/TikTok/IG inline embeds, Panda stickers, GIF favorites, unread DM rail badges

---

## 7. Known Bugs, Remaining Gaps & Next Roadmap
- `[PARTIAL]` **Live 2-user physical mic/speaker voice call & signed-in 5-min desktop soak test** — `src/features/call/LiveKitEngine.tsx` & `src/App.tsx`: requires user's desktop session with real audio hardware.
- `[PARTIAL]` **Physical 2-PC Wi-Fi LAN test** — `src-tauri/src/lan.rs` & `src/features/lan/LanModeModal.tsx`: unit + loopback TCP roundtrip tests pass; needs real 2-PC test on the same Wi-Fi/hotspot.
- `[PARTIAL]` **Voice-to-Text & Live Captions offline mode** — Intentionally kept online-only per user decision; shows clean `"Requires internet"` tooltip when offline.
- `[PARTIAL]` **Bangla ↔ English Translate API** — `src/lib/translate.ts`: works when online/configured; graceful fallback otherwise.
- `[LOCAL]` **Server Folders sync, Account Switcher, App Lock, Privacy Blur, Replay Buffer, Quiet Hours, Welcome Back Digest** — stored locally per device; could optionally be synced to Supabase tables (`server_folders`, `contact_privacy_prefs`) in a future release.
- `[PARTIAL]` **Fresh `v1.3.6` desktop RAM/CPU/cold-startup benchmark numbers** — `src-tauri/src/telemetry.rs` is live; record exact numbers during a signed-in desktop session.
