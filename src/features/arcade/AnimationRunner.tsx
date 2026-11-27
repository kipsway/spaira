import { useEffect, useRef } from 'react';
import type { AnimationItem } from '@/types/database';

interface AnimationRunnerProps {
  animation: AnimationItem;
  paused: boolean;
  runKey: number;
}

const ASCII_FRAMES = [
  ['   *   .  *  ', ' .  ( ♥ )  . ', '   *  `  *   '],
  ['  .  *   .   ', ' *  ( ♡ )  * ', '  .   *   .  '],
];

export function AnimationRunner({ animation, paused, runKey }: AnimationRunnerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    if (animation.engine === 'ascii') {
      let frame = 0;
      const timer = window.setInterval(() => {
        if (paused || !preRef.current) return;
        frame = (frame + 1) % ASCII_FRAMES.length;
        preRef.current.textContent = ASCII_FRAMES[frame].join('\n');
      }, 450);
      return () => window.clearInterval(timer);
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const color = String((animation.config as { color?: string })?.color || '#a855f7');
    const preset = String((animation.config as { preset?: string })?.preset || 'stars');

    let animId = 0;
    let t = 0;
    const dots = Array.from({ length: 70 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      r: 1.2 + (i % 3),
      speed: 0.002 + (i % 5) * 0.0008,
    }));

    const draw = () => {
      const w = (canvas.width = canvas.clientWidth);
      const h = (canvas.height = canvas.clientHeight);
      if (!paused) t += 0.02;

      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(0, 0, w, h);

      for (const d of dots) {
        if (!paused) {
          d.y = (d.y + d.speed) % 1;
        }
        const px = preset === 'pulse' ? w / 2 + Math.cos(t + d.x * 10) * (w * 0.25) : d.x * w;
        const py = preset === 'pulse' ? h / 2 + Math.sin(t + d.y * 10) * (h * 0.25) : d.y * h;

        ctx.beginPath();
        ctx.arc(px, py, d.r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }

      animId = requestAnimationFrame(draw);
    };

    animId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animId);
  }, [animation, paused, runKey]);

  if (animation.engine === 'ascii') {
    return (
      <pre
        ref={preRef}
        style={{
          color: '#a855f7',
          fontSize: '1.25rem',
          lineHeight: 1.6,
          textAlign: 'center',
          textShadow: '0 0 14px rgba(168, 85, 247, 0.7)',
        }}
      >
        {ASCII_FRAMES[0].join('\n')}
      </pre>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        borderRadius: 16,
      }}
    />
  );
}
