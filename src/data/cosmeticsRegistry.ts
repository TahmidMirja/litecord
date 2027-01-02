// LiteCord v1.3.0 — 120 Original, 100% Free Forever Animated Cosmetics Registry
// Strictly allowlist-validated: ZERO external URLs, ZERO raw SVG/CSS injection, ZERO paywalls.

export type CosmeticCategory =
  | 'avatar_decoration'
  | 'nameplate'
  | 'profile_effect'
  | 'profile_frame'
  | 'bundle';

export type CosmeticTheme =
  | 'dark-noir'
  | 'ink-steel'
  | 'sakura-botanical'
  | 'frost-winter'
  | 'cosmic-eclipse'
  | 'cyberpunk-neon'
  | 'cozy-pets'
  | 'arcane-fantasy'
  | 'gaming-esports'
  | 'glass-minimal';

export type CosmeticColor =
  | 'purple'
  | 'blue'
  | 'green'
  | 'brown'
  | 'gold'
  | 'orange'
  | 'red'
  | 'pink'
  | 'white'
  | 'noir';

export type DecorationMotif =
  | 'arcane-ring' | 'ink-brush' | 'frost-wreath' | 'lightning' | 'cyber-hud'
  | 'cat-ears' | 'butterflies' | 'sakura' | 'thorn-rose' | 'celestial-halo'
  | 'ember-ring' | 'eclipse-wisps' | 'pixel-ring' | 'water-ripple' | 'fox-tail'
  | 'feather-wings' | 'glass-prism' | 'energy-disc' | 'dragon-crest' | 'starlight-orbit'
  | 'autumn-wreath' | 'ghost-flame' | 'minimal-glow';

export type NameplateMotif =
  | 'ravens' | 'starry-moon' | 'spirit-wolf' | 'sakura-branch' | 'rain-ripples'
  | 'cyber-grid' | 'shark-waves' | 'snowfall' | 'butterflies' | 'emerald-flames'
  | 'bonsai-breeze' | 'cat-paw' | 'aurora-wave' | 'glass-sweep' | 'ink-slash'
  | 'meteor-streak' | 'ember-trail' | 'horizon-glow' | 'frost-shimmer' | 'neon-bars'
  | 'midnight-clouds' | 'rose-petals' | 'minimal-strip';

export type EffectMotif =
  | 'ink-torii' | 'snowfall-sparkle' | 'shadow-ravens' | 'cherry-petals' | 'rising-embers'
  | 'cyber-glitch' | 'ocean-sunbeams' | 'butterfly-burst' | 'meteor-shower' | 'storm-flash'
  | 'aurora-mist' | 'golden-motes' | 'neon-rain' | 'eclipse-fog' | 'void-eyes'
  | 'frost-shards' | 'lantern-drift' | 'prism-caustics' | 'arcane-runes' | 'fireflies'
  | 'galactic-dust' | 'ink-ripples' | 'minimal-pulse';

export type FrameMotif =
  | 'autumn-cat' | 'solar-eclipse' | 'fairy-lights' | 'frost-corners' | 'gothic-thorns'
  | 'cyber-brackets' | 'sakura-vine' | 'ghost-flame' | 'glass-crystal' | 'constellation'
  | 'arcade-neon' | 'ink-scroll' | 'golden-laurel' | 'crimson-ribbon' | 'ocean-foam'
  | 'prism-bevel' | 'starlight-arch' | 'emerald-vines' | 'obsidian-edge' | 'ember-rim'
  | 'minimal-border';

export type CanvasParticleKind = 'none' | 'snow' | 'petals' | 'embers' | 'sparks' | 'rain' | 'stars' | 'bubbles' | 'leaves' | 'fireflies' | 'ink';

export interface CosmeticItem {
  id: string;
  name: string;
  category: CosmeticCategory;
  theme: CosmeticTheme;
  color: CosmeticColor;
  primary: string;
  secondary: string;
  accent: string;
  motif: DecorationMotif | NameplateMotif | EffectMotif | FrameMotif | 'bundle';
  particles?: CanvasParticleKind;
  variantGroup?: string;
  potatoSafe?: boolean;
  isNew?: boolean;
  featured?: boolean;
  description: string;
  bundleItems?: {
    avatarDecorationId?: string;
    nameplateId?: string;
    profileEffectId?: string;
    profileFrameId?: string;
  };
}

export const COSMETIC_COLORS: Array<{ id: CosmeticColor; label: string; hex: string }> = [
  { id: 'purple', label: 'Purple', hex: '#A855F7' },
  { id: 'blue', label: 'Blue', hex: '#3B82F6' },
  { id: 'green', label: 'Green', hex: '#22C55E' },
  { id: 'brown', label: 'Bronze', hex: '#A16207' },
  { id: 'gold', label: 'Gold', hex: '#F59E0B' },
  { id: 'orange', label: 'Orange', hex: '#F97316' },
  { id: 'red', label: 'Red', hex: '#EF4444' },
  { id: 'pink', label: 'Pink', hex: '#EC4899' },
  { id: 'white', label: 'Silver', hex: '#E2E8F0' },
  { id: 'noir', label: 'Noir', hex: '#334155' },
];

export const COSMETIC_THEMES: Array<{ id: CosmeticTheme; label: string }> = [
  { id: 'dark-noir', label: 'Dark Noir' },
  { id: 'ink-steel', label: 'Ink & Steel' },
  { id: 'sakura-botanical', label: 'Sakura' },
  { id: 'frost-winter', label: 'Frost' },
  { id: 'cosmic-eclipse', label: 'Cosmic' },
  { id: 'cyberpunk-neon', label: 'Cyberpunk' },
  { id: 'cozy-pets', label: 'Cozy Pets' },
  { id: 'arcane-fantasy', label: 'Arcane' },
  { id: 'gaming-esports', label: 'Esports' },
  { id: 'glass-minimal', label: 'Glass' },
];

const ID_RE = /^[a-z0-9-]{2,64}$/;

