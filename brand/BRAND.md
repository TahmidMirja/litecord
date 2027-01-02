# LiteCord — Official Brand Identity & Asset Guide

![LiteCord Official Brand Identity Sheet](./litecord_brand_identity.png)

> **Official Mark Name:** **LC Acoustic Monogram**  
> **Tagline:** *Fast, calm, free voice & chat*  
> **Status:** Approved & integrated across Web, React UI, Tauri Desktop, System Tray, and Windows NSIS Installer.

---

## 1. Meaning & Symbolism

The **LC Acoustic Monogram** combines three simple, mathematically balanced elements inside a rounded squircle container:

| Element | Visual Role | Meaning |
| --- | --- | --- |
| **`L`** | Bold rounded anchor cradling the mark | **Lite** — ultra-lightweight, fast, zero-bloat performance built for everyday PCs. |
| **`C`** | Concentric open acoustic arc nested inside `L` | **Cord** — voice channels, audio connection, and calm community conversations. |
| **`•`** | Crisp circular node centered inside the mouth of `C` | **Live Pulse** — real-time voice/chat presence and instant connection. |

Together, the `L` cradling `C•` reads immediately as **`LC`** (**LiteCord**) at `512px` desktop size *and* stays unmistakably clear at `16px` taskbar/tray size — while also evoking a modern headset/acoustic chat node.

**Geometry & Optical Precision (512×512 viewBox):**
- Squircle tile: `x=22, y=22, width=468, height=468, rx=111.4`
- `L` stroke: `54px`, elbow radius `66px`
- `C` arc: outer radius `89px`, stroke `49px`, opening half-angle `50°`
- `•` live dot: radius `23px`, exact symmetric clearance **`16.41px`** from both `C` endcaps so it never muddies at small sizes
- Top edge of `L` aligns with top edge of `C` (`y=127`); right edge of `L` foot aligns with right edge of `•` (`x=392`)

---

## 2. Official Color Palette

| Role | Hex | Usage |
| --- | --- | --- |
| **Cobalt Highlight** | `#5E8AF8` | Top gradient stop of primary app icon |
| **Cobalt Base** | `#365ED6` | Bottom gradient stop of primary app icon |
| **Signature Accent** | `#4F7DF3` | In-app buttons, links, active states, UI `BrandMark` |
| **Live Voice Node** | `#D6E5FF` | Pulse dot inside the Cobalt icon |
| **Pure Mark Ink** | `#F4F6FB` / `#FFFFFF` | Primary `L`/`C` strokes & light wordmark text |
| **Obsidian Slate** | `#111317` / `#1C202C` | App shell surface, dark icon variant & NSIS sidebar |

---

## 3. Wordmark Rules

