export const BRAND = {
  name: 'LiteCord',
  version: '1.5.1',
  tagline: 'Calm, ultra-light native voice, video & chat',
  regionLabel: 'IN-MUM',
  regionFull: 'India · Mumbai (ap-south-1)',
} as const;

export type ThemeId =
  | 'obsidian-slate'
  | 'obsidian-glass'
  | 'midnight-frost'
  | 'deep-carbon'
  | 'classic-dark'
  | 'warm-charcoal'
  | 'midnight-graphite'
  | 'soft-daylight';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  description: string;
  preview: [string, string, string];
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'obsidian-slate',
    name: 'Obsidian Slate',
    description: 'Calm matte dark slate with steel blue accent',
    preview: ['#111317', '#1E2028', '#4F7DF3'],
  },
  {
    id: 'obsidian-glass',
    name: 'Obsidian Glass',
    description: 'Deep translucent dark slate with cool glass sheen',
    preview: ['#0D1016', '#17191F', '#5B8AF5'],
  },
  {
    id: 'midnight-frost',
    name: 'Midnight Frost',
    description: 'Crisp indigo-slate frosted glass surface',
    preview: ['#0C1019', '#121620', '#6C8CFF'],
  },
  {
    id: 'deep-carbon',
    name: 'Deep Carbon',
    description: 'Near-black carbon matte for OLED focus',
    preview: ['#0A0B0E', '#171A21', '#4F7DF3'],
  },
  {
    id: 'classic-dark',
    name: 'Classic Dark',
    description: 'Authentic calm neutral dark grey layers',
    preview: ['#1E1F22', '#313338', '#5865F2'],
  },
  {
    id: 'warm-charcoal',
    name: 'Warm Charcoal',
    description: 'Dark matte warm neutral with muted amber accent',
    preview: ['#141311', '#221F1B', '#D97742'],
  },
  {
    id: 'midnight-graphite',
    name: 'Midnight Graphite',
    description: 'Deep monochrome graphite for minimal distraction',
    preview: ['#0C0D10', '#191B20', '#4F7DF3'],
  },
  {
    id: 'soft-daylight',
    name: 'Soft Daylight',
    description: 'Low-glare light workspace for bright rooms',
    preview: ['#E5E8EE', '#FFFFFF', '#3563D8'],
  },
];

export const ACCENT_PRESETS = [
  { name: 'Steel Blue', hex: '#4F7DF3' },
  { name: 'Warm Amber', hex: '#D97742' },
  { name: 'Emerald Green', hex: '#23A559' },
  { name: 'Slate Indigo', hex: '#6372C3' },
  { name: 'Muted Rose', hex: '#C25D6B' },
  { name: 'Graphite', hex: '#6B7280' },
] as const;

export type BannerStyle =
  | 'water-flow'
  | 'ember-drift'
  | 'aurora-mist'
  | 'midnight-rain'
  | 'calm-stardust'
  | 'static-matte';

export const BANNER_STYLES: { id: BannerStyle; label: string; desc: string }[] = [
  { id: 'water-flow', label: 'Water Flow', desc: 'Layered caustic ripple shimmer' },
  { id: 'ember-drift', label: 'Ember Drift', desc: 'Soft rising warm ember motes' },
  { id: 'aurora-mist', label: 'Aurora Mist', desc: 'Slow dual-tone atmospheric drift' },
  { id: 'midnight-rain', label: 'Midnight Rain', desc: 'Minimal diagonal rain streaks' },
  { id: 'calm-stardust', label: 'Calm Stardust', desc: 'Subtle drifting dust particles' },
  { id: 'static-matte', label: 'Static Matte', desc: 'Zero-motion gradient finish' },
];

export type AvatarFrame = 'none' | 'minimal-ring' | 'water-shimmer' | 'ember-glow' | 'aurora-halo';

export const AVATAR_FRAMES: { id: AvatarFrame; label: string; desc: string }[] = [
  { id: 'none', label: 'None', desc: 'Clean edge' },
  { id: 'minimal-ring', label: 'Minimal Crisp Ring', desc: 'Subtle hairline circle' },
  { id: 'water-shimmer', label: 'Water Shimmer', desc: 'Slow steel-teal arc' },
  { id: 'ember-glow', label: 'Ember Glow', desc: 'Soft muted amber halo' },
  { id: 'aurora-halo', label: 'Aurora Halo', desc: 'Calm dual-tone sweep' },
];

export type StreamPresetId = '480p' | '720p30' | '1080p30' | '1080p60';

export interface StreamPreset {
  id: StreamPresetId;
  label: string;
  shortLabel: string;
  resolution: string;
  fps: number;
  maxBitrateLabel: string;
  note: string;
  highData?: boolean;
}

export const STREAM_PRESETS: StreamPreset[] = [
  {
    id: '480p',
    label: '480p · Low Bandwidth',
    shortLabel: '480p',
    resolution: '854×480',
    fps: 24,
    maxBitrateLabel: '500 kbps',
    note: 'Best for weak connections and older laptops',
  },
  {
    id: '720p30',
    label: '720p30 · Balanced Default',
    shortLabel: '720p30',
    resolution: '1280×720',
    fps: 30,
    maxBitrateLabel: '1.2 Mbps',
    note: 'Low CPU use with crisp everyday clarity',
  },
  {
    id: '1080p30',
    label: '1080p30 · Sharp Text & Code',
    shortLabel: '1080p30',
    resolution: '1920×1080',
    fps: 30,
    maxBitrateLabel: '2.5 Mbps',
    note: 'Clean slides, docs, and editor walkthroughs',
  },
  {
    id: '1080p60',
    label: '1080p60 · Smooth Motion',
    shortLabel: '1080p60',
    resolution: '1920×1080',
    fps: 60,
    maxBitrateLabel: '4.5 Mbps',
    note: 'High frame-rate sharing (uses more data)',
    highData: true,
  },
];