// --- 32 AVATAR DECORATIONS ---
export const AVATAR_DECORATIONS: CosmeticItem[] = [
  { id: 'dec-arcane-gold', name: 'Arcane Rings', category: 'avatar_decoration', theme: 'arcane-fantasy', color: 'gold', primary: '#F59E0B', secondary: '#FDE68A', accent: '#92400E', motif: 'arcane-ring', variantGroup: 'arcane-rings', featured: true, description: 'Orbiting gilded runic links spinning smoothly around your avatar.' },
  { id: 'dec-arcane-violet', name: 'Arcane Rings · Violet', category: 'avatar_decoration', theme: 'arcane-fantasy', color: 'purple', primary: '#A855F7', secondary: '#E9D5FF', accent: '#581C87', motif: 'arcane-ring', variantGroup: 'arcane-rings', description: 'Mystic violet orbiting rings with soft harmonic glow.' },
  { id: 'dec-arcane-cyan', name: 'Arcane Rings · Ice', category: 'avatar_decoration', theme: 'frost-winter', color: 'blue', primary: '#38BDF8', secondary: '#E0F2FE', accent: '#0369A1', motif: 'arcane-ring', variantGroup: 'arcane-rings', description: 'Frozen celestial links gliding around your circle.' },
  { id: 'dec-ink-steel', name: 'Etched Ink Brush', category: 'avatar_decoration', theme: 'ink-steel', color: 'noir', primary: '#0F172A', secondary: '#F8FAFC', accent: '#EF4444', motif: 'ink-brush', variantGroup: 'ink-brush', featured: true, isNew: true, description: 'Sumi-e ink brush halo with a crisp vermilion seal dot.' },
  { id: 'dec-ink-crimson', name: 'Crimson Ink Stroke', category: 'avatar_decoration', theme: 'ink-steel', color: 'red', primary: '#DC2626', secondary: '#1E293B', accent: '#FCA5A5', motif: 'ink-brush', variantGroup: 'ink-brush', description: 'Painted crimson brush stroke swirling over dark steel.' },
  { id: 'dec-frost-wreath', name: 'First Frost Wreath', category: 'avatar_decoration', theme: 'frost-winter', color: 'white', primary: '#E0F2FE', secondary: '#7DD3FC', accent: '#FFFFFF', motif: 'frost-wreath', isNew: true, description: 'Crystalline frost rim sparkling with delicate winter glints.' },
  { id: 'dec-lightning-blue', name: 'Stormbreaker Arc', category: 'avatar_decoration', theme: 'gaming-esports', color: 'blue', primary: '#60A5FA', secondary: '#E0F2FE', accent: '#2563EB', motif: 'lightning', variantGroup: 'lightning', description: 'Crackling cobalt lightning arcs circling your avatar.' },
  { id: 'dec-lightning-emerald', name: 'Toxic Surge Arc', category: 'avatar_decoration', theme: 'cyberpunk-neon', color: 'green', primary: '#4ADE80', secondary: '#DCFCE7', accent: '#15803D', motif: 'lightning', variantGroup: 'lightning', description: 'High-voltage emerald surge crackling continuously.' },
  { id: 'dec-cyber-hud-cyan', name: 'Cyber HUD Scanner', category: 'avatar_decoration', theme: 'cyberpunk-neon', color: 'blue', primary: '#22D3EE', secondary: '#0EA5E9', accent: '#ECFEFF', motif: 'cyber-hud', variantGroup: 'cyber-hud', isNew: true, description: 'Rotating dual-reticle scanner ticks and status arcs.' },
  { id: 'dec-cyber-hud-red', name: 'Ares Scanner', category: 'avatar_decoration', theme: 'cyberpunk-neon', color: 'red', primary: '#F87171', secondary: '#DC2626', accent: '#FEE2E2', motif: 'cyber-hud', variantGroup: 'cyber-hud', description: 'Crimson tactical reticle ring sweeping cleanly.' },
  { id: 'dec-cat-ears-noir', name: 'Cat Ears · Noir', category: 'avatar_decoration', theme: 'cozy-pets', color: 'noir', primary: '#1E293B', secondary: '#475569', accent: '#F472B6', motif: 'cat-ears', variantGroup: 'cat-ears', featured: true, description: 'Cute twitching obsidian cat ears with soft inner blush.' },
  { id: 'dec-cat-ears-pastel', name: 'Cat Ears · Sakura', category: 'avatar_decoration', theme: 'cozy-pets', color: 'pink', primary: '#FBCFE8', secondary: '#FFFFFF', accent: '#EC4899', motif: 'cat-ears', variantGroup: 'cat-ears', description: 'Soft pastel cat ears that gently perk and twitch.' },
  { id: 'dec-cat-ears-neon', name: 'Cat Ears · Cyber', category: 'avatar_decoration', theme: 'cyberpunk-neon', color: 'purple', primary: '#0F172A', secondary: '#22D3EE', accent: '#E879F9', motif: 'cat-ears', variantGroup: 'cat-ears', description: 'Dual-tone neon headset cat ears pulsing subtly.' },
  { id: 'dec-butterfly-noir', name: 'Noir Butterflies', category: 'avatar_decoration', theme: 'dark-noir', color: 'white', primary: '#E2E8F0', secondary: '#64748B', accent: '#FFFFFF', motif: 'butterflies', variantGroup: 'butterflies', description: 'Fluttering monochrome moths drifting around your portrait.' },
  { id: 'dec-butterfly-violet', name: 'Dusk Butterflies', category: 'avatar_decoration', theme: 'arcane-fantasy', color: 'purple', primary: '#C084FC', secondary: '#F472B6', accent: '#F5D0FE', motif: 'butterflies', variantGroup: 'butterflies', description: 'Iridescent twilight wings fluttering in smooth orbit.' },
  { id: 'dec-sakura-pink', name: 'Sakura Blossom Ring', category: 'avatar_decoration', theme: 'sakura-botanical', color: 'pink', primary: '#F9A8D4', secondary: '#FCE7F3', accent: '#DB2777', motif: 'sakura', variantGroup: 'sakura', featured: true, description: 'Delicate floating cherry blossoms turning gently.' },
  { id: 'dec-sakura-white', name: 'Moon Blossom Ring', category: 'avatar_decoration', theme: 'sakura-botanical', color: 'white', primary: '#F1F5F9', secondary: '#FBCFE8', accent: '#94A3B8', motif: 'sakura', variantGroup: 'sakura', description: 'Pale silver petals drifting beneath moonlit mist.' },
  { id: 'dec-thorn-rose-noir', name: 'Noir Thorn Roses', category: 'avatar_decoration', theme: 'dark-noir', color: 'noir', primary: '#334155', secondary: '#94A3B8', accent: '#0F172A', motif: 'thorn-rose', variantGroup: 'thorn-rose', description: 'Braided dark rose vines cradling your circle softly.' },
  { id: 'dec-thorn-rose-red', name: 'Crimson Thorn Roses', category: 'avatar_decoration', theme: 'dark-noir', color: 'red', primary: '#BE123C', secondary: '#FDA4AF', accent: '#4C0519', motif: 'thorn-rose', variantGroup: 'thorn-rose', description: 'Deep velvet roses breathing slowly along thorny arcs.' },
  { id: 'dec-celestial-halo', name: 'Celestial Halo', category: 'avatar_decoration', theme: 'cosmic-eclipse', color: 'gold', primary: '#FDE68A', secondary: '#F59E0B', accent: '#FFFFFF', motif: 'celestial-halo', description: 'Radiant star-crowned halo floating gently overhead.' },
  { id: 'dec-ember-orange', name: 'Rising Embers', category: 'avatar_decoration', theme: 'gaming-esports', color: 'orange', primary: '#FB923C', secondary: '#FDE047', accent: '#EA580C', motif: 'ember-ring', variantGroup: 'ember-ring', description: 'Warm ember ring shedding rising golden cinders.' },
  { id: 'dec-ember-crimson', name: 'Phoenix Cinder', category: 'avatar_decoration', theme: 'gaming-esports', color: 'red', primary: '#F43F5E', secondary: '#FB923C', accent: '#9F1239', motif: 'ember-ring', variantGroup: 'ember-ring', description: 'Molten phoenix glow pulsing smoothly.' },
  { id: 'dec-eclipse-wisps', name: 'Dark Eclipse Wisps', category: 'avatar_decoration', theme: 'cosmic-eclipse', color: 'noir', primary: '#1E1B4B', secondary: '#818CF8', accent: '#E0E7FF', motif: 'eclipse-wisps', isNew: true, description: 'Shadow corona tendrils swirling around a lunar rim.' },
  { id: 'dec-pixel-energy', name: 'Pixel Energy Ring', category: 'avatar_decoration', theme: 'gaming-esports', color: 'green', primary: '#22C55E', secondary: '#86EFAC', accent: '#14532D', motif: 'pixel-ring', description: 'Crisp retro stepped segments pulsing rhythmically.' },
  { id: 'dec-water-ripple', name: 'Raindrop Ripple', category: 'avatar_decoration', theme: 'glass-minimal', color: 'blue', primary: '#38BDF8', secondary: '#BAE6FD', accent: '#0284C7', motif: 'water-ripple', description: 'Calm concentric ripples expanding gracefully outward.' },
  { id: 'dec-fox-tail', name: 'Aurora Fox Curl', category: 'avatar_decoration', theme: 'cozy-pets', color: 'white', primary: '#E2E8F0', secondary: '#93C5FD', accent: '#F8FAFC', motif: 'fox-tail', description: 'Snowy fox ears and curling spirit wisps.' },
  { id: 'dec-feather-wings-dark', name: 'Shadow Angel Wings', category: 'avatar_decoration', theme: 'dark-noir', color: 'purple', primary: '#7C3AED', secondary: '#1E1B4B', accent: '#DDD6FE', motif: 'feather-wings', variantGroup: 'feather-wings', description: 'Layered twilight wings softly breathing left and right.' },
  { id: 'dec-feather-wings-gold', name: 'Seraph Wings', category: 'avatar_decoration', theme: 'arcane-fantasy', color: 'gold', primary: '#FCD34D', secondary: '#FEF3C7', accent: '#D97706', motif: 'feather-wings', variantGroup: 'feather-wings', description: 'Radiant golden feathers gliding calmly behind your circle.' },
  { id: 'dec-ghost-flame', name: 'Wisp Ghost Flame', category: 'avatar_decoration', theme: 'arcane-fantasy', color: 'green', primary: '#2DD4BF', secondary: '#99F6E4', accent: '#0F766E', motif: 'ghost-flame', description: 'Spectral teal flame tongues rising smoothly.' },
  { id: 'dec-autumn-wreath', name: 'Cozy Autumn Wreath', category: 'avatar_decoration', theme: 'cozy-pets', color: 'orange', primary: '#EA580C', secondary: '#F59E0B', accent: '#7C2D12', motif: 'autumn-wreath', description: 'Warm amber maple leaves gently swaying.' },
  { id: 'dec-energy-disc', name: 'Obsidian Energy Disc', category: 'avatar_decoration', theme: 'cyberpunk-neon', color: 'blue', primary: '#38BDF8', secondary: '#1E293B', accent: '#F472B6', motif: 'energy-disc', potatoSafe: true, description: 'Ultra-crisp dual-ring neon disc (0-canvas, Potato-Safe).' },
  { id: 'dec-minimal-prism', name: 'Glass Prism Rim', category: 'avatar_decoration', theme: 'glass-minimal', color: 'white', primary: '#E2E8F0', secondary: '#60A5FA', accent: '#C084FC', motif: 'minimal-glow', potatoSafe: true, description: 'Pure-CSS specular rim with near-zero CPU usage.' },
  { id: 'dec-minimal-cobalt', name: 'Cobalt Pulse Ring', category: 'avatar_decoration', theme: 'glass-minimal', color: 'blue', primary: '#4F7DF3', secondary: '#93C5FD', accent: '#1D4ED8', motif: 'minimal-glow', potatoSafe: true, description: 'LiteCord signature cobalt ring — crisp and feather-light.' },
  { id: 'dec-minimal-bronze', name: 'Bronze Halo Ring', category: 'avatar_decoration', theme: 'glass-minimal', color: 'brown', primary: '#D97706', secondary: '#FDE68A', accent: '#78350F', motif: 'minimal-glow', potatoSafe: true, description: 'Warm brushed bronze minimal ring (Potato-Safe).' },
];

