// Clean-Room Procedural Animated SVG + CSS + Optional Canvas Motion-Graphics Renderers
// ZERO flat static placeholders, ZERO external untrusted URLs, ZERO raw innerHTML.
import { memo } from 'react';
import type { CosmeticItem } from '../../data/cosmeticsRegistry';
import { CosmeticCanvasLayer } from './CosmeticCanvasLayer';

// 1. AVATAR DECORATION RENDERER (viewBox 0 0 120 120; avatar circle occupies center r=50!)
export const AvatarDecorationVisual = memo(function AvatarDecorationVisual({
  item,
  paused = false,
}: {
  item: CosmeticItem;
  paused?: boolean;
}) {
  const { primary: p, secondary: s, accent: a, motif } = item;
  const uid = item.id;

  return (
    <svg
      viewBox="0 0 120 120"
      className={`w-full h-full block overflow-visible ${paused ? 'lc-cosm-paused' : ''}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`g-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={p} />
          <stop offset="50%" stopColor={s} />
          <stop offset="100%" stopColor={a} />
        </linearGradient>
      </defs>

      {motif === 'arcane-ring' && (
        <g>
          <circle cx="60" cy="60" r="52" fill="none" stroke={`url(#g-${uid})`} strokeWidth="3.5" strokeDasharray="16 8" className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmSpin 10s linear infinite' }} />
          <g className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmSpinRev 14s linear infinite' }}>
            <circle cx="60" cy="60" r="56.5" fill="none" stroke={s} strokeWidth="1.2" opacity="0.65" />
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <circle key={deg} cx="60" cy="3.5" r="3.2" fill={s} transform={`rotate(${deg} 60 60)`} />
            ))}
          </g>
        </g>
      )}

      {motif === 'ink-brush' && (
        <g>
          <circle cx="60" cy="60" r="52.5" fill="none" stroke={p} strokeWidth="5.5" strokeLinecap="round" strokeDasharray="195 36 72 24" className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmSpin 16s linear infinite' }} />
          <circle cx="60" cy="60" r="55.5" fill="none" stroke={s} strokeWidth="1.4" strokeDasharray="48 92" opacity="0.7" className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmSpinRev 11s linear infinite' }} />
          <circle cx="98" cy="24" r="6" fill={a} className="lc-cosm-anim" style={{ transformOrigin: '98px 24px', animation: 'lcCosmPulse 3.2s ease-in-out infinite' }} />
        </g>
      )}

      {motif === 'cat-ears' && (
        <g>
          <circle cx="60" cy="60" r="50.5" fill="none" stroke={p} strokeWidth="3" />
          <g className="lc-cosm-anim" style={{ transformOrigin: '28px 26px', animation: 'lcCosmFlap 4.5s ease-in-out infinite' }}>
            <path d="M16 34 L20 6 L43 22 Z" fill={p} stroke={s} strokeWidth="1.6" strokeLinejoin="round" />
            <path d="M21 28 L23 13 L37 22 Z" fill={a} opacity="0.88" />
          </g>
          <g className="lc-cosm-anim" style={{ transformOrigin: '92px 26px', animation: 'lcCosmFlapR 4.5s ease-in-out 0.3s infinite' }}>
            <path d="M104 34 L100 6 L77 22 Z" fill={p} stroke={s} strokeWidth="1.6" strokeLinejoin="round" />
            <path d="M99 28 L97 13 L83 22 Z" fill={a} opacity="0.88" />
          </g>
          <path d="M10 62 L2 59 M10 67 L1 68 M110 62 L118 59 M110 67 L119 68" stroke={s} strokeWidth="1.8" strokeLinecap="round" opacity="0.85" />
        </g>
      )}

      {motif === 'frost-wreath' && (
        <g>
          <circle cx="60" cy="60" r="51.5" fill="none" stroke={`url(#g-${uid})`} strokeWidth="4" />
          <g className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmSpin 22s linear infinite' }}>
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
              <polygon key={deg} points="60,2 63.5,11 60,15 56.5,11" fill={deg % 90 === 0 ? a : s} opacity="0.9" transform={`rotate(${deg} 60 60)`} />
            ))}
          </g>
        </g>
      )}

      {motif === 'lightning' && (
        <g>
          <circle cx="60" cy="60" r="51" fill="none" stroke={p} strokeWidth="3.5" opacity="0.8" />
          <g className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmSpin 6.5s linear infinite' }}>
            <path d="M14 38 L22 24 L18 22 L30 10" fill="none" stroke={s} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M106 82 L98 96 L102 98 L90 110" fill="none" stroke={s} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M92 14 L106 24 L101 29 L112 38" fill="none" stroke={p} strokeWidth="2.2" strokeLinecap="round" />
          </g>
        </g>
      )}

      {motif === 'cyber-hud' && (
        <g>
          <circle cx="60" cy="60" r="52" fill="none" stroke={p} strokeWidth="2.5" strokeDasharray="34 10 6 10" className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmSpin 9s linear infinite' }} />
          <circle cx="60" cy="60" r="56.5" fill="none" stroke={s} strokeWidth="1.2" strokeDasharray="4 6" className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmSpinRev 18s linear infinite' }} />
          <path d="M56 3 H64 M56 117 H64 M3 56 V64 M117 56 V64" stroke={a} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      )}

      {(motif === 'sakura' || motif === 'autumn-wreath') && (
        <g>
          <circle cx="60" cy="60" r="51" fill="none" stroke={`url(#g-${uid})`} strokeWidth="3.2" opacity="0.85" />
          <g className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmSpin 18s linear infinite' }}>
            {[15, 75, 145, 210, 285, 330].map((deg, idx) => (
              <ellipse key={deg} cx="60" cy="8" rx="6" ry="3.8" fill={idx % 2 === 0 ? p : s} transform={`rotate(${deg} 60 60) rotate(22 60 8)`} />
            ))}
          </g>
        </g>
      )}

      {motif === 'butterflies' && (
        <g>
          <circle cx="60" cy="60" r="51" fill="none" stroke={s} strokeWidth="1.8" strokeDasharray="8 6" opacity="0.7" />
          <g className="lc-cosm-anim" style={{ transformOrigin: '24px 20px', animation: 'lcCosmFloat 3.6s ease-in-out infinite' }}>
            <ellipse cx="18" cy="20" rx="8" ry="5" transform="rotate(-24 18 20)" fill={p} />
            <ellipse cx="30" cy="20" rx="8" ry="5" transform="rotate(24 30 20)" fill={s} />
          </g>
          <g className="lc-cosm-anim" style={{ transformOrigin: '98px 88px', animation: 'lcCosmFloat 4.2s ease-in-out 0.7s infinite' }}>
            <ellipse cx="92" cy="88" rx="7" ry="4.4" transform="rotate(-22 92 88)" fill={s} />
            <ellipse cx="104" cy="88" rx="7" ry="4.4" transform="rotate(22 104 88)" fill={a} />
          </g>
        </g>
      )}

      {motif === 'feather-wings' && (
        <g>
          <circle cx="60" cy="60" r="50.5" fill="none" stroke={p} strokeWidth="2.8" />
          <g className="lc-cosm-anim" style={{ transformOrigin: '16px 60px', animation: 'lcCosmFlap 3.8s ease-in-out infinite' }}>
            <path d="M12 58 Q-6 30 8 18 Q16 32 18 48 Q0 42 4 64 Q12 64 14 76" fill={p} stroke={a} strokeWidth="1.2" opacity="0.92" />
          </g>
          <g className="lc-cosm-anim" style={{ transformOrigin: '104px 60px', animation: 'lcCosmFlapR 3.8s ease-in-out infinite' }}>
            <path d="M108 58 Q126 30 112 18 Q104 32 102 48 Q120 42 116 64 Q108 64 106 76" fill={p} stroke={a} strokeWidth="1.2" opacity="0.92" />
          </g>
        </g>
      )}

      {motif === 'celestial-halo' && (
        <g>
          <circle cx="60" cy="60" r="51" fill="none" stroke={`url(#g-${uid})`} strokeWidth="2.8" />
          <g className="lc-cosm-anim" style={{ transformOrigin: '60px 8px', animation: 'lcCosmFloat 3.4s ease-in-out infinite' }}>
            <ellipse cx="60" cy="9" rx="28" ry="6.5" fill="none" stroke={p} strokeWidth="3.2" />
            <ellipse cx="60" cy="9" rx="28" ry="6.5" fill="none" stroke={a} strokeWidth="1.1" opacity="0.9" />
          </g>
        </g>
      )}

      {(motif === 'water-ripple') && (
        <g>
          <circle cx="60" cy="60" r="51" fill="none" stroke={p} strokeWidth="2.8" />
          <circle cx="60" cy="60" r="52" fill="none" stroke={s} strokeWidth="1.8" className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmRipple 3s ease-out infinite' }} />
        </g>
      )}

      {motif === 'pixel-ring' && (
        <circle cx="60" cy="60" r="52" fill="none" stroke={`url(#g-${uid})`} strokeWidth="5.5" strokeDasharray="8 6" className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmSpin 12s steps(16) infinite' }} />
      )}

      {(motif === 'ember-ring' || motif === 'ghost-flame' || motif === 'eclipse-wisps' || motif === 'thorn-rose' || motif === 'fox-tail' || motif === 'energy-disc' || motif === 'glass-prism' || motif === 'dragon-crest' || motif === 'starlight-orbit' || motif === 'minimal-glow') && (
        <g>
          <circle cx="60" cy="60" r="51.5" fill="none" stroke={`url(#g-${uid})`} strokeWidth={motif === 'minimal-glow' ? 3.2 : 4} className={item.potatoSafe ? '' : 'lc-cosm-anim'} style={item.potatoSafe ? undefined : { transformOrigin: '60px 60px', animation: 'lcCosmSpin 11s linear infinite' }} />
          {!item.potatoSafe && (
            <circle cx="60" cy="60" r="55" fill="none" stroke={s} strokeWidth="1.5" strokeDasharray="24 58" opacity="0.78" className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmSpinRev 7s linear infinite' }} />
          )}
          {motif === 'fox-tail' && (
            <>
              <path d="M18 32 L18 8 L40 22 Z" fill={p} stroke={s} strokeWidth="1.4" />
              <path d="M102 32 L102 8 L80 22 Z" fill={p} stroke={s} strokeWidth="1.4" />
            </>
          )}
          {(motif === 'thorn-rose' || motif === 'ember-ring') && (
            <g className="lc-cosm-anim" style={{ transformOrigin: '60px 60px', animation: 'lcCosmPulse 3.2s ease-in-out infinite' }}>
              <circle cx="24" cy="24" r="5.5" fill={p} stroke={s} strokeWidth="1.4" />
              <circle cx="96" cy="96" r="5" fill={a} stroke={s} strokeWidth="1.2" />
            </g>
          )}
        </g>
      )}
    </svg>
  );
});

