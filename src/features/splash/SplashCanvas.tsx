import { useEffect, useRef } from 'react';

export type SplashPreset =
  | 'particles_ring'
  | 'heart'
  | 'rose'
  | 'stardust'
  | 'snow'
  | 'none';

interface SplashCanvasProps {
  preset: SplashPreset | string;
  isActive: boolean;
}

interface Particle {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  vx: number;
  vy: number;
  angle: number;
  radius: number;
  size: number;
  alpha: number;
  orbit: number;
}

export function SplashCanvas({ preset, isActive }: SplashCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  useEffect(() => {
    if (preset === 'none' || !isActive) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = 0;
    let height = 0;
    let particles: Particle[] = [];

    const initParticles = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cx = width / 2;
      const cy = height / 2;
      const scale = Math.min(width, height) * 0.28;
      particles = [];

      const count = preset === 'snow' ? 75 : 140;

      for (let i = 0; i < count; i++) {
        const t = (i / count) * Math.PI * 2;
        let bx = cx;
        let by = cy;

        if (preset === 'heart') {
          const hx = 16 * Math.pow(Math.sin(t), 3);
          const hy = -(
            13 * Math.cos(t) -
            5 * Math.cos(2 * t) -
            2 * Math.cos(3 * t) -
            Math.cos(4 * t)
          );
          bx = cx + hx * (scale / 17);
          by = cy + hy * (scale / 17);
        } else if (preset === 'rose') {
          const k = 5;
          const r = scale * Math.cos(k * t);
          bx = cx + r * Math.cos(t);
          by = cy + r * Math.sin(t);
        } else if (preset === 'stardust') {
          const dist = Math.random() * scale * 1.45;
          const a = Math.random() * Math.PI * 2;
          bx = cx + Math.cos(a) * dist;
          by = cy + Math.sin(a) * dist;
        } else if (preset === 'snow') {
          bx = Math.random() * width;
          by = Math.random() * height;
        } else {
          const orbit = i % 3;
          const tilt = (orbit * Math.PI) / 3;
          const rx = scale * 1.08;
          const ry = scale * 0.44;
          const lx = rx * Math.cos(t);
          const ly = ry * Math.sin(t);
          bx = cx + lx * Math.cos(tilt) - ly * Math.sin(tilt);
          by = cy + lx * Math.sin(tilt) + ly * Math.cos(tilt);
        }

        particles.push({
          x: bx + (Math.random() - 0.5) * 8,
          y: by + (Math.random() - 0.5) * 8,
          baseX: bx,
          baseY: by,
          vx: 0,
          vy: 0,
          angle: t,
          radius: scale,
          size: preset === 'snow' ? 1.2 + Math.random() * 1.6 : 1.0 + Math.random() * 1.7,
          alpha: 0.28 + Math.random() * 0.58,
          orbit: i % 3,
        });
      }
    };

    initParticles();
    window.addEventListener('resize', initParticles);

    let tick = 0;
    const render = () => {
      if (document.hidden) {
        animId = requestAnimationFrame(render);
        return;
      }

      tick += 0.012;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
      ctx.fillRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const ptr = pointerRef.current;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (preset === 'snow') {
          p.y += 0.55 + p.size * 0.25;
          p.x += Math.sin(tick + i) * 0.3;
          if (p.y > height + 8) {
            p.y = -8;
            p.x = Math.random() * width;
          }
        } else if (preset === 'particles_ring') {
          p.angle += 0.007 * (p.orbit === 1 ? -1 : 1);
          const tilt = (p.orbit * Math.PI) / 3 + tick * 0.14;
          const rx = p.radius * 1.08;
          const ry = p.radius * 0.44;
          const lx = rx * Math.cos(p.angle);
          const ly = ry * Math.sin(p.angle);
          p.baseX = cx + lx * Math.cos(tilt) - ly * Math.sin(tilt);
          p.baseY = cy + lx * Math.sin(tilt) + ly * Math.cos(tilt);
        } else if (preset === 'heart') {
          const pulse = 1 + Math.sin(tick * 2.2) * 0.05;
          const hx = 16 * Math.pow(Math.sin(p.angle), 3);
          const hy = -(
            13 * Math.cos(p.angle) -
            5 * Math.cos(2 * p.angle) -
            2 * Math.cos(3 * p.angle) -
            Math.cos(4 * p.angle)
          );
          p.baseX = cx + hx * (p.radius / 17) * pulse;
          p.baseY = cy + hy * (p.radius / 17) * pulse;
        } else if (preset === 'rose') {
          const rot = p.angle + tick * 0.22;
          const r = p.radius * Math.cos(5 * p.angle);
          p.baseX = cx + r * Math.cos(rot);
          p.baseY = cy + r * Math.sin(rot);
        }

        if (preset !== 'snow') {
          p.vx += (p.baseX - p.x) * 0.05;
          p.vy += (p.baseY - p.y) * 0.05;

          if (ptr.active) {
            const dx = ptr.x - p.x;
            const dy = ptr.y - p.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < 18000 && distSq > 4) {
              const dist = Math.sqrt(distSq);
              const pull = (1 - dist / 135) * 2.2;
              p.vx += (dx / dist) * pull;
              p.vy += (dy / dist) * pull;
            }
          }

          p.vx *= 0.86;
          p.vy *= 0.86;
          p.x += p.vx;
          p.y += p.vy;
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        // Strictly monochrome white/graphite particles
        ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha * 0.72})`;
        ctx.fill();
      }

      animId = requestAnimationFrame(render);
    };

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', initParticles);
    };
  }, [preset, isActive]);

  if (preset === 'none') return null;

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const rect = e.currentTarget.getBoundingClientRect();
        pointerRef.current = {
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          active: true,
        };
      }}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        pointerRef.current = {
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          active: true,
        };
      }}
      onPointerLeave={() => {
        pointerRef.current.active = false;
      }}
      onPointerUp={() => {
        pointerRef.current.active = false;
      }}
      onPointerCancel={() => {
        pointerRef.current.active = false;
      }}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        display: 'block',
        touchAction: 'none',
      }}
    />
  );
}