// --- 26 NAMEPLATES (224x42px horizontal pill banners w/ left scrim) ---
export const NAMEPLATES: CosmeticItem[] = [
  { id: 'np-ravens-noir', name: 'Midnight Ravens', category: 'nameplate', theme: 'dark-noir', color: 'noir', primary: '#1E293B', secondary: '#475569', accent: '#CBD5E1', motif: 'ravens', featured: true, description: 'Gliding silhouettes of ravens crossing pale moonlit mist.' },
  { id: 'np-starry-moon', name: 'Starlight Crescent', category: 'nameplate', theme: 'cosmic-eclipse', color: 'white', primary: '#0F172A', secondary: '#334155', accent: '#F8FAFC', motif: 'starry-moon', description: 'Twinkling constellations curving into a silver crescent.' },
  { id: 'np-spirit-wolf', name: 'Spirit Wolf Gaze', category: 'nameplate', theme: 'dark-noir', color: 'white', primary: '#111827', secondary: '#64748B', accent: '#C084FC', motif: 'spirit-wolf', isNew: true, description: 'Cool nocturnal fur mist with a subtle glowing blink.' },
  { id: 'np-sakura-branch', name: 'Blossoming Branch', category: 'nameplate', theme: 'sakura-botanical', color: 'pink', primary: '#3B1E2E', secondary: '#F472B6', accent: '#FBCFE8', motif: 'sakura-branch', featured: true, description: 'Swaying cherry blossom branch shedding drifting petals.' },
  { id: 'np-rain-ripples', name: 'Pitter Patter Pond', category: 'nameplate', theme: 'sakura-botanical', color: 'green', primary: '#142621', secondary: '#34D399', accent: '#A7F3D0', motif: 'rain-ripples', description: 'Calm rain rings pulsing across dark emerald lily water.' },
  { id: 'np-cyber-grid-cyan', name: 'Cyber Grid Pulse', category: 'nameplate', theme: 'cyberpunk-neon', color: 'blue', primary: '#0B1726', secondary: '#06B6D4', accent: '#67E8F9', motif: 'cyber-grid', variantGroup: 'cyber-grid', description: 'Perspective neon grid sweeping horizontally with scanline glow.' },
  { id: 'np-cyber-grid-pink', name: 'Synthwave Horizon', category: 'nameplate', theme: 'cyberpunk-neon', color: 'pink', primary: '#24112E', secondary: '#EC4899', accent: '#F9A8D4', motif: 'cyber-grid', variantGroup: 'cyber-grid', description: 'Retro magenta horizon pulses cruising behind your name.' },
  { id: 'np-shark-waves', name: 'Abyssal Fin', category: 'nameplate', theme: 'gaming-esports', color: 'blue', primary: '#0C2438', secondary: '#38BDF8', accent: '#BAE6FD', motif: 'shark-waves', description: 'Sleek shark fin gliding smoothly across rolling ocean swells.' },
  { id: 'np-snowfall-drift', name: 'Snow Day Drift', category: 'nameplate', theme: 'frost-winter', color: 'blue', primary: '#17253B', secondary: '#93C5FD', accent: '#FFFFFF', motif: 'snowfall', description: 'Soft diagonal snow flurries twinkling over slate twilight.' },
  { id: 'np-butterflies-noir', name: 'Butterfly Waltz', category: 'nameplate', theme: 'dark-noir', color: 'white', primary: '#18181B', secondary: '#94A3B8', accent: '#FFFFFF', motif: 'butterflies', description: 'Silver moths fluttering gracefully along the right edge.' },
  { id: 'np-emerald-flames', name: 'Spectral Flame', category: 'nameplate', theme: 'arcane-fantasy', color: 'green', primary: '#062620', secondary: '#14B8A6', accent: '#5EEAD4', motif: 'emerald-flames', description: 'Layered teal spirit flames licking horizontally.' },
  { id: 'np-bonsai-breeze', name: 'Bonsai Breeze', category: 'nameplate', theme: 'sakura-botanical', color: 'pink', primary: '#2D1B2A', secondary: '#EC4899', accent: '#FDE68A', motif: 'bonsai-breeze', description: 'Delicate pink bonsai silhouette nodding in evening wind.' },
  { id: 'np-cat-paw-wave', name: 'Cozy Cat Paws', category: 'nameplate', theme: 'cozy-pets', color: 'brown', primary: '#271E18', secondary: '#D97706', accent: '#FDE68A', motif: 'cat-paw', description: 'Warm mocha backdrop with a subtle bobbing paw silhouette.' },
  { id: 'np-aurora-wave', name: 'Northern Aurora', category: 'nameplate', theme: 'frost-winter', color: 'green', primary: '#0F1C2A', secondary: '#34D399', accent: '#60A5FA', motif: 'aurora-wave', isNew: true, description: 'Flowing emerald & cobalt aurora ribbons across night sky.' },
  { id: 'np-glass-sweep', name: 'Obsidian Glass Sweep', category: 'nameplate', theme: 'glass-minimal', color: 'white', primary: '#181C24', secondary: '#4F7DF3', accent: '#E2E8F0', motif: 'glass-sweep', potatoSafe: true, description: 'Frosted specular highlight gliding across matte slate.' },
  { id: 'np-ink-slash', name: 'Steel Ink Slash', category: 'nameplate', theme: 'ink-steel', color: 'red', primary: '#181A20', secondary: '#EF4444', accent: '#F8FAFC', motif: 'ink-slash', isNew: true, description: 'Crisp brush blade flash with drifting monochrome ink.' },
  { id: 'np-meteor-streak', name: 'Meteor Trail', category: 'nameplate', theme: 'cosmic-eclipse', color: 'gold', primary: '#171526', secondary: '#F59E0B', accent: '#FEF3C7', motif: 'meteor-streak', description: 'Shooting stars streaking smoothly over deep indigo.' },
  { id: 'np-ember-trail', name: 'Ember Horizon', category: 'nameplate', theme: 'gaming-esports', color: 'orange', primary: '#26140D', secondary: '#F97316', accent: '#FDE047', motif: 'ember-trail', description: 'Warm glowing embers drifting rightward like camp sparks.' },
  { id: 'np-horizon-gold', name: 'Sunlit Radiance', category: 'nameplate', theme: 'arcane-fantasy', color: 'gold', primary: '#261D12', secondary: '#F59E0B', accent: '#FEF08A', motif: 'horizon-glow', description: 'Breathing solar disc radiating calm golden rings.' },
  { id: 'np-frost-shimmer', name: 'Crystal Shimmer', category: 'nameplate', theme: 'frost-winter', color: 'white', primary: '#15202E', secondary: '#BAE6FD', accent: '#FFFFFF', motif: 'frost-shimmer', potatoSafe: true, description: 'Minimal frosted shimmer line (zero-canvas Potato-Safe).' },
  { id: 'np-neon-bars', name: 'Equalizer Pulse', category: 'nameplate', theme: 'cyberpunk-neon', color: 'purple', primary: '#171024', secondary: '#A855F7', accent: '#22D3EE', motif: 'neon-bars', potatoSafe: true, description: 'Rhythmic synth equalizer bars dancing softly.' },
  { id: 'np-midnight-clouds', name: 'Velvet Storm', category: 'nameplate', theme: 'dark-noir', color: 'purple', primary: '#151320', secondary: '#6366F1', accent: '#C7D2FE', motif: 'midnight-clouds', description: 'Rolling indigo clouds with distant silver flashes.' },
  { id: 'np-rose-petals', name: 'Crimson Petals', category: 'nameplate', theme: 'dark-noir', color: 'red', primary: '#241016', secondary: '#E11D48', accent: '#FDA4AF', motif: 'rose-petals', description: 'Dark velvet rose petals gliding across obsidian.' },
  { id: 'np-minimal-cobalt', name: 'Slate Cobalt Bar', category: 'nameplate', theme: 'glass-minimal', color: 'blue', primary: '#151B28', secondary: '#4F7DF3', accent: '#93C5FD', motif: 'minimal-strip', potatoSafe: true, description: 'Ultra-light pure-CSS cobalt edge accent (0% CPU).' },
  { id: 'np-minimal-emerald', name: 'Slate Emerald Bar', category: 'nameplate', theme: 'glass-minimal', color: 'green', primary: '#12201B', secondary: '#23A559', accent: '#86EFAC', motif: 'minimal-strip', potatoSafe: true, description: 'Ultra-light pure-CSS emerald accent (0% CPU).' },
  { id: 'np-minimal-rose', name: 'Slate Rose Bar', category: 'nameplate', theme: 'glass-minimal', color: 'pink', primary: '#22151E', secondary: '#EC4899', accent: '#FBCFE8', motif: 'minimal-strip', potatoSafe: true, description: 'Ultra-light pure-CSS rose accent (0% CPU).' },
];