// 2. NAMEPLATE VISUAL (224x42px horizontal living banner w/ left-side readability scrim)
export const NameplateVisual = memo(function NameplateVisual({
  item,
  paused = false,
}: {
  item: CosmeticItem;
  paused?: boolean;
}) {
  const { primary: p, secondary: s, accent: a, motif } = item;

  return (
    <div
      className={`absolute inset-0 overflow-hidden pointer-events-none ${paused ? 'lc-cosm-paused' : ''}`}
      style={{
        background: `linear-gradient(95deg, rgba(16,19,26,0.92) 0%, ${p} 58%, ${s}33 100%)`,
      }}
      aria-hidden="true"
    >
      {/* Animated motion graphic motifs on right half */}
      <svg viewBox="0 0 224 42" preserveAspectRatio="xMaxYMid slice" className="absolute inset-0 w-full h-full">
        {motif === 'ravens' && (
          <g className="lc-cosm-anim" style={{ animation: 'lcCosmGlide 7s linear infinite' }}>
            <path d="M170 20 Q176 13 182 20 Q188 13 194 20 Q188 18 182 23 Q176 18 170 20 Z" fill={a} opacity="0.82" />
            <path d="M196 13 Q200 8 205 13 Q209 8 214 13" fill="none" stroke={a} strokeWidth="1.5" opacity="0.7" />
          </g>
        )}

        {motif === 'starry-moon' && (
          <g>
            <circle cx="196" cy="21" r="10" fill={a} opacity="0.92" />
            <circle cx="192" cy="18" r="9.5" fill={p} />
            <circle cx="164" cy="13" r="1.4" fill={a} className="lc-cosm-anim" style={{ animation: 'lcCosmTwinkle 2.8s ease-in-out infinite' }} />
            <circle cx="176" cy="29" r="1.2" fill={a} className="lc-cosm-anim" style={{ animation: 'lcCosmTwinkle 3.4s ease-in-out 0.8s infinite' }} />
          </g>
        )}

        {(motif === 'sakura-branch' || motif === 'bonsai-breeze' || motif === 'rose-petals') && (
          <g>
            <path d="M224 38 Q195 22 152 14" stroke="#4B2B3A" strokeWidth="3.2" fill="none" strokeLinecap="round" />
            <g className="lc-cosm-anim" style={{ animation: 'lcCosmFloat 3.6s ease-in-out infinite' }}>
              <circle cx="172" cy="18" r="5" fill={s} opacity="0.9" />
              <circle cx="188" cy="22" r="4" fill={a} opacity="0.85" />
              <circle cx="204" cy="28" r="5.5" fill={s} opacity="0.88" />
            </g>
          </g>
        )}

        {motif === 'neon-bars' && (
          <g transform="translate(150, 10)">
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <rect
                key={i}
                x={i * 9}
                y={2}
                width={5}
                height={20}
                rx={2.5}
                fill={i % 2 === 0 ? s : a}
                opacity="0.82"
                className="lc-cosm-anim"
                style={{ transformOrigin: `${i * 9 + 2.5}px 22px`, animation: `lcCosmEq ${1.1 + (i % 3) * 0.25}s ease-in-out ${i * 0.12}s infinite` }}
              />
            ))}
          </g>
        )}

        {motif === 'shark-waves' && (
          <g className="lc-cosm-anim" style={{ animation: 'lcCosmWave 4.5s ease-in-out infinite' }}>
            <path d="M180 28 Q186 12 198 10 Q192 20 196 28 Z" fill={a} opacity="0.85" />
            <path d="M120 30 Q146 22 172 30 T230 30 V42 H120 Z" fill={s} opacity="0.45" />
          </g>
        )}

        {motif === 'rain-ripples' && (
          <g>
            <ellipse cx="186" cy="26" rx="14" ry="5" fill="none" stroke={a} strokeWidth="1.2" className="lc-cosm-anim" style={{ transformOrigin: '186px 26px', animation: 'lcCosmRipple 3s ease-out infinite' }} />
            <ellipse cx="164" cy="18" rx="10" ry="3.5" fill="none" stroke={s} strokeWidth="1" className="lc-cosm-anim" style={{ transformOrigin: '164px 18px', animation: 'lcCosmRipple 3.6s ease-out 1s infinite' }} />
          </g>
        )}

        {motif === 'spirit-wolf' && (
          <g>
            <path d="M170 21 Q186 10 206 21 Q186 30 170 21 Z" fill={a} opacity="0.92" className="lc-cosm-anim" style={{ transformOrigin: '188px 21px', animation: 'lcCosmBlink 5s ease-in-out infinite' }} />
            <circle cx="188" cy="21" r="4" fill={p} />
          </g>
        )}

        {(motif !== 'ravens' && motif !== 'starry-moon' && motif !== 'sakura-branch' && motif !== 'bonsai-breeze' && motif !== 'rose-petals' && motif !== 'neon-bars' && motif !== 'shark-waves' && motif !== 'rain-ripples' && motif !== 'spirit-wolf') && (
          <g className={item.potatoSafe ? '' : 'lc-cosm-anim'} style={item.potatoSafe ? undefined : { animation: 'lcCosmWave 6s ease-in-out infinite' }}>
            <circle cx="195" cy="21" r="18" fill={s} opacity="0.28" />
            <path d="M135 42 Q175 12 224 24 L224 42 Z" fill={a} opacity="0.26" />
          </g>
        )}
      </svg>

      {/* Specular sweeping light band (pure GPU transform!) */}
      {!item.potatoSafe && (
        <div
          className="lc-cosm-anim absolute inset-y-0 w-16"
          style={{
            background: `linear-gradient(90deg, transparent, ${a}44, transparent)`,
            animation: 'lcCosmSweep 5.5s ease-in-out infinite',
          }}
        />
      )}

      {/* Left readability scrim behind avatar & username */}
      <div
        className="absolute inset-0"
        style={{
          background: 'linear-gradient(90deg, rgba(14,17,24,0.88) 0%, rgba(14,17,24,0.62) 48%, rgba(14,17,24,0.06) 100%)',
        }}
      />

      {/* Crisp subtle right accent edge */}
      <div className="absolute right-0 top-0 bottom-0 w-[2px]" style={{ backgroundColor: s, opacity: 0.72 }} />
    </div>
  );
});

