import React, { useEffect, useRef } from 'react';
import type { ThemeMotion } from '@kumpanya/protocol';
import { drawWhileSeen } from '../lib/whileSeen';

type Kind = Exclude<ThemeMotion, 'none'>;

const COUNTS: Record<Kind, number> = { stars: 90, snow: 110, rain: 70, mist: 5 };
const RATE = 20;
/** The size of a window for which the counts are meant. */
const FULL_AREA = 1440 * 900;

/** Stars, snow, rain or mist over its parent. It knows no picture, so any theme can have it. */
export function Weather({ kind, dark, className = '' }: { kind: Kind; dark: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const fit = () => {
      canvas.width = canvas.offsetWidth;
      canvas.height = canvas.offsetHeight;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);

    const share = Math.min(1, Math.max(0.2, (canvas.width * canvas.height) / FULL_AREA));
    const count = kind === 'mist' ? COUNTS.mist : Math.round(COUNTS[kind] * share);
    const parts = Array.from({ length: count }, () => ({
      x: Math.random(),
      y: Math.random(),
      size: Math.random(),
      start: Math.random() * 6,
    }));
    const paint = (opacity: number) => (dark ? `rgba(226, 235, 250, ${opacity})` : `rgba(72, 88, 116, ${opacity * 0.7})`);
    const clear = () => context.clearRect(0, 0, canvas.width, canvas.height);

    const draw = (seconds: number) => {
      const { width, height } = canvas;
      clear();
      for (const { x, y, size, start } of parts) {
        context.beginPath();
        if (kind === 'stars') {
          context.fillStyle = paint((0.5 + 0.5 * Math.sin(seconds * (0.6 + size) + start)) * 0.8);
          context.arc(x * width, y * height, 0.6 + size, 0, Math.PI * 2);
          context.fill();
        } else if (kind === 'snow') {
          const at = (x + seconds * 0.004 + Math.sin(seconds * 0.7 + start) * 0.006 + 1) % 1;
          context.fillStyle = paint(0.35 + size * 0.5);
          context.arc(at * width, ((y + seconds * (0.02 + size * 0.03)) % 1) * height, 1 + size * 1.6, 0, Math.PI * 2);
          context.fill();
        } else if (kind === 'rain') {
          const top = ((y + seconds * (0.5 + size * 0.4)) % 1) * (height + 30) - 30;
          context.strokeStyle = paint(0.12 + size * 0.18);
          context.moveTo(x * width, top);
          context.lineTo(x * width - 2, top + 14 + size * 12);
          context.stroke();
        } else {
          const radius = width * 0.35;
          context.save();
          context.translate((((x + seconds * 0.006 * (size + 0.4)) % 1.7) - 0.35) * width, (0.45 + y * 0.4) * height);
          context.scale(1, 0.18);
          const cloud = context.createRadialGradient(0, 0, 0, 0, 0, radius);
          cloud.addColorStop(0, paint(0.2));
          cloud.addColorStop(1, paint(0));
          context.fillStyle = cloud;
          context.fillRect(-radius, -radius, 2 * radius, 2 * radius);
          context.restore();
        }
      }
    };
    const stop = drawWhileSeen(draw, clear, RATE);
    return () => {
      stop();
      observer.disconnect();
    };
  }, [kind, dark]);
  return <canvas ref={ref} aria-hidden="true" className={`pointer-events-none absolute inset-0 h-full w-full ${className}`} />;
}