// --- 26 PROFILE EFFECTS (full-card layered transparent scenes) ---
export const PROFILE_EFFECTS: CosmeticItem[] = [
  { id: 'fx-ink-torii', name: 'Ink & Crimson Moon', category: 'profile_effect', theme: 'ink-steel', color: 'red', primary: '#1E293B', secondary: '#F1F5F9', accent: '#EF4444', motif: 'ink-torii', particles: 'ink', featured: true, isNew: true, description: 'Layered sumi-e torii arch, pulsing red moon, and drifting ink mist.' },
  { id: 'fx-snowfall-sparkle', name: 'First Snowfall', category: 'profile_effect', theme: 'frost-winter', color: 'white', primary: '#0F172A', secondary: '#BAE6FD', accent: '#FFFFFF', motif: 'snowfall-sparkle', particles: 'snow', featured: true, description: 'Soft layered snow crystals drifting diagonally across the card.' },
  { id: 'fx-shadow-ravens', name: 'Flock of Shadows', category: 'profile_effect', theme: 'dark-noir', color: 'noir', primary: '#0B0F17', secondary: '#64748B', accent: '#CBD5E1', motif: 'shadow-ravens', particles: 'ink', description: 'Soaring shadowy ravens gliding through pale dusk fog.' },
  { id: 'fx-cherry-petals', name: 'Sakura Drift', category: 'profile_effect', theme: 'sakura-botanical', color: 'pink', primary: '#3B1B2B', secondary: '#F9A8D4', accent: '#FCE7F3', motif: 'cherry-petals', particles: 'petals', description: 'Delicate pink cherry blossoms swaying gently down.' },
  { id: 'fx-rising-embers', name: 'Campfire Embers', category: 'profile_effect', theme: 'gaming-esports', color: 'orange', primary: '#2B140C', secondary: '#F97316', accent: '#FDE047', motif: 'rising-embers', particles: 'embers', description: 'Glowing amber embers rising upward with warm shimmer.' },
  { id: 'fx-emerald-embers', name: 'Spirit Embers', category: 'profile_effect', theme: 'arcane-fantasy', color: 'green', primary: '#062620', secondary: '#14B8A6', accent: '#99F6E4', motif: 'rising-embers', particles: 'fireflies', description: 'Floating teal spirit sparks drifting softly.' },
  { id: 'fx-cyber-glitch', name: 'Cyber Scanlines', category: 'profile_effect', theme: 'cyberpunk-neon', color: 'blue', primary: '#081826', secondary: '#22D3EE', accent: '#E879F9', motif: 'cyber-glitch', particles: 'sparks', isNew: true, description: 'Subtle horizontal scanline sweep and electric data sparks.' },
  { id: 'fx-ocean-sunbeams', name: 'Deep Ocean Beams', category: 'profile_effect', theme: 'glass-minimal', color: 'blue', primary: '#0A2540', secondary: '#38BDF8', accent: '#BAE6FD', motif: 'ocean-sunbeams', particles: 'bubbles', description: 'Calm underwater sunbeams rippling through rising bubbles.' },
  { id: 'fx-butterfly-burst', name: 'Shattered Wings', category: 'profile_effect', theme: 'dark-noir', color: 'purple', primary: '#1E152E', secondary: '#C084FC', accent: '#F8FAFC', motif: 'butterfly-burst', particles: 'stars', description: 'Silver and twilight butterflies fluttering gracefully across.' },
  { id: 'fx-meteor-shower', name: 'Starfall Shower', category: 'profile_effect', theme: 'cosmic-eclipse', color: 'gold', primary: '#0F1026', secondary: '#FDE68A', accent: '#818CF8', motif: 'meteor-shower', particles: 'stars', description: 'Periodic diagonal shooting stars gliding across night sky.' },
  { id: 'fx-storm-flash', name: 'Midnight Storm', category: 'profile_effect', theme: 'gaming-esports', color: 'blue', primary: '#0F172A', secondary: '#60A5FA', accent: '#E0F2FE', motif: 'storm-flash', particles: 'rain', description: 'Atmospheric edge lightning glints with crisp slant rain.' },
  { id: 'fx-aurora-mist', name: 'Aurora Curtains', category: 'profile_effect', theme: 'frost-winter', color: 'green', primary: '#0E1A2B', secondary: '#34D399', accent: '#60A5FA', motif: 'aurora-mist', particles: 'stars', description: 'Flowing northern lights rippling softly behind card rim.' },
  { id: 'fx-golden-motes', name: 'Golden Dust Motes', category: 'profile_effect', theme: 'arcane-fantasy', color: 'gold', primary: '#241B10', secondary: '#F59E0B', accent: '#FEF3C7', motif: 'golden-motes', particles: 'fireflies', description: 'Warm sunlit dust particles floating calmly in bokeh.' },
  { id: 'fx-neon-rain', name: 'Neon Alley Rain', category: 'profile_effect', theme: 'cyberpunk-neon', color: 'pink', primary: '#1F102B', secondary: '#EC4899', accent: '#22D3EE', motif: 'neon-rain', particles: 'rain', description: 'Diagonal magenta & cyan rain streaks softly illuminating.' },
  { id: 'fx-eclipse-fog', name: 'Eclipse Corona Fog', category: 'profile_effect', theme: 'cosmic-eclipse', color: 'noir', primary: '#0B0C14', secondary: '#6366F1', accent: '#E2E8F0', motif: 'eclipse-fog', particles: 'ink', description: 'Rolling velvet fog cradling a distant glowing lunar arc.' },
  { id: 'fx-void-eyes', name: 'Watchers in Dusk', category: 'profile_effect', theme: 'dark-noir', color: 'noir', primary: '#0A0A0D', secondary: '#94A3B8', accent: '#FFFFFF', motif: 'void-eyes', particles: 'none', description: 'Minimal blinking nocturnal glints peeking from shadow edge.' },
  { id: 'fx-frost-shards', name: 'Ice Shard Gleam', category: 'profile_effect', theme: 'frost-winter', color: 'blue', primary: '#10243A', secondary: '#7DD3FC', accent: '#F0F9FF', motif: 'frost-shards', particles: 'snow', description: 'Faceted translucent frost wedges shimmering quietly.' },
  { id: 'fx-lantern-drift', name: 'Sky Lantern Drift', category: 'profile_effect', theme: 'cozy-pets', color: 'orange', primary: '#1E161B', secondary: '#FB923C', accent: '#FDE68A', motif: 'lantern-drift', particles: 'embers', description: 'Warm glowing paper lanterns drifting serenely upward.' },
  { id: 'fx-prism-caustics', name: 'Water Caustics', category: 'profile_effect', theme: 'glass-minimal', color: 'blue', primary: '#0F2233', secondary: '#60A5FA', accent: '#99F6E4', motif: 'prism-caustics', particles: 'bubbles', description: 'Soft refracted glass caustics rippling gently.' },
  { id: 'fx-arcane-runes', name: 'Floating Runes', category: 'profile_effect', theme: 'arcane-fantasy', color: 'purple', primary: '#1B102E', secondary: '#A855F7', accent: '#E9D5FF', motif: 'arcane-runes', particles: 'stars', description: 'Slowly rotating geometric glyphs fading cleanly.' },
  { id: 'fx-fireflies-forest', name: 'Evening Fireflies', category: 'profile_effect', theme: 'sakura-botanical', color: 'green', primary: '#102016', secondary: '#A3E635', accent: '#FEF08A', motif: 'fireflies', particles: 'fireflies', description: 'Peaceful warm lime & gold fireflies meandering lazily.' },
  { id: 'fx-galactic-dust', name: 'Nebula Veil', category: 'profile_effect', theme: 'cosmic-eclipse', color: 'purple', primary: '#120E24', secondary: '#818CF8', accent: '#F472B6', motif: 'galactic-dust', particles: 'stars', description: 'Deep drifting nebula wash speckled with crisp stars.' },
  { id: 'fx-ink-ripples', name: 'Monochrome Ripples', category: 'profile_effect', theme: 'ink-steel', color: 'white', primary: '#11141A', secondary: '#94A3B8', accent: '#F8FAFC', motif: 'ink-ripples', particles: 'none', description: 'Concentric ink waves expanding slowly from top corner.' },
  { id: 'fx-autumn-leaves', name: 'Maple Breeze', category: 'profile_effect', theme: 'cozy-pets', color: 'brown', primary: '#241811', secondary: '#EA580C', accent: '#FBBF24', motif: 'cherry-petals', particles: 'leaves', description: 'Warm falling autumn leaves tumbling peacefully.' },
  { id: 'fx-minimal-pulse-blue', name: 'Glass Horizon Glow', category: 'profile_effect', theme: 'glass-minimal', color: 'blue', primary: '#141B29', secondary: '#4F7DF3', accent: '#93C5FD', motif: 'minimal-pulse', particles: 'none', potatoSafe: true, description: 'Zero-canvas breathing cobalt sheen (Potato-Safe).' },
  { id: 'fx-minimal-pulse-gold', name: 'Amber Rim Glow', category: 'profile_effect', theme: 'glass-minimal', color: 'gold', primary: '#1F1A12', secondary: '#F59E0B', accent: '#FDE68A', motif: 'minimal-pulse', particles: 'none', potatoSafe: true, description: 'Zero-canvas warm amber sheen (Potato-Safe).' },
];