// 3. PROFILE EFFECT VISUAL (full-card layered scene + optional DPR canvas particles + readability scrim)
export const ProfileEffectVisual = memo(function ProfileEffectVisual({
  item,
  liveCanvas = true,
  paused = false,
}: {
  item: CosmeticItem;
  liveCanvas?: boolean;
  paused?: boolean;
}) {
  const { primary: p, secondary: s, accent: a, motif, particles = 'none' } = item;

  return (
    <div className={`absolute inset-0 overflow-hidden pointer-events-none ${paused ? 'lc-cosm-paused' : ''}`} aria-hidden="true">
      {/* Subtle atmospheric wash at top & sides — center stays readable! */}
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(ellipse 90% 45% at 50% 0%, ${s}2B 0%, transparent 65%), radial-gradient(ellipse 80% 40% at 50% 100%, ${p}48 0%, transparent 68%)`,
        }}
      />

      {/* Signature layered vector motif */}
      {motif === 'ink-torii' && (
        <svg viewBox="0 0 320 460" preserveAspectRatio="xMidYMin slice" className="absolute inset-0 w-full h-full opacity-75">
          <path d="M0 198 Q72 146 144 182 T320 162 V260 H0 Z" fill="#0B0E14" opacity="0.65" />
          <circle cx="196" cy="70" r="28" fill={a} opacity="0.86" className="lc-cosm-anim" style={{ transformOrigin: '196px 70px', animation: 'lcCosmPulse 4.5s ease-in-out infinite' }} />
          <path d="M78 118 Q160 108 242 118 M92 132 H228 M116 122 V190 M204 122 V190" stroke="#090C11" strokeWidth="6.5" fill="none" strokeLinecap="round" />
          <path d="M250 185 Q272 172 296 184" stroke="#94A3B8" strokeWidth="1.4" fill="none" opacity="0.35" />
        </svg>
      )}

      {motif === 'shadow-ravens' && (
        <svg viewBox="0 0 320 460" className="absolute inset-0 w-full h-full opacity-60">
          <path d="M220 55 Q232 42 244 55 Q256 42 268 55" stroke={a} strokeWidth="2.5" fill="none" className="lc-cosm-anim" style={{ animation: 'lcCosmGlide 8s linear infinite' }} />
          <path d="M60 110 Q70 98 80 110 Q90 98 100 110" stroke={s} strokeWidth="2" fill="none" className="lc-cosm-anim" style={{ animation: 'lcCosmGlide 10s linear 2s infinite' }} />
        </svg>
      )}

      {(motif === 'aurora-mist' || motif === 'cyber-glitch' || motif === 'minimal-pulse') && (
        <div
          className={item.potatoSafe ? 'absolute inset-0 opacity-35' : 'lc-cosm-anim absolute inset-0 opacity-45'}
          style={{
            background: `linear-gradient(135deg, ${s}30 0%, transparent 45%, ${a}28 100%)`,
            animation: item.potatoSafe ? 'none' : 'lcCosmPulse 6s ease-in-out infinite',
          }}
        />
      )}

      {motif === 'void-eyes' && (
        <svg viewBox="0 0 320 460" className="absolute inset-0 w-full h-full opacity-75">
          <ellipse cx="64" cy="90" rx="14" ry="4.5" fill={a} className="lc-cosm-anim" style={{ transformOrigin: '64px 90px', animation: 'lcCosmBlink 5.2s ease-in-out infinite' }} />
          <ellipse cx="256" cy="140" rx="12" ry="4" fill={a} className="lc-cosm-anim" style={{ transformOrigin: '256px 140px', animation: 'lcCosmBlink 6.4s ease-in-out 1.4s infinite' }} />
          <ellipse cx="160" cy="240" rx="10" ry="3.5" fill={s} opacity="0.7" className="lc-cosm-anim" style={{ transformOrigin: '160px 240px', animation: 'lcCosmBlink 4.6s ease-in-out 0.6s infinite' }} />
        </svg>
      )}

      {/* Rich vector artwork for every remaining Profile Effect motif so ZERO cards ever look blank! */}
      {(motif === 'snowfall-sparkle' || motif === 'frost-shards') && (
        <svg viewBox="0 0 320 460" className="absolute inset-0 w-full h-full opacity-80">
          {[[50,70,8],[130,110,6],[240,90,9],[85,200,7],[215,240,10],[150,320,6],[270,350,8],[60,360,7]].map(([x,y,r],i) => (
            <polygon key={i} points={`${x},${y-r} ${x+r*0.5},${y} ${x},${y+r} ${x-r*0.5},${y}`} fill={i%2===0?s:a} className="lc-cosm-anim" style={{ transformOrigin: `${x}px ${y}px`, animation: `lcCosmTwinkle ${2.2+(i%3)*0.6}s ease-in-out ${i*0.2}s infinite` }} />
          ))}
        </svg>
      )}

      {(motif === 'cherry-petals' || motif === 'butterfly-burst') && (
        <svg viewBox="0 0 320 460" className="absolute inset-0 w-full h-full opacity-80">
          {[[60,80,-25],[180,65,20],[255,140,-15],[95,220,30],[215,260,-22],[135,345,18],[265,375,-30]].map(([x,y,rot],i) => (
            <ellipse key={i} cx={x} cy={y} rx={motif==='butterfly-burst'?16:12} ry={motif==='butterfly-burst'?8:6} transform={`rotate(${rot} ${x} ${y})`} fill={i%2===0?s:a} opacity="0.8" className="lc-cosm-anim" style={{ transformOrigin: `${x}px ${y}px`, animation: `lcCosmFloat ${3.2+(i%3)*0.5}s ease-in-out ${i*0.3}s infinite` }} />
          ))}
        </svg>
      )}

      {(motif === 'rising-embers' || motif === 'lantern-drift' || motif === 'golden-motes' || motif === 'fireflies') && (
        <svg viewBox="0 0 320 460" className="absolute inset-0 w-full h-full opacity-85">
          {[[65,360,12],[160,290,15],[245,330,11],[105,190,10],[225,130,13],[140,95,8]].map(([x,y,r],i) => (
            motif === 'lantern-drift' ? (
              <g key={i} className="lc-cosm-anim" style={{ transformOrigin: `${x}px ${y}px`, animation: `lcCosmFloat ${3.8+(i%3)*0.6}s ease-in-out ${i*0.35}s infinite` }}>
                <rect x={x-r} y={y-r*1.2} width={r*2} height={r*2.2} rx={5} fill={s} opacity="0.72" />
                <circle cx={x} cy={y} r={r*0.55} fill={a} opacity="0.95" />
              </g>
            ) : (
              <circle key={i} cx={x} cy={y} r={r*0.65} fill={i%2===0?s:a} opacity="0.72" className="lc-cosm-anim" style={{ transformOrigin: `${x}px ${y}px`, animation: `lcCosmTwinkle ${2.4+(i%3)*0.5}s ease-in-out ${i*0.25}s infinite` }} />
            )
          ))}
        </svg>
      )}

      {(motif === 'ocean-sunbeams' || motif === 'prism-caustics') && (
        <svg viewBox="0 0 320 460" className="absolute inset-0 w-full h-full opacity-75">
          <polygon points="40,0 130,0 240,460 110,460" fill={s} opacity="0.22" className="lc-cosm-anim" style={{ animation: 'lcCosmPulse 5s ease-in-out infinite' }} />
          <polygon points="180,0 260,0 320,380 240,460" fill={a} opacity="0.18" />
          <circle cx="95" cy="180" r="14" fill="none" stroke={a} strokeWidth="2" opacity="0.65" />
          <circle cx="225" cy="290" r="18" fill="none" stroke={s} strokeWidth="1.8" opacity="0.55" />
        </svg>
      )}

      {(motif === 'meteor-shower' || motif === 'galactic-dust') && (
        <svg viewBox="0 0 320 460" className="absolute inset-0 w-full h-full opacity-85">
          <line x1="260" y1="30" x2="120" y2="170" stroke={s} strokeWidth="2.5" strokeLinecap="round" opacity="0.78" className="lc-cosm-anim" style={{ animation: 'lcCosmSweep 4.2s ease-in-out infinite' }} />
          <line x1="290" y1="150" x2="140" y2="300" stroke={a} strokeWidth="2" strokeLinecap="round" opacity="0.65" />
          {[[60,90],[140,60],[220,210],[80,280],[260,330],[170,380]].map(([x,y],i) => (
            <circle key={i} cx={x} cy={y} r={i%2===0?3:2} fill="#fff" opacity="0.78" className="lc-cosm-anim" style={{ transformOrigin: `${x}px ${y}px`, animation: `lcCosmTwinkle ${2+(i%3)*0.6}s ease-in-out ${i*0.3}s infinite` }} />
          ))}
        </svg>
      )}

      {(motif === 'storm-flash' || motif === 'neon-rain') && (
        <svg viewBox="0 0 320 460" className="absolute inset-0 w-full h-full opacity-80">
          {motif === 'storm-flash' && <path d="M180 0 L130 140 L175 140 L110 290" stroke={a} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity="0.75" className="lc-cosm-anim" style={{ animation: 'lcCosmTwinkle 3.8s ease-in-out infinite' }} />}
          {[30,85,140,195,250,295].map((x,i) => (
            <line key={i} x1={x} y1={20+(i%3)*60} x2={x-28} y2={110+(i%3)*60} stroke={i%2===0?s:a} strokeWidth="2" strokeLinecap="round" opacity="0.6" />
          ))}
        </svg>
      )}

      {(motif === 'eclipse-fog' || motif === 'ink-ripples') && (
        <svg viewBox="0 0 320 460" className="absolute inset-0 w-full h-full opacity-80">
          <circle cx="160" cy="170" r="68" fill="none" stroke={s} strokeWidth="2.5" opacity="0.55" className="lc-cosm-anim" style={{ transformOrigin: '160px 170px', animation: 'lcCosmRipple 4s ease-out infinite' }} />
          <circle cx="160" cy="170" r="46" fill={motif==='eclipse-fog'?'#0B0D14':'none'} stroke={a} strokeWidth="3" opacity="0.78" />
        </svg>
      )}

      {motif === 'arcane-runes' && (
        <svg viewBox="0 0 320 460" className="absolute inset-0 w-full h-full opacity-80">
          <g className="lc-cosm-anim" style={{ transformOrigin: '160px 210px', animation: 'lcCosmSpin 18s linear infinite' }}>
            <circle cx="160" cy="210" r="76" fill="none" stroke={s} strokeWidth="2" strokeDasharray="14 8" />
            <polygon points="160,134 226,248 94,248" fill="none" stroke={a} strokeWidth="1.8" opacity="0.72" />
            <circle cx="160" cy="210" r="26" fill="none" stroke={a} strokeWidth="1.5" />
          </g>
        </svg>
      )}

      {/* Optional lightweight DPR canvas particle overlay */}
      {liveCanvas && !paused && !item.potatoSafe && particles !== 'none' && (
        <CosmeticCanvasLayer kind={particles} color={s} secondary={a} active />
      )}

      {/* Protection scrim so bio, links & action buttons stay crisp */}
      <div
        className="absolute inset-0"
        style={{
          background: 'linear-gradient(180deg, rgba(16,19,26,0.08) 0%, rgba(16,19,26,0.22) 55%, rgba(16,19,26,0.12) 100%)',
        }}
      />
    </div>
  );
});

// 4. PROFILE FRAME VISUAL (outer ornate border anchored flush at inset: -10px, overflow: visible)
export const ProfileFrameVisual = memo(function ProfileFrameVisual({
  item,
  paused = false,
}: {
  item: CosmeticItem;
  paused?: boolean;
}) {
  const { primary: p, secondary: s, accent: a, motif } = item;

  return (
    <div className={`relative w-full h-full pointer-events-none ${paused ? 'lc-cosm-paused' : ''}`} aria-hidden="true">
      {/* Main rim */}
      <div
        className="absolute inset-[8px] rounded-[16px]"
        style={{
          border: `2.5px solid ${p}`,
          boxShadow: item.potatoSafe ? 'none' : `0 0 12px ${p}55, inset 0 0 8px ${s}33`,
        }}
      />

      {/* Corner ornaments / thematic outer silhouettes */}
      {motif === 'autumn-cat' && (
        <>
          <svg className="absolute -top-[10px] left-1/2 -translate-x-1/2" width="220" height="44" viewBox="0 0 220 44">
            <g opacity="0.94">
              <ellipse cx="42" cy="22" rx="14" ry="7" transform="rotate(-18 42 22)" fill="#D97706" />
              <ellipse cx="64" cy="20" rx="12" ry="6" transform="rotate(14 64 20)" fill="#EA580C" />
              <ellipse cx="156" cy="20" rx="12" ry="6" transform="rotate(-14 156 20)" fill="#EA580C" />
              <ellipse cx="178" cy="22" rx="14" ry="7" transform="rotate(18 178 22)" fill="#B45309" />
              <ellipse cx="82" cy="24" rx="10" ry="5" transform="rotate(-8 82 24)" fill="#F59E0B" />
              <ellipse cx="138" cy="24" rx="10" ry="5" transform="rotate(8 138 24)" fill="#F59E0B" />
            </g>
            <g transform="translate(72, 2)">
              <path d="M18 36 Q15 15 24 6 L33 17 Q38 15 43 17 L52 6 Q61 15 58 36 Z" fill="#0F1218" stroke="#EA580C" strokeWidth="1.4" strokeLinejoin="round" />
              <path d="M23 18 L25 11 L30 17 Z M53 18 L51 11 L46 17 Z" fill="#7C2D12" />
              <ellipse cx="31" cy="23" rx="3.8" ry="3.8" fill="#FCD34D" className="lc-cosm-anim" style={{ transformOrigin: '31px 23px', animation: 'lcCosmBlink 5s ease-in-out infinite' }} />
              <ellipse cx="45" cy="23" rx="3.8" ry="3.8" fill="#FCD34D" className="lc-cosm-anim" style={{ transformOrigin: '45px 23px', animation: 'lcCosmBlink 5s ease-in-out infinite' }} />
              <circle cx="31" cy="23" r="1.4" fill="#0F1218" />
              <circle cx="45" cy="23" r="1.4" fill="#0F1218" />
            </g>
          </svg>
          <svg className="absolute -bottom-[4px] left-1/2 -translate-x-1/2 opacity-90" width="220" height="22" viewBox="0 0 220 22">
            <ellipse cx="38" cy="11" rx="13" ry="5.5" transform="rotate(14 38 11)" fill="#B45309" />
            <ellipse cx="62" cy="13" rx="11" ry="5" transform="rotate(-10 62 13)" fill="#EA580C" />
            <ellipse cx="158" cy="13" rx="11" ry="5" transform="rotate(10 158 13)" fill="#EA580C" />
            <ellipse cx="182" cy="11" rx="13" ry="5.5" transform="rotate(-14 182 11)" fill="#D97706" />
          </svg>
        </>
      )}

      {motif === 'solar-eclipse' && (
        <div className="absolute -top-[10px] left-1/2 -translate-x-1/2">
          <svg width="46" height="46" viewBox="0 0 46 46">
            <circle cx="23" cy="23" r="16" fill={a} opacity="0.88" className="lc-cosm-anim" style={{ transformOrigin: '23px 23px', animation: 'lcCosmPulse 3.8s ease-in-out infinite' }} />
            <circle cx="23" cy="23" r="13.5" fill={p} />
          </svg>
        </div>
      )}

      {motif === 'fairy-lights' && (
        <div className="absolute top-[2px] left-4 right-4 flex justify-between">
          {[p, s, a, p, s, a, p].map((col, idx) => (
            <span
              key={idx}
              className="lc-cosm-anim w-2.5 h-2.5 rounded-full"
              style={{
                backgroundColor: col,
                boxShadow: `0 0 8px ${col}`,
                animation: `lcCosmTwinkle ${1.8 + (idx % 3) * 0.4}s ease-in-out ${idx * 0.2}s infinite`,
              }}
            />
          ))}
        </div>
      )}

      {(motif === 'cyber-brackets' || motif === 'arcade-neon' || motif === 'frost-corners') && (
        <>
          <span className="absolute top-[4px] left-[4px] w-6 h-6 border-t-[3px] border-l-[3px] rounded-tl-[10px]" style={{ borderColor: s }} />
          <span className="absolute top-[4px] right-[4px] w-6 h-6 border-t-[3px] border-r-[3px] rounded-tr-[10px]" style={{ borderColor: s }} />
          <span className="absolute bottom-[4px] left-[4px] w-6 h-6 border-b-[3px] border-l-[3px] rounded-bl-[10px]" style={{ borderColor: a }} />
          <span className="absolute bottom-[4px] right-[4px] w-6 h-6 border-b-[3px] border-r-[3px] rounded-br-[10px]" style={{ borderColor: a }} />
        </>
      )}

      {(motif === 'sakura-vine' || motif === 'gothic-thorns' || motif === 'emerald-vines') && (
        <>
          <span className="absolute top-[2px] left-[2px] w-4 h-4 rounded-full" style={{ backgroundColor: s, border: `1px solid ${p}` }} />
          <span className="absolute bottom-[2px] right-[2px] w-4 h-4 rounded-full" style={{ backgroundColor: a, border: `1px solid ${s}` }} />
        </>
      )}
    </div>
  );
});