- Primary lockup pairs the **Signature Cobalt** icon with **`Lite`** (White `#F4F6FB` on dark / Obsidian `#111317` on light) + **`Cord`** (`#648EF6` on dark / `#365ED6` on light).
- Exported lockups live in [logo/wordmark/](file:///d:/Litecord/brand/logo/wordmark/).

---

## 4. Folder Structure (`d:\Litecord\brand\`)

```text
brand/
├── BRAND.md                              # This brand documentation & meaning note
├── litecord_brand_identity.png           # Full visual brand identity overview sheet
├── logo/
│   ├── cobalt/                           # Primary Signature Cobalt app icon suite
│   │   ├── litecord-cobalt.svg
│   │   ├── litecord-cobalt-{512,256,128,64,32,16}.png
│   │   ├── litecord-cobalt.webp
│   │   └── litecord-cobalt.ico           # Multi-DPI ICO (16,24,32,48,64,128,256)
│   ├── obsidian/                         # Dark Obsidian Slate alternate suite
│   │   ├── litecord-obsidian.svg
│   │   ├── litecord-obsidian-{512,256,128,32}.png
│   │   ├── litecord-obsidian.webp
│   │   └── litecord-obsidian.ico
│   ├── glyph/                            # Transparent LC• mark-only overlays
│   │   ├── litecord-glyph-white.{svg,png}
│   │   └── litecord-glyph-cobalt.{svg,png}
│   ├── wordmark/                         # Full horizontal LiteCord lockups
│   │   ├── litecord-wordmark-dark.png
│   │   └── litecord-wordmark-light.png
│   └── installer/                        # Copies of Windows NSIS wizard BMPs
│       ├── nsis-header-150x57.bmp        # 24-bit uncompressed BMP
│       └── nsis-sidebar-164x314.bmp      # 24-bit uncompressed BMP
└── rejected/                             # Archived drafts & alternative concepts
    ├── concept-a-ai-lc-cord.jpg
    ├── concept-b-ai-wing-bubble.jpg
    ├── concept-c-ai-cord-knot.jpg
    ├── vector-studies-comparison.png
    ├── study-1-lc-obsidian-draft.png
    ├── study-2-lc-cobalt-draft.png
    └── study-3-speech-wave-bubble.png
```

---

## 5. Active App Integration Map

Every surface inside the project uses the approved **LC Acoustic Monogram**:

| Surface | File(s) |
| --- | --- |
| **Web Favicon** | [index.html](file:///d:/Litecord/index.html) (inline SVG data URI) |
| **Public Vector Icon** | [public/litecord.svg](file:///d:/Litecord/public/litecord.svg) |
| **Bundled Logo WebP** | [src/assets/generated/brand/litecord-logo.webp](file:///d:/Litecord/src/assets/generated/brand/litecord-logo.webp) |
| **Reusable UI Component** | [src/components/ui/BrandMark.tsx](file:///d:/Litecord/src/components/ui/BrandMark.tsx) (`mark`, `logo`, `glyph` variants) |
| **Splash Screen** | [src/features/auth/SplashScreen.tsx](file:///d:/Litecord/src/features/auth/SplashScreen.tsx) |
| **Login / Signup Screen** | [src/features/auth/AuthGate.tsx](file:///d:/Litecord/src/features/auth/AuthGate.tsx) |
| **Home / DM Rail Button** | [src/components/shell/Dock.tsx](file:///d:/Litecord/src/components/shell/Dock.tsx) (`variant="glyph"`) |
| **Settings → About & Developer** | [src/features/about/AboutDeveloperTab.tsx](file:///d:/Litecord/src/features/about/AboutDeveloperTab.tsx) |
| **Desktop / Taskbar / Tray Icons** | `src-tauri/icons/{32x32,128x128,128x128@2x,icon}.png`, `src-tauri/icons/icon.ico` |
| **Windows NSIS Installer `.exe` & Setup Wizard** | [src-tauri/tauri.conf.json](file:///d:/Litecord/src-tauri/tauri.conf.json) (`installerIcon`, `headerImage: nsis-header.bmp`, `sidebarImage: nsis-sidebar.bmp`) |

> **Note:** Existing `.exe` setup files inside `src-tauri/target/release/bundle/nsis/` (e.g., `LiteCord_1.0.12_x64-setup.exe`, `LiteCord_1.0.13_x64-setup.exe`) were compiled **before** these icon & NSIS graphics updates. Running `npx tauri build` will produce the new installer with the LiteCord `.exe` icon, Setup titlebar icon, top-right header logo, and Obsidian Slate Welcome/Finish sidebar.

---

## 6. Rejected / Archived Concepts (`brand/rejected/`)

- **`concept-a-ai-lc-cord.jpg`** — Early AI exploration of the `L+C` monogram (inspired our final mathematically precise vector geometry).
- **`concept-b-ai-wing-bubble.jpg`** — Winged chat-bubble concept (too mascot/cat-like and visually close to Discord's Clyde silhouette).
- **`concept-c-ai-cord-knot.jpg`** — Interlocking cord-knot concept (attractive, but too complex at `16px` and resembled a VPN/fintech icon).
- **`study-3-speech-wave-bubble.png`** — Clean vector speech bubble with 3 bars (readable, but more generic than the unique `LC•` monogram).
- **`study-1-lc-obsidian-draft.png` / `study-2-lc-cobalt-draft.png` / `vector-studies-comparison.png`** — Early vector drafts prior to optical stroke tuning and symmetric `16.41px` dot halo spacing.