// --- 21 PROFILE FRAMES (outer card rim anchored flush at inset: -10px) ---
export const PROFILE_FRAMES: CosmeticItem[] = [
  { id: 'pf-autumn-cat', name: 'Autumn Foliage & Cat', category: 'profile_frame', theme: 'cozy-pets', color: 'orange', primary: '#EA580C', secondary: '#F59E0B', accent: '#0F172A', motif: 'autumn-cat', featured: true, isNew: true, description: 'Warm swaying maple rim with a blinking peeking black cat!' },
  { id: 'pf-solar-eclipse', name: 'Totality Eclipse', category: 'profile_frame', theme: 'cosmic-eclipse', color: 'noir', primary: '#0F172A', secondary: '#475569', accent: '#F8FAFC', motif: 'solar-eclipse', featured: true, description: 'Churning velvet clouds crowning a gleaming lunar eclipse.' },
  { id: 'pf-fairy-lights', name: 'Warm Fairy Lights', category: 'profile_frame', theme: 'cozy-pets', color: 'gold', primary: '#F59E0B', secondary: '#EF4444', accent: '#22C55E', motif: 'fairy-lights', description: 'Twinkling string bulbs draped gracefully along the top edge.' },
  { id: 'pf-frost-corners', name: 'Frost Crystal Rim', category: 'profile_frame', theme: 'frost-winter', color: 'white', primary: '#E0F2FE', secondary: '#7DD3FC', accent: '#FFFFFF', motif: 'frost-corners', isNew: true, description: 'Glistening faceted ice shelves framing all four corners.' },
  { id: 'pf-gothic-thorns', name: 'Gothic Thorn Vines', category: 'profile_frame', theme: 'dark-noir', color: 'noir', primary: '#334155', secondary: '#94A3B8', accent: '#E2E8F0', motif: 'gothic-thorns', description: 'Curving dark briar vines hugging your card silhouette.' },
  { id: 'pf-cyber-brackets', name: 'Cyber Corner HUD', category: 'profile_frame', theme: 'cyberpunk-neon', color: 'blue', primary: '#22D3EE', secondary: '#3B82F6', accent: '#E879F9', motif: 'cyber-brackets', isNew: true, description: 'Crisp glowing bevel brackets with ticking telemetry dots.' },
  { id: 'pf-sakura-vine', name: 'Sakura Vine Border', category: 'profile_frame', theme: 'sakura-botanical', color: 'pink', primary: '#F9A8D4', secondary: '#EC4899', accent: '#FDF2F8', motif: 'sakura-vine', description: 'Flowering cherry vine cradling top and bottom corners.' },
  { id: 'pf-ghost-flame', name: 'Teal Wisp Border', category: 'profile_frame', theme: 'arcane-fantasy', color: 'green', primary: '#2DD4BF', secondary: '#0F766E', accent: '#CCFBF1', motif: 'ghost-flame', description: 'Soft undulating spectral flame flickering along the rim.' },
  { id: 'pf-glass-crystal', name: 'Frosted Glass Rim', category: 'profile_frame', theme: 'glass-minimal', color: 'white', primary: '#E2E8F0', secondary: '#93C5FD', accent: '#FFFFFF', motif: 'glass-crystal', potatoSafe: true, description: 'Specular double-bevel glass border (Potato-Safe).' },
  { id: 'pf-constellation', name: 'Star Constellation', category: 'profile_frame', theme: 'cosmic-eclipse', color: 'purple', primary: '#A78BFA', secondary: '#6366F1', accent: '#F8FAFC', motif: 'constellation', description: 'Connected starlight nodes winking around card perimeter.' },
  { id: 'pf-arcade-neon', name: 'Arcade Neon Rim', category: 'profile_frame', theme: 'gaming-esports', color: 'pink', primary: '#EC4899', secondary: '#22D3EE', accent: '#FDE047', motif: 'arcade-neon', description: 'Vibrant animated dual-color esports border sweep.' },
  { id: 'pf-ink-scroll', name: 'Sumi-e Scroll Frame', category: 'profile_frame', theme: 'ink-steel', color: 'noir', primary: '#1E293B', secondary: '#F8FAFC', accent: '#EF4444', motif: 'ink-scroll', description: 'Tapered calligraphic border with vermilion corner stamp.' },
  { id: 'pf-golden-laurel', name: 'Arcane Gold Frame', category: 'profile_frame', theme: 'arcane-fantasy', color: 'gold', primary: '#F59E0B', secondary: '#FDE68A', accent: '#92400E', motif: 'golden-laurel', description: 'Filigree golden corners gleaming softly.' },
  { id: 'pf-crimson-ribbon', name: 'Crimson Velvet Edge', category: 'profile_frame', theme: 'dark-noir', color: 'red', primary: '#BE123C', secondary: '#FB7185', accent: '#4C0519', motif: 'crimson-ribbon', description: 'Rich burgundy ribbon trim with breathing highlight.' },
  { id: 'pf-ocean-foam', name: 'Tidal Crest Frame', category: 'profile_frame', theme: 'glass-minimal', color: 'blue', primary: '#0EA5E9', secondary: '#BAE6FD', accent: '#0369A1', motif: 'ocean-foam', description: 'Gentle seafoam arcs undulating along bottom edge.' },
  { id: 'pf-prism-bevel', name: 'Prism Bevel Frame', category: 'profile_frame', theme: 'glass-minimal', color: 'purple', primary: '#818CF8', secondary: '#F472B6', accent: '#38BDF8', motif: 'prism-bevel', potatoSafe: true, description: 'Clean chromatic glass bevel (zero-canvas Potato-Safe).' },
  { id: 'pf-starlight-arch', name: 'Celestial Arch', category: 'profile_frame', theme: 'arcane-fantasy', color: 'gold', primary: '#FCD34D', secondary: '#C4B5FD', accent: '#FFFFFF', motif: 'starlight-arch', description: 'Pointed starlight crown framing the top header.' },
  { id: 'pf-emerald-vines', name: 'Emerald Ivy Rim', category: 'profile_frame', theme: 'sakura-botanical', color: 'green', primary: '#22C55E', secondary: '#86EFAC', accent: '#14532D', motif: 'emerald-vines', description: 'Soft botanical ivy shoots curving cleanly over corners.' },
  { id: 'pf-obsidian-edge', name: 'Obsidian Steel Edge', category: 'profile_frame', theme: 'ink-steel', color: 'noir', primary: '#334155', secondary: '#94A3B8', accent: '#4F7DF3', motif: 'obsidian-edge', potatoSafe: true, description: 'Razor-sharp matte metallic frame (0% CPU).' },
  { id: 'pf-ember-rim', name: 'Molten Ember Rim', category: 'profile_frame', theme: 'gaming-esports', color: 'orange', primary: '#F97316', secondary: '#FDE047', accent: '#9A3412', motif: 'ember-rim', description: 'Warm glowing forged edges breathing subtly.' },
  { id: 'pf-minimal-glow', name: 'Minimal Cobalt Rim', category: 'profile_frame', theme: 'glass-minimal', color: 'blue', primary: '#4F7DF3', secondary: '#93C5FD', accent: '#FFFFFF', motif: 'minimal-border', potatoSafe: true, description: 'Pure-CSS ultra-light cobalt rim (Potato-Safe).' },
];

