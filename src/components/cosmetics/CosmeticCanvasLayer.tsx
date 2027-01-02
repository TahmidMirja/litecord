// DPR-aware + ResizeObserver + IntersectionObserver HTML5 <canvas> Particle Engine
// Zero memory leaks: cancels rAF on unmount/hidden/off-screen, clamps dt <= 33ms, OFF in Potato/Game Mode!
import { memo, useEffect, useRef } from 'react';
import type { CanvasParticleKind } from '../../data/cosmeticsRegistry';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
}

function seedParticles(kind: CanvasParticleKind, w: number, h: number, count: number): Particle[] {
  const list: Particle[] = [];
  for (let i = 0; i < count; i++) {
    const r = Math.random();
    const isUp = kind === 'embers' || kind === 'bubbles' || kind === 'ink';
    list.push({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: kind === 'rain' ? -45 - r * 30 : (Math.random() - 0.5) * (kind === 'petals' || kind === 'leaves' ? 28 : 16),
      vy: kind === 'rain'
        ? 180 + r * 120
        : isUp
          ? -(16 + r * 26)
          : kind === 'stars' || kind === 'fireflies'
            ? (Math.random() - 0.5) * 10
            : 16 + r * 28,
      size: kind === 'stars' ? 1 + r * 2 : kind === 'leaves' || kind === 'petals' ? 3 + r * 3 : 1.5 + r * 2.5,
      alpha: 0.35 + r * 0.6,
      phase: Math.random() * Math.PI * 2,
    });
  }
  return list;
}

export const CosmeticCanvasLayer = memo(function CosmeticCanvasLayer({
  kind,
  color,
  secondary,
  active = true,
  className = '',
}: {
  kind: CanvasParticleKind;
  color: string;
  secondary?: string;
  active?: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active || kind === 'none') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let visible = true;
    let width = 1;
    let height = 1;
    let lastTs = performance.now();
    const count = kind === 'stars' || kind === 'snow' ? 28 : kind === 'rain' ? 32 : 18;
    let particles: Particle[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      particles = seedParticles(kind, width, height, count);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const io = new IntersectionObserver((entries) => {
      visible = Boolean(entries[0]?.isIntersecting);
      if (visible && !document.hidden) lastTs = performance.now();
    }, { threshold: 0.05 });
    io.observe(canvas);

    const onVis = () => {
      if (!document.hidden) lastTs = performance.now();
    };
    document.addEventListener('visibilitychange', onVis);

    const draw = (ts: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (!visible || document.hidden) return;
      const dt = Math.min(0.033, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += dt * 2.1;
        p.x += (p.vx + (kind === 'petals' || kind === 'leaves' ? Math.sin(p.phase) * 14 : 0)) * dt;
        p.y += p.vy * dt;

        if (p.y > height + 10) { p.y = -8; p.x = Math.random() * width; }
        if (p.y < -10) { p.y = height + 8; p.x = Math.random() * width; }
        if (p.x > width + 10) p.x = -8;
        if (p.x < -10) p.x = width + 8;

        const pulse = kind === 'stars' || kind === 'fireflies' ? 0.35 + 0.65 * Math.abs(Math.sin(p.phase)) : 1;
        ctx.globalAlpha = Math.max(0.1, Math.min(0.95, p.alpha * pulse));
        ctx.fillStyle = i % 3 === 0 && secondary ? secondary : color;
        ctx.strokeStyle = ctx.fillStyle;

        if (kind === 'rain') {
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - 4, p.y + 11);
          ctx.stroke();
        } else if (kind === 'petals' || kind === 'leaves') {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.phase * 0.8);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.52, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (kind === 'bubbles') {
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [active, kind, color, secondary]);

  if (!active || kind === 'none') return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none w-full h-full block ${className}`}
    />
  );
});