// --- 15 MATCHING SETS / BUNDLES (1-click 2pc/3pc/4pc coordinated sets) ---
export const COSMETIC_BUNDLES: CosmeticItem[] = [
  { id: 'set-ink-steel', name: '4pc Ink & Steel Set', category: 'bundle', theme: 'ink-steel', color: 'red', primary: '#1E293B', secondary: '#F8FAFC', accent: '#EF4444', motif: 'bundle', featured: true, isNew: true, description: 'Complete monochrome sumi-e look with crimson moon accent.', bundleItems: { avatarDecorationId: 'dec-ink-steel', nameplateId: 'np-ink-slash', profileEffectId: 'fx-ink-torii', profileFrameId: 'pf-ink-scroll' } },
  { id: 'set-dark-eclipse', name: '4pc Dark Eclipse Set', category: 'bundle', theme: 'cosmic-eclipse', color: 'noir', primary: '#0F172A', secondary: '#818CF8', accent: '#E2E8F0', motif: 'bundle', featured: true, description: 'Velvet lunar corona, wisps, and shadow fog.', bundleItems: { avatarDecorationId: 'dec-eclipse-wisps', nameplateId: 'np-starry-moon', profileEffectId: 'fx-eclipse-fog', profileFrameId: 'pf-solar-eclipse' } },
  { id: 'set-first-frost', name: '4pc First Frost Set', category: 'bundle', theme: 'frost-winter', color: 'white', primary: '#0F172A', secondary: '#7DD3FC', accent: '#FFFFFF', motif: 'bundle', featured: true, isNew: true, description: 'Winter crystals, falling snow, and icy glass corners.', bundleItems: { avatarDecorationId: 'dec-frost-wreath', nameplateId: 'np-snowfall-drift', profileEffectId: 'fx-snowfall-sparkle', profileFrameId: 'pf-frost-corners' } },
  { id: 'set-sakura-breeze', name: '4pc Sakura Breeze Set', category: 'bundle', theme: 'sakura-botanical', color: 'pink', primary: '#3B1B2B', secondary: '#F9A8D4', accent: '#FCE7F3', motif: 'bundle', featured: true, description: 'Floating cherry blossoms across avatar, row, card, and border.', bundleItems: { avatarDecorationId: 'dec-sakura-pink', nameplateId: 'np-sakura-branch', profileEffectId: 'fx-cherry-petals', profileFrameId: 'pf-sakura-vine' } },
  { id: 'set-cyber-pulse', name: '4pc Cyber Pulse Set', category: 'bundle', theme: 'cyberpunk-neon', color: 'blue', primary: '#081826', secondary: '#22D3EE', accent: '#E879F9', motif: 'bundle', isNew: true, description: 'HUD reticle, neon grid, scanlines, and corner brackets.', bundleItems: { avatarDecorationId: 'dec-cyber-hud-cyan', nameplateId: 'np-cyber-grid-cyan', profileEffectId: 'fx-cyber-glitch', profileFrameId: 'pf-cyber-brackets' } },
  { id: 'set-noir-raven', name: '4pc Noir Raven Set', category: 'bundle', theme: 'dark-noir', color: 'noir', primary: '#18181B', secondary: '#64748B', accent: '#E2E8F0', motif: 'bundle', description: 'Fluttering wings, gliding ravens, dusk fog, and thorns.', bundleItems: { avatarDecorationId: 'dec-feather-wings-dark', nameplateId: 'np-ravens-noir', profileEffectId: 'fx-shadow-ravens', profileFrameId: 'pf-gothic-thorns' } },
  { id: 'set-cozy-autumn', name: '4pc Cozy Autumn Set', category: 'bundle', theme: 'cozy-pets', color: 'orange', primary: '#241811', secondary: '#EA580C', accent: '#F59E0B', motif: 'bundle', description: 'Maple wreath, cat paws, falling leaves & peeking black cat.', bundleItems: { avatarDecorationId: 'dec-autumn-wreath', nameplateId: 'np-cat-paw-wave', profileEffectId: 'fx-autumn-leaves', profileFrameId: 'pf-autumn-cat' } },
  { id: 'set-obsidian-glass', name: '4pc Obsidian Glass Set', category: 'bundle', theme: 'glass-minimal', color: 'white', primary: '#181C24', secondary: '#4F7DF3', accent: '#E2E8F0', motif: 'bundle', potatoSafe: true, description: 'Zero-canvas Potato-Safe specular glass suite.', bundleItems: { avatarDecorationId: 'dec-minimal-prism', nameplateId: 'np-glass-sweep', profileEffectId: 'fx-minimal-pulse-blue', profileFrameId: 'pf-glass-crystal' } },
  { id: 'set-arcane-gold', name: '4pc Arcane Gold Set', category: 'bundle', theme: 'arcane-fantasy', color: 'gold', primary: '#241B10', secondary: '#F59E0B', accent: '#FDE68A', motif: 'bundle', description: 'Gilded orbiting links, sunlit glow, dust motes & filigree rim.', bundleItems: { avatarDecorationId: 'dec-arcane-gold', nameplateId: 'np-horizon-gold', profileEffectId: 'fx-golden-motes', profileFrameId: 'pf-golden-laurel' } },
  { id: 'set-deep-ocean', name: '4pc Deep Ocean Set', category: 'bundle', theme: 'glass-minimal', color: 'blue', primary: '#0A2540', secondary: '#38BDF8', accent: '#BAE6FD', motif: 'bundle', description: 'Ripples, gliding shark fin, underwater beams & seafoam rim.', bundleItems: { avatarDecorationId: 'dec-water-ripple', nameplateId: 'np-shark-waves', profileEffectId: 'fx-ocean-sunbeams', profileFrameId: 'pf-ocean-foam' } },
  { id: 'set-emerald-spirit', name: '4pc Emerald Spirit Set', category: 'bundle', theme: 'arcane-fantasy', color: 'green', primary: '#062620', secondary: '#14B8A6', accent: '#99F6E4', motif: 'bundle', description: 'Ghost flame aura, spectral waves, spirit embers & wisp rim.', bundleItems: { avatarDecorationId: 'dec-ghost-flame', nameplateId: 'np-emerald-flames', profileEffectId: 'fx-emerald-embers', profileFrameId: 'pf-ghost-flame' } },
  { id: 'set-neon-storm', name: '3pc Storm Surge Set', category: 'bundle', theme: 'gaming-esports', color: 'blue', primary: '#0F172A', secondary: '#60A5FA', accent: '#E0F2FE', motif: 'bundle', description: 'Crackling stormbreaker arcs, midnight clouds & storm rain.', bundleItems: { avatarDecorationId: 'dec-lightning-blue', nameplateId: 'np-midnight-clouds', profileEffectId: 'fx-storm-flash' } },
  { id: 'set-celestial-halo', name: '3pc Celestial Halo Set', category: 'bundle', theme: 'cosmic-eclipse', color: 'gold', primary: '#0F1026', secondary: '#FDE68A', accent: '#818CF8', motif: 'bundle', description: 'Radiant halo, meteor streaks, and starfall night sky.', bundleItems: { avatarDecorationId: 'dec-celestial-halo', nameplateId: 'np-meteor-streak', profileEffectId: 'fx-meteor-shower', profileFrameId: 'pf-starlight-arch' } },
  { id: 'set-gothic-rose', name: '3pc Crimson Rose Set', category: 'bundle', theme: 'dark-noir', color: 'red', primary: '#241016', secondary: '#BE123C', accent: '#FDA4AF', motif: 'bundle', description: 'Thorny velvet roses, drifting petals & burgundy trim.', bundleItems: { avatarDecorationId: 'dec-thorn-rose-red', nameplateId: 'np-rose-petals', profileFrameId: 'pf-crimson-ribbon' } },
  { id: 'set-potato-essentials', name: '4pc Potato-Safe Essentials', category: 'bundle', theme: 'glass-minimal', color: 'blue', primary: '#151B28', secondary: '#4F7DF3', accent: '#93C5FD', motif: 'bundle', potatoSafe: true, description: 'Ultra-light pure-CSS pack (< 1 MB RAM, ~0% idle CPU).', bundleItems: { avatarDecorationId: 'dec-minimal-cobalt', nameplateId: 'np-minimal-cobalt', profileEffectId: 'fx-minimal-pulse-blue', profileFrameId: 'pf-minimal-glow' } },
];

export const ALL_COSMETICS: CosmeticItem[] = [
  ...AVATAR_DECORATIONS,
  ...NAMEPLATES,
  ...PROFILE_EFFECTS,
  ...PROFILE_FRAMES,
  ...COSMETIC_BUNDLES,
];

const BY_ID = new Map<string, CosmeticItem>(ALL_COSMETICS.map((c) => [c.id, c]));

export function isValidCosmeticId(id: string | null | undefined): id is string {
  if (!id || typeof id !== 'string') return false;
  return ID_RE.test(id) && BY_ID.has(id);
}

export function getCosmeticById(id: string | null | undefined): CosmeticItem | null {
  if (!isValidCosmeticId(id)) return null;
  return BY_ID.get(id) ?? null;
}

export function resolveCosmeticByCategory(
  category: CosmeticCategory,
  id: string | null | undefined,
): CosmeticItem | null {
  const item = getCosmeticById(id);
  if (!item || item.category !== category) return null;
  return item;
}

export function getVariantsFor(item: CosmeticItem): CosmeticItem[] {
  if (!item.variantGroup) return [];
  return ALL_COSMETICS.filter((c) => c.variantGroup === item.variantGroup && c.category === item.category);
}

export const COSMETIC_COUNTS = {
  avatarDecorations: AVATAR_DECORATIONS.length,
  nameplates: NAMEPLATES.length,
  profileEffects: PROFILE_EFFECTS.length,
  profileFrames: PROFILE_FRAMES.length,
  bundles: COSMETIC_BUNDLES.length,
  total: ALL_COSMETICS.length,
  potatoSafe: ALL_COSMETICS.filter((c) => c.potatoSafe).length,
} as const;
